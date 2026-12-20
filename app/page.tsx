"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { AuthorityRow, KeyStatus, Snapshot } from "@/lib/pq/types";

const POLL_MS = 30_000;

const STATUS: Record<KeyStatus, { label: string; tone: string; dot: string; rank: number; hint: string }> = {
  ed25519: { label: "Ed25519", tone: "text-red-700 bg-red-50 ring-red-200 dark:text-red-300 dark:bg-red-950/40 dark:ring-red-900", dot: "bg-red-500", rank: 0,
    hint: "Single classical key. Quantum-forgeable — migrate." },
  "msig-exposed": { label: "Multisig · exposed", tone: "text-red-700 bg-red-50 ring-red-200 dark:text-red-300 dark:bg-red-950/40 dark:ring-red-900", dot: "bg-red-500", rank: 1,
    hint: "Ed25519 members alone can reach threshold (or an Ed25519 config authority exists)." },
  unresolved: { label: "Review", tone: "text-amber-800 bg-amber-50 ring-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:ring-amber-900", dot: "bg-amber-500", rank: 2,
    hint: "Off-curve but not a recognised multisig/PDA account. Could be a PDA or an ML-DSA address." },
  "msig-partial": { label: "Multisig · partial", tone: "text-amber-800 bg-amber-50 ring-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:ring-amber-900", dot: "bg-amber-500", rank: 3,
    hint: "Some Ed25519 members remain, but fewer than threshold." },
  pda: { label: "PDA", tone: "text-sky-800 bg-sky-50 ring-sky-200 dark:text-sky-300 dark:bg-sky-950/40 dark:ring-sky-900", dot: "bg-sky-500", rank: 4,
    hint: "Program-derived, no private key. Inherits the program's (upgrade authority's) security." },
  pq: { label: "PQ ready", tone: "text-emerald-800 bg-emerald-50 ring-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:ring-emerald-900", dot: "bg-emerald-500", rank: 5,
    hint: "No Ed25519 path remains." },
  none: { label: "Unset", tone: "text-zinc-600 bg-zinc-100 ring-zinc-200 dark:text-zinc-400 dark:bg-zinc-900 dark:ring-zinc-800", dot: "bg-zinc-400", rank: 6,
    hint: "No authority (immutable / permissionless)." },
};

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const explorer = (a: string) => `https://solscan.io/account/${a}`;

function ago(unix: number | null, now: number) {
  if (!unix) return "—";
  const s = Math.max(0, Math.floor(now / 1000 - unix));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function Badge({ status }: { status: KeyStatus }) {
  const s = STATUS[status];
  return (
    <span title={s.hint} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${s.tone}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

function Addr({ a }: { a: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs">
      <a href={explorer(a)} target="_blank" rel="noreferrer" className="hover:underline" title={a}>
        {short(a)}
      </a>
      <button
        onClick={() => { navigator.clipboard.writeText(a); setCopied(true); setTimeout(() => setCopied(false), 1000); }}
        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
        aria-label="Copy address"
      >
        {copied ? "✓" : "⧉"}
      </button>
    </span>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone ?? ""}`}>{value}</div>
    </div>
  );
}

function Row({ r, now, shared }: { r: AuthorityRow; now: number; shared: number }) {
  const [open, setOpen] = useState(false);
  const expandable = !!r.multisig || !!r.note;
  return (
    <Fragment>
      <tr className="border-t border-zinc-100 align-top dark:border-zinc-900">
        <td className="py-2.5 pr-4">
          <div className="font-mono text-[13px]">{r.label}</div>
          <div className="mt-0.5 max-w-md text-xs text-zinc-500">{r.description}</div>
        </td>
        <td className="py-2.5 pr-4">
          {r.address ? <Addr a={r.address} /> : <span className="text-xs text-zinc-400">none</span>}
          {shared > 1 && <div className="mt-0.5 text-[11px] text-zinc-500">shared by {shared} roles</div>}
        </td>
        <td className="py-2.5 pr-4">
          <button disabled={!expandable} onClick={() => setOpen((o) => !o)} className="text-left disabled:cursor-default">
            <Badge status={r.status} />
            {r.multisig && (
              <div className="mt-1 text-[11px] text-zinc-500">
                {r.multisig.threshold}-of-{r.multisig.members.length} · {r.multisig.ed25519Members} Ed25519 {open ? "▴" : "▾"}
              </div>
            )}
            {!r.multisig && r.note && <div className="mt-1 text-[11px] text-zinc-500">details {open ? "▴" : "▾"}</div>}
          </button>
        </td>
        <td className="py-2.5 pr-4 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{ago(r.lastActivity, now)}</td>
        <td className="py-2.5 font-mono text-[11px] text-zinc-500">{r.rotateWith}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} className="pb-3">
            <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-900/60">
              {r.note && <div className="mb-2 text-zinc-600 dark:text-zinc-400">{r.note}</div>}
              {r.multisig && (
                <>
                  <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-zinc-600 dark:text-zinc-400">
                    <span>Squads v4 <Addr a={r.multisig.multisig} /></span>
                    <span>vault #{r.multisig.vaultIndex}</span>
                    <span>threshold {r.multisig.threshold}</span>
                    <span>time lock {r.multisig.timeLock}s</span>
                    <span>
                      config authority:{" "}
                      {r.multisig.configAuthority ? (
                        <>
                          <Addr a={r.multisig.configAuthority} />{" "}
                          {r.multisig.configAuthorityOnCurve && <span className="text-red-600">Ed25519 (can rewrite members)</span>}
                        </>
                      ) : (
                        "autonomous"
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                    {r.multisig.members.map((m) => (
                      <div key={m.address} className="flex items-center justify-between rounded border border-zinc-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
                        <Addr a={m.address} />
                        <Badge status={m.onCurve ? "ed25519" : "pq"} />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

export default function Dashboard() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<"all" | "action">("all");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setSnap(json);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(poll); clearInterval(tick); };
  }, [load]);

  const { groups, counts, uniqueKeys, sharedCount } = useMemo(() => {
    const rows = snap?.rows ?? [];
    const counts = Object.fromEntries(Object.keys(STATUS).map((k) => [k, 0])) as Record<KeyStatus, number>;
    rows.forEach((r) => counts[r.status]++);
    const sharedCount = new Map<string, number>();
    rows.forEach((r) => r.address && sharedCount.set(r.address, (sharedCount.get(r.address) ?? 0) + 1));
    const visible = filter === "all" ? rows : rows.filter((r) => STATUS[r.status].rank <= 3);
    const groups = new Map<string, AuthorityRow[]>();
    visible.forEach((r) => groups.set(r.group, [...(groups.get(r.group) ?? []), r]));
    const uniqueKeys = new Set(rows.filter((r) => r.status === "ed25519").map((r) => r.address)).size;
    return { groups, counts, uniqueKeys, sharedCount };
  }, [snap, filter]);

  const total = snap?.rows.length ?? 0;
  const ready = counts.pq + counts.pda + counts.none;
  const age = snap ? Math.floor((now - snap.fetchedAt) / 1000) : null;

  return (
    <main className="mx-auto max-w-7xl px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">StakeNet · Post-Quantum Readiness</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Live mainnet state of every authority guarding Steward, Validator History and the JitoSOL stake pool.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${err ? "bg-red-500" : loading ? "bg-amber-400 animate-pulse" : "bg-emerald-500"}`} />
            {snap ? <>slot <span className="font-mono tabular-nums">{snap.slot.toLocaleString()}</span> · updated {age}s ago</> : "loading…"}
          </span>
          <button onClick={load} disabled={loading} className="rounded-md border border-zinc-200 px-2.5 py-1 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
            Refresh
          </button>
        </div>
      </header>

      {err && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {err}
        </div>
      )}

      <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Authorities tracked" value={total} />
        <Stat label="Need migration (Ed25519)" value={counts.ed25519 + counts["msig-exposed"]} tone="text-red-600" />
        <Stat label="Unique Ed25519 keys" value={uniqueKeys} tone="text-red-600" />
        <Stat label="Review / partial" value={counts.unresolved + counts["msig-partial"]} tone="text-amber-600" />
        <Stat label="No Ed25519 path" value={`${ready} / ${total}`} tone="text-emerald-600" />
      </section>

      {total > 0 && (
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-900">
          {(Object.keys(STATUS) as KeyStatus[])
            .sort((a, b) => STATUS[a].rank - STATUS[b].rank)
            .map((k) => counts[k] > 0 && (
              <div key={k} title={`${STATUS[k].label}: ${counts[k]}`} className={STATUS[k].dot} style={{ width: `${(counts[k] / total) * 100}%` }} />
            ))}
        </div>
      )}

      <div className="mt-8 flex items-center gap-2 text-sm">
        {(["all", "action"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`rounded-md px-3 py-1 ${filter === f ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"}`}>
            {f === "all" ? "All authorities" : "Needs action"}
          </button>
        ))}
      </div>

      {[...groups.entries()].map(([group, rows]) => (
        <section key={group} className="mt-6">
          <h2 className="mb-2 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{group}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-zinc-500">
                  <th className="pb-2 pr-4 font-medium">Authority</th>
                  <th className="pb-2 pr-4 font-medium">Current key</th>
                  <th className="pb-2 pr-4 font-medium">Status</th>
                  <th className="pb-2 pr-4 font-medium">Last tx</th>
                  <th className="pb-2 font-medium">Rotate with</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .slice()
                  .sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank)
                  .map((r) => <Row key={r.id} r={r} now={now} shared={r.address ? sharedCount.get(r.address) ?? 1 : 0} />)}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {snap && snap.recentSigners.length > 0 && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Hot keys seen signing recently</h2>
          <p className="mb-2 text-xs text-zinc-500">
            Signers of the last few successful transactions to each program: keepers, crankers, oracles. These keys need ML-DSA too, and their transactions must fit 8,192 B with one PQ signature (3,734 B).
          </p>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {snap.recentSigners.map((s) => (
              <div key={s.program + s.address} className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
                <div>
                  <Addr a={s.address} />
                  <div className="text-[11px] text-zinc-500">{s.program} · {s.txs} recent tx</div>
                </div>
                <Badge status={s.onCurve ? "ed25519" : "unresolved"} />
              </div>
            ))}
          </div>
        </section>
      )}

      {snap && (
        <section className="mt-10">
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Code changes key rotation won&apos;t fix</h2>
          <p className="mb-2 text-xs text-zinc-500">Tracked by hand in <code className="font-mono">lib/pq/targets.ts</code>.</p>
          <div className="space-y-2">
            {snap.checklist.map((c) => (
              <div key={c.id} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="flex items-start justify-between gap-3">
                  <div className="text-sm font-medium">{c.title}</div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                    c.status === "done" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                    : c.status === "blocked" ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                    : "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"}`}>
                    {c.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{c.detail}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {c.refs.map((r) => <code key={r} className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">{r}</code>)}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {snap && snap.errors.length > 0 && (
        <details className="mt-8 text-xs text-amber-700 dark:text-amber-400">
          <summary className="cursor-pointer">{snap.errors.length} partial fetch warnings</summary>
          <ul className="mt-1 list-disc pl-5">{snap.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
        </details>
      )}

      <footer className="mt-10 border-t border-zinc-100 pt-4 text-xs text-zinc-500 dark:border-zinc-900">
        Polls every {POLL_MS / 1000}s (server caches 15s) · RPC {snap?.rpc ?? "…"} · Set <code className="font-mono">SOLANA_RPC_URL</code> for a private endpoint.
        On-curve = Ed25519 private key exists. Off-curve keys are resolved as Squads v4 vaults (members inspected) or program PDAs.
      </footer>
    </main>
  );
}
