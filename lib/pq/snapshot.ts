import { RPC_URL, getSlot } from "./rpc";
import { buildBamBoost } from "./bamboost";
import { buildInterceptor } from "./interceptor";
import { buildPriorityFeeDistribution, buildTipDistribution, buildTipPayment } from "./mev";
import { buildRestaking, buildVault } from "./restaking";
import { buildSteward, buildValidatorHistory } from "./stakenet";
import { buildTipRouter } from "./tiprouter";
import { buildWhitelist } from "./whitelist";
import type { Snapshot, SystemData, SystemId } from "./types";

const BUILDERS: Record<SystemId, (errors: string[]) => Promise<SystemData>> = {
  steward: buildSteward,
  validatorhistory: buildValidatorHistory,
  restaking: buildRestaking,
  vault: buildVault,
  interceptor: buildInterceptor,
  whitelist: buildWhitelist,
  tiprouter: buildTipRouter,
  tippayment: buildTipPayment,
  tipdistribution: buildTipDistribution,
  pfdistribution: buildPriorityFeeDistribution,
  bamboost: buildBamBoost,
};

export const SYSTEMS = Object.keys(BUILDERS) as SystemId[];

async function build(system: SystemId): Promise<Snapshot> {
  const errors: string[] = [];
  const [slot, data] = await Promise.all([getSlot(), BUILDERS[system](errors)]);
  return {
    system,
    fetchedAt: Date.now(),
    slot,
    rpc: RPC_URL.replace(/(api[-_]?key=)[^&]+/i, "$1***").replace(/\/\/([^/]*)\/.+/, "//$1/…"),
    errors,
    ...data,
  };
}

// Dedupe concurrent requests and keep public RPC load bounded.
const SNAPSHOT_TTL = 15_000;
const current = new Map<SystemId, { at: number; p: Promise<Snapshot> }>();

export function getSnapshot(system: SystemId): Promise<Snapshot> {
  const hit = current.get(system);
  if (hit && Date.now() - hit.at < SNAPSHOT_TTL) return hit.p;
  const p = build(system);
  current.set(system, { at: Date.now(), p });
  p.catch(() => {
    if (current.get(system)?.p === p) current.delete(system);
  });
  return p;
}
