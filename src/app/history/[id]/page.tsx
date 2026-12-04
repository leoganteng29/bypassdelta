"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Database,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { AnalysisResultView } from "@/components/analysis-result";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { fetchApi } from "@/lib/client-api";
import type { AnalysisDetailApiData } from "@/lib/api-types";
import { formatDateTime, formatDuration } from "@/lib/format";

export default function HistoryDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = typeof params.id === "string" ? params.id : params.id?.[0];
  const [data, setData] = useState<AnalysisDetailApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const payload = await fetchApi<AnalysisDetailApiData>(`/api/analyze/${id}`);
      setData(payload);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "The analysis could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!data || data.analysis.status !== "running") return;
    const timer = window.setInterval(() => {
      void load();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [data, load]);

  async function remove() {
    if (!id) return;
    if (!window.confirm("Delete this analysis? This cannot be undone.")) return;
    setDeleting(true);
    try {
      await fetchApi<{ deleted: number }>(`/api/history?id=${id}`, { method: "DELETE" });
      router.push("/history");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Delete failed.");
      setDeleting(false);
    }
  }

  const analysis = data?.analysis;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Analysis record"
        title={analysis ? analysis.host : "Loading record"}
        description={
          analysis
            ? `${formatDateTime(analysis.createdAt)} · ${formatDuration(analysis.durationMs)} · ${analysis.stageCount} stages`
            : "Fetching the stored analysis and its redacted stage timeline."
        }
        actions={
          <>
            <Link href="/history" className="btn-ghost">
              <ArrowLeft size={14} /> History
            </Link>
            <button type="button" onClick={() => load()} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : undefined} /> Refresh
            </button>
            <button type="button" onClick={remove} className="btn-danger" disabled={deleting || !analysis}>
              {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              Delete
            </button>
          </>
        }
      />

      {error ? (
        <section className="panel border-danger/20 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-danger" />
            <div>
              <p className="text-[12.5px] font-semibold text-white">Record unavailable</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{error}</p>
              <p className="mt-2 text-[10px] leading-relaxed text-dim">
                Memory-mode results disappear when the Function instance is recycled. Configure
                DATABASE_URL for durable history.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => load()} className="btn-ghost">
                  <RefreshCw size={12} /> Retry
                </button>
                <Link href="/analyzer" className="btn-primary">
                  Run analyzer
                </Link>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {!error && loading && !analysis ? (
        <div className="panel space-y-3 p-6">
          <div className="h-24 animate-pulse rounded-xl bg-white/[0.035]" />
          <div className="h-14 animate-pulse rounded-xl bg-white/[0.03]" />
          <div className="h-40 animate-pulse rounded-xl bg-white/[0.025]" />
        </div>
      ) : null}

      {!error && analysis && analysis.status === "running" ? (
        <section className="panel p-6">
          <div className="flex items-center gap-3">
            <Loader2 size={18} className="animate-spin text-ice" />
            <div>
              <p className="text-[13px] font-semibold text-white">This analysis is still running</p>
              <p className="mt-1 text-[11px] text-muted">
                The record refreshes every 2 seconds. Live stages are available in the analyzer.
              </p>
            </div>
            <StatusBadge status="running" className="ml-auto" />
          </div>
        </section>
      ) : null}

      {!error && analysis?.result ? <AnalysisResultView result={analysis.result} /> : null}

      {!error && analysis && !analysis.result && analysis.status !== "running" ? (
        <section className="panel p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle size={16} className="mt-0.5 text-warn" />
            <div>
              <p className="text-[13px] font-semibold text-white">
                The run ended before a result was stored
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                Stored status: <span className="font-mono text-[10px] text-warn">{analysis.status}</span>
                {analysis.errorCode ? (
                  <>
                    {" "}
                    · error <span className="font-mono text-[10px] text-warn">{analysis.errorCode}</span>
                  </>
                ) : null}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-[10px] text-dim">
                <span className="inline-flex items-center gap-1">
                  <Clock size={10} /> {formatDateTime(analysis.finishedAt ?? analysis.createdAt)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Database size={10} /> {data?.storage.driver}
                </span>
              </div>
              <Link href="/analyzer" className="btn-primary mt-3">
                Run a fresh analysis
              </Link>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
