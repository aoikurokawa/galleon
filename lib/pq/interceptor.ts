import { getMultipleAccounts, getProgramAccountsByDiscriminator } from "./rpc";
import { classifySlots, isSet, readKey, recentSigners, upgradeAuthoritySlots, view, type Slot } from "./chain";
import { INTERCEPTOR_CHECKLIST, INTERCEPTOR_PROGRAMS, MINT_NAMES } from "./targets";
import type { SystemData } from "./types";

// jito_bytemuck accounts: 8-byte discriminator prefix. Offsets verified against live mainnet accounts.

// StakePoolDepositStakeAuthority (501 B)
const DSA = {
  disc: 1,
  stakePool: 40,
  poolMint: 72,
  authority: 104,
  coolDown: 200,
  initialFeeBps: 208,
  feeWallet: 212,
  whitelistProgram: 245,
} as const;

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export async function buildInterceptor(errors: string[]): Promise<SystemData> {
  const [upgrade, gates] = await Promise.all([
    upgradeAuthoritySlots(
      [
        { id: "interceptor", program: INTERCEPTOR_PROGRAMS.interceptor, label: "Stake Deposit Interceptor",
          description: "Can replace the program that is the JitoSOL stake_deposit_authority — i.e. mint JitoSOL against any stake deposit." },
      ],
      errors,
    ),
    getProgramAccountsByDiscriminator(INTERCEPTOR_PROGRAMS.interceptor, DSA.disc),
  ]);

  // Which gate is actually wired into its stake pool? (stake_pool.stake_deposit_authority @ offset 65)
  const poolAddrs = [...new Set(gates.map((g) => readKey(g.account.data, DSA.stakePool)))];
  const pools = await getMultipleAccounts(poolAddrs);
  const poolDepositAuth = new Map(poolAddrs.map((p, i) => [p, pools[i] ? readKey(pools[i]!.data, 65) : null]));
  // stake_pool.total_lamports @ offset 258
  const poolSol = new Map(poolAddrs.map((p, i) => [p, pools[i] ? Number(view(pools[i]!.data).getBigUint64(258, true)) / 1e9 : null]));

  const slots: Slot[] = [...upgrade];

  const sorted = gates
    .map((g) => {
      const d = g.account.data;
      const pool = readKey(d, DSA.stakePool);
      return { ...g, d, pool, active: poolDepositAuth.get(pool) === g.pubkey };
    })
    .sort((a, b) => Number(b.active) - Number(a.active));

  for (const { pubkey, d, pool, active } of sorted) {
    const mint = readKey(d, DSA.poolMint);
    const v = view(d);
    const coolS = Number(v.getBigUint64(DSA.coolDown, true));
    const cool = coolS >= 3600 ? `${+(coolS / 3600).toFixed(1)}h` : coolS >= 60 ? `${+(coolS / 60).toFixed(1)}m` : `${coolS}s`;
    const feeBps = v.getUint32(DSA.initialFeeBps, true);
    const wlProg = readKey(d, DSA.whitelistProgram);
    const g = `Deposit gate · ${MINT_NAMES[mint] ?? short(mint)} · ${short(pubkey)}${active ? " (ACTIVE)" : " (not wired to pool)"}`;
    const sol = poolSol.get(pool);
    const tvl = active && sol != null ? `${Math.round(sol).toLocaleString("en-US")} SOL in pool` : "";
    const params = `${tvl ? `${tvl}; ` : ""}${feeBps / 100}% initial fee decaying over ${cool}${isSet(wlProg) ? `, whitelist via ${wlProg === INTERCEPTOR_PROGRAMS.whitelist ? "Jito Whitelist Management (see Whitelist tab)" : short(wlProg)}` : ", no whitelist"}`;
    slots.push(
      { id: `dsa.${pubkey}.authority`, group: g, label: "authority", address: readKey(d, DSA.authority),
        rotateWith: "interceptor::UpdateStakePoolDepositStakeAuthority (new_authority)",
        description: `${active ? `Gates every stake deposit into pool ${short(pool)}. ` : ""}Sets fee, cool-down, fee wallet, whitelist program; withdraws from the hopper. ${params}.` },
      { id: `dsa.${pubkey}.fee_wallet`, group: g, label: "fee_wallet", address: readKey(d, DSA.feeWallet),
        rotateWith: "interceptor::UpdateStakePoolDepositStakeAuthority (fee_wallet)",
        description: "Receives early-claim fees in LST. A wallet, not an authority — Ed25519 here means fees are stealable." },
    );
  }
  if (!gates.length) errors.push("No StakePoolDepositStakeAuthority accounts found");

  const rows = await classifySlots(slots, errors);
  let signers: SystemData["recentSigners"] = [];
  try {
    signers = await recentSigners([INTERCEPTOR_PROGRAMS.interceptor]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
  }
  return { rows, entities: [], recentSigners: signers, checklist: INTERCEPTOR_CHECKLIST };
}
