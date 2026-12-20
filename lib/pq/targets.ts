import type { ChecklistItem } from "./types";

export const PROGRAMS = {
  steward: "Stewardf95sJbmtcZsyagb2dg4Mo8eVQho8gpECvLx8",
  validatorHistory: "HistoryJTGbKQD2mRgLZ3XhqHnN811Qpez8X9kCcGHoa",
} as const;

export const STEWARD_CONFIG = "jitoVjT9jRUyeXHzvCwzPgHj7yWNRhLcUoXtes4wtjv";
export const JITOSOL_STAKE_POOL = "Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb";

export const RESTAKING_PROGRAMS = {
  restaking: "RestkWeAVL8fRGgzhfeoqFhsqKRchg6aa1XrcH96z4Q",
  vault: "Vau1t6sLNxnzB7ZDsef8TLbPLfyZMYXH8WTNqUdm9g8",
} as const;

export const INTERCEPTOR_PROGRAMS = {
  interceptor: "5TAiuAh3YGDbwjEruC1ZpXTJWdNDS7Ur7VeqNNiHMmGV",
  whitelist: "Wh1tea995dSzf9q4bmUCPM8s6URjT1HWMrp771bLW7G",
} as const;

export const TIP_ROUTER = {
  program: "RouterBmuRBkPUbgEDMtdvTZ75GBdSREZR5uGUxxxpb",
  ncn: "jtoF4epChkmd75V2kxXSmywatczAomDqKu6VfWUQocT",
} as const;

export const MEV_PROGRAMS = {
  tipPayment: "T1pyyaTNZsKv2WcRAB8oVnk93mLJw2XzjtVYqCsaHqt",
  tipDistribution: "4R3gSG8BpU4t19KYj8CfnbtRpnT8gtk4dvTHxVRwc2r7",
  priorityFeeDistribution: "Priority6weCZ5HwDn29NxLFpb7TDp2iLZ6XKc5e8d3",
} as const;

export const BAM_BOOST_PROGRAM = "BoostxbPp2ENYHGcTLYt1obpcY13HE4NojdqNWdzqSSb";

export const MINT_NAMES: Record<string, string> = {
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: "JitoSOL",
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: "JTO",
  So11111111111111111111111111111111111111112: "wSOL",
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: "mSOL",
  bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1: "bSOL",
  jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v: "JupSOL",
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm": "INF",
};

/** Optional display names for NCNs / operators / vaults, keyed by account address. */
export const ENTITY_NAMES: Record<string, string> = {
  jtoF4epChkmd75V2kxXSmywatczAomDqKu6VfWUQocT: "TipRouter NCN",
};

export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const SQUADS_V4 = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
export const SQUADS_V3 = "SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu";

/**
 * Squads v4 multisig accounts (not vaults) to check off-curve authorities against.
 * Auto-detection only scans an authority's recent txs; busy wallets (e.g. the JitoSOL
 * manager/fee wallet, which receives thousands of deposits) won't surface their
 * multisig that way. Add the multisig address here and vaults 0-15 are matched.
 */
export const KNOWN_MULTISIGS: string[] = [];

/** SPL Governance deployments whose native treasuries we try to resolve. */
export const GOVERNANCE_PROGRAMS = [
  "jtogvBNH3WBSWDYD5FJfQP2ZxNTuf82zL8GkEhPeaJx", // Jito DAO (SPL Governance 3.1.1)
  "GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw", // SPL Governance (Realms default)
];

/** Governance accounts checked directly (native treasury = PDA["native-treasury", governance]). */
export const KNOWN_GOVERNANCES: { program: string; governance: string }[] = [
  { program: "jtogvBNH3WBSWDYD5FJfQP2ZxNTuf82zL8GkEhPeaJx", governance: "8cEhMTswovtkzQKWZx7h66bL2ZKF8fBADyzfL6MPt4PK" },
];

/**
 * Keys known to be Jito-controlled (seen holding StakeNet / JitoSOL authorities).
 * Restaking entities administered by any of these are flagged "Jito" on the board.
 */
export const JITO_KEYS: string[] = [
  "8EP3VommYzMRSdnSn88GnQpxjRwxg6nroTeUNJoqu9b8", // StakeNet upgrade + steward admin (Squads 4-of-7)
  "BXKbPdBDeiakHdumRXdodLuuFFNFDfAhGUvpf1zQAGak", // steward blacklist (Squads 2-of-5)
  "5eosrve6LktMZgVNszYzebgmmC7BjLK8NoWyRQtcmGTF", // Jito DAO treasury: JitoSOL manager, restaking admin
  "CRnkKQTxctQ7LHVN3yssdgJyEksBJeBrDdwZAxBtsJoZ", // stakenet keeper / oracle
  "CMbz2w4PZTc93B3t7dJxhxaMZmiYqLh1QSWZejfSnGjS", // directed stake meta uploader
];

/** Human notes shown next to specific addresses. */
export const ADDRESS_NOTES: Record<string, string> = {
  "5eosrve6LktMZgVNszYzebgmmC7BjLK8NoWyRQtcmGTF":
    "Jito DAO native treasury. Also the JitoSOL pool manager + manager fee wallet.",
  "8F4jGUmxF36vQ6yabnsxX6AQVXdKBhs8kGSUuRKSg8Xt":
    "Tip Router config PDA (NCN jtoF…). Roots are written by consensus of operator voters — see the Tip Router tab.",
  "4R3gSG8BpU4t19KYj8CfnbtRpnT8gtk4dvTHxVRwc2r7":
    "This is the Tip Distribution program ID itself — validators set it as uploader by mistake. No usable signer, so these accounts can never get a root (tips expire to the DAO).",
  GZctHpWXmsZC1YHACTGGcHhYxjdRqQvTpYkb9LMvxDib:
    "Legacy Jito Labs merkle-root uploader (pre-Tip Router). Still the upload authority on TDAs that were never migrated.",
};

export const KNOWN_PROGRAM_NAMES: Record<string, string> = {
  [PROGRAMS.steward]: "Steward",
  [PROGRAMS.validatorHistory]: "Validator History",
  [RESTAKING_PROGRAMS.restaking]: "Jito Restaking",
  [RESTAKING_PROGRAMS.vault]: "Jito Vault",
  jtogvBNH3WBSWDYD5FJfQP2ZxNTuf82zL8GkEhPeaJx: "Jito DAO Governance",
  [SQUADS_V4]: "Squads v4",
  [SQUADS_V3]: "Squads v3",
  SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy: "SPL Stake Pool",
  "5TAiuAh3YGDbwjEruC1ZpXTJWdNDS7Ur7VeqNNiHMmGV": "Stake Deposit Interceptor",
  Wh1tea995dSzf9q4bmUCPM8s6URjT1HWMrp771bLW7G: "Jito Whitelist Management",
  RouterBmuRBkPUbgEDMtdvTZ75GBdSREZR5uGUxxxpb: "Tip Router",
  T1pyyaTNZsKv2WcRAB8oVnk93mLJw2XzjtVYqCsaHqt: "Tip Payment",
  BoostxbPp2ENYHGcTLYt1obpcY13HE4NojdqNWdzqSSb: "BAM Boost",
  "4R3gSG8BpU4t19KYj8CfnbtRpnT8gtk4dvTHxVRwc2r7": "Tip Distribution",
  Priority6weCZ5HwDn29NxLFpb7TDp2iLZ6XKc5e8d3: "Priority Fee Distribution",
  [SYSTEM_PROGRAM]: "System",
};

/**
 * Code-level work that rotating keys can't fix. Status is maintained by hand —
 * flip to "done" when the change ships.
 */
export const STAKENET_CHECKLIST: ChecklistItem[] = [
  {
    id: "gossip-ed25519",
    title: "copy_gossip_contact_info hard-requires the Ed25519 precompile",
    detail:
      "Verifies the validator-identity signature over gossip CRDS via ed25519_program with fixed 64-byte offsets. Breaks once identities/gossip move to ML-DSA. Needs scheme-agnostic verification (ML-DSA precompile or SBPF verify). Blocked on Agave gossip signing changes.",
    refs: [
      "programs/validator-history/src/instructions/copy_gossip_contact_info.rs:13-80",
      "keepers/stakenet-keeper/src/entries/gossip_entry.rs",
      "utils/validator-history-cli/src/commands/cranks/copy_gossip_contact_info.rs",
    ],
    status: "blocked",
  },
  {
    id: "txv2-priority-fees",
    title: "Move priority fees / CU limits to TxV2 header config",
    detail:
      "Keeper and CLIs use ComputeBudgetInstruction, which TxV2 ignores (cranks silently pay 0 priority fee).",
    refs: [
      "sdk/src/utils/transactions.rs",
      "utils/steward-cli/src/utils/transactions.rs",
      "keepers/stakenet-keeper/src/operations/cluster_history.rs",
    ],
    status: "todo",
  },
  {
    id: "txv2-size",
    title: "Verify crank batches fit 8,192 B with a single ML-DSA-44 signer",
    detail:
      "One ML-DSA-44 typed signature is 3,734 B. Heavy cranks (compute_score, rebalance with heap frame) must stay single-signer; two PQ signers alone are 7,468 B.",
    refs: ["keepers/stakenet-keeper", "sdk/src/utils/transactions.rs"],
    status: "todo",
  },
  {
    id: "ticket-authority",
    title: "Migration path for DirectedStakeTicket.ticket_update_authority",
    detail:
      "Per-staker authority owned by third parties. Needs an update-authority instruction (or documented close + recreate) so holders can move to ML-DSA themselves.",
    refs: ["programs/steward/src/state/directed_stake.rs:176"],
    status: "todo",
  },
];

export const RESTAKING_CHECKLIST: ChecklistItem[] = [
  {
    id: "cranker-1232",
    title: "Vault cranker splits transactions at a hardcoded 1,232 B",
    detail:
      "split_instructions_by_size(..., 1232) assumes the legacy packet cap. With a 3,734 B ML-DSA-44 fee-payer signature nothing fits under 1,232 B; make the limit version-aware (1,232 legacy/v0, 8,192 TxV2).",
    refs: ["crankers/src/vault_handler.rs:173", "crankers/src/vault_handler.rs:560"],
    status: "todo",
  },
  {
    id: "cranker-priority-fees",
    title: "Move cranker priority fees to TxV2 header config",
    detail: "Cranker sets ComputeBudgetInstruction::set_compute_unit_price, which TxV2 ignores.",
    refs: ["crankers/src/vault_handler.rs:129", "crankers/src/vault_handler.rs:188"],
    status: "todo",
  },
  {
    id: "third-party-admins",
    title: "Outreach: NCN / operator / vault admins are third-party keys",
    detail:
      "Each entity rotates its own roles (ncn_set_admin / ncn_set_secondary_admin, operator_set_admin / operator_set_secondary_admin, vault set_admin / set_secondary_admin). Jito can't migrate them — publish a guide and track the board below. Note: set_admin moves `admin` only; every secondary role must be rotated separately.",
    refs: ["restaking_program/src/*_set_*admin.rs", "vault_program/src/set_admin.rs", "vault_program/src/set_secondary_admin.rs"],
    status: "todo",
  },
  {
    id: "operator-voter",
    title: "Operator `voter` keys are hot keys that sign NCN votes",
    detail:
      "Voters sign every consensus round (e.g. TipRouter). They must move to ML-DSA and their vote txs must fit 8,192 B with one PQ signature. Any NCN program that verifies operator signatures off-chain with Ed25519 needs a scheme-agnostic path.",
    refs: ["restaking_core/src/operator.rs:42"],
    status: "todo",
  },
];

export const INTERCEPTOR_CHECKLIST: ChecklistItem[] = [
  {
    id: "ts-ata-offcurve",
    title: "depositStake.ts derives the receiver ATA without allowOwnerOffCurve",
    detail:
      "getAssociatedTokenAddressSync(poolMint, authorizedPubkey) throws TokenOwnerOffCurveError for ML-DSA-44 wallets (all off-curve) and for PDA / Squads owners today. Pass allowOwnerOffCurve = true.",
    refs: ["package/src/depositStake.ts:137"],
    status: "todo",
  },
  {
    id: "ts-ephemeral-base",
    title: "Every deposit carries a second signer (ephemeral `base` keypair)",
    detail:
      "DepositStake signs with Keypair.generate() as the DepositReceipt PDA seed. Fine as Ed25519 (65 B) next to one ML-DSA fee payer (≈3.9 KB total), but if wallets/SDKs force PQ for all signers the tx carries 2 × 3,734 B. Consider deriving the receipt from (owner, nonce) instead of a signer.",
    refs: ["package/src/depositStake.ts:130", "stake_deposit_interceptor/src/instruction.rs:119"],
    status: "todo",
  },
  {
    id: "authority-swaps-whitelist-program",
    title: "Gate authority can repoint jito_whitelist_management_program_id",
    detail:
      "UpdateStakePoolDepositStakeAuthority can swap the whitelist program, so the gate authority alone can define who is whitelisted. Treat it as at least as sensitive as the whitelist admins.",
    refs: ["stake_deposit_interceptor/src/processor.rs:245-249"],
    status: "todo",
  },
];

export const WHITELIST_CHECKLIST: ChecklistItem[] = [
  {
    id: "whitelist-1-of-n",
    title: "Whitelist admin set is 1-of-N",
    detail:
      "Any single admin can add a whitelisted signer, and whitelisted signers deposit / withdraw via the *_Whitelisted paths. Security = weakest admin key. Any admin can also remove every other admin (only self-removal is blocked), so one forged key can lock the rest out. Migrate every admin, or collapse to one PQ multisig / add a threshold.",
    refs: ["jito-whitelist-management/core/src/whitelist.rs:20-22"],
    status: "todo",
  },
  {
    id: "whitelist-hot-signers",
    title: "Whitelisted signers are hot keys that sign deposits / withdrawals",
    detail:
      "They must move to ML-DSA, and the whitelisted deposit/withdraw txs must fit 8,192 B with one PQ signature (3,734 B). Rotation is AddToWhitelist(new) then RemoveFromWhitelist(old) — no downtime needed.",
    refs: ["jito-whitelist-management/program/src/add_to_whitelist.rs", "stake_deposit_interceptor/src/processor.rs:593-660"],
    status: "todo",
  },
  {
    id: "whitelist-consumer-override",
    title: "Consumer gates can bypass the whitelist admins",
    detail:
      "Each interceptor gate stores jito_whitelist_management_program_id and its authority can repoint it. Migrating the admins alone is not enough — the gate authorities (Consumers group) must be PQ too.",
    refs: ["stake_deposit_interceptor/src/processor.rs:245-249"],
    status: "todo",
  },
];

export const TIP_ROUTER_CHECKLIST: ChecklistItem[] = [
  {
    id: "voter-hot-keys",
    title: "Operator voter keys decide every tip-distribution merkle root",
    detail:
      "cast_vote requires the operator's `voter` to sign; once a ballot reaches consensus, set_merkle_root is permissionless and writes the root into every validator's TipDistributionAccount. Forging ≥ 2/3 of stake-weighted voters redirects MEV rewards. Every voter must move to ML-DSA and the vote tx must fit 8,192 B with one PQ signature.",
    refs: ["program/src/cast_vote.rs:22-49", "program/src/set_merkle_root.rs"],
    status: "todo",
  },
  {
    id: "operator-cli-1232",
    title: "Operator CLI hardcodes the 1,232 B legacy packet cap",
    detail:
      "reclaim.rs MAX_TRANSACTION_SIZE = 1232 and the admin CLI batches by PACKET_DATA_SIZE. With one 3,734 B ML-DSA-44 signature nothing fits; make the limit version-aware (8,192 B for TxV2).",
    refs: ["tip-router-operator-cli/src/reclaim.rs:33", "cli/src/ported/transactions.rs:260"],
    status: "todo",
  },
  {
    id: "operator-cli-priority-fees",
    title: "Operator CLI sets priority fees via ComputeBudget instructions",
    detail: "TxV2 ignores ComputeBudget instructions — votes and claims would silently pay 0 priority fee. Move to TxV2 header config.",
    refs: ["tip-router-operator-cli/src/priority_fees.rs:11-13"],
    status: "todo",
  },
  {
    id: "tie-breaker",
    title: "Tie-breaker admin can pick the winning ballot when consensus stalls",
    detail:
      "admin_set_tie_breaker lets one key choose the merkle root after epochs_before_stall. It is a single point of control over rewards in the failure path — treat it like the voter set.",
    refs: ["program/src/admin_set_tie_breaker.rs"],
    status: "todo",
  },
  {
    id: "switchboard-weights",
    title: "Vote weights can come from Switchboard oracle feeds",
    detail:
      "switchboard_set_weight is permissionless but trusts Switchboard oracle signatures, which are classical. Weight manipulation shifts consensus power between vaults — track Switchboard's PQ plan, or fall back to admin_set_weight with a PQ weight_table_admin.",
    refs: ["program/src/switchboard_set_weight.rs", "program/src/admin_set_weight.rs"],
    status: "blocked",
  },
];

export const MEV_CHECKLIST: ChecklistItem[] = [
  {
    id: "leader-permissionless",
    title: "change_tip_receiver / change_block_builder are permissionless",
    detail:
      "Any signer can call them; safety comes from the leader sequencing them at the start of its block (Jito-Solana). Tips therefore inherit the security of validator identity keys and the block engine ↔ validator auth, all Ed25519 today. Track Agave/Jito-Solana identity + gossip migration.",
    refs: ["programs/tip-payment/src/lib.rs:169-230"],
    status: "blocked",
  },
  {
    id: "legacy-uploader",
    title: "Retire the legacy merkle-root uploader on unmigrated TDAs",
    detail:
      "TDAs whose upload authority is still the original Jito Labs key can have their root set by that single key. migrate_tda_merkle_root_upload_authority moves them to the Tip Router PDA; validators that chose their own uploader must rotate it themselves.",
    refs: ["programs/tip-distribution/src/lib.rs:325-345", "programs/priority-fee-distribution/src/lib.rs:318"],
    status: "todo",
  },
  {
    id: "upload-config-authority",
    title: "MerkleRootUploadConfig authority can redirect future roots",
    detail:
      "update_merkle_root_upload_config (signed by Config.authority) sets override_authority — the key every migrated TDA trusts. Tip Distribution's authority is the DAO; Priority Fee Distribution's is a multisig. Both must be PQ before the Tip Router voters matter.",
    refs: ["programs/tip-distribution/src/lib.rs:309", "programs/priority-fee-distribution/src/lib.rs:302"],
    status: "todo",
  },
  {
    id: "pf-cli-compute-budget",
    title: "Priority-fee-distribution CLI uses ComputeBudget instructions",
    detail: "TxV2 ignores ComputeBudget instructions; move CU limit / price to the TxV2 header config.",
    refs: ["priority-fee-distribution-cli/src/main.rs:447"],
    status: "todo",
  },
];

export const BAM_BOOST_CHECKLIST: ChecklistItem[] = [
  {
    id: "keeper-sets-roots",
    title: "Keeper alone publishes every BAM Boost merkle root",
    detail:
      "initialize_merkle_distributor is gated only by config.keeper and writes the root + max_total_claim, so the keeper decides who can claim each epoch's boost. It also runs deposit_sol and transfer_token. A single forged keeper key redirects rewards until admin rotates it.",
    refs: ["program/src/instructions/initialize_merkle_distributor.rs:125-150", "program/src/instructions/set_keeper.rs"],
    status: "todo",
  },
  {
    id: "admin-drains-fee-receiver",
    title: "Admin can move funds out of the fee receiver and edit distributors",
    detail:
      "transfer_sol (admin) moves SOL out of the fee_receiver PDA; update_merkle_distributor (admin) changes epochs on live distributors. Admin is the Squads multisig — its members must be PQ.",
    refs: ["program/src/instructions/transfer_sol.rs:35-49", "program/src/instructions/update_merkle_distributor.rs:43-69"],
    status: "todo",
  },
  {
    id: "keeper-compute-budget",
    title: "Keeper sets priority fees via ComputeBudget instructions",
    detail: "TxV2 ignores ComputeBudget instructions — keeper txs would silently pay 0 priority fee. Move to TxV2 header config.",
    refs: ["keeper/src/keeper.rs:76"],
    status: "todo",
  },
  {
    id: "claimants",
    title: "Claimants are validator-side Ed25519 wallets",
    detail:
      "claim requires the claimant to sign (address = to.owner). Unclaimed boosts are clawed back after the claim window, so a forged claimant key only steals that claimant's share — but every claimant needs an ML-DSA path (off-curve owners must be allowed for the receiving ATA).",
    refs: ["program/src/instructions/claim.rs:66-115"],
    status: "todo",
  },
];
