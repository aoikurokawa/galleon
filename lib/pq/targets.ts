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
export const ENTITY_NAMES: Record<string, string> = {};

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
