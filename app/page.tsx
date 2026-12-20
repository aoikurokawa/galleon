"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type {
  AuthorityRow,
  EntityRow,
  GovernanceInfo,
  KeyStatus,
  MultisigInfo,
  Snapshot,
  SystemId,
} from "@/lib/pq/types";

const POLL_MS = 30_000;

const RED = "text-red-700 bg-red-50 ring-red-200 dark:text-red-300 dark:bg-red-950/40 dark:ring-red-900";
const AMBER = "text-amber-800 bg-amber-50 ring-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:ring-amber-900";

const STATUS: Record<KeyStatus, { label: string; tone: string; dot: string; rank: number; hint: string }> = {
  ed25519: { label: "Ed25519", tone: RED, dot: "bg-red-500", rank: 0,
    hint: "Single classical key. Quantum-forgeable — migrate." },
  "msig-exposed": { label: "Multisig · exposed", tone: RED, dot: "bg-red-500", rank: 1,
    hint: "Ed25519 members alone can reach threshold (or an Ed25519 config authority exists)." },
  dao: { label: "DAO", tone: RED, dot: "bg-rose-400", rank: 2,
    hint: "SPL Governance treasury. Proposals pass on votes cast by Ed25519 keys (token holders and/or council)." },
  unresolved: { label: "Review", tone: AMBER, dot: "bg-amber-500", rank: 3,
    hint: "Off-curve but not a recognised multisig/DAO/PDA. Could be a PDA or an ML-DSA address." },
  "msig-partial": { label: "Multisig · partial", tone: AMBER, dot: "bg-amber-500", rank: 4,
    hint: "Some Ed25519 members remain, but fewer than threshold." },
  pda: { label: "PDA", tone: "text-sky-800 bg-sky-50 ring-sky-200 dark:text-sky-300 dark:bg-sky-950/40 dark:ring-sky-900", dot: "bg-sky-500", rank: 5,
    hint: "Program-derived, no private key. Inherits the program's (upgrade authority's) security." },
  pq: { label: "PQ ready", tone: "text-emerald-800 bg-emerald-50 ring-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:ring-emerald-900", dot: "bg-emerald-500", rank: 6,
    hint: "No Ed25519 path remains." },
  none: { label: "Unset", tone: "text-zinc-600 bg-zinc-100 ring-zinc-200 dark:text-zinc-400 dark:bg-zinc-900 dark:ring-zinc-800", dot: "bg-zinc-400", rank: 7,
    hint: "No authority (immutable / permissionless)." },
};
const ORDER = (Object.keys(STATUS) as KeyStatus[]).sort((a, b) => STATUS[a].rank - STATUS[b].rank);
const NEEDS_ACTION = (s: KeyStatus) => STATUS[s].rank <= 4;
const EXPOSED = (s: KeyStatus) => STATUS[s].rank <= 2;

const SYSTEMS: { id: SystemId; label: string; blurb: string }[] = [
  { id: "tippayment", label: "Tip Payment", blurb: "Tip Payment: the 8 tip accounts searchers pay into, and the per-slot tip receiver / block builder." },
  { id: "tipdistribution", label: "Tip Distribution", blurb: "Tip Distribution: config, merkle-root upload config, and the uploader on every validator's tip distribution account." },
  { id: "pfdistribution", label: "Priority Fee Distribution", blurb: "Priority Fee Distribution: config, merkle-root upload config, and the uploader on every validator's priority fee distribution account." },
  { id: "steward", label: "Steward", blurb: "StakeNet Steward: program, steward config authorities, and the JitoSOL stake pool it manages." },
  { id: "validatorhistory", label: "Validator History", blurb: "StakeNet Validator History: program, config admin, and the oracle keys that publish validator data." },
  { id: "interceptor", label: "Interceptor", blurb: "Stake Deposit Interceptor: the JitoSOL stake_deposit_authority and its deposit gates." },
  { id: "whitelist", label: "Whitelist", blurb: "Jito Whitelist Management: admins, whitelisted signers, and the interceptor gates that consume it." },
  { id: "restaking", label: "Restaking", blurb: "Jito Restaking program: config, and every NCN and operator with their admin roles." },
  { id: "vault", label: "Vault", blurb: "Jito Vault program: config, protocol fee wallet, and every vault with its admin roles." },
  { id: "tiprouter", label: "Tip Router", blurb: "Tip Router NCN: program, NCN admins, config admins, fee wallets, and every operator voter that decides MEV merkle roots." },
  { id: "bamboost", label: "BAM Boost", blurb: "BAM Boost: admin, keeper that publishes boost merkle roots, fee receiver, and clawback receivers." },
];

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

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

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
        onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(a); setCopied(true); setTimeout(() => setCopied(false), 1000); }}
        className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
        aria-label="Copy address"
      >
        {copied ? "✓" : "⧉"}
      </button>
    </span>
  );
}

function Stat({ label, value, tone, sub }: { label: string; value: number | string; tone?: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone ?? ""}`}>{value}</div>
      {sub && <div className="mt-0.5 text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

function StatusBar({ counts, total }: { counts: Record<KeyStatus, number>; total: number }) {
  if (!total) return null;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-900">
      {ORDER.map((k) => counts[k] > 0 && (
        <div key={k} title={`${STATUS[k].label}: ${counts[k]}`} className={STATUS[k].dot} style={{ width: `${(counts[k] / total) * 100}%` }} />
      ))}
    </div>
  );
}

function MemberGrid({ members }: { members: { address: string; onCurve: boolean; extra?: string }[] }) {
  return (
    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
      {members.map((m) => (
        <div key={m.address} className="flex items-center justify-between rounded border border-zinc-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
          <span className="flex items-center gap-2"><Addr a={m.address} />{m.extra && <span className="text-[11px] text-zinc-500">{m.extra}</span>}</span>
          <Badge status={m.onCurve ? "ed25519" : "pq"} />
        </div>
      ))}
    </div>
  );
}

function MultisigDetail({ m }: { m: MultisigInfo }) {
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-zinc-600 dark:text-zinc-400">
        <span>Squads v4 <Addr a={m.multisig} /></span>
        <span>vault #{m.vaultIndex}</span>
        <span>threshold {m.threshold}-of-{m.members.length}</span>
        <span>time lock {m.timeLock}s</span>
        <span>
          config authority:{" "}
          {m.configAuthority ? (
            <><Addr a={m.configAuthority} /> {m.configAuthorityOnCurve && <span className="text-red-600">Ed25519 (can rewrite members)</span>}</>
          ) : "autonomous"}
        </span>
      </div>
      <MemberGrid members={m.members} />
    </>
  );
}

function GovernanceDetail({ g }: { g: GovernanceInfo }) {
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-zinc-600 dark:text-zinc-400">
        <span>Realm <b>{g.realmName || "?"}</b> <Addr a={g.realm} /></span>
        <span>governance <Addr a={g.governance} /></span>
        <span>community <Addr a={g.communityMint} /> ({g.communityThreshold})</span>
        {g.councilMint && <span>council <Addr a={g.councilMint} /> ({g.councilThreshold})</span>}
      </div>
      <p className="mb-2 text-zinc-600 dark:text-zinc-400">
        Community voters are token holders with Ed25519 wallets — forging enough voting weight passes a proposal.
        {g.councilMint && g.councilThreshold !== "disabled" && (
          <> The council can also pass proposals on its own
            {g.councilVotesNeeded != null && <> with <b>{g.councilVotesNeeded}</b> of {g.councilSupply} council votes</>}
            {" "}— <b className={g.councilVotesNeeded != null && g.ed25519Council >= g.councilVotesNeeded ? "text-red-600" : ""}>
              {g.ed25519Council}
            </b> deposited council votes sit on Ed25519 keys.
          </>
        )}
      </p>
      {g.councilMembers.length > 0 && (
        <MemberGrid members={g.councilMembers.map((m) => ({ address: m.address, onCurve: m.onCurve, extra: `${m.weight} vote${m.weight === 1 ? "" : "s"}` }))} />
      )}
    </>
  );
}

function Detail({ note, multisig, governance }: { note?: string; multisig: MultisigInfo | null; governance?: GovernanceInfo | null }) {
  return (
    <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-900/60">
      {note && <div className="mb-2 text-zinc-600 dark:text-zinc-400">{note}</div>}
      {multisig && <MultisigDetail m={multisig} />}
      {governance && <GovernanceDetail g={governance} />}
    </div>
  );
}

function detailSummary(r: { multisig: MultisigInfo | null; governance?: GovernanceInfo | null }) {
  if (r.multisig) return `${r.multisig.threshold}-of-${r.multisig.members.length} · ${r.multisig.ed25519Members} Ed25519`;
  if (r.governance) {
    const g = r.governance;
    return `${g.realmName || "DAO"} · ${g.ed25519Council} Ed25519 council votes${g.councilVotesNeeded != null ? ` (${g.councilVotesNeeded} pass)` : ""}`;
  }
  return "details";
}

// ---------------------------------------------------------------------------
// Authority table (Jito-owned)
// ---------------------------------------------------------------------------

function AuthorityTableRow({ r, now, shared }: { r: AuthorityRow; now: number; shared: number }) {
  const [open, setOpen] = useState(false);
  const expandable = !!r.multisig || !!r.governance || !!r.note;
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
            {expandable && <div className="mt-1 text-[11px] text-zinc-500">{detailSummary(r)} {open ? "▴" : "▾"}</div>}
          </button>
        </td>
        <td className="py-2.5 pr-4 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">{ago(r.lastActivity, now)}</td>
        <td className="py-2.5 font-mono text-[11px] text-zinc-500">{r.rotateWith}</td>
      </tr>
      {open && (
        <tr><td colSpan={5} className="pb-3"><Detail note={r.note} multisig={r.multisig} governance={r.governance} /></td></tr>
      )}
    </Fragment>
  );
}

function AuthorityTables({ rows, now, filter }: { rows: AuthorityRow[]; now: number; filter: "all" | "action" }) {
  const shared = new Map<string, number>();
  rows.forEach((r) => r.address && shared.set(r.address, (shared.get(r.address) ?? 0) + 1));
  const groups = new Map<string, AuthorityRow[]>();
  rows.filter((r) => filter === "all" || NEEDS_ACTION(r.status)).forEach((r) => groups.set(r.group, [...(groups.get(r.group) ?? []), r]));
  return (
    <>
      {[...groups.entries()].map(([group, rs]) => (
        <section key={group} className="mt-6">
          <h3 className="mb-2 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{group}</h3>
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
                {rs.slice().sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank).map((r) => (
                  <AuthorityTableRow key={r.id} r={r} now={now} shared={r.address ? shared.get(r.address) ?? 1 : 0} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Entity board (third-party NCNs / operators / vaults)
// ---------------------------------------------------------------------------

function EntityRowView({ e }: { e: EntityRow }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const counts = ORDER.map((k) => [k, e.roles.filter((r) => r.status === k).length] as const).filter(([, n]) => n > 0);
  return (
    <Fragment>
      <tr onClick={() => setOpen((o) => !o)} className="cursor-pointer border-t border-zinc-100 align-top hover:bg-zinc-50 dark:border-zinc-900 dark:hover:bg-zinc-900/40">
        <td className="py-2 pr-4">
          <div className="flex items-center gap-2 text-[13px] font-medium">
            {e.name}
            {e.jito && <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">JITO</span>}
          </div>
          <Addr a={e.address} />
        </td>
        <td className="py-2 pr-4"><Badge status={e.status} /></td>
        <td className="py-2 pr-4">
          <div className="flex flex-wrap gap-1">
            {counts.map(([k, n]) => (
              <span key={k} className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-400" title={STATUS[k].label}>
                <span className={`h-1.5 w-1.5 rounded-full ${STATUS[k].dot}`} />{n}
              </span>
            ))}
          </div>
        </td>
        <td className="py-2 pr-4 text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
          {e.ed25519Keys} / {e.uniqueKeys}
        </td>
        <td className="py-2 text-right text-xs text-zinc-400">{open ? "▴" : "▾"}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} className="pb-3">
            <div className="rounded-lg bg-zinc-50 p-3 text-xs dark:bg-zinc-900/60">
              <div className="grid grid-cols-1 gap-1 md:grid-cols-2">
                {e.roles.map((r) => (
                  <div key={r.role} className="flex items-center justify-between gap-2 rounded border border-zinc-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-950">
                    <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">{r.role}</span>
                    <span className="flex items-center gap-2">
                      {r.address ? <Addr a={r.address} /> : <span className="text-zinc-400">none</span>}
                      <button
                        disabled={!r.multisig && !r.governance && !r.note}
                        onClick={(ev) => { ev.stopPropagation(); setDetail((d) => (d === r.role ? null : r.role)); }}
                        className="disabled:cursor-default"
                      >
                        <Badge status={r.status} />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
              {detail && (() => {
                const r = e.roles.find((x) => x.role === detail)!;
                return <div className="mt-2"><Detail note={r.note} multisig={r.multisig} governance={r.governance} /></div>;
              })()}
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function EntityBoard({ entities, filter }: { entities: EntityRow[]; filter: "all" | "action" }) {
  const [kind, setKind] = useState<"all" | EntityRow["kind"]>("all");
  const [q, setQ] = useState("");
  const kinds = (["NCN", "Operator", "Vault"] as const).filter((k) => entities.some((e) => e.kind === k));
  const visible = entities
    .filter((e) => kind === "all" || e.kind === kind)
    .filter((e) => filter === "all" || NEEDS_ACTION(e.status))
    .filter((e) => !q || e.name.toLowerCase().includes(q.toLowerCase()) || e.address.includes(q) || e.roles.some((r) => r.address?.includes(q)))
    .sort((a, b) => Number(b.jito) - Number(a.jito) || STATUS[a.status].rank - STATUS[b.status].rank || b.ed25519Keys - a.ed25519Keys);

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">{kinds.map((k) => `${k}s`).join(", ")}</h3>
          <p className="text-xs text-zinc-500">
            Each entity owns its admin roles; Jito can&apos;t rotate them. Click a row for per-role keys. JITO = administered by a Jito-controlled key.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name / address"
            className="w-48 rounded-md border border-zinc-200 bg-transparent px-2 py-1 dark:border-zinc-800" />
          {(["all", ...kinds] as ("all" | EntityRow["kind"])[]).map((k) => (
            <button key={k} onClick={() => setKind(k)}
              className={`rounded-md px-2.5 py-1 ${kind === k ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"}`}>
              {k === "all" ? "All" : `${k}s`} <span className="opacity-60">{k === "all" ? entities.length : entities.filter((e) => e.kind === k).length}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500">
              <th className="pb-2 pr-4 font-medium">Entity</th>
              <th className="pb-2 pr-4 font-medium">Worst role</th>
              <th className="pb-2 pr-4 font-medium">Roles by status</th>
              <th className="pb-2 pr-4 font-medium">Ed25519 / unique keys</th>
              <th />
            </tr>
          </thead>
          <tbody>{visible.map((e) => <EntityRowView key={e.id} e={e} />)}</tbody>
        </table>
        {visible.length === 0 && <div className="py-6 text-center text-xs text-zinc-500">No matching entities.</div>}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

function emptyCounts() {
  return Object.fromEntries(ORDER.map((k) => [k, 0])) as Record<KeyStatus, number>;
}

export default function Dashboard() {
  const [system, setSystem] = useState<SystemId>("tippayment");
  const [snaps, setSnaps] = useState<Partial<Record<SystemId, Snapshot>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [filter, setFilter] = useState<"all" | "action">("all");

  useEffect(() => {
    const raw = window.location.hash.slice(1);
    const fromHash = (raw === "stakenet" ? "steward" : raw) as SystemId; // old link
    if (SYSTEMS.some((s) => s.id === fromHash)) setSystem(fromHash);
  }, []);

  const load = useCallback(async (sys: SystemId) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/status?system=${sys}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setSnaps((s) => ({ ...s, [sys]: json }));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(system);
    const poll = setInterval(() => { if (document.visibilityState === "visible") load(system); }, POLL_MS);
    return () => clearInterval(poll);
  }, [load, system]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const snap = snaps[system] ?? null;

  useEffect(() => {
    document.title = `${SYSTEMS.find((s) => s.id === system)!.label} · Jito PQ Readiness`;
  }, [system]);

  const stats = useMemo(() => {
    const rows = snap?.rows ?? [];
    const ents = snap?.entities ?? [];
    const rowCounts = emptyCounts();
    rows.forEach((r) => rowCounts[r.status]++);
    const roleCounts = emptyCounts();
    ents.forEach((e) => e.roles.forEach((r) => roleCounts[r.status]++));
    const entCounts = emptyCounts();
    ents.forEach((e) => entCounts[e.status]++);
    const rowEdKeys = new Set(rows.filter((r) => r.status === "ed25519").map((r) => r.address)).size;
    const entEdKeys = new Set(ents.flatMap((e) => e.roles.filter((r) => r.status === "ed25519").map((r) => r.address))).size;
    return { rowCounts, roleCounts, entCounts, rowEdKeys, entEdKeys };
  }, [snap]);

  const total = snap?.rows.length ?? 0;
  const exposed = ORDER.filter(EXPOSED).reduce((n, k) => n + stats.rowCounts[k], 0);
  const review = stats.rowCounts.unresolved + stats.rowCounts["msig-partial"];
  const safe = stats.rowCounts.pq + stats.rowCounts.pda + stats.rowCounts.none;
  const age = snap ? Math.floor((now - snap.fetchedAt) / 1000) : null;
  const entTotal = snap?.entities.length ?? 0;
  const roleTotal = snap?.entities.reduce((n, e) => n + e.roles.length, 0) ?? 0;

  return (
    <main className="mx-auto max-w-7xl px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Jito · Post-Quantum Readiness</h1>
          <p className="mt-1 text-sm text-zinc-500">Live mainnet state of every authority, classified by quantum exposure.</p>
        </div>
        <div className="flex items-center gap-3 text-xs text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${err ? "bg-red-500" : loading ? "bg-amber-400 animate-pulse" : "bg-emerald-500"}`} />
            {snap ? <>slot <span className="font-mono tabular-nums">{snap.slot.toLocaleString()}</span> · updated {age}s ago</> : "loading…"}
          </span>
          <button onClick={() => load(system)} disabled={loading} className="rounded-md border border-zinc-200 px-2.5 py-1 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:hover:bg-zinc-900">
            Refresh
          </button>
        </div>
      </header>

      <nav className="mt-6 flex gap-1 border-b border-zinc-200 dark:border-zinc-800">
        {SYSTEMS.map((s) => (
          <button key={s.id}
            onClick={() => { setSystem(s.id); window.history.replaceState(null, "", `#${s.id}`); }}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${system === s.id ? "border-zinc-900 text-zinc-900 dark:border-zinc-100 dark:text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"}`}>
            {s.label}
          </button>
        ))}
      </nav>
      <p className="mt-2 text-xs text-zinc-500">{SYSTEMS.find((s) => s.id === system)!.blurb}</p>

      {err && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">{err}</div>
      )}

      {!snap && !err && <div className="mt-10 text-sm text-zinc-500">Loading {system} from mainnet…</div>}

      {snap && (
        <>
          <section className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="Jito authorities" value={total} />
            <Stat label="Exposed (Ed25519 / msig / DAO)" value={exposed} tone="text-red-600" />
            <Stat label="Unique single Ed25519 keys" value={stats.rowEdKeys} tone="text-red-600" />
            <Stat label="Review / partial" value={review} tone="text-amber-600" />
            <Stat label="No Ed25519 path" value={`${safe} / ${total}`} tone="text-emerald-600" />
          </section>
          <div className="mt-4"><StatusBar counts={stats.rowCounts} total={total} /></div>

          {entTotal > 0 && (
            <>
              <section className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Third-party entities" value={entTotal} sub={`${roleTotal} admin roles`} />
                <Stat label="Entities with an exposed role" value={ORDER.filter(EXPOSED).reduce((n, k) => n + stats.entCounts[k], 0)} tone="text-red-600" />
                <Stat label="Unique Ed25519 keys (entities)" value={stats.entEdKeys} tone="text-red-600" />
                <Stat label="Roles with no Ed25519 path" value={`${stats.roleCounts.pq + stats.roleCounts.pda + stats.roleCounts.none} / ${roleTotal}`} tone="text-emerald-600" />
              </section>
              <div className="mt-4"><StatusBar counts={stats.roleCounts} total={roleTotal} /></div>
            </>
          )}

          <div className="mt-8 flex items-center gap-2 text-sm">
            {(["all", "action"] as const).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`rounded-md px-3 py-1 ${filter === f ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"}`}>
                {f === "all" ? "Everything" : "Needs action"}
              </button>
            ))}
          </div>

          <AuthorityTables rows={snap.rows} now={now} filter={filter} />

          {entTotal > 0 && <EntityBoard entities={snap.entities} filter={filter} />}

          {snap.recentSigners.length > 0 && (
            <section className="mt-10">
              <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Hot keys seen signing recently</h3>
              <p className="mb-2 text-xs text-zinc-500">
                Signers of the last few successful transactions to each program: keepers, crankers, oracles, users. These keys need ML-DSA too, and their transactions must fit 8,192 B with one PQ signature (3,734 B).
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

          <section className="mt-10">
            <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Code changes key rotation won&apos;t fix</h3>
            <p className="mb-2 text-xs text-zinc-500">Tracked by hand in <code className="font-mono">lib/pq/targets.ts</code>.</p>
            <div className="space-y-2">
              {snap.checklist.map((c) => (
                <div key={c.id} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-sm font-medium">{c.title}</div>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                      c.status === "done" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                      : c.status === "blocked" ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                      : "bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"}`}>{c.status}</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{c.detail}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {c.refs.map((r) => <code key={r} className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">{r}</code>)}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {snap.errors.length > 0 && (
            <details className="mt-8 text-xs text-amber-700 dark:text-amber-400">
              <summary className="cursor-pointer">{snap.errors.length} partial fetch warnings</summary>
              <ul className="mt-1 list-disc pl-5">{snap.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </details>
          )}

          <footer className="mt-10 border-t border-zinc-100 pt-4 text-xs text-zinc-500 dark:border-zinc-900">
            Polls every {POLL_MS / 1000}s (server caches 15s) · RPC {snap.rpc} · Set <code className="font-mono">SOLANA_RPC_URL</code> for a private endpoint.
            On-curve = Ed25519 private key exists. Off-curve keys are resolved as SPL Governance treasuries, Squads v4 vaults, or program PDAs.
          </footer>
        </>
      )}
    </main>
  );
}
