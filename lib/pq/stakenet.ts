import { getMultipleAccounts } from "./rpc";
import { classifySlots, pda, readKey, recentSigners, upgradeAuthoritySlots, type Slot } from "./chain";
import { JITOSOL_STAKE_POOL, PROGRAMS, STEWARD_CONFIG, STAKENET_CHECKLIST } from "./targets";
import type { SystemData } from "./types";

/** Steward Config (zero_copy). The last four authorities sit just before the trailing [u8; 888] padding. */
function parseStewardConfig(d: Uint8Array): Slot[] {
  const tail = d.length - 888 - 4 * 32;
  const g = "Steward Config";
  const rw = "steward::set_new_authority";
  return [
    { id: "steward.admin", group: g, label: "admin", address: readKey(d, 72), rotateWith: `${rw}(SetAdmin)`,
      description: "Rotates all other steward authorities, SPL passthrough, pause/reset state machine. Move LAST." },
    { id: "steward.parameters", group: g, label: "parameters_authority", address: readKey(d, 104), rotateWith: `${rw}(SetParametersAuthority)`,
      description: "Scoring / delegation parameters." },
    { id: "steward.blacklist", group: g, label: "blacklist_authority", address: readKey(d, 136), rotateWith: `${rw}(SetBlacklistAuthority)`,
      description: "Add / remove validators from the blacklist." },
    { id: "steward.pf_params", group: g, label: "priority_fee_parameters_authority", address: readKey(d, tail), rotateWith: `${rw}(SetPriorityFeeParameterAuthority)`,
      description: "Priority-fee configs." },
    { id: "steward.ds_meta", group: g, label: "directed_stake_meta_upload_authority", address: readKey(d, tail + 32), rotateWith: `${rw}(SetDirectedStakeMetaUploadAuthority)`,
      description: "Uploads DirectedStakeMeta each epoch (typically a hot key)." },
    { id: "steward.ds_whitelist", group: g, label: "directed_stake_whitelist_authority", address: readKey(d, tail + 64), rotateWith: `${rw}(SetDirectedStakeWhitelistAuthority)`,
      description: "Directed-stake whitelist." },
    { id: "steward.ds_override", group: g, label: "directed_stake_ticket_override_authority", address: readKey(d, tail + 96), rotateWith: `${rw}(SetDirectedStakeTicketOverrideAuthority)`,
      description: "Overrides directed-stake tickets." },
  ];
}

/** Validator History Config (borsh #[account]). */
function parseVhConfig(d: Uint8Array): Slot[] {
  const g = "Validator History Config";
  return [
    { id: "vh.admin", group: g, label: "admin", address: readKey(d, 40), rotateWith: "validator_history::set_new_admin",
      description: "Updates config fields and rotates oracle authorities. Move LAST." },
    { id: "vh.oracle", group: g, label: "oracle_authority", address: readKey(d, 72), rotateWith: "validator_history::set_new_oracle_authority",
      description: "Publishes stake-per-validator, validator age (hot key)." },
    { id: "vh.pf_oracle", group: g, label: "priority_fee_oracle_authority", address: readKey(d, 144), rotateWith: "validator_history::set_new_priority_fee_oracle_authority",
      description: "Publishes priority-fee history (hot key)." },
  ];
}

/** SPL stake pool: sequential borsh with variable-length Option / FutureEpoch fields. */
function parseStakePool(d: Uint8Array): Slot[] {
  let o = 1;
  const key = () => { const k = readKey(d, o); o += 32; return k; };
  const opt = () => { const tag = d[o++]; return tag ? key() : null; };
  const fee = () => { o += 16; };
  const futureFee = () => { const tag = d[o++]; if (tag) fee(); };

  const manager = key();
  const staker = key();
  const stakeDeposit = key();
  o += 1; // withdraw bump
  o += 32 * 5; // validator_list, reserve, pool_mint, manager_fee_account, token_program
  o += 8 * 3; // total_lamports, pool_token_supply, last_update_epoch
  o += 48; // lockup
  fee(); // epoch_fee
  futureFee(); // next_epoch_fee
  opt(); // preferred_deposit_validator
  opt(); // preferred_withdraw_validator
  fee(); // stake_deposit_fee
  fee(); // stake_withdrawal_fee
  futureFee(); // next_stake_withdrawal_fee
  o += 1; // stake_referral_fee
  const solDeposit = opt();

  const g = "JitoSOL Stake Pool";
  return [
    { id: "pool.manager", group: g, label: "manager", address: manager, rotateWith: "spl_stake_pool::SetManager",
      description: "Fees, funding authorities, manager fee account. Highest-value non-upgrade key on JitoSOL." },
    { id: "pool.staker", group: g, label: "staker", address: staker, rotateWith: "spl_stake_pool::SetStaker",
      description: "Delegation control. Expected: Steward state PDA." },
    { id: "pool.stake_deposit", group: g, label: "stake_deposit_authority", address: stakeDeposit, rotateWith: "spl_stake_pool::SetFundingAuthority(StakeDeposit)",
      description: "Gate on stake deposits (e.g. stake-deposit-interceptor)." },
    { id: "pool.sol_deposit", group: g, label: "sol_deposit_authority", address: solDeposit, rotateWith: "spl_stake_pool::SetFundingAuthority(SolDeposit)",
      description: "Gate on SOL deposits (unset = permissionless)." },
  ];
}

async function signersOf(program: string, errors: string[]): Promise<SystemData["recentSigners"]> {
  try {
    return await recentSigners([program]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
    return [];
  }
}

const checklistFor = (ids: string[]) => STAKENET_CHECKLIST.filter((c) => ids.includes(c.id));

/** Steward program + the JitoSOL stake pool it manages as staker. */
export async function buildSteward(errors: string[]): Promise<SystemData> {
  const [[stewardCfg, pool], upgrade] = await Promise.all([
    getMultipleAccounts([STEWARD_CONFIG, JITOSOL_STAKE_POOL]),
    upgradeAuthoritySlots(
      [{ id: "steward", program: PROGRAMS.steward, label: "Steward",
         description: "Can replace the program that routes JitoSOL stake. Most valuable key in StakeNet." }],
      errors,
    ),
  ]);

  const slots: Slot[] = [...upgrade];
  if (stewardCfg) slots.push(...parseStewardConfig(stewardCfg.data));
  else errors.push("Steward config not found");
  if (pool) slots.push(...parseStakePool(pool.data));
  else errors.push("JitoSOL stake pool not found");

  const [rows, signers] = await Promise.all([classifySlots(slots, errors), signersOf(PROGRAMS.steward, errors)]);
  return { rows, entities: [], recentSigners: signers,
    checklist: checklistFor(["txv2-priority-fees", "txv2-size", "ticket-authority"]) };
}

export async function buildValidatorHistory(errors: string[]): Promise<SystemData> {
  const vhConfig = await pda(PROGRAMS.validatorHistory, ["config"]);
  const [[vhCfg], upgrade] = await Promise.all([
    getMultipleAccounts([vhConfig]),
    upgradeAuthoritySlots(
      [{ id: "validatorHistory", program: PROGRAMS.validatorHistory, label: "Validator History",
         description: "Can replace the program that feeds validator scoring data." }],
      errors,
    ),
  ]);

  const slots: Slot[] = [...upgrade];
  if (vhCfg) slots.push(...parseVhConfig(vhCfg.data));
  else errors.push("Validator History config not found");

  const [rows, signers] = await Promise.all([classifySlots(slots, errors), signersOf(PROGRAMS.validatorHistory, errors)]);
  return { rows, entities: [], recentSigners: signers,
    checklist: checklistFor(["gossip-ed25519", "txv2-priority-fees", "txv2-size"]) };
}
