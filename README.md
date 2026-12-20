# Jito PQ Readiness Dashboard

Live mainnet view of every authority guarding StakeNet (Steward, Validator History, JitoSOL
stake pool), Jito Restaking (Restaking + Vault programs, configs, every NCN / operator / vault) and the
Stake Deposit Interceptor, Jito Whitelist Management, the Tip Router NCN and the
Tip Payment / Tip Distribution / Priority Fee Distribution programs,
classified by post-quantum exposure. Tabs: `/#tippayment`, `/#tipdistribution`, `/#pfdistribution`, `/#steward`, `/#validatorhistory`, `/#interceptor`, `/#whitelist`, `/#restaking`, `/#vault`, `/#tiprouter`, `/#bamboost`.

```bash
pnpm install
SOLANA_RPC_URL=https://<private-rpc> pnpm dev   # defaults to api.mainnet-beta (rate-limited)
```

- `app/api/status/route.ts` – snapshot endpoint (server-side cache 15s, Squads resolution 10m, recent signers 2m)
- `app/page.tsx` – dashboard, polls every 30s
- `lib/pq/snapshot.ts` – per-system snapshot + cache (`/api/status?system=tippayment|tipdistribution|pfdistribution|steward|validatorhistory|interceptor|whitelist|restaking|vault|tiprouter|bamboost`)
- `lib/pq/chain.ts` – shared classification: curve check, Squads v4 vaults, SPL Governance treasuries (council members)
- `lib/pq/stakenet.ts`, `lib/pq/restaking.ts`, `lib/pq/interceptor.ts`, `lib/pq/whitelist.ts`, `lib/pq/tiprouter.ts`, `lib/pq/mev.ts`, `lib/pq/bamboost.ts` – account layouts per system
- `lib/pq/targets.ts` – addresses, `KNOWN_MULTISIGS`, `KNOWN_GOVERNANCES`, `ENTITY_NAMES`, `JITO_KEYS`, checklists (edit by hand)

Classification: on-curve → Ed25519 key exists. Off-curve → resolved as an SPL Governance native
treasury ("DAO"; council members listed), a Squads v4 vault (members + config authority inspected;
"exposed" if Ed25519 members ≥ threshold), or a program PDA.
