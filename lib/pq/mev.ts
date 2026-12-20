import { createHash } from "node:crypto";
import { getMultipleAccounts, getProgramAccounts } from "./rpc";
import { classifySlots, pda, readKey, recentSigners, upgradeAuthoritySlots, view, type Slot } from "./chain";
import { MEV_CHECKLIST, MEV_PROGRAMS } from "./targets";
import type { ChecklistItem } from "./types";
import type { SystemData } from "./types";

// Anchor accounts (8-byte sha256 discriminator). Offsets verified against live mainnet accounts.
// Tip/PF distribution Config: authority @ 8, expired_funds_account @ 40, num_epochs_valid u64 @ 72.
// MerkleRootUploadConfig:     override_authority @ 8, original_upload_authority @ 40.
// TipPayment Config:          tip_receiver @ 8, block_builder @ 40, block_builder_commission_pct u64 @ 72.
// Tip/PF DistributionAccount: validator_vote_account @ 8, merkle_root_upload_authority @ 40.

const anchorDisc = (name: string) => createHash("sha256").update(`account:${name}`).digest().subarray(0, 8);
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes: Uint8Array) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// Upload-authority census over every TDA is a large getProgramAccounts; refresh it slowly.
const CENSUS_TTL = 10 * 60_000;
const censusCache = new Map<string, { at: number; value: Map<string, number> }>();

async function uploadAuthorityCensus(program: string, account: string): Promise<Map<string, number>> {
  const hit = censusCache.get(program);
  if (hit && Date.now() - hit.at < CENSUS_TTL) return hit.value;
  const accts = await getProgramAccounts(
    program,
    [{ memcmp: { offset: 0, bytes: b58(anchorDisc(account)) } }],
    { offset: 40, length: 32 },
  );
  const counts = new Map<string, number>();
  for (const { account: a } of accts) {
    const k = readKey(a.data, 0);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  censusCache.set(program, { at: Date.now(), value: counts });
  return counts;
}

const TOP_UPLOADERS = 6;

function censusSlots(label: string, prog: string, counts: Map<string, number>): Slot[] {
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const shown = sorted.slice(0, TOP_UPLOADERS);
  const restCount = sorted.slice(TOP_UPLOADERS).reduce((n, [, c]) => n + c, 0);
  const g =
    `Uploader breakdown · merkle_root_upload_authority across ${total.toLocaleString("en-US")} ${label} accounts` +
    (sorted.length > shown.length
      ? ` (top ${shown.length} of ${sorted.length} keys; ${restCount.toLocaleString("en-US")} accounts not shown)`
      : "");
  return shown.map(([a, c]) => ({
    id: `census.${prog}.${a}`,
    group: g,
    label: `${((c / total) * 100).toFixed(1)}% · ${c.toLocaleString("en-US")} accts`,
    address: a,
    rotateWith: a === prog ? "—" : "validator re-inits next epoch's account / migrate_tda_merkle_root_upload_authority",
    description: "Can set the merkle root (who gets paid) on these validators' distribution accounts.",
  }));
}

const checklist = (...ids: string[]): ChecklistItem[] => MEV_CHECKLIST.filter((c) => ids.includes(c.id));

async function signersFor(program: string, errors: string[]) {
  try {
    return await recentSigners([program]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Tip Payment
// ---------------------------------------------------------------------------

export async function buildTipPayment(errors: string[]): Promise<SystemData> {
  const prog = MEV_PROGRAMS.tipPayment;
  const cfgAddr = await pda(prog, ["CONFIG_ACCOUNT"]);
  const [upgrade, [cfg]] = await Promise.all([
    upgradeAuthoritySlots(
      [{ id: "tipPayment", program: prog, label: "Tip Payment",
         description: "Can replace the program holding the 8 tip accounts every searcher pays into." }],
      errors,
    ),
    getMultipleAccounts([cfgAddr]),
  ]);

  const slots: Slot[] = [...upgrade];
  if (cfg) {
    const pct = Number(view(cfg.data).getBigUint64(72, true));
    const g = "Config (rotates every leader slot)";
    slots.push(
      { id: "tp.block_builder", group: g, label: "block_builder (current)",
        address: readKey(cfg.data, 40), rotateWith: "set per leader slot via change_block_builder",
        description: `Receives ${pct}% of tips as block-builder commission. Permissionless instruction — protected only by leader sequencing.` },
      { id: "tp.tip_receiver", group: g, label: "tip_receiver (current)",
        address: readKey(cfg.data, 8), rotateWith: "set per leader slot via change_tip_receiver",
        description: "Current leader's tip distribution account; changes every leader slot." },
    );
  } else errors.push("Tip Payment config not found");

  const rows = await classifySlots(slots, errors);
  return { rows, entities: [], recentSigners: await signersFor(prog, errors), checklist: checklist("leader-permissionless") };
}

// ---------------------------------------------------------------------------
// Tip Distribution / Priority Fee Distribution (same account layouts)
// ---------------------------------------------------------------------------

async function buildDistribution(
  errors: string[],
  opts: { prog: string; name: string; ix: string; account: string; upgradeDescription: string; checklist: string[] },
): Promise<SystemData> {
  const { prog, name, ix } = opts;
  const [cfgAddr, uploadAddr] = await Promise.all([pda(prog, ["CONFIG_ACCOUNT"]), pda(prog, ["ROOT_UPLOAD_CONFIG"])]);
  const [upgrade, [cfg, up], census] = await Promise.all([
    upgradeAuthoritySlots([{ id: ix, program: prog, label: name, description: opts.upgradeDescription }], errors),
    getMultipleAccounts([cfgAddr, uploadAddr]),
    uploadAuthorityCensus(prog, opts.account).catch((e) => {
      errors.push(`uploader census: ${(e as Error).message}`);
      return new Map<string, number>();
    }),
  ]);

  const slots: Slot[] = [...upgrade];
  if (cfg) {
    const epochs = Number(view(cfg.data).getBigUint64(72, true));
    const g = `Config · ${short(cfgAddr)}`;
    slots.push(
      { id: `${prog}.authority`, group: g, label: "authority", address: readKey(cfg.data, 8),
        rotateWith: `${ix}::update_config`,
        description: `Updates config (commission cap, expiry = ${epochs} epochs, expired-funds account) and the merkle-root upload config.` },
      { id: `${prog}.expired`, group: g, label: "expired_funds_account", address: readKey(cfg.data, 40),
        rotateWith: `${ix}::update_config`,
        description: "Receives unclaimed funds when distribution accounts expire. A wallet — Ed25519 here means expired rewards are stealable." },
    );
  } else errors.push(`${name} config not found`);
  if (up) {
    const g = `Merkle root upload config · ${short(uploadAddr)}`;
    slots.push(
      { id: `${prog}.override`, group: g, label: "override_authority", address: readKey(up.data, 8),
        rotateWith: `${ix}::update_merkle_root_upload_config (by config authority)`,
        description: "The uploader every migrated distribution account trusts. Expected: Tip Router config PDA." },
      { id: `${prog}.original`, group: g, label: "original_upload_authority", address: readKey(up.data, 40),
        rotateWith: `${ix}::update_merkle_root_upload_config (by config authority)`,
        description: "Legacy uploader; accounts still pointing at it can be migrated to the override authority." },
    );
  } else errors.push(`${name} merkle-root upload config not found`);
  if (census.size) slots.push(...censusSlots(name, prog, census));

  const rows = await classifySlots(slots, errors);
  return { rows, entities: [], recentSigners: await signersFor(prog, errors), checklist: checklist(...opts.checklist) };
}

export function buildTipDistribution(errors: string[]) {
  return buildDistribution(errors, {
    prog: MEV_PROGRAMS.tipDistribution,
    name: "Tip Distribution",
    ix: "tip_distribution",
    account: "TipDistributionAccount",
    upgradeDescription: "Can replace the program custodying MEV tips until stakers claim them.",
    checklist: ["legacy-uploader", "upload-config-authority"],
  });
}

export function buildPriorityFeeDistribution(errors: string[]) {
  return buildDistribution(errors, {
    prog: MEV_PROGRAMS.priorityFeeDistribution,
    name: "Priority Fee Distribution",
    ix: "priority_fee_distribution",
    account: "PriorityFeeDistributionAccount",
    upgradeDescription: "Can replace the program custodying shared priority fees until stakers claim them.",
    checklist: ["legacy-uploader", "upload-config-authority", "pf-cli-compute-budget"],
  });
}
