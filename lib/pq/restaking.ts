import { getMultipleAccounts, getProgramAccountsByDiscriminator } from "./rpc";
import {
  type KeyInfo,
  classifyKeys,
  classifySlots,
  isSet,
  pda,
  readKey,
  recentSigners,
  upgradeAuthoritySlots,
  view,
  type Slot,
} from "./chain";
import { ENTITY_NAMES, JITO_KEYS, MINT_NAMES, RESTAKING_CHECKLIST, RESTAKING_PROGRAMS } from "./targets";
import type { EntityRole, EntityRow, KeyStatus, SystemData } from "./types";

// jito_bytemuck accounts: 8-byte discriminator prefix (byte 0 = discriminator), then repr(C) struct.
// Offsets verified against live mainnet accounts.
const DISC = { restakingConfig: 1, ncn: 2, operator: 3, vaultConfig: 1, vault: 2 } as const;

const NCN_ROLES: [string, number][] = [
  ["admin", 40], ["operator_admin", 72], ["vault_admin", 104], ["slasher_admin", 136],
  ["delegate_admin", 168], ["metadata_admin", 200], ["weight_table_admin", 232], ["ncn_program_admin", 264],
];
const NCN_INDEX = 296;

const OPERATOR_ROLES: [string, number][] = [
  ["admin", 40], ["ncn_admin", 72], ["vault_admin", 104], ["delegate_admin", 136],
  ["metadata_admin", 168], ["voter", 200],
];
const OPERATOR_INDEX = 232;

const VAULT_ROLES: [string, number][] = [
  ["admin", 440], ["delegation_admin", 472], ["operator_admin", 504], ["ncn_admin", 536],
  ["slasher_admin", 568], ["capacity_admin", 600], ["fee_admin", 632], ["delegate_asset_admin", 664],
  ["fee_wallet", 696], ["mint_burn_admin", 728], ["metadata_admin", 760],
];
const VAULT_SUPPORTED_MINT = 72;
const VAULT_INDEX = 792;

const RANK: Record<KeyStatus, number> = {
  ed25519: 0, "msig-exposed": 1, dao: 2, unresolved: 3, "msig-partial": 4, pda: 5, pq: 6, none: 7,
};

function parseRestakingConfig(d: Uint8Array): Slot[] {
  return [
    { id: "rcfg.admin", group: "Restaking Config", label: "admin", address: readKey(d, 8),
      rotateWith: "jito_restaking::SetConfigAdmin",
      description: "Global restaking config admin (epoch length, vault program pointer)." },
  ];
}

function parseVaultConfig(d: Uint8Array): Slot[] {
  const g = "Vault Config";
  return [
    { id: "vcfg.admin", group: g, label: "admin", address: readKey(d, 8), rotateWith: "jito_vault::SetConfigAdmin",
      description: "Global vault config admin. SetConfigAdmin also overwrites fee_admin." },
    { id: "vcfg.fee_admin", group: g, label: "fee_admin", address: readKey(d, 128), rotateWith: "jito_vault::SetConfigAdmin (moves with admin)",
      description: "Sets the protocol fee and program fee wallet." },
    { id: "vcfg.fee_wallet", group: g, label: "program_fee_wallet", address: readKey(d, 96), rotateWith: "jito_vault::SetProgramFeeWallet",
      description: "Receives protocol fees in VRT from every vault. A wallet, not an authority — but Ed25519 here means fees are stealable." },
  ];
}

type RawEntity = { kind: EntityRow["kind"]; address: string; name: string; roles: { role: string; address: string | null }[] };

function short(a: string) {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

function toEntities(raw: RawEntity[], info: Map<string, KeyInfo>, jitoKeys: Set<string>): EntityRow[] {
  return raw.map((e) => {
    const roles: EntityRole[] = e.roles.map((r) => {
      if (!isSet(r.address)) return { role: r.role, address: null, status: "none", multisig: null };
      const k = info.get(r.address)!;
      return { role: r.role, address: r.address, status: k.status, multisig: k.multisig, governance: k.governance, note: k.note };
    });
    const set = roles.filter((r) => r.address);
    return {
      id: `${e.kind}:${e.address}`,
      kind: e.kind,
      address: e.address,
      name: e.name,
      roles,
      status: roles.reduce<KeyStatus>((w, r) => (RANK[r.status] < RANK[w] ? r.status : w), "none"),
      ed25519Keys: new Set(set.filter((r) => r.status === "ed25519").map((r) => r.address)).size,
      uniqueKeys: new Set(set.map((r) => r.address)).size,
      jito: set.some((r) => jitoKeys.has(r.address!)),
    };
  });
}

async function finish(
  slots: Slot[],
  raw: RawEntity[],
  program: string,
  checklistIds: string[],
  errors: string[],
): Promise<SystemData> {
  const rows = await classifySlots(slots, errors);
  // One cheap pass over every third-party key (no per-key history scans).
  const info = await classifyKeys(raw.flatMap((e) => e.roles.map((r) => r.address).filter(isSet)), { scan: false, errors });
  const jitoKeys = new Set([...JITO_KEYS, ...rows.map((r) => r.address).filter(isSet)]);
  let signers: SystemData["recentSigners"] = [];
  try {
    signers = await recentSigners([program]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
  }
  return {
    rows,
    entities: toEntities(raw, info, jitoKeys),
    recentSigners: signers,
    checklist: RESTAKING_CHECKLIST.filter((c) => checklistIds.includes(c.id)),
  };
}

/** Jito Restaking program: config + every NCN and operator. */
export async function buildRestaking(errors: string[]): Promise<SystemData> {
  const prog = RESTAKING_PROGRAMS.restaking;
  const cfgAddr = await pda(prog, ["config"]);
  const [[cfg], upgrade, ncns, operators] = await Promise.all([
    getMultipleAccounts([cfgAddr]),
    upgradeAuthoritySlots(
      [{ id: "restaking", program: prog, label: "Jito Restaking",
         description: "Can replace the program holding every NCN / operator registration and their opt-in state." }],
      errors,
    ),
    getProgramAccountsByDiscriminator(prog, DISC.ncn),
    getProgramAccountsByDiscriminator(prog, DISC.operator),
  ]);

  const slots: Slot[] = [...upgrade];
  if (cfg) slots.push(...parseRestakingConfig(cfg.data));
  else errors.push("Restaking config not found");

  const raw: RawEntity[] = [];
  for (const { pubkey, account } of ncns) {
    const d = account.data;
    const idx = view(d).getBigUint64(NCN_INDEX, true);
    raw.push({ kind: "NCN", address: pubkey, name: ENTITY_NAMES[pubkey] ?? `NCN #${idx}`,
      roles: NCN_ROLES.map(([role, o]) => ({ role, address: readKey(d, o) })) });
  }
  for (const { pubkey, account } of operators) {
    const d = account.data;
    const idx = view(d).getBigUint64(OPERATOR_INDEX, true);
    raw.push({ kind: "Operator", address: pubkey, name: ENTITY_NAMES[pubkey] ?? `Operator #${idx}`,
      roles: OPERATOR_ROLES.map(([role, o]) => ({ role, address: readKey(d, o) })) });
  }
  return finish(slots, raw, prog, ["third-party-admins", "operator-voter"], errors);
}

/** Jito Vault program: config + every vault. */
export async function buildVault(errors: string[]): Promise<SystemData> {
  const prog = RESTAKING_PROGRAMS.vault;
  const cfgAddr = await pda(prog, ["config"]);
  const [[cfg], upgrade, vaults] = await Promise.all([
    getMultipleAccounts([cfgAddr]),
    upgradeAuthoritySlots(
      [{ id: "vault", program: prog, label: "Jito Vault",
         description: "Can replace the program custodying all restaked assets. Highest-value key in restaking." }],
      errors,
    ),
    getProgramAccountsByDiscriminator(prog, DISC.vault),
  ]);

  const slots: Slot[] = [...upgrade];
  if (cfg) slots.push(...parseVaultConfig(cfg.data));
  else errors.push("Vault config not found");

  const raw: RawEntity[] = vaults.map(({ pubkey, account }) => {
    const d = account.data;
    const idx = view(d).getBigUint64(VAULT_INDEX, true);
    const mint = readKey(d, VAULT_SUPPORTED_MINT);
    return { kind: "Vault" as const, address: pubkey,
      name: ENTITY_NAMES[pubkey] ?? `Vault #${idx} · ${MINT_NAMES[mint] ?? short(mint)}`,
      roles: VAULT_ROLES.map(([role, o]) => ({ role, address: readKey(d, o) })) };
  });
  return finish(slots, raw, prog, ["cranker-1232", "cranker-priority-fees", "third-party-admins"], errors);
}
