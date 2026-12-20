import { createHash } from "node:crypto";
import { getMultipleAccounts, getProgramAccounts } from "./rpc";
import { classifySlots, pda, readKey, recentSigners, upgradeAuthoritySlots, view, type Slot } from "./chain";
import { BAM_BOOST_CHECKLIST, BAM_BOOST_PROGRAM } from "./targets";
import type { SystemData } from "./types";

// Anchor (borsh, unaligned). Offsets verified against live mainnet accounts.
// Config (96 B):           bump @ 8, admin @ 9, keeper @ 41, claim_duration_epochs u64 @ 73, clawback_delay_epochs u64 @ 81.
// MerkleDistributor:       bump 8, root 9..41, mint 41..73, 7×u64 73..129, clawback_receiver @ 129.
const CFG = { admin: 9, keeper: 41, claimEpochs: 73, clawbackEpochs: 81 } as const;
const DIST_CLAWBACK_RECEIVER = 129;

const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(bytes: Uint8Array) {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
const anchorDisc = (name: string) => b58(createHash("sha256").update(`account:${name}`).digest().subarray(0, 8));
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

// 200+ distributors; only the clawback receiver is needed, and it rarely changes.
const DIST_TTL = 10 * 60_000;
let distCache: { at: number; value: Map<string, number> } | null = null;

async function clawbackReceivers(): Promise<Map<string, number>> {
  if (distCache && Date.now() - distCache.at < DIST_TTL) return distCache.value;
  const accts = await getProgramAccounts(
    BAM_BOOST_PROGRAM,
    [{ memcmp: { offset: 0, bytes: anchorDisc("MerkleDistributor") } }],
    { offset: DIST_CLAWBACK_RECEIVER, length: 32 },
  );
  const counts = new Map<string, number>();
  for (const { account } of accts) {
    const k = readKey(account.data, 0);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  distCache = { at: Date.now(), value: counts };
  return counts;
}

export async function buildBamBoost(errors: string[]): Promise<SystemData> {
  const [cfgAddr, feeReceiverAddr] = await Promise.all([
    pda(BAM_BOOST_PROGRAM, ["config"]),
    pda(BAM_BOOST_PROGRAM, ["fee_receiver"]),
  ]);

  const [upgrade, [cfg, feeReceiver], receivers] = await Promise.all([
    upgradeAuthoritySlots(
      [{ id: "bamboost", program: BAM_BOOST_PROGRAM, label: "BAM Boost",
         description: "Can replace the program holding boost rewards and the fee receiver." }],
      errors,
    ),
    getMultipleAccounts([cfgAddr, feeReceiverAddr]),
    clawbackReceivers().catch((e) => {
      errors.push(`distributors: ${(e as Error).message}`);
      return new Map<string, number>();
    }),
  ]);

  const slots: Slot[] = [...upgrade];

  if (cfg) {
    const v = view(cfg.data);
    const claim = Number(v.getBigUint64(CFG.claimEpochs, true));
    const clawback = Number(v.getBigUint64(CFG.clawbackEpochs, true));
    const sol = feeReceiver ? (feeReceiver.lamports / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 }) : "?";
    const g = `Config · ${short(cfgAddr)}`;
    slots.push(
      { id: "bb.admin", group: g, label: "admin", address: readKey(cfg.data, CFG.admin),
        rotateWith: "bam_boost::set_admin",
        description: `Sets keeper and config, edits distributors, and moves SOL out of the fee receiver (${short(feeReceiverAddr)}, ${sol} SOL now).` },
      { id: "bb.keeper", group: g, label: "keeper", address: readKey(cfg.data, CFG.keeper),
        rotateWith: "bam_boost::set_keeper (by admin)",
        description: `Publishes each epoch's merkle root (who can claim; claims open ${claim} epochs, clawback after ${clawback}), deposits SOL to JitoSOL, transfers tokens. Hot key.` },
    );
  } else errors.push(`BAM Boost config ${short(cfgAddr)} not found`);

  // Clawback receivers are token accounts: what matters is who owns them.
  const recvAddrs = [...receivers.keys()];
  const recvAccts = await getMultipleAccounts(recvAddrs);
  const total = [...receivers.values()].reduce((a, b) => a + b, 0);
  recvAddrs.forEach((r, i) => {
    const a = recvAccts[i];
    const isToken = !!a && TOKEN_PROGRAMS.has(a.owner);
    const owner = isToken ? readKey(a!.data, 32) : r;
    slots.push({
      id: `bb.clawback.${r}`,
      group: `Clawback receivers · ${total.toLocaleString("en-US")} merkle distributors`,
      label: `${receivers.get(r)!.toLocaleString("en-US")} distributors → ${short(r)}${isToken ? " (owner)" : ""}`,
      address: owner,
      rotateWith: "set per distributor at initialize_merkle_distributor (keeper)",
      description: isToken
        ? `Owner of token account ${short(r)}, which receives unclaimed boost after the claim window.`
        : "Receives unclaimed boost after the claim window.",
    });
  });

  const rows = await classifySlots(slots, errors);
  let signers: SystemData["recentSigners"] = [];
  try {
    signers = await recentSigners([BAM_BOOST_PROGRAM]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
  }
  return { rows, entities: [], recentSigners: signers, checklist: BAM_BOOST_CHECKLIST };
}
