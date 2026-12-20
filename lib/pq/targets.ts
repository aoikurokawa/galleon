import type { ChecklistItem } from "./types";

export const PROGRAMS = {
  steward: "Stewardf95sJbmtcZsyagb2dg4Mo8eVQho8gpECvLx8",
  validatorHistory: "HistoryJTGbKQD2mRgLZ3XhqHnN811Qpez8X9kCcGHoa",
} as const;

export const STEWARD_CONFIG = "jitoVjT9jRUyeXHzvCwzPgHj7yWNRhLcUoXtes4wtjv";
export const JITOSOL_STAKE_POOL = "Jito4APyf642JPZPx3hGc6WWJ8zPKtRbRs4P815Awbb";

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

/** Human notes shown next to specific addresses. */
export const ADDRESS_NOTES: Record<string, string> = {
  "5eosrve6LktMZgVNszYzebgmmC7BjLK8NoWyRQtcmGTF":
    "JitoSOL pool manager + manager fee wallet (~30k+ txs). Controller not auto-detected — add its Squads multisig to KNOWN_MULTISIGS in lib/pq/targets.ts.",
};

export const KNOWN_PROGRAM_NAMES: Record<string, string> = {
  [PROGRAMS.steward]: "Steward",
  [PROGRAMS.validatorHistory]: "Validator History",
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
export const CHECKLIST: ChecklistItem[] = [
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
