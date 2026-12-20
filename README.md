# StakeNet PQ Readiness Dashboard

Live mainnet view of every authority guarding StakeNet (Steward, Validator History) and the
JitoSOL stake pool, classified by post-quantum exposure.

```bash
pnpm install
SOLANA_RPC_URL=https://<private-rpc> pnpm dev   # defaults to api.mainnet-beta (rate-limited)
```

- `app/api/status/route.ts` – snapshot endpoint (server-side cache 15s, Squads resolution 10m, recent signers 2m)
- `app/page.tsx` – dashboard, polls every 30s
- `lib/pq/snapshot.ts` – on-chain decoding + classification
- `lib/pq/targets.ts` – addresses, `KNOWN_MULTISIGS`, `ADDRESS_NOTES`, code checklist (edit by hand)

Classification: on-curve → Ed25519 key exists. Off-curve → resolved as a Squads v4 vault
(members + config authority inspected; "exposed" if Ed25519 members ≥ threshold) or a program PDA.
