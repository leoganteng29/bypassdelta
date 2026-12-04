"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Ban,
  Check,
  ChevronRight,
  Clock,
  Database,
  Gauge,
  KeyRound,
  Loader2,
  Lock,
  ScanSearch,
  Server,
  ShieldCheck,
  Terminal,
  WifiOff,
  Zap,
} from "lucide-react";
import { PageHeader, StatCard } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { EmptyState } from "@/components/empty-state";
import { fetchApi } from "@/lib/client-api";
import type { HealthApiData, HistoryApiData } from "@/lib/api-types";
import {
  cn,
  formatDuration,
  formatRelative,
  metaFor,
  pluralize,
  shortenUrl,
} from "@/lib/format";

function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-white/[0.05]", className)} />;
}

function FlowDiagram() {
  const nodes = [
    { label: "Input URL", detail: "validated + redacted", status: "ok", icon: KeyRound },
    { label: "HTTP hops", detail: "manual redirects", status: "redirect", icon: ArrowRight },
    { label: "Verification", detail: "stop, never bypass", status: "needs_user_action", icon: ShieldCheck },
    { label: "Destination", detail: "proven or unknown", status: "blocked", icon: Lock },
  ];

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-black/25 p-4">
      <div className="flex items-center justify-between">
        <span className="micro">Observable flow</span>
        <span className="inline-flex items-center gap-1.5 font-mono text-[9px] text-dim">
          <span className="h-1.5 w-1.5 rounded-full bg-good live-dot" />
          engine ready
        </span>
      </div>

      <div className="relative mt-4 space-y-1">
        <span
          aria-hidden="true"
          className="absolute bottom-4 left-[17px] top-4 w-px bg-gradient-to-b from-lime/40 via-ice/25 to-white/[0.06]"
        />
        {nodes.map((node, index) => {
          const Icon = node.icon;
          const meta = metaFor(node.status);
          return (
            <div key={node.label} className="relative flex items-center gap-3 py-1.5">
              <span
                className={cn(
                  "relative z-10 flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl border bg-[#080c10]",
                  meta.border,
                  meta.text,
                )}
              >
                <Icon size={14} strokeWidth={1.8} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-medium text-white">{node.label}</p>
                <p className="font-mono text-[9px] text-dim">{node.detail}</p>
              </div>
              <span className="font-mono text-[9px] text-dim">0{index + 1}</span>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-3">
        <span className="inline-flex items-center gap-1.5 text-[9.5px] text-dim">
          <ShieldCheck size={10} className="text-lime" /> SSRF guarded
        </span>
        <span className="inline-flex items-center gap-1.5 text-[9.5px] text-dim">
          <Lock size={10} /> token redacted
        </span>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [history, setHistory] = useState<HistoryApiData | null>(null);
  const [health, setHealth] = useState<HealthApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [quickUrl, setQuickUrl] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      const [historyResult, healthResult] = await Promise.allSettled([
        fetchApi<HistoryApiData>("/api/history?limit=6"),
        fetchApi<HealthApiData>("/api/health"),
      ]);
      if (!active) return;

      if (historyResult.status === "fulfilled") setHistory(historyResult.value);
      else setHistoryError(historyResult.reason instanceof Error ? historyResult.reason.message : "History unavailable.");

      if (healthResult.status === "fulfilled") setHealth(healthResult.value);
      else setHealthError(healthResult.reason instanceof Error ? healthResult.reason.message : "Health unavailable.");

      setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  const stats = history?.stats;
  const failedTotal = (stats?.failed ?? 0) + (stats?.blocked ?? 0);
  const memoryMode = health ? !health.storage.persistent : false;

  function submitQuick(event: React.FormEvent) {
    event.preventDefault();
    const value = quickUrl.trim();
    if (!value) return;
    router.push(`/analyzer?url=${encodeURIComponent(value)}`);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Command deck"
        title={
          <>
            Map every hop.
            <span className="text-muted"> Stop where trust begins.</span>
          </>
        }
        description="Observe Delta Key / Platoboost redirects, inspect each reachable stage, and see exactly where automated analysis must stop. No CAPTCHA solving, no token forging, no fake success."
        actions={
          <>
            <Link href="/analyzer" className="btn-primary">
              <ScanSearch size={15} /> Analyze a link
            </Link>
            <Link href="/settings" className="btn-ghost">
              <Gauge size={14} /> Configuration
            </Link>
          </>
        }
      />

      {memoryMode ? (
        <div className="reveal flex flex-col gap-2 rounded-2xl border border-warn/20 bg-warn/[0.045] px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Database size={15} className="shrink-0 text-warn" />
            <p className="text-[11.5px] leading-relaxed text-[#d8c9a8]">
              <span className="font-semibold text-warn">Non-persistent history.</span>{" "}
              DATABASE_URL is not configured, so runs are stored only in a warm Function instance.
            </p>
          </div>
          <Link
            href="/settings#storage"
            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-warn hover:text-white sm:ml-auto"
          >
            Setup <ArrowUpRight size={12} />
          </Link>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
        <section className="panel reveal overflow-hidden">
          <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.15fr_0.85fr]">
            <div className="flex flex-col justify-between">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-2.5 py-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-lime live-dot" />
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.13em] text-muted">
                    Live analyzer
                  </span>
                </div>
                <h2 className="mt-4 max-w-md text-balance text-[1.55rem] font-semibold leading-[1.12] tracking-[-0.035em] text-white">
                  Paste a key URL. Watch each verified hop.
                </h2>
                <p className="mt-2 max-w-md text-[12px] leading-relaxed text-muted">
                  The engine validates the URL, applies SSRF rules, follows redirects manually, and
                  reports verification walls instead of trying to defeat them.
                </p>
              </div>

              <form onSubmit={submitQuick} className="mt-5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative min-w-0 flex-1">
                    <KeyRound
                      size={14}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-dim"
                    />
                    <input
                      value={quickUrl}
                      onChange={(event) => setQuickUrl(event.target.value)}
                      placeholder="https://auth.platorelay.com/a?d=…"
                      aria-label="Delta Key URL"
                      spellCheck={false}
                      className="field pl-10 font-mono text-[11.5px]"
                    />
                  </div>
                  <button type="submit" className="btn-primary shrink-0" disabled={!quickUrl.trim()}>
                    Open analyzer <ArrowRight size={14} />
                  </button>
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-[10px] text-dim">
                  <Lock size={10} /> Tokens are redacted before storage. Only allowlisted hosts are
                  fetched.
                </p>
              </form>
            </div>

            <div className="float-slow self-center">
              <FlowDiagram />
            </div>
          </div>
        </section>

        <section className="panel reveal p-5" style={{ animationDelay: "60ms" }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="micro">API status</p>
              <div className="mt-2 flex items-center gap-2">
                {healthError ? (
                  <>
                    <WifiOff size={16} className="text-danger" />
                    <span className="text-[15px] font-semibold text-white">Unreachable</span>
                  </>
                ) : loading ? (
                  <>
                    <Loader2 size={16} className="animate-spin text-ice" />
                    <span className="text-[15px] font-semibold text-white">Checking</span>
                  </>
                ) : (
                  <>
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        health?.status === "ok" ? "bg-good live-dot" : "bg-warn",
                      )}
                    />
                    <span className="text-[15px] font-semibold text-white">
                      {health?.status === "ok" ? "Operational" : "Degraded"}
                    </span>
                  </>
                )}
              </div>
            </div>
            <span className="chip">
              <Server size={10} /> Node
            </span>
          </div>

          <div className="mt-5 space-y-2.5">
            {[
              {
                label: "Runtime",
                value: health ? `Node ${health.config.runtime}` : "Vercel Node",
                state: "pass" as const,
              },
              {
                label: "Storage",
                value: health?.storage.detail ?? "Checking…",
                state: health?.storage.connected
                  ? health.storage.persistent
                    ? ("pass" as const)
                    : ("warn" as const)
                  : ("fail" as const),
              },
              {
                label: "Database",
                value: health?.config.databaseConfigured ? "DATABASE_URL configured" : "Not configured",
                state: health?.config.databaseConfigured ? ("pass" as const) : ("warn" as const),
              },
            ].map((row) => (
              <div key={row.label} className="flex items-start gap-2.5">
                <span
                  className={cn(
                    "mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                    row.state === "pass" ? "bg-good" : row.state === "warn" ? "bg-warn" : "bg-danger",
                  )}
                />
                <div className="min-w-0">
                  <p className="text-[10px] font-medium uppercase tracking-[0.11em] text-dim">
                    {row.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{row.value}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-3">
            <div>
              <p className="text-[9px] uppercase tracking-[0.11em] text-dim">Timeout</p>
              <p className="mt-1 font-mono text-[11px] text-white">
                {health ? formatDuration(health.limits.requestTimeoutMs) : "—"}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-[0.11em] text-dim">Allowlist</p>
              <p className="mt-1 font-mono text-[11px] text-white">
                {health ? pluralize(health.config.allowedDomains.length, "domain") : "—"}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-[0.11em] text-dim">Rate limit</p>
              <p className="mt-1 font-mono text-[11px] text-white">
                {health ? `${health.config.maxRequestsPerMinute}/min` : "—"}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase tracking-[0.11em] text-dim">Region</p>
              <p className="mt-1 font-mono text-[11px] text-white">
                {health?.config.region ?? "local"}
              </p>
            </div>
          </div>

          {healthError ? (
            <p className="mt-3 rounded-lg border border-danger/20 bg-danger/[0.05] px-2.5 py-2 text-[10px] leading-relaxed text-danger">
              {healthError}
            </p>
          ) : null}
        </section>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Total runs"
          value={loading ? <Skeleton className="h-8 w-12" /> : (stats?.total ?? 0)}
          hint={health && !health.storage.persistent ? "This warm instance only" : "All stored analyses"}
          icon={Activity}
          accent="lime"
          delay={0}
        />
        <StatCard
          label="Completed"
          value={loading ? <Skeleton className="h-8 w-12" /> : (stats?.completed ?? 0)}
          hint="Reached a terminal HTTP response"
          icon={Check}
          accent="good"
          delay={60}
        />
        <StatCard
          label="Needs action"
          value={loading ? <Skeleton className="h-8 w-12" /> : (stats?.needsUserAction ?? 0)}
          hint="Verification or client-side step"
          icon={AlertTriangle}
          accent="warn"
          delay={120}
        />
        <StatCard
          label="Blocked / failed"
          value={loading ? <Skeleton className="h-8 w-12" /> : failedTotal}
          hint="Safety blocks, timeouts, errors"
          icon={Ban}
          accent="danger"
          delay={180}
        />
      </div>

      <section className="panel reveal overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-muted">
              <Terminal size={13.5} />
            </span>
            <h2 className="text-[12.5px] font-semibold text-white">Recent analyses</h2>
            {stats?.running ? (
              <span className="chip border-ice/25 bg-ice/[0.07] text-ice">
                <Loader2 size={9} className="animate-spin" /> {stats.running} active
              </span>
            ) : null}
          </div>
          <Link href="/history" className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-lime">
            View all <ChevronRight size={13} />
          </Link>
        </div>

        {historyError ? (
          <div className="px-5 py-6 text-[12px] text-danger">{historyError}</div>
        ) : loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </div>
        ) : !history || history.items.length === 0 ? (
          <EmptyState
            icon={ScanSearch}
            title="No analyses yet"
            description="Run your first URL analysis to populate the flow timeline and history."
            action={
              <Link href="/analyzer" className="btn-primary">
                <ScanSearch size={14} /> Open analyzer
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {history.items.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/history/${item.id}`}
                  className="group grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.025] sm:grid-cols-[120px_1fr_90px_80px_20px] sm:px-5"
                >
                  <StatusBadge status={item.status} size="sm" className="justify-self-start" />
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-medium text-[#dbe3eb] group-hover:text-white">
                      {item.host}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[9.5px] text-dim">
                      {shortenUrl(item.inputUrlRedacted, 78)}
                    </p>
                  </div>
                  <div className="hidden text-right sm:block">
                    <p className="font-mono text-[10px] text-muted">{formatDuration(item.durationMs)}</p>
                    <p className="mt-0.5 text-[9px] text-dim">{item.redirectCount} hops</p>
                  </div>
                  <div className="hidden text-right sm:block">
                    <p className="text-[10px] text-muted">{formatRelative(item.createdAt)}</p>
                    <p className="mt-0.5 text-[9px] text-dim">{item.stageCount} stages</p>
                  </div>
                  <div className="flex flex-col items-end gap-1 sm:hidden">
                    <span className="inline-flex items-center gap-1 text-[9px] text-dim">
                      <Clock size={9} /> {formatRelative(item.createdAt)}
                    </span>
                  </div>
                  <ChevronRight
                    size={14}
                    className="hidden text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-lime sm:block"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-col items-center justify-between gap-2 px-1 text-[10px] text-dim sm:flex-row">
        <span className="inline-flex items-center gap-1.5">
          <Zap size={11} className="text-lime" /> Built for Vercel Functions · no persistent browser
        </span>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={11} /> Safety-first analysis, never bypass
        </span>
      </div>
    </div>
  );
}
