import { getMultipleAccounts, getProgramAccounts } from "./rpc";
import {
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
import { address, getAddressEncoder } from "@solana/kit";
import { ENTITY_NAMES, JITO_KEYS, RESTAKING_PROGRAMS, TIP_ROUTER, TIP_ROUTER_CHECKLIST } from "./targets";
import type { EntityRole, EntityRow, KeyStatus, SystemData } from "./types";

// Offsets verified against live mainnet accounts (jito_bytemuck, 8-byte discriminator prefix).

// Tip Router Config (970 B)
const CFG = { tieBreakerAdmin: 40, feeAdmin: 72, blockEngineFeeBps: 120, baseFeeWallets: 122, baseFeeGroups: 8 } as const;

// Restaking Ncn roles that matter to Tip Router
const NCN_ROLES: { role: string; offset: number; rotate: string; description: string }[] = [
  { role: "admin", offset: 40, rotate: "restaking::NcnSetAdmin",
    description: "Tip Router: admin_set_new_admin (rotates tie-breaker / fee admin) and admin_set_parameters. Restaking: owns the NCN." },
  { role: "operator_admin", offset: 72, rotate: "restaking::NcnSetSecondaryAdmin(OperatorAdmin)",
    description: "Warms up / cools down operators on the NCN — i.e. decides who gets a vote." },
  { role: "vault_admin", offset: 104, rotate: "restaking::NcnSetSecondaryAdmin(VaultAdmin)",
    description: "Adds / removes vaults whose stake backs the votes." },
  { role: "slasher_admin", offset: 136, rotate: "restaking::NcnSetSecondaryAdmin(SlasherAdmin)",
    description: "Registers slashers for NCN vaults." },
  { role: "delegate_admin", offset: 168, rotate: "restaking::NcnSetSecondaryAdmin(DelegateAdmin)",
    description: "Can delegate NCN-held token accounts." },
  { role: "metadata_admin", offset: 200, rotate: "restaking::NcnSetSecondaryAdmin(MetadataAdmin)",
    description: "NCN metadata." },
  { role: "weight_table_admin", offset: 232, rotate: "restaking::NcnSetSecondaryAdmin(WeightTableAdmin)",
    description: "Tip Router admin_set_weight: sets each supported token's vote weight, i.e. how much each vault's stake counts." },
  { role: "ncn_program_admin", offset: 264, rotate: "restaking::NcnSetSecondaryAdmin(NcnProgramAdmin)",
    description: "Tip Router admin_register_st_mint / admin_set_st_mint: which tokens count toward consensus." },
];

// Restaking NcnOperatorState (disc 4 → base58 "5"): ncn @ 8, operator @ 40.
// Restaking Operator: admin @ 40, voter @ 200, index @ 232.
const OP = { admin: 40, voter: 200, index: 232 } as const;

const RANK: Record<KeyStatus, number> = {
  ed25519: 0, "msig-exposed": 1, dao: 2, unresolved: 3, "msig-partial": 4, pda: 5, pq: 6, none: 7,
};

export async function buildTipRouter(errors: string[]): Promise<SystemData> {
  const configAddr = await pda(TIP_ROUTER.program, ["config", getAddressEncoder().encode(address(TIP_ROUTER.ncn))]);

  const [upgrade, [config, ncn], links] = await Promise.all([
    upgradeAuthoritySlots(
      [{ id: "tiprouter", program: TIP_ROUTER.program, label: "Tip Router",
         description: "Can replace the program that writes merkle roots into every validator's tip distribution account — i.e. redirect MEV rewards." }],
      errors,
    ),
    getMultipleAccounts([configAddr, TIP_ROUTER.ncn]),
    getProgramAccounts(RESTAKING_PROGRAMS.restaking, [
      { memcmp: { offset: 0, bytes: "5" } }, // base58 of 0x04 (NcnOperatorState)
      { memcmp: { offset: 8, bytes: TIP_ROUTER.ncn } },
    ]),
  ]);

  const slots: Slot[] = [...upgrade];

  if (ncn) {
    for (const r of NCN_ROLES)
      slots.push({ id: `ncn.${r.role}`, group: `TipRouter NCN (restaking) · ${TIP_ROUTER.ncn.slice(0, 4)}…`,
        label: r.role, address: readKey(ncn.data, r.offset), rotateWith: r.rotate, description: r.description });
  } else errors.push("TipRouter NCN account not found");

  if (config) {
    const d = config.data;
    const g = "Tip Router Config";
    slots.push(
      { id: "cfg.tie_breaker", group: g, label: "tie_breaker_admin", address: readKey(d, CFG.tieBreakerAdmin),
        rotateWith: "tip_router::AdminSetNewAdmin(TieBreakerAdmin) — signed by NCN admin",
        description: "After epochs_before_stall, alone picks the winning ballot (merkle root) for the epoch." },
      { id: "cfg.fee_admin", group: g, label: "fee_admin", address: readKey(d, CFG.feeAdmin),
        rotateWith: "tip_router::AdminSetNewAdmin(FeeAdmin) — signed by NCN admin",
        description: "Sets DAO / base / NCN fee splits and base fee wallets (admin_set_config_fees)." },
    );
    const wallets = Array.from({ length: CFG.baseFeeGroups }, (_, i) => readKey(d, CFG.baseFeeWallets + 32 * i));
    const byWallet = new Map<string, number[]>();
    wallets.forEach((w, i) => isSet(w) && byWallet.set(w, [...(byWallet.get(w) ?? []), i]));
    const beFee = view(d).getUint16(CFG.blockEngineFeeBps, true);
    for (const [w, groups] of byWallet)
      slots.push({ id: `cfg.base_fee_wallet.${w}`, group: g,
        label: `base_fee_wallet[${groups.length === CFG.baseFeeGroups ? "all" : groups.join(",")}]`, address: w,
        rotateWith: "tip_router::AdminSetConfigFees (fee_admin)",
        description: `Receives the base (DAO) cut of routed MEV rewards (block engine fee mirror: ${beFee / 100}%). A wallet — Ed25519 here means fees are stealable.` });
  } else errors.push(`Tip Router config ${configAddr.slice(0, 6)}… not found`);

  const rows = await classifySlots(slots, errors);

  // Operators connected to the NCN: their voters sign every consensus vote.
  const opAddrs = links.map((l) => readKey(l.account.data, 40));
  const ops = await getMultipleAccounts(opAddrs);
  const raw = opAddrs.flatMap((a, i) => {
    const o = ops[i];
    if (!o) return [];
    const idx = view(o.data).getBigUint64(OP.index, true);
    return [{ address: a, name: ENTITY_NAMES[a] ?? `Operator #${idx}`,
      roles: [
        { role: "voter", address: readKey(o.data, OP.voter) },
        { role: "admin", address: readKey(o.data, OP.admin) },
      ] }];
  });
  const info = await classifyKeys(raw.flatMap((e) => e.roles.map((r) => r.address)).filter(isSet), { scan: false, errors });
  const jitoKeys = new Set([...JITO_KEYS, ...rows.map((r) => r.address).filter(isSet)]);
  const entities: EntityRow[] = raw.map((e) => {
    const roles: EntityRole[] = e.roles.map((r) => {
      if (!isSet(r.address)) return { role: r.role, address: null, status: "none", multisig: null };
      const k = info.get(r.address)!;
      return { role: r.role, address: r.address, status: k.status, multisig: k.multisig, governance: k.governance, note: k.note };
    });
    const set = roles.filter((r) => r.address);
    return {
      id: `Operator:${e.address}`,
      kind: "Operator",
      address: e.address,
      name: e.name,
      roles,
      status: roles.reduce<KeyStatus>((w, r) => (RANK[r.status] < RANK[w] ? r.status : w), "none"),
      ed25519Keys: new Set(set.filter((r) => r.status === "ed25519").map((r) => r.address)).size,
      uniqueKeys: new Set(set.map((r) => r.address)).size,
      jito: set.some((r) => jitoKeys.has(r.address!)),
    };
  });

  let signers: SystemData["recentSigners"] = [];
  try {
    signers = await recentSigners([TIP_ROUTER.program]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
  }
  return { rows, entities, recentSigners: signers, checklist: TIP_ROUTER_CHECKLIST };
}
