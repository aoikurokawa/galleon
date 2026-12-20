import { createHash } from "node:crypto";
import {
  address,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  isOffCurveAddress,
} from "@solana/kit";
import {
  RPC_URL,
  getMultipleAccounts,
  getSignaturesForAddress,
  getSlot,
  getTransaction,
  mapLimit,
  type RawAccount,
} from "./rpc";
import {
  ADDRESS_NOTES,
  CHECKLIST,
  KNOWN_MULTISIGS,
  JITOSOL_STAKE_POOL,
  KNOWN_PROGRAM_NAMES,
  PROGRAMS,
  SQUADS_V3,
  SQUADS_V4,
  STEWARD_CONFIG,
  SYSTEM_PROGRAM,
} from "./targets";
import type { AuthorityRow, KeyStatus, MultisigInfo, Snapshot } from "./types";

const addrDecoder = getAddressDecoder();
const addrEncoder = getAddressEncoder();
const DEFAULT_PUBKEY = SYSTEM_PROGRAM; // all-zero bytes

const readKey = (d: Uint8Array, o: number): string => addrDecoder.decode(d.subarray(o, o + 32));
const isOnCurve = (a: string) => !isOffCurveAddress(address(a));
const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);

// ---------------------------------------------------------------------------
// Account layouts (offsets verified against live mainnet data)
// ---------------------------------------------------------------------------

type Slot = {
  id: string;
  group: string;
  label: string;
  description: string;
  rotateWith: string;
  address: string | null;
};

/** Steward Config (zero_copy). The last four authorities sit just before the trailing [u8; 888] padding. */
function parseStewardConfig(d: Uint8Array): Slot[] {
  const tail = d.length - 888 - 4 * 32;
  const g = "Steward Config";
  const rw = "steward::set_new_authority";
  return [
    { id: "steward.admin", group: g, label: "admin", address: readKey(d, 72), rotateWith: `${rw}(SetAdmin)`,
      description: "Rotates all other steward authorities, SPL passthrough, pause/reset state machine. Move LAST." },
    { id: "steward.parameters", group: g, label: "parameters_authority", address: readKey(d, 104), rotateWith: `${rw}(SetParametersAuthority)`,
      description: "Scoring / delegation parameters." },
    { id: "steward.blacklist", group: g, label: "blacklist_authority", address: readKey(d, 136), rotateWith: `${rw}(SetBlacklistAuthority)`,
      description: "Add / remove validators from the blacklist." },
    { id: "steward.pf_params", group: g, label: "priority_fee_parameters_authority", address: readKey(d, tail), rotateWith: `${rw}(SetPriorityFeeParameterAuthority)`,
      description: "Priority-fee configs." },
    { id: "steward.ds_meta", group: g, label: "directed_stake_meta_upload_authority", address: readKey(d, tail + 32), rotateWith: `${rw}(SetDirectedStakeMetaUploadAuthority)`,
      description: "Uploads DirectedStakeMeta each epoch (typically a hot key)." },
    { id: "steward.ds_whitelist", group: g, label: "directed_stake_whitelist_authority", address: readKey(d, tail + 64), rotateWith: `${rw}(SetDirectedStakeWhitelistAuthority)`,
      description: "Directed-stake whitelist." },
    { id: "steward.ds_override", group: g, label: "directed_stake_ticket_override_authority", address: readKey(d, tail + 96), rotateWith: `${rw}(SetDirectedStakeTicketOverrideAuthority)`,
      description: "Overrides directed-stake tickets." },
  ];
}

/** Validator History Config (borsh #[account]). */
function parseVhConfig(d: Uint8Array): Slot[] {
  const g = "Validator History Config";
  return [
    { id: "vh.admin", group: g, label: "admin", address: readKey(d, 40), rotateWith: "validator_history::set_new_admin",
      description: "Updates config fields and rotates oracle authorities. Move LAST." },
    { id: "vh.oracle", group: g, label: "oracle_authority", address: readKey(d, 72), rotateWith: "validator_history::set_new_oracle_authority",
      description: "Publishes stake-per-validator, validator age (hot key)." },
    { id: "vh.pf_oracle", group: g, label: "priority_fee_oracle_authority", address: readKey(d, 144), rotateWith: "validator_history::set_new_priority_fee_oracle_authority",
      description: "Publishes priority-fee history (hot key)." },
  ];
}

/** SPL stake pool: sequential borsh with variable-length Option / FutureEpoch fields. */
function parseStakePool(d: Uint8Array): Slot[] {
  let o = 1;
  const key = () => { const k = readKey(d, o); o += 32; return k; };
  const opt = () => { const tag = d[o++]; return tag ? key() : null; };
  const fee = () => { o += 16; };
  const futureFee = () => { const tag = d[o++]; if (tag) fee(); };

  const manager = key();
  const staker = key();
  const stakeDeposit = key();
  o += 1; // withdraw bump
  o += 32 * 5; // validator_list, reserve, pool_mint, manager_fee_account, token_program
  o += 8 * 3; // total_lamports, pool_token_supply, last_update_epoch
  o += 48; // lockup
  fee(); // epoch_fee
  futureFee(); // next_epoch_fee
  opt(); // preferred_deposit_validator
  opt(); // preferred_withdraw_validator
  fee(); // stake_deposit_fee
  fee(); // stake_withdrawal_fee
  futureFee(); // next_stake_withdrawal_fee
  o += 1; // stake_referral_fee
  const solDeposit = opt();

  const g = "JitoSOL Stake Pool";
  return [
    { id: "pool.manager", group: g, label: "manager", address: manager, rotateWith: "spl_stake_pool::SetManager",
      description: "Fees, funding authorities, manager fee account. Highest-value non-upgrade key on JitoSOL." },
    { id: "pool.staker", group: g, label: "staker", address: staker, rotateWith: "spl_stake_pool::SetStaker",
      description: "Delegation control. Expected: Steward state PDA." },
    { id: "pool.stake_deposit", group: g, label: "stake_deposit_authority", address: stakeDeposit, rotateWith: "spl_stake_pool::SetFundingAuthority(StakeDeposit)",
      description: "Gate on stake deposits (e.g. stake-deposit-interceptor)." },
    { id: "pool.sol_deposit", group: g, label: "sol_deposit_authority", address: solDeposit, rotateWith: "spl_stake_pool::SetFundingAuthority(SolDeposit)",
      description: "Gate on SOL deposits (unset = permissionless)." },
  ];
}

// ---------------------------------------------------------------------------
// Squads v4 resolution: off-curve authority → is it a Squads vault? which multisig?
// ---------------------------------------------------------------------------

const MULTISIG_DISC = createHash("sha256").update("account:Multisig").digest().subarray(0, 8);

type SquadsLink = { multisig: string; vaultIndex: number } | null;
const squadsCache = new Map<string, { at: number; link: SquadsLink }>();
const SQUADS_TTL = 10 * 60_000;

function isSquadsMultisig(a: RawAccount | null) {
  return !!a && a.owner === SQUADS_V4 && Buffer.from(a.data.subarray(0, 8)).equals(MULTISIG_DISC);
}

async function vaultPda(multisig: string, index: number) {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(SQUADS_V4),
    seeds: ["multisig", addrEncoder.encode(address(multisig)), "vault", new Uint8Array([index])],
  });
  return pda as string;
}

async function resolveSquads(target: string, sigs: string[]): Promise<SquadsLink> {
  const hit = squadsCache.get(target);
  if (hit && Date.now() - hit.at < SQUADS_TTL) return hit.link;

  let link: SquadsLink = null;
  outer: for (const sig of sigs.slice(0, 4)) {
    const tx = await getTransaction(sig).catch(() => null);
    if (!tx) continue;
    const keys = [
      ...tx.transaction.message.accountKeys,
      ...(tx.meta?.loadedAddresses?.writable ?? []),
      ...(tx.meta?.loadedAddresses?.readonly ?? []),
    ];
    if (!keys.includes(SQUADS_V4)) continue;
    const accts = await getMultipleAccounts(keys);
    for (let i = 0; i < keys.length; i++) {
      if (!isSquadsMultisig(accts[i])) continue;
      for (let idx = 0; idx < 8; idx++) {
        if ((await vaultPda(keys[i], idx)) === target) {
          link = { multisig: keys[i], vaultIndex: idx };
          break outer;
        }
      }
    }
  }
  squadsCache.set(target, { at: Date.now(), link });
  return link;
}

function parseSquadsMultisig(multisig: string, vaultIndex: number, d: Uint8Array): MultisigInfo {
  const v = view(d);
  const configAuthority = readKey(d, 40);
  const threshold = v.getUint16(72, true);
  const timeLock = v.getUint32(74, true);
  let o = 94;
  o += d[o] ? 33 : 1; // rent_collector
  o += 1; // bump
  const n = v.getUint32(o, true);
  o += 4;
  const members = [];
  for (let i = 0; i < n; i++, o += 33) {
    const a = readKey(d, o);
    members.push({ address: a, onCurve: isOnCurve(a), lastActivity: null });
  }
  const hasCfg = configAuthority !== DEFAULT_PUBKEY;
  return {
    kind: "squads-v4",
    multisig,
    vaultIndex,
    threshold,
    timeLock,
    configAuthority: hasCfg ? configAuthority : null,
    configAuthorityOnCurve: hasCfg ? isOnCurve(configAuthority) : null,
    members,
    ed25519Members: members.filter((m) => m.onCurve).length,
  };
}

function multisigStatus(m: MultisigInfo): KeyStatus {
  // A config authority can rewrite membership on its own — it's a single point of failure.
  if (m.configAuthorityOnCurve) return "msig-exposed";
  if (m.ed25519Members >= m.threshold) return "msig-exposed";
  if (m.ed25519Members > 0) return "msig-partial";
  return "pq";
}

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

async function upgradeAuthoritySlots(errors: string[]): Promise<Slot[]> {
  const names = Object.entries(PROGRAMS);
  const progs = await getMultipleAccounts(names.map(([, a]) => a));
  const pdAddrs = progs.map((p) => (p && p.data[0] === 2 ? readKey(p.data, 4) : null));
  const pds = await getMultipleAccounts(pdAddrs.filter((x): x is string => !!x));
  let j = 0;
  return names.map(([name, prog], i) => {
    let auth: string | null = null;
    if (!pdAddrs[i]) errors.push(`${name}: not an upgradeable program`);
    else {
      const pd = pds[j++];
      if (pd && pd.data[12] === 1) auth = readKey(pd.data, 13);
    }
    return {
      id: `upgrade.${name}`,
      group: "Program Upgrade Authorities",
      label: name === "steward" ? "Steward" : "Validator History",
      address: auth,
      rotateWith: `solana program set-upgrade-authority ${prog}`,
      description:
        name === "steward"
          ? "Can replace the program that routes JitoSOL stake. Most valuable key in StakeNet."
          : "Can replace the program that feeds validator scoring data.",
    };
  });
}

async function vhConfigAddress() {
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(PROGRAMS.validatorHistory),
    seeds: ["config"],
  });
  return pda as string;
}

const signerCache = { at: 0, value: [] as Snapshot["recentSigners"] };
const SIGNER_TTL = 2 * 60_000;

async function recentSigners(): Promise<Snapshot["recentSigners"]> {
  if (Date.now() - signerCache.at < SIGNER_TTL) return signerCache.value;
  const out: Snapshot["recentSigners"] = [];
  for (const [name, prog] of Object.entries(PROGRAMS)) {
    const sigs = (await getSignaturesForAddress(prog, 30)).filter((s) => !s.err).slice(0, 8);
    const counts = new Map<string, number>();
    const txs = await mapLimit(sigs, 3, (s) => getTransaction(s.signature).catch(() => null));
    for (const tx of txs) {
      if (!tx) continue;
      const n = tx.transaction.message.header.numRequiredSignatures;
      for (const k of tx.transaction.message.accountKeys.slice(0, n)) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [a, txsN] of counts)
      out.push({ program: KNOWN_PROGRAM_NAMES[prog] ?? name, address: a, onCurve: isOnCurve(a), txs: txsN });
  }
  signerCache.at = Date.now();
  signerCache.value = out;
  return out;
}

async function buildSnapshot(): Promise<Snapshot> {
  const errors: string[] = [];
  const vhConfig = await vhConfigAddress();
  const [slot, [stewardCfg, vhCfg, pool], upgrade] = await Promise.all([
    getSlot(),
    getMultipleAccounts([STEWARD_CONFIG, vhConfig, JITOSOL_STAKE_POOL]),
    upgradeAuthoritySlots(errors),
  ]);

  const slots: Slot[] = [...upgrade];
  if (stewardCfg) slots.push(...parseStewardConfig(stewardCfg.data));
  else errors.push("Steward config not found");
  if (vhCfg) slots.push(...parseVhConfig(vhCfg.data));
  else errors.push("Validator History config not found");
  if (pool) slots.push(...parseStakePool(pool.data));
  else errors.push("JitoSOL stake pool not found");

  // Fetch each unique authority once.
  const unique = [...new Set(slots.map((s) => s.address).filter((a): a is string => !!a && a !== DEFAULT_PUBKEY))];
  const accounts = await getMultipleAccounts(unique);
  const acctOf = new Map(unique.map((a, i) => [a, accounts[i]]));

  const sigsOf = new Map<string, { sigs: string[]; last: number | null }>();
  await mapLimit(unique, 4, async (a) => {
    const onCurve = isOnCurve(a);
    try {
      const s = await getSignaturesForAddress(a, onCurve ? 1 : 10);
      sigsOf.set(a, { sigs: s.filter((x) => !x.err).map((x) => x.signature), last: s[0]?.blockTime ?? null });
    } catch (e) {
      errors.push(`signatures ${a.slice(0, 6)}…: ${(e as Error).message}`);
      sigsOf.set(a, { sigs: [], last: null });
    }
  });

  // Resolve off-curve, system-owned / missing accounts as Squads vaults.
  const msigOf = new Map<string, MultisigInfo>();
  const links = new Map<string, SquadsLink>();
  await mapLimit(unique.filter((a) => !isOnCurve(a)), 2, async (a) => {
    const acct = acctOf.get(a);
    if (acct && acct.owner !== SYSTEM_PROGRAM) return;
    try {
      links.set(a, await resolveSquads(a, sigsOf.get(a)?.sigs ?? []));
    } catch (e) {
      errors.push(`squads ${a.slice(0, 6)}…: ${(e as Error).message}`);
    }
  });
  // Second pass: match still-unresolved addresses against vaults of known + discovered multisigs.
  const candidates = [...new Set([
    ...KNOWN_MULTISIGS,
    ...[...links.values()].filter((l): l is NonNullable<SquadsLink> => !!l).map((l) => l.multisig),
  ])];
  for (const [vault, link] of links) {
    if (link) continue;
    found: for (const ms of candidates)
      for (let idx = 0; idx < 16; idx++)
        if ((await vaultPda(ms, idx)) === vault) {
          const l = { multisig: ms, vaultIndex: idx };
          links.set(vault, l);
          squadsCache.set(vault, { at: Date.now(), link: l });
          break found;
        }
  }
  const msigAddrs = [...new Set([...links.values()].filter((l): l is NonNullable<SquadsLink> => !!l).map((l) => l.multisig))];
  const msigAccts = await getMultipleAccounts(msigAddrs);
  for (const [vault, link] of links) {
    if (!link) continue;
    const acct = msigAccts[msigAddrs.indexOf(link.multisig)];
    if (acct) msigOf.set(vault, parseSquadsMultisig(link.multisig, link.vaultIndex, acct.data));
  }

  const rows: AuthorityRow[] = slots.map((s) => {
    const a = s.address && s.address !== DEFAULT_PUBKEY ? s.address : null;
    if (!a) return { ...s, address: null, status: "none", owner: null, lastActivity: null, multisig: null };
    const acct = acctOf.get(a) ?? null;
    const base = { ...s, address: a, owner: acct?.owner ?? null, lastActivity: sigsOf.get(a)?.last ?? null, note: ADDRESS_NOTES[a] };
    if (isOnCurve(a)) return { ...base, status: "ed25519", multisig: null };
    const msig = msigOf.get(a);
    if (msig) return { ...base, status: multisigStatus(msig), multisig: msig };
    if (acct && acct.owner !== SYSTEM_PROGRAM) {
      if (acct.owner === SQUADS_V3)
        return { ...base, status: "unresolved", multisig: null, note: "Squads v3 account — check members manually." };
      return { ...base, status: "pda", multisig: null, note: `PDA of ${KNOWN_PROGRAM_NAMES[acct.owner] ?? acct.owner}` };
    }
    return {
      ...base,
      status: "unresolved",
      multisig: null,
      note: ADDRESS_NOTES[a] ?? "Off-curve, not a recognised Squads v4 vault. Either a PDA of some program or an ML-DSA address.",
    };
  });

  let signers: Snapshot["recentSigners"] = [];
  try {
    signers = await recentSigners();
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
  }

  return {
    fetchedAt: Date.now(),
    slot,
    rpc: RPC_URL.replace(/(api[-_]?key=)[^&]+/i, "$1***").replace(/\/\/([^/]*)\/.+/, "//$1/…"),
    rows,
    recentSigners: signers,
    checklist: CHECKLIST,
    errors,
  };
}

// Dedupe concurrent requests and keep public RPC load bounded.
const SNAPSHOT_TTL = 15_000;
let current: { at: number; p: Promise<Snapshot> } | null = null;

export function getSnapshot(): Promise<Snapshot> {
  if (current && Date.now() - current.at < SNAPSHOT_TTL) return current.p;
  const p = buildSnapshot();
  current = { at: Date.now(), p };
  p.catch(() => {
    if (current?.p === p) current = null;
  });
  return p;
}
