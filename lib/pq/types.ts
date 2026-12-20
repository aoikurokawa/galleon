/**
 * Shared between the API route and the client dashboard.
 *
 * Status semantics (mainnet today, before TxV2 / ML-DSA land):
 * - ed25519        on-curve key → a classical private key exists; quantum-forgeable. Must migrate.
 * - msig-exposed   multisig where #Ed25519 members >= threshold → a quantum attacker can reach quorum.
 * - dao          SPL Governance native treasury; proposals pass by token / council votes cast by Ed25519 keys.
 * - msig-partial   multisig with some Ed25519 members, but fewer than threshold.
 * - pq             multisig/address with no Ed25519 path left (all members off-curve).
 * - pda            program-owned PDA, no private key; inherits the security of its program.
 * - unresolved     off-curve but not a known PDA/multisig → could be ML-DSA or an unknown PDA. Review.
 * - none           authority is unset / immutable (e.g. upgrade authority = None). Nothing to steal.
 */
export type KeyStatus =
  | "ed25519"
  | "msig-exposed"
  | "dao"
  | "msig-partial"
  | "pq"
  | "pda"
  | "unresolved"
  | "none";

export type MultisigMember = {
  address: string;
  onCurve: boolean;
  lastActivity: number | null;
};

export type MultisigInfo = {
  kind: "squads-v4";
  multisig: string;
  vaultIndex: number;
  threshold: number;
  timeLock: number;
  configAuthority: string | null;
  configAuthorityOnCurve: boolean | null;
  members: MultisigMember[];
  ed25519Members: number;
};

export type GovernanceInfo = {
  kind: "spl-governance";
  program: string;
  governance: string;
  realm: string;
  realmName: string;
  communityMint: string;
  communityThreshold: string;
  councilMint: string | null;
  councilThreshold: string;
  councilSupply: number | null;
  councilVotesNeeded: number | null;
  councilMembers: { address: string; onCurve: boolean; weight: number }[];
  ed25519Council: number;
};

export type AuthorityRow = {
  id: string;
  group: string;
  label: string;
  description: string;
  rotateWith: string;
  address: string | null;
  status: KeyStatus;
  owner: string | null;
  lastActivity: number | null; // unix seconds
  multisig: MultisigInfo | null;
  governance?: GovernanceInfo | null;
  note?: string;
};

export type ChecklistItem = {
  id: string;
  title: string;
  detail: string;
  refs: string[];
  status: "blocked" | "todo" | "done";
};

export type SystemId = "steward" | "validatorhistory" | "restaking" | "vault" | "interceptor" | "whitelist" | "tiprouter" | "tippayment" | "tipdistribution" | "pfdistribution" | "bamboost";

export type EntityRole = {
  role: string;
  address: string | null;
  status: KeyStatus;
  multisig: MultisigInfo | null;
  governance?: GovernanceInfo | null;
  note?: string;
};

/** A third-party-owned account (NCN / Operator / Vault) with many admin roles. */
export type EntityRow = {
  id: string;
  kind: "NCN" | "Operator" | "Vault";
  address: string;
  name: string;
  roles: EntityRole[];
  status: KeyStatus; // worst role status
  ed25519Keys: number; // unique Ed25519 keys across roles
  uniqueKeys: number;
  jito: boolean; // controlled by a key that also controls Jito-owned authorities
};

export type SystemData = {
  rows: AuthorityRow[];
  entities: EntityRow[];
  recentSigners: { program: string; address: string; onCurve: boolean; txs: number }[];
  checklist: ChecklistItem[];
};

export type Snapshot = SystemData & {
  system: SystemId;
  fetchedAt: number; // ms
  slot: number;
  rpc: string;
  errors: string[];
};
