"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  CircleSlash,
  Clock,
  Database,
  KeyRound,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import { AnalysisResultView, ResultLegend } from "@/components/analysis-result";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { fetchApi } from "@/lib/client-api";
import type {
  AnalysisDetailApiData,
  AnalyzeApiData,
  HealthApiData,
  StreamEvent,
} from "@/lib/api-types";
import { cn, formatDuration, formatTime, metaFor, pluralize } from "@/lib/format";
import type { AnalysisResult, Stage } from "@/lib/types";

interface RunMeta {
  id: string;
  createdAt: string;
  driver: "postgres" | "memory";
  persistent: boolean;
  warning: string | null;
}

interface UiError {
  code: string;
  message: string;
}

const MAX_CONSOLE_STAGES = 80;

async function readError(response: Response): Promise<UiError> {
  try {
    const payload = (await response.json()) as {
      error?: { code?: string; message?: string };
    };
    return {
      code: payload.error?.code ?? `HTTP_${response.status}`,
      message: payload.error?.message ?? "The request failed.",
    };
  } catch {
    return { code: `HTTP_${response.status}`, message: "The request failed." };
  }
}

function AnalyzerContent() {
  const searchParams = useSearchParams();
  const [url, setUrl] = useState("");
  const [deepScan, setDeepScan] = useState(true);
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [stages, setStages] = useState<Stage[]>([]);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [meta, setMeta] = useState<RunMeta | null>(null);
  const [error, setError] = useState<UiError | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
  const [storagePersistent, setStoragePersistent] = useState<boolean | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const startedAtRef = useRef<number>(0);
  const consoleRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    fetchApi<HealthApiData>("/api/health")
      .then((data) => {
        if (!active) return;
        setAllowedDomains(data.config.allowedDomains);
        setStoragePersistent(data.storage.persistent);
      })
      .catch(() => {
        if (active) setAllowedDomains([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const preset = searchParams.get("url");
    if (preset) setUrl(preset);
    const id = searchParams.get("id");
    if (!id) return;

    let cancelled = false;
    async function poll() {
      let attempts = 0;
      while (!cancelled && attempts < 60) {
        attempts += 1;
        try {
          const data = await fetchApi<AnalysisDetailApiData>(`/api/analyze/${id}`);
          if (cancelled) return;
          setMeta({
            id: data.analysis.id,
            createdAt: data.analysis.createdAt,
            driver: data.storage.driver,
            persistent: data.storage.persistent,
            warning: null,
          });
          if (data.analysis.result) {
            setResult(data.analysis.result);
            setStages(data.analysis.result.stages);
            setStatus("done");
            setUrl(data.analysis.inputUrlRedacted.includes("REDACTED") ? "" : data.analysis.inputUrlRedacted);
            return;
          }
          setStatus("running");
          setElapsed(Date.now() - new Date(data.analysis.createdAt).getTime());
          await new Promise((resolve) => setTimeout(resolve, 2000));
        } catch (pollError) {
          if (cancelled) return;
          setError({
            code: "NOT_FOUND",
            message:
              pollError instanceof Error
                ? pollError.message
                : "This analysis could not be loaded.",
          });
          setStatus("error");
          return;
        }
      }
    }

    void poll();
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  useEffect(() => {
    if (status !== "running") return;
    const timer = window.setInterval(() => {
      setElapsed(Date.now() - startedAtRef.current);
    }, 100);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    const element = consoleRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [stages]);

  const runAnalysis = useCallback(
    async (event?: React.FormEvent) => {
      event?.preventDefault();
      const value = url.trim();
      if (!value) {
        setError({ code: "URL_REQUIRED", message: "Paste a Delta Key URL first." });
        setStatus("error");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      startedAtRef.current = Date.now();
      setStatus("running");
      setStages([]);
      setResult(null);
      setError(null);
      setMeta(null);
      setElapsed(0);

      try {
        const response = await fetch("/api/analyze", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/x-ndjson",
          },
          body: JSON.stringify({ url: value, deepScan }),
          signal: controller.signal,
        });

        if (!response.ok) {
          const apiError = await readError(response);
          setError(apiError);
          setStatus("error");
          return;
        }

        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("application/x-ndjson")) {
          const payload = (await response.json()) as {
            ok: boolean;
            data?: AnalyzeApiData;
            error?: { code?: string; message?: string };
          };
          if (!payload.ok || !payload.data) {
            setError({
              code: payload.error?.code ?? "ANALYZE_FAILED",
              message: payload.error?.message ?? "Analysis failed.",
            });
            setStatus("error");
            return;
          }
          setResult(payload.data.result);
          setStages(payload.data.result.stages);
          setMeta({
            id: payload.data.id,
            createdAt: payload.data.result.createdAt,
            driver: payload.data.storage.driver,
            persistent: payload.data.storage.driver === "postgres",
            warning: payload.data.storage.warning,
          });
          setStatus("done");
          window.history.replaceState({}, "", `/analyzer?id=${payload.data.id}`);
          return;
        }

        if (!response.body) {
          setError({ code: "NO_STREAM", message: "The server did not return a progress stream." });
          setStatus("error");
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let completed = false;

        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.trim()) continue;
            let event: StreamEvent;
            try {
              event = JSON.parse(line) as StreamEvent;
            } catch {
              continue;
            }

            if (event.type === "start") {
              setMeta({
                id: event.id,
                createdAt: event.createdAt,
                driver: event.storage.driver,
                persistent: event.storage.persistent,
                warning: event.storage.warning,
              });
            } else if (event.type === "stage") {
              setStages((previous) => [...previous, event.stage].slice(-MAX_CONSOLE_STAGES));
            } else if (event.type === "complete") {
              completed = true;
              setResult(event.result);
              setStages(event.result.stages);
              setStatus("done");
              setElapsed(event.result.durationMs);
              window.history.replaceState({}, "", `/analyzer?id=${event.id}`);
            } else if (event.type === "error") {
              setError(event.error);
              setStatus("error");
              return;
            }
          }
        }

        if (!completed && !controller.signal.aborted) {
          setError({
            code: "STREAM_INCOMPLETE",
            message: "The progress stream ended before the analysis completed.",
          });
          setStatus("error");
        }
      } catch (runError) {
        if (controller.signal.aborted) {
          setStatus("idle");
          setError(null);
          return;
        }
        setError({
          code: "NETWORK_ERROR",
          message:
            runError instanceof Error ? runError.message : "The analysis request could not be sent.",
        });
        setStatus("error");
      }
    },
    [url, deepScan],
  );

  function stop() {
    abortRef.current?.abort();
    setStatus("idle");
  }

  function reset() {
    abortRef.current?.abort();
    setResult(null);
    setStages([]);
    setMeta(null);
    setError(null);
    setStatus("idle");
    setElapsed(0);
    window.history.replaceState({}, "", "/analyzer");
  }

  const progress = status === "done" ? 100 : Math.min(92, stages.length * 9);
  const consoleStages = stages.slice(-MAX_CONSOLE_STAGES);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Flow analyzer"
        title="Trace the observable path."
        description="Server-side HTTP analysis with manual redirects, SSRF protection, token redaction, and honest stop conditions. Client-side JavaScript is inspected statically, never executed."
        actions={
          <>
            <Link href="/history" className="btn-ghost">
              <Clock size={14} /> History
            </Link>
            {status === "done" || status === "error" ? (
              <button type="button" onClick={reset} className="btn-ghost">
                <RotateCcw size={14} /> New run
              </button>
            ) : null}
          </>
        }
      />

      <div className="grid items-start gap-5 xl:grid-cols-[390px_minmax(0,1fr)]">
        <div className="space-y-4 xl:sticky xl:top-6">
          <section className="panel reveal overflow-hidden">
            <div className="border-b border-white/[0.06] px-5 py-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-[12.5px] font-semibold text-white">Input</h2>
                <span className="chip">
                  <ShieldCheck size={10} className="text-lime" /> guarded
                </span>
              </div>
            </div>

            <form onSubmit={runAnalysis} className="space-y-4 p-5">
              <div>
                <label htmlFor="delta-url" className="micro">
                  Delta Key URL
                </label>
                <div className="relative mt-2">
                  <KeyRound
                    size={14}
                    className="pointer-events-none absolute left-3.5 top-3.5 text-dim"
                  />
                  <textarea
                    id="delta-url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    rows={3}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="https://auth.platorelay.com/a?d=…"
                    className="field resize-none pl-10 font-mono text-[11.5px] leading-relaxed"
                  />
                </div>
                {allowedDomains.length > 0 ? (
                  <p className="mt-2 text-[9.5px] leading-relaxed text-dim">
                    Allowlist: {allowedDomains.slice(0, 4).join(", ")}
                    {allowedDomains.length > 4 ? ` +${allowedDomains.length - 4}` : ""}
                  </p>
                ) : null}
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={deepScan}
                onClick={() => setDeepScan((value) => !value)}
                className="flex w-full items-start gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-left transition-colors hover:border-white/[0.12]"
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-4 w-7 shrink-0 items-center rounded-full border px-0.5 transition-colors",
                    deepScan ? "border-lime/40 bg-lime/20" : "border-white/15 bg-white/[0.05]",
                  )}
                >
                  <span
                    className={cn(
                      "h-2.5 w-2.5 rounded-full transition-transform",
                      deepScan ? "translate-x-3 bg-lime" : "translate-x-0 bg-dim",
                    )}
                  />
                </span>
                <span>
                  <span className="block text-[11px] font-medium text-[#d8e1ea]">
                    Static bundle inspection
                  </span>
                  <span className="mt-0.5 block text-[9.5px] leading-relaxed text-dim">
                    Reads public same-origin JS as text for route strings. No execution.
                  </span>
                </span>
              </button>

              <div className="flex gap-2">
                {status === "running" ? (
                  <button type="button" onClick={stop} className="btn-danger flex-1 py-2.5">
                    <Square size={12} /> Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!url.trim()}
                    className="btn-primary flex-1 py-2.5"
                  >
                    <Play size={13} /> Analyze flow
                  </button>
                )}
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-black/20 p-3">
                <p className="flex items-start gap-2 text-[9.5px] leading-relaxed text-dim">
                  <Lock size={11} className="mt-0.5 shrink-0 text-muted" />
                  The raw token is used only for the current upstream request. Stored and returned
                  URLs are redacted. CAPTCHA, login, and challenge walls stop the run with{" "}
                  <span className="font-mono text-warn">NEEDS_USER_ACTION</span>.
                </p>
              </div>
            </form>
          </section>

          <section className="panel reveal overflow-hidden" style={{ animationDelay: "70ms" }}>
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3">
              <div className="flex items-center gap-2">
                <Terminal size={13} className="text-muted" />
                <span className="text-[11.5px] font-semibold text-white">Run console</span>
                {status === "running" ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[9px] text-ice">
                    <span className="h-1.5 w-1.5 rounded-full bg-ice live-dot" /> live
                  </span>
                ) : null}
              </div>
              <span className="font-mono text-[9.5px] text-dim">
                {formatDuration(elapsed)}
              </span>
            </div>

            <div className="px-4 pt-3">
              <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className={cn(
                    "relative h-full rounded-full bg-gradient-to-r from-lime to-ice transition-[width] duration-500",
                    status === "running" && "shimmer",
                  )}
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[8.5px] text-dim">
                <span>{status === "running" ? "streaming stages" : status === "done" ? "complete" : "idle"}</span>
                <span>{stages.length} events</span>
              </div>
            </div>

            <div
              ref={consoleRef}
              className="console m-3 max-h-[390px] min-h-[240px] space-y-2 overflow-y-auto p-3"
              aria-live="polite"
            >
              {consoleStages.length === 0 ? (
                <div className="flex h-[210px] flex-col items-center justify-center gap-2 text-center">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.02] text-dim">
                    <CircleSlash size={15} />
                  </span>
                  <p className="font-mono text-[10px] text-dim">
                    {status === "idle" ? "waiting for input…" : "opening stream…"}
                  </p>
                </div>
              ) : (
                consoleStages.map((stage) => {
                  const meta = metaFor(stage.status);
                  return (
                    <div key={`${stage.index}-${stage.at}`} className="fade-in flex gap-2">
                      <span className="shrink-0 font-mono text-[9px] leading-[1.6] text-dim">
                        {formatTime(stage.at)}
                      </span>
                      <span className={cn("shrink-0 font-mono text-[9px] leading-[1.6]", meta.text)}>
                        {String(stage.index).padStart(2, "0")}
                      </span>
                      <div className="min-w-0">
                        <p className="break-words font-mono text-[9.5px] leading-[1.6] text-[#c2ced9]">
                          {stage.message}
                        </p>
                        <p className="break-all font-mono text-[8.5px] leading-[1.5] text-dim">
                          {stage.url}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {meta ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/[0.06] px-4 py-2.5 text-[9px] text-dim">
                <span className="inline-flex items-center gap-1">
                  <Database size={9} /> {meta.driver}
                </span>
                <span className="font-mono">id {meta.id.slice(0, 8)}</span>
                {meta.driver === "memory" ? (
                  <span className="text-warn">non-persistent</span>
                ) : (
                  <span className="text-good">persistent</span>
                )}
              </div>
            ) : null}
          </section>

          <ResultLegend />
        </div>

        <div className="min-w-0">
          {error ? (
            <section className="panel reveal border-danger/20 p-5">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-danger/25 bg-danger/[0.08] text-danger">
                  <AlertTriangle size={16} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[13px] font-semibold text-white">Analysis could not complete</h2>
                    <span className="chip border-danger/20 text-danger">{error.code}</span>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{error.message}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => runAnalysis()} className="btn-primary">
                      <RotateCcw size={13} /> Retry
                    </button>
                    <button type="button" onClick={reset} className="btn-ghost">
                      <Trash2 size={13} /> Clear
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {status === "running" && !result ? (
            <section className="panel reveal overflow-hidden">
              <div className="border-b border-white/[0.06] px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin text-ice" />
                  <span className="text-[12px] font-medium text-white">Analyzing flow</span>
                  <span className="ml-auto font-mono text-[10px] text-dim">{formatDuration(elapsed)}</span>
                </div>
              </div>
              <div className="space-y-4 p-5">
                <div className="h-24 animate-pulse rounded-xl bg-white/[0.035]" />
                <div className="grid grid-cols-3 gap-2">
                  {[0, 1, 2].map((index) => (
                    <div key={index} className="h-16 animate-pulse rounded-xl bg-white/[0.03]" />
                  ))}
                </div>
                <div className="space-y-2">
                  {[0, 1, 2, 3].map((index) => (
                    <div key={index} className="h-10 animate-pulse rounded-lg bg-white/[0.025]" />
                  ))}
                </div>
                <p className="text-center text-[10px] text-dim">
                  The result appears as soon as the stream completes. Stages stream live in the
                  console.
                </p>
              </div>
            </section>
          ) : null}

          {result ? <AnalysisResultView result={result} /> : null}

          {!result && status !== "running" && !error ? (
            <section className="panel reveal overflow-hidden">
              <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.1fr_0.9fr]">
                <div>
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-2.5 py-1">
                    <ScanSearch size={11} className="text-lime" />
                    <span className="font-mono text-[9px] uppercase tracking-[0.13em] text-muted">
                      Awaiting a URL
                    </span>
                  </span>
                  <h2 className="mt-4 text-balance text-[1.5rem] font-semibold leading-tight tracking-[-0.035em] text-white">
                    What the engine will observe
                  </h2>
                  <p className="mt-2 text-[12px] leading-relaxed text-muted">
                    Every request is validated against the domain allowlist and SSRF rules before a
                    connection is made. Redirects are followed one hop at a time so each destination
                    can be checked.
                  </p>

                  <ol className="mt-5 space-y-2.5">
                    {[
                      "Parse and redact the URL, token, and query parameters.",
                      "Resolve DNS, reject private/reserved addresses, pin the validated IP.",
                      "Fetch with manual redirects and a hard per-request timeout.",
                      "Inspect HTTP status, headers, HTML title, forms, and challenge markers.",
                      "Stop at verification walls; statically scan public bundles otherwise.",
                    ].map((step, index) => (
                      <li key={step} className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] font-mono text-[9px] text-lime">
                          {index + 1}
                        </span>
                        <span className="text-[11px] leading-relaxed text-muted">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-3">
                  <div className="rounded-2xl border border-white/[0.07] bg-black/25 p-4">
                    <p className="micro">Honest outcomes</p>
                    <div className="mt-3 space-y-2.5">
                      {[
                        { status: "complete", text: "Terminal HTTP page reached" },
                        { status: "needs_user_action", text: "Verification or client-side app" },
                        { status: "blocked", text: "SSRF, allowlist, or access block" },
                        { status: "expired", text: "Explicit expired/invalid evidence" },
                        { status: "error", text: "Timeout, loop, or upstream failure" },
                      ].map((row) => (
                        <div key={row.status} className="flex items-center gap-2.5">
                          <StatusBadge status={row.status} size="sm" />
                          <span className="text-[10.5px] text-muted">{row.text}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-lime/15 bg-lime/[0.035] p-4">
                    <p className="flex items-center gap-2 text-[11px] font-semibold text-lime">
                      <ShieldCheck size={13} /> Never a fake success
                    </p>
                    <p className="mt-1.5 text-[10px] leading-relaxed text-[#b6c49a]">
                      If a destination cannot be proven without executing JavaScript or completing a
                      challenge, the result says so. That is a feature, not a failure.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <span className="chip"><Zap size={9} /> streaming NDJSON</span>
                    <span className="chip"><Lock size={9} /> token redaction</span>
                    <span className="chip"><Database size={9} /> optional Postgres</span>
                  </div>
                  {storagePersistent === false ? (
                    <p className="text-[9.5px] leading-relaxed text-dim">
                      History is currently non-persistent. Configure DATABASE_URL in Vercel to keep
                      runs across cold starts.
                    </p>
                  ) : null}
                  <Link href="/settings" className="inline-flex items-center gap-1 text-[10.5px] text-muted hover:text-lime">
                    Review configuration <ChevronRight size={12} />
                  </Link>
                </div>
              </div>
            </section>
          ) : null}

          {status === "done" && result ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 px-1 text-[10px] text-dim">
              <span>{pluralize(result.stats.stageCount, "stage")} recorded</span>
              <span>·</span>
              <span>{pluralize(result.stats.redirectCount, "redirect")} followed</span>
              <span>·</span>
              <Link href={`/history/${result.id}`} className="inline-flex items-center gap-1 text-muted hover:text-lime">
                Open stored record <ArrowRight size={12} />
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function AnalyzerPage() {
  return (
    <Suspense
      fallback={
        <div className="panel flex min-h-[50vh] items-center justify-center p-10">
          <div className="flex flex-col items-center gap-3 text-dim">
            <Loader2 size={20} className="animate-spin text-lime" />
            <p className="font-mono text-[10px]">loading analyzer…</p>
          </div>
        </div>
      }
    >
      <AnalyzerContent />
    </Suspense>
  );
}
