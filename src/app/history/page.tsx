"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  Clock,
  Database,
  History as HistoryIcon,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { fetchApi } from "@/lib/client-api";
import type { HistoryApiData } from "@/lib/api-types";
import {
  cn,
  formatDuration,
  formatRelative,
  shortenUrl,
} from "@/lib/format";
import type { AnalysisStatus } from "@/lib/types";

const FILTERS: Array<{ value: AnalysisStatus | "all"; label: string; icon: typeof Check }> = [
  { value: "all", label: "All runs", icon: HistoryIcon },
  { value: "complete", label: "Complete", icon: Check },
  { value: "needs_user_action", label: "Needs action", icon: AlertTriangle },
  { value: "blocked", label: "Blocked", icon: Ban },
  { value: "error", label: "Errors", icon: X },
];

export default function HistoryPage() {
  const [data, setData] = useState<HistoryApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AnalysisStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 320);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const search = new URLSearchParams({ limit: "100", status });
      if (debouncedQuery) search.set("q", debouncedQuery);
      const payload = await fetchApi<HistoryApiData>(`/api/history?${search.toString()}`);
      setData(payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "History could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [status, debouncedQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items ?? [];
  const stats = data?.stats;
  const memoryMode = data ? !data.storage.persistent : false;

  const filterCounts = useMemo<Record<AnalysisStatus | "all", number>>(
    () => ({
      all: stats?.total ?? 0,
      running: stats?.running ?? 0,
      complete: stats?.completed ?? 0,
      needs_user_action: stats?.needsUserAction ?? 0,
      blocked: stats?.blocked ?? 0,
      expired: stats?.expired ?? 0,
      error: stats?.failed ?? 0,
    }),
    [stats],
  );

  async function deleteOne(id: string) {
    if (!window.confirm("Delete this analysis from history? This cannot be undone.")) return;
    setDeleting(id);
    try {
      await fetchApi<{ deleted: number }>(`/api/history?id=${id}`, { method: "DELETE" });
      await load();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Delete failed.");
    } finally {
      setDeleting(null);
    }
  }

  async function clearAll() {
    if (!window.confirm("Delete ALL analysis history? This cannot be undone.")) return;
    setClearing(true);
    try {
      await fetchApi<{ deleted: number }>("/api/history", { method: "DELETE" });
      await load();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Delete failed.");
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Archive"
        title="Every run, honestly labelled."
        description="Search stored analyses, filter by outcome, and remove records. In memory mode, history is limited to the current Function instance."
        actions={
          <>
            <button type="button" onClick={() => load()} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : undefined} /> Refresh
            </button>
            <button
              type="button"
              onClick={clearAll}
              className="btn-danger"
              disabled={clearing || items.length === 0}
            >
              {clearing ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              Clear all
            </button>
          </>
        }
      />

      {memoryMode ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-warn/20 bg-warn/[0.045] px-4 py-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Database size={15} className="shrink-0 text-warn" />
            <p className="text-[11.5px] leading-relaxed text-[#d8c9a8]">
              <span className="font-semibold text-warn">Memory mode.</span>{" "}
              {data?.storage.detail ?? "History is not persistent across cold starts."}
            </p>
          </div>
          <Link
            href="/settings#storage"
            className="shrink-0 text-[11px] font-medium text-warn hover:text-white sm:ml-auto"
          >
            Configure Postgres →
          </Link>
        </div>
      ) : null}

      <section className="panel reveal overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-white/[0.06] p-4 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-dim" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search host, URL, or destination…"
              aria-label="Search history"
              className="field py-2 pl-10 text-[12px]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-dim hover:text-white"
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            ) : null}
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {FILTERS.map((filter) => {
              const Icon = filter.icon;
              const active = status === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setStatus(filter.value)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[10.5px] font-medium transition-colors",
                    active
                      ? "border-lime/30 bg-lime/[0.08] text-lime"
                      : "border-white/[0.08] bg-white/[0.02] text-muted hover:border-white/[0.16] hover:text-white",
                  )}
                >
                  <Icon size={11} />
                  {filter.label}
                  <span className="font-mono text-[9px] text-dim">{filterCounts[filter.value]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between px-4 py-2.5 text-[10px] text-dim">
          <span>
            {loading ? "Loading…" : `${items.length} of ${data?.total ?? 0} records`}
            {debouncedQuery ? ` · “${debouncedQuery}”` : ""}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock size={10} /> newest first
          </span>
        </div>

        {error ? (
          <div className="m-4 rounded-xl border border-danger/20 bg-danger/[0.05] px-4 py-3">
            <p className="flex items-center gap-2 text-[11.5px] text-danger">
              <AlertTriangle size={13} /> {error}
            </p>
            <button type="button" onClick={() => load()} className="btn-ghost mt-2">
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        ) : null}

        {!error && loading && items.length === 0 ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-16 animate-pulse rounded-xl bg-white/[0.03]" />
            ))}
          </div>
        ) : null}

        {!error && !loading && items.length === 0 ? (
          <EmptyState
            icon={status === "all" && !debouncedQuery ? HistoryIcon : Search}
            title={
              status === "all" && !debouncedQuery
                ? "No analyses stored"
                : "No matching analyses"
            }
            description={
              status === "all" && !debouncedQuery
                ? "Run the analyzer to create your first record. With Postgres configured, records survive cold starts."
                : "Try a different status filter or clear the search query."
            }
            action={
              <Link href="/analyzer" className="btn-primary">
                Open analyzer <ChevronRight size={13} />
              </Link>
            }
          />
        ) : null}

        {items.length > 0 ? (
          <ul className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
            {items.map((item) => (
              <li
                key={item.id}
                className="group flex items-center gap-2 px-3 transition-colors hover:bg-white/[0.02] sm:px-4"
              >
                <Link
                  href={`/history/${item.id}`}
                  className="grid min-w-0 flex-1 grid-cols-[auto_1fr_auto] items-center gap-3 py-3.5 sm:grid-cols-[112px_1fr_100px_85px_20px]"
                >
                  <StatusBadge status={item.status} size="sm" className="justify-self-start" />
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-medium text-[#dbe3eb] group-hover:text-white">
                      {item.host}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[9.5px] text-dim">
                      {shortenUrl(item.inputUrlRedacted, 86)}
                    </p>
                    <p className="mt-1 flex items-center gap-2 text-[9px] text-dim sm:hidden">
                      <span>{formatRelative(item.createdAt)}</span>
                      <span>·</span>
                      <span>{formatDuration(item.durationMs)}</span>
                      <span>·</span>
                      <span>{item.redirectCount} hops</span>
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
                  <ChevronRight
                    size={14}
                    className="hidden text-dim transition-transform group-hover:translate-x-0.5 group-hover:text-lime sm:block"
                  />
                  <span className="justify-self-end text-[9px] text-dim sm:hidden">
                    {formatRelative(item.createdAt)}
                  </span>
                </Link>

                <button
                  type="button"
                  onClick={() => deleteOne(item.id)}
                  disabled={deleting === item.id}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-dim transition-colors hover:border-danger/25 hover:bg-danger/[0.08] hover:text-danger disabled:opacity-40"
                  aria-label={`Delete analysis for ${item.host}`}
                  title="Delete"
                >
                  {deleting === item.id ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Trash2 size={13} />
                  )}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-dim">
        <span className="inline-flex items-center gap-1.5">
          <Database size={11} /> {data?.storage.detail ?? "Storage status unavailable"}
        </span>
        <span>Newest 100 records are shown. Use search to narrow the archive.</span>
      </div>
    </div>
  );
}
