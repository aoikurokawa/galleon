import { getMultipleAccounts, getProgramAccountsByDiscriminator } from "./rpc";
import { classifySlots, isSet, pda, readKey, recentSigners, upgradeAuthoritySlots, type Slot } from "./chain";
import { INTERCEPTOR_PROGRAMS, MINT_NAMES, WHITELIST_CHECKLIST } from "./targets";
import type { SystemData } from "./types";

// Whitelist (2,849 B, jito_bytemuck 8-byte disc): [Pubkey; 64] whitelist, [Pubkey; 8] admins, bump, padding.
const WL = { whitelist: 8, slots: 64, admins: 8 + 64 * 32, adminSlots: 8 } as const;

// Interceptor StakePoolDepositStakeAuthority fields needed to find consumers of this whitelist.
const DSA = { disc: 1, poolMint: 72, authority: 104, whitelistProgram: 245 } as const;

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export async function buildWhitelist(errors: string[]): Promise<SystemData> {
  const whitelistAddr = await pda(INTERCEPTOR_PROGRAMS.whitelist, ["whitelist"]);

  const [upgrade, [whitelist], gates] = await Promise.all([
    upgradeAuthoritySlots(
      [
        { id: "whitelist", program: INTERCEPTOR_PROGRAMS.whitelist, label: "Jito Whitelist Management",
          description: "Can replace the program that decides which signers skip the deposit fee — i.e. whitelist anyone." },
      ],
      errors,
    ),
    getMultipleAccounts([whitelistAddr]),
    getProgramAccountsByDiscriminator(INTERCEPTOR_PROGRAMS.interceptor, DSA.disc),
  ]);

  const slots: Slot[] = [...upgrade];

  if (whitelist) {
    const d = whitelist.data;
    const admins = Array.from({ length: WL.adminSlots }, (_, i) => readKey(d, WL.admins + 32 * i)).filter(isSet);
    const listed = Array.from({ length: WL.slots }, (_, i) => readKey(d, WL.whitelist + 32 * i)).filter(isSet);

    const ga = `Admins · any 1 of ${admins.length} can act alone (${admins.length} of ${WL.adminSlots} slots)`;
    admins.forEach((a, i) =>
      slots.push({ id: `wl.admin.${i}`, group: ga, label: `admins[${i}]`, address: a,
        rotateWith: "whitelist::AddAdmin (new) → RemoveAdmin (old, signed by another admin)",
        description: "Alone can add/remove whitelisted signers, add admins, and remove every other admin (only self-removal is blocked)." }),
    );

    const gw = `Whitelisted signers · ${listed.length} of ${WL.slots} slots`;
    listed.forEach((a, i) =>
      slots.push({ id: `wl.signer.${i}`, group: gw, label: `whitelist[${i}]`, address: a,
        rotateWith: "whitelist::AddToWhitelist (new) → RemoveFromWhitelist (old)",
        description: "Can call interceptor DepositStakeWhitelisted / WithdrawStakeWhitelisted, bypassing the deposit fee. Usually a hot key." }),
    );
  } else {
    errors.push(`Whitelist account ${short(whitelistAddr)} not found`);
  }

  // Consumers: interceptor gates that point at this program. Their authority can repoint the
  // whitelist program, so it effectively outranks the admins for that gate.
  const consumers = gates.filter((g) => readKey(g.account.data, DSA.whitelistProgram) === INTERCEPTOR_PROGRAMS.whitelist);
  for (const { pubkey, account } of consumers) {
    const mint = readKey(account.data, DSA.poolMint);
    slots.push({
      id: `consumer.${pubkey}`,
      group: "Consumers · interceptor gates reading this whitelist",
      label: `${MINT_NAMES[mint] ?? short(mint)} gate ${short(pubkey)}`,
      address: readKey(account.data, DSA.authority),
      rotateWith: "interceptor::UpdateStakePoolDepositStakeAuthority (new_authority)",
      description: "Gate authority. Can set jito_whitelist_management_program_id to any program, bypassing these admins entirely.",
    });
  }

  const rows = await classifySlots(slots, errors);
  let signers: SystemData["recentSigners"] = [];
  try {
    signers = await recentSigners([INTERCEPTOR_PROGRAMS.whitelist]);
  } catch (e) {
    errors.push(`recent signers: ${(e as Error).message}`);
  }
  return { rows, entities: [], recentSigners: signers, checklist: WHITELIST_CHECKLIST };
}
