/**
 * Shared on-chain helpers: key decoding, curve checks, upgrade authorities,
 * Squads v4 resolution and authority classification.
 */
import { createHash } from "node:crypto";
import {
  address,
  getAddressDecoder,
  getAddressEncoder,
  getProgramDerivedAddress,
  isOffCurveAddress,
} from "@solana/kit";
import {
  getMultipleAccounts,
  getProgramAccounts,
  getSignaturesForAddress,
  getTransaction,
  mapLimit,
  type RawAccount,
} from "./rpc";
import {
  ADDRESS_NOTES,
  GOVERNANCE_PROGRAMS,
  KNOWN_GOVERNANCES,
  KNOWN_MULTISIGS,
  KNOWN_PROGRAM_NAMES,
  SQUADS_V3,
  SQUADS_V4,
  SYSTEM_PROGRAM,
} from "./targets";
import type { AuthorityRow, GovernanceInfo, KeyStatus, MultisigInfo, Snapshot } from "./types";

const addrDecoder = getAddressDecoder();
const addrEncoder = getAddressEncoder();
export const DEFAULT_PUBKEY = SYSTEM_PROGRAM; // all-zero bytes

export const readKey = (d: Uint8Array, o: number): string => addrDecoder.decode(d.subarray(o, o + 32));
export const isOnCurve = (a: string) => !isOffCurveAddress(address(a));
export const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export const isSet = (a: string | null): a is string => !!a && a !== DEFAULT_PUBKEY;

export type Slot = {
  id: string;
  group: string;
  label: string;
  description: string;
  rotateWith: string;
  address: string | null;
  /** Extra accounts whose tx history may reveal who controls `address` (e.g. ProgramData). */
  scanAlso?: string[];
};

export async function pda(program: string, seeds: Parameters<typeof getProgramDerivedAddress>[0]["seeds"]) {
  const [p] = await getProgramDerivedAddress({ programAddress: address(program), seeds });
  return p as string;
}

// ---------------------------------------------------------------------------
// Upgrade authorities
// ---------------------------------------------------------------------------

export async function upgradeAuthoritySlots(
  programs: { id: string; program: string; label: string; description: string }[],
  errors: string[],
): Promise<Slot[]> {
  const progs = await getMultipleAccounts(programs.map((p) => p.program));
  const pdAddrs = progs.map((p) => (p && p.data[0] === 2 ? readKey(p.data, 4) : null));
  const pds = await getMultipleAccounts(pdAddrs.filter((x): x is string => !!x));
  let j = 0;
  return programs.map((p, i) => {
    let auth: string | null = null;
    if (!pdAddrs[i]) errors.push(`${p.label}: not an upgradeable program`);
    else {
      const pd = pds[j++];
      if (pd && pd.data[12] === 1) auth = readKey(pd.data, 13);
    }
    return {
      id: `upgrade.${p.id}`,
      group: "Program Upgrade Authorities",
      label: p.label,
      address: auth,
      rotateWith: `solana program set-upgrade-authority ${p.program}`,
      description: p.description,
      // Upgrades are rare, so ProgramData history is short and shows the controller's executor tx.
      scanAlso: pdAddrs[i] ? [pdAddrs[i]!] : undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// Squads v4
// ---------------------------------------------------------------------------

const MULTISIG_DISC = createHash("sha256").update("account:Multisig").digest().subarray(0, 8);

type SquadsLink = { multisig: string; vaultIndex: number } | null;
const squadsCache = new Map<string, { at: number; link: SquadsLink }>();
const SQUADS_TTL = 10 * 60_000;
const VAULT_INDEXES = 16;

/** Multisigs seen by any system's scan; reused to resolve vaults elsewhere without RPC. */
const discovered = new Set<string>(KNOWN_MULTISIGS);
const vaultsOf = new Map<string, string[]>();

function isSquadsMultisig(a: RawAccount | null) {
  return !!a && a.owner === SQUADS_V4 && Buffer.from(a.data.subarray(0, 8)).equals(MULTISIG_DISC);
}

async function vaults(multisig: string) {
  let v = vaultsOf.get(multisig);
  if (!v) {
    const enc = addrEncoder.encode(address(multisig));
    v = await Promise.all(
      Array.from({ length: VAULT_INDEXES }, (_, i) => pda(SQUADS_V4, ["multisig", enc, "vault", new Uint8Array([i])])),
    );
    vaultsOf.set(multisig, v);
  }
  return v;
}

async function matchKnownVault(target: string): Promise<SquadsLink> {
  for (const ms of discovered) {
    const idx = (await vaults(ms)).indexOf(target);
    if (idx >= 0) return { multisig: ms, vaultIndex: idx };
  }
  return null;
}

async function txKeysFor(sigs: string[]): Promise<string[][]> {
  const out: string[][] = [];
  for (const sig of sigs) {
    const tx = await getTransaction(sig).catch(() => null);
    if (!tx) continue;
    out.push([
      ...tx.transaction.message.accountKeys,
      ...(tx.meta?.loadedAddresses?.writable ?? []),
      ...(tx.meta?.loadedAddresses?.readonly ?? []),
    ]);
  }
  return out;
}

async function scanForSquads(target: string, txKeys: string[][]): Promise<SquadsLink> {
  for (const keys of txKeys) {
    if (!keys.includes(SQUADS_V4)) continue;
    const accts = await getMultipleAccounts(keys);
    for (let i = 0; i < keys.length; i++) {
      if (!isSquadsMultisig(accts[i])) continue;
      const idx = (await vaults(keys[i])).indexOf(target);
      if (idx >= 0) return { multisig: keys[i], vaultIndex: idx };
    }
  }
  return null;
}

async function resolveSquads(target: string, txKeys: string[][] | null): Promise<SquadsLink> {
  const hit = squadsCache.get(target);
  if (hit && (hit.link || Date.now() - hit.at < SQUADS_TTL)) return hit.link;
  let link = await matchKnownVault(target);
  if (!link && txKeys) link = await scanForSquads(target, txKeys);
  if (link) discovered.add(link.multisig);
  // Only cache negatives from a real scan; cheap matches are re-tried as discovery grows.
  if (link || txKeys) squadsCache.set(target, { at: Date.now(), link });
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
// SPL Governance (DAO native treasuries)
// ---------------------------------------------------------------------------

type GovLink = { program: string; governance: string } | null;
const govCache = new Map<string, { at: number; link: GovLink }>();
const knownGovs = new Map<string, { program: string; governance: string }>(); // treasury → gov
const govDiscovered = new Set<string>();

async function registerGovernance(program: string, governance: string) {
  const key = `${program}:${governance}`;
  if (govDiscovered.has(key)) return;
  govDiscovered.add(key);
  const treasury = await pda(program, ["native-treasury", addrEncoder.encode(address(governance))]);
  knownGovs.set(treasury, { program, governance });
}
const govReady = Promise.all(KNOWN_GOVERNANCES.map((g) => registerGovernance(g.program, g.governance)));

function fmtThreshold(d: Uint8Array, o: number): [string, number] {
  const tag = d[o];
  if (tag === 0) return [`yes ≥ ${d[o + 1]}%`, o + 2];
  if (tag === 1) return [`quorum ${d[o + 1]}%`, o + 2];
  return ["disabled", o + 1];
}

async function loadGovernance(link: NonNullable<GovLink>): Promise<GovernanceInfo | null> {
  const [gov] = await getMultipleAccounts([link.governance]);
  if (!gov) return null;
  const g = gov.data;
  const realm = readKey(g, 1);
  // GovernanceConfig starts after account_type(1) realm(32) governed_account(32) reserved1(4).
  let o = 69;
  const [communityThreshold, o1] = fmtThreshold(g, o);
  o = o1 + 8 + 4 + 4 + 1; // min_community_weight, hold_up, voting_base_time, community_tipping
  const [councilThreshold] = fmtThreshold(g, o);

  const [realmAcct] = await getMultipleAccounts([realm]);
  if (!realmAcct) return null;
  const r = realmAcct.data;
  const communityMint = readKey(r, 1);
  // RealmConfig: legacy1, legacy2, reserved[6], min_weight u64, max_voter_weight_source(1+8), council_mint Option.
  const councilMint = r[58] ? readKey(r, 59) : null;
  const nameAt = councilMint ? 91 : 59;
  let realmName = "";
  // Skip `reserved` / legacy fields: find the borsh string (u32 len + utf8) by scanning forward.
  for (let i = nameAt; i + 4 < r.length; i++) {
    const len = view(r).getUint32(i, true);
    if (len > 0 && len < 64 && i + 4 + len <= r.length) {
      const txt = Buffer.from(r.subarray(i + 4, i + 4 + len)).toString("utf8");
      if (/^[\x20-\x7e]+$/.test(txt)) { realmName = txt; break; }
    }
  }

  let councilMembers: GovernanceInfo["councilMembers"] = [];
  let councilSupply: number | null = null;
  if (councilMint) {
    const [records, [mint]] = await Promise.all([
      getProgramAccounts(link.program, [
        { memcmp: { offset: 1, bytes: realm } },
        { memcmp: { offset: 33, bytes: councilMint } },
      ]),
      getMultipleAccounts([councilMint]),
    ]);
    councilMembers = records
      .map(({ account }) => {
        const owner = readKey(account.data, 65);
        return { address: owner, onCurve: isOnCurve(owner), weight: Number(view(account.data).getBigUint64(97, true)) };
      })
      .filter((m) => m.weight > 0);
    if (mint) councilSupply = Number(view(mint.data).getBigUint64(36, true));
  }
  const pct = /yes ≥ (\d+)%/.exec(councilThreshold);
  const councilVotesNeeded = pct && councilSupply != null ? Math.ceil((councilSupply * Number(pct[1])) / 100) : null;

  return {
    kind: "spl-governance",
    program: link.program,
    governance: link.governance,
    realm,
    realmName,
    communityMint,
    communityThreshold,
    councilMint,
    councilThreshold,
    councilSupply,
    councilVotesNeeded,
    councilMembers,
    ed25519Council: councilMembers.filter((m) => m.onCurve).reduce((n, m) => n + m.weight, 0),
  };
}

async function resolveGovernance(target: string, txKeys: string[][] | null): Promise<GovLink> {
  await govReady;
  const known = knownGovs.get(target);
  if (known) return known;
  const hit = govCache.get(target);
  if (hit && Date.now() - hit.at < SQUADS_TTL) return hit.link;
  if (!txKeys) return null;
  for (const keys of txKeys) {
    const prog = GOVERNANCE_PROGRAMS.find((g) => keys.includes(g));
    if (!prog) continue;
    const accts = await getMultipleAccounts(keys);
    for (let i = 0; i < keys.length; i++) {
      if (accts[i]?.owner !== prog) continue;
      const treasury = await pda(prog, ["native-treasury", addrEncoder.encode(address(keys[i]))]);
      if (treasury === target) {
        await registerGovernance(prog, keys[i]);
        const link = { program: prog, governance: keys[i] };
        govCache.set(target, { at: Date.now(), link });
        return link;
      }
    }
  }
  govCache.set(target, { at: Date.now(), link: null });
  return null;
}

const govInfoCache = new Map<string, { at: number; info: GovernanceInfo | null }>();
async function governanceInfo(link: NonNullable<GovLink>) {
  const hit = govInfoCache.get(link.governance);
  if (hit && Date.now() - hit.at < 60_000) return hit.info;
  const info = await loadGovernance(link);
  govInfoCache.set(link.governance, { at: Date.now(), info });
  return info;
}

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

export type KeyInfo = Pick<AuthorityRow, "status" | "owner" | "lastActivity" | "multisig" | "governance" | "note">;

/**
 * Classify a set of addresses.
 * - `scan: true`  → fetch last activity per key and scan recent txs to discover Squads multisigs.
 *                   Use for a handful of high-value keys.
 * - `scan: false` → one getMultipleAccounts + match against already-discovered multisig vaults.
 *                   Use for hundreds of third-party keys.
 */
export async function classifyKeys(
  addrs: string[],
  opts: { scan: boolean; errors: string[]; scanAlso?: Map<string, string[]> },
): Promise<Map<string, KeyInfo>> {
  const unique = [...new Set(addrs.filter(isSet))];
  const accounts = await getMultipleAccounts(unique);
  const acctOf = new Map(unique.map((a, i) => [a, accounts[i]]));

  const sigsOf = new Map<string, { sigs: string[]; last: number | null }>();
  if (opts.scan) {
    await mapLimit(unique, 4, async (a) => {
      try {
        const s = await getSignaturesForAddress(a, isOnCurve(a) ? 1 : 10);
        sigsOf.set(a, { sigs: s.filter((x) => !x.err).map((x) => x.signature), last: s[0]?.blockTime ?? null });
      } catch (e) {
        opts.errors.push(`signatures ${a.slice(0, 6)}…: ${(e as Error).message}`);
      }
    });
  }

  const links = new Map<string, SquadsLink>();
  const govLinks = new Map<string, NonNullable<GovLink>>();
  await mapLimit(unique.filter((a) => !isOnCurve(a)), 2, async (a) => {
    const acct = acctOf.get(a);
    if (acct && acct.owner !== SYSTEM_PROGRAM) return; // program-owned → PDA
    try {
      const gov = await resolveGovernance(a, null);
      if (gov) { govLinks.set(a, gov); return; }
      const cheap = await resolveSquads(a, null);
      if (cheap || !opts.scan) { links.set(a, cheap); return; }
      // Expensive path: pull recent txs of the key (and of any hinted accounts) once, reuse for both resolvers.
      const sigs = [...(sigsOf.get(a)?.sigs ?? []).slice(0, 4)];
      for (const extra of opts.scanAlso?.get(a) ?? []) {
        const s = await getSignaturesForAddress(extra, 4).catch(() => []);
        sigs.push(...s.filter((x) => !x.err).map((x) => x.signature));
      }
      const txKeys = await txKeysFor(sigs);
      const g = await resolveGovernance(a, txKeys);
      if (g) { govLinks.set(a, g); return; }
      links.set(a, await resolveSquads(a, txKeys));
    } catch (e) {
      opts.errors.push(`resolve ${a.slice(0, 6)}…: ${(e as Error).message}`);
    }
  });
  const govOf = new Map<string, GovernanceInfo>();
  for (const [a, l] of govLinks) {
    try {
      const info = await governanceInfo(l);
      if (info) govOf.set(a, info);
    } catch (e) {
      opts.errors.push(`governance ${l.governance.slice(0, 6)}…: ${(e as Error).message}`);
    }
  }
  // Late discoveries in this batch may resolve earlier misses.
  for (const [a, l] of links) if (!l) links.set(a, await matchKnownVault(a));

  const msigAddrs = [...new Set([...links.values()].filter((l): l is NonNullable<SquadsLink> => !!l).map((l) => l.multisig))];
  const msigAccts = await getMultipleAccounts(msigAddrs);
  const msigOf = new Map<string, MultisigInfo>();
  for (const [vault, link] of links) {
    if (!link) continue;
    const acct = msigAccts[msigAddrs.indexOf(link.multisig)];
    if (acct) msigOf.set(vault, parseSquadsMultisig(link.multisig, link.vaultIndex, acct.data));
  }

  const out = new Map<string, KeyInfo>();
  for (const a of unique) {
    const acct = acctOf.get(a) ?? null;
    const base = { owner: acct?.owner ?? null, lastActivity: sigsOf.get(a)?.last ?? null, note: ADDRESS_NOTES[a] };
    if (isOnCurve(a)) { out.set(a, { ...base, status: "ed25519", multisig: null }); continue; }
    const gov = govOf.get(a);
    if (gov) { out.set(a, { ...base, status: "dao", multisig: null, governance: gov }); continue; }
    const msig = msigOf.get(a);
    if (msig) { out.set(a, { ...base, status: multisigStatus(msig), multisig: msig }); continue; }
    if (acct && acct.owner !== SYSTEM_PROGRAM) {
      out.set(a, acct.owner === SQUADS_V3
        ? { ...base, status: "unresolved", multisig: null, note: "Squads v3 account — check members manually." }
        : { ...base, status: "pda", multisig: null, note: `PDA of ${KNOWN_PROGRAM_NAMES[acct.owner] ?? acct.owner}` });
      continue;
    }
    out.set(a, {
      ...base,
      status: "unresolved",
      multisig: null,
      note: base.note ?? "Off-curve, not a recognised Squads v4 vault. Either a PDA of some program or an ML-DSA address.",
    });
  }
  return out;
}

export async function classifySlots(slots: Slot[], errors: string[]): Promise<AuthorityRow[]> {
  const scanAlso = new Map<string, string[]>();
  for (const s of slots)
    if (isSet(s.address) && s.scanAlso) scanAlso.set(s.address, [...(scanAlso.get(s.address) ?? []), ...s.scanAlso]);
  const info = await classifyKeys(slots.map((s) => s.address).filter(isSet), { scan: true, errors, scanAlso });
  return slots.map(({ scanAlso: _, ...s }) => {
    void _;
    if (!isSet(s.address)) return { ...s, address: null, status: "none", owner: null, lastActivity: null, multisig: null };
    return { ...s, ...info.get(s.address)! };
  });
}

// ---------------------------------------------------------------------------
// Hot keys: signers of recent successful txs to the given programs
// ---------------------------------------------------------------------------

const signerCache = new Map<string, { at: number; value: Snapshot["recentSigners"] }>();
const SIGNER_TTL = 2 * 60_000;

export async function recentSigners(programs: string[]): Promise<Snapshot["recentSigners"]> {
  const key = programs.join(",");
  const hit = signerCache.get(key);
  if (hit && Date.now() - hit.at < SIGNER_TTL) return hit.value;
  const out: Snapshot["recentSigners"] = [];
  for (const prog of programs) {
    const sigs = (await getSignaturesForAddress(prog, 30)).filter((s) => !s.err).slice(0, 8);
    const counts = new Map<string, number>();
    const txs = await mapLimit(sigs, 3, (s) => getTransaction(s.signature).catch(() => null));
    for (const tx of txs) {
      if (!tx) continue;
      const n = tx.transaction.message.header.numRequiredSignatures;
      for (const k of tx.transaction.message.accountKeys.slice(0, n)) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    for (const [a, txsN] of counts)
      out.push({ program: KNOWN_PROGRAM_NAMES[prog] ?? prog, address: a, onCurve: isOnCurve(a), txs: txsN });
  }
  signerCache.set(key, { at: Date.now(), value: out });
  return out;
}
