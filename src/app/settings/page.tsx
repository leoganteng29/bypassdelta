"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Check,
  Database,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
  Timer,
  Zap,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { fetchApi } from "@/lib/client-api";
import type { HealthApiData } from "@/lib/api-types";
import { cn, formatBytes, formatDuration } from "@/lib/format";

function Card({
  title,
  icon: Icon,
  children,
  action,
  id,
}: {
  title: string;
  icon: typeof SettingsIcon;
  children: React.ReactNode;
  action?: React.ReactNode;
  id?: string;
}) {
  return (
    <section id={id} className="panel reveal overflow-hidden scroll-mt-6">
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-muted">
            <Icon size={13.5} />
          </span>
          <h2 className="text-[12.5px] font-semibold text-white">{title}</h2>
        </div>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}

function ConfigRow({
  label,
  value,
  hint,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/[0.05] py-2.5 first:pt-0 last:border-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-[#d6dfe8]">{label}</p>
        {hint ? <p className="mt-0.5 text-[9.5px] leading-relaxed text-dim">{hint}</p> : null}
      </div>
      <span className="shrink-0 text-right font-mono text-[10.5px] text-muted">{value}</span>
    </div>
  );
}

function EnvRow({
  name,
  configured,
  required,
  hint,
}: {
  name: string;
  configured: boolean;
  required?: boolean;
  hint: string;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-white/[0.05] py-2.5 first:pt-0 last:border-0 last:pb-0">
      <span
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
          configured
            ? "border-good/30 bg-good/10 text-good"
            : required
              ? "border-danger/30 bg-danger/10 text-danger"
              : "border-warn/30 bg-warn/10 text-warn",
        )}
      >
        {configured ? <Check size={9} strokeWidth={3} /> : <AlertTriangle size={9} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <code className="font-mono text-[10.5px] text-[#d6dfe8]">{name}</code>
          <span
            className={cn(
              "font-mono text-[8.5px] uppercase tracking-[0.1em]",
              configured ? "text-good" : required ? "text-danger" : "text-warn",
            )}
          >
            {configured ? "set" : required ? "missing" : "optional"}
          </span>
        </div>
        <p className="mt-0.5 text-[9.5px] leading-relaxed text-dim">{hint}</p>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const [health, setHealth] = useState<HealthApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setHealth(await fetchApi<HealthApiData>("/api/health"));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Health check failed.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const config = health?.config;
  const storage = health?.storage;
  const persistent = storage?.persistent ?? false;

  const readiness = [
    {
      label: "Next.js App Router + Node runtime",
      ok: Boolean(health),
      detail: "Route handlers run on Vercel Functions; no external backend.",
    },
    {
      label: "No browser automation",
      ok: true,
      detail: "No Playwright, Chromium, or persistent browser process is included.",
    },
    {
      label: "No persistent filesystem dependency",
      ok: true,
      detail: "History uses Postgres when configured, otherwise a warmed-instance memory store.",
    },
    {
      label: "Domain allowlist enforced",
      ok: Boolean(config && config.allowedDomains.length > 0),
      detail: config ? `${config.allowedDomains.length} allowlist entries loaded.` : "Checking configuration.",
    },
    {
      label: "Durable history",
      ok: persistent,
      detail: persistent
        ? "DATABASE_URL is configured and reachable."
        : "Add DATABASE_URL to keep runs across cold starts.",
    },
    {
      label: "APP_URL configured",
      ok: Boolean(config?.appUrl),
      detail: "Used for same-origin checks. Recommended in production.",
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Configuration"
        title="Environment-managed. No source edits."
        description="Production settings live in Vercel Environment Variables. This page is read-only by design; changing configuration requires a redeploy."
        actions={
          <>
            <button type="button" onClick={load} className="btn-ghost" disabled={loading}>
              <RefreshCw size={14} className={loading ? "animate-spin" : undefined} /> Refresh
            </button>
            <Link href="/analyzer" className="btn-primary">
              <Zap size={14} /> Open analyzer
            </Link>
          </>
        }
      />

      {error ? (
        <div className="panel border-danger/20 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle size={16} className="mt-0.5 text-danger" />
            <div>
              <p className="text-[12.5px] font-semibold text-white">Health check failed</p>
              <p className="mt-1 text-[11.5px] text-muted">{error}</p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
        <Card
          title="Service status"
          icon={Activity}
          action={
            <span
              className={cn(
                "chip",
                health?.status === "ok"
                  ? "border-good/25 bg-good/[0.07] text-good"
                  : "border-warn/25 bg-warn/[0.07] text-warn",
              )}
            >
              {loading ? <Loader2 size={9} className="animate-spin" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
              {loading ? "checking" : (health?.status ?? "unknown")}
            </span>
          }
        >
          <div className="space-y-3">
            {health
              ? Object.entries(health.checks).map(([name, check]) => (
                  <div key={name} className="flex items-start gap-3">
                    <span
                      className={cn(
                        "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                        check.status === "pass"
                          ? "border-good/25 bg-good/[0.08] text-good"
                          : check.status === "warn"
                            ? "border-warn/25 bg-warn/[0.08] text-warn"
                            : "border-danger/25 bg-danger/[0.08] text-danger",
                      )}
                    >
                      {check.status === "pass" ? <Check size={10} /> : <AlertTriangle size={10} />}
                    </span>
                    <div>
                      <p className="text-[11px] font-medium capitalize text-[#d6dfe8]">{name}</p>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-dim">{check.detail}</p>
                    </div>
                  </div>
                ))
              : [0, 1, 2].map((index) => (
                  <div key={index} className="h-8 animate-pulse rounded-lg bg-white/[0.03]" />
                ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-4">
            {[
              { label: "Version", value: health?.version ?? "—" },
              { label: "Region", value: config?.region ?? "local" },
              { label: "Commit", value: config?.commit ?? "—" },
              { label: "Uptime", value: health ? `${health.uptimeSeconds}s` : "—" },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-[9px] uppercase tracking-[0.11em] text-dim">{item.label}</p>
                <p className="mt-1 font-mono text-[10.5px] text-white">{item.value}</p>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="Storage"
          icon={Database}
          id="storage"
          action={
            <span
              className={cn(
                "chip",
                persistent
                  ? "border-good/25 bg-good/[0.07] text-good"
                  : "border-warn/25 bg-warn/[0.07] text-warn",
              )}
            >
              {persistent ? "persistent" : "memory"}
            </span>
          }
        >
          <p className="text-[11.5px] leading-relaxed text-muted">
            {storage?.detail ?? "Storage status is loading."}
          </p>

          {!persistent ? (
            <div className="mt-3 rounded-xl border border-warn/15 bg-warn/[0.04] p-3">
              <p className="text-[10.5px] font-medium text-warn">Enable durable history</p>
              <ol className="mt-2 space-y-1.5 text-[10px] leading-relaxed text-[#bfb49d]">
                <li>1. Add a Vercel Postgres or Neon database to the project.</li>
                <li>2. Set <code className="font-mono text-warn">DATABASE_URL</code> in all environments.</li>
                <li>3. Redeploy so Functions receive the new variable.</li>
                <li>4. The table and indexes are created automatically on first use.</li>
              </ol>
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-good/15 bg-good/[0.035] p-3">
              <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-good">
                <Check size={11} /> History survives cold starts
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-[#a9c4b3]">
                Results are written to the <code className="font-mono">delta_analyses</code> table.
                Large result JSON is stored as JSONB.
              </p>
            </div>
          )}

          <div className="mt-4 border-t border-white/[0.06] pt-3">
            <ConfigRow
              label="Driver"
              value={storage?.driver ?? config?.storageDriver ?? "—"}
              hint="auto selects Postgres when DATABASE_URL is present"
            />
            <ConfigRow label="Connection" value={storage?.connected ? "reachable" : "unknown"} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Analyzer limits" icon={Timer}>
          <ConfigRow
            label="Per-request timeout"
            value={health ? formatDuration(health.limits.requestTimeoutMs) : "—"}
            hint="REQUEST_TIMEOUT"
          />
          <ConfigRow
            label="Total analysis budget"
            value={health ? formatDuration(health.limits.analysisBudgetMs) : "—"}
            hint="ANALYSIS_TIME_BUDGET"
          />
          <ConfigRow
            label="Max redirects"
            value={health ? String(health.limits.maxRedirects) : "—"}
            hint="MAX_REDIRECTS"
          />
          <ConfigRow
            label="Max response bytes"
            value={health ? formatBytes(health.limits.maxResponseBytes) : "—"}
            hint="MAX_RESPONSE_BYTES"
          />
          <ConfigRow
            label="Rate limit"
            value={health ? `${config?.maxRequestsPerMinute ?? "—"}/min` : "—"}
            hint="Best-effort per Function instance"
          />
          <ConfigRow
            label="Static bundle scan"
            value={config?.clientBundleScan ? "enabled" : "disabled"}
            hint="Text-only; JavaScript is never executed"
          />
        </Card>

        <Card title="Environment variables" icon={KeyRound}>
          <div className="space-y-0">
            <EnvRow
              name="APP_URL"
              configured={Boolean(config?.environment.appUrl)}
              hint="Public origin used for same-origin checks."
            />
            <EnvRow
              name="DATABASE_URL"
              configured={Boolean(config?.environment.database)}
              hint="Postgres connection string. POSTGRES_URL is also read."
            />
            <EnvRow
              name="ALLOWED_DOMAINS"
              configured={Boolean(config?.environment.allowedDomains)}
              hint="Comma-separated allowlist with optional *.wildcards."
            />
            <EnvRow
              name="MAX_REQUESTS_PER_MINUTE"
              configured={Boolean(config)}
              hint="Per-instance sliding window limit."
            />
            <EnvRow
              name="REQUEST_TIMEOUT"
              configured={Boolean(config)}
              hint="Milliseconds; clamped to 1s–30s."
            />
            <EnvRow
              name="MAX_REDIRECTS"
              configured={Boolean(config)}
              hint="Clamped to 0–20 redirects."
            />
          </div>

          <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/25 p-3">
            <p className="micro">Vercel dashboard path</p>
            <p className="mt-1.5 font-mono text-[9.5px] leading-relaxed text-muted">
              Project → Settings → Environment Variables
            </p>
            <p className="mt-2 text-[9.5px] leading-relaxed text-dim">
              Add each variable to Production, Preview, and Development as needed. Environment
              changes only reach Functions after a new deployment.
            </p>
            <a
              href="https://vercel.com/docs/projects/environment-variables"
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-[10px] text-lime hover:text-white"
            >
              Vercel docs <ExternalLink size={10} />
            </a>
          </div>
        </Card>
      </div>

      <Card title="Destination allowlist" icon={Globe}>
        <div className="flex flex-wrap gap-1.5">
          {(config?.allowedDomains ?? []).map((domain) => (
            <span key={domain} className="chip border-lime/20 bg-lime/[0.05] text-lime/90">
              {domain}
            </span>
          ))}
          {!config ? <span className="text-[11px] text-dim">Loading…</span> : null}
        </div>
        <p className="mt-3 text-[10.5px] leading-relaxed text-dim">
          Every input URL and every redirect hop must match this list. The SSRF guard still rejects
          private, loopback, link-local, and metadata addresses even if a domain is allowlisted.
          Use <code className="font-mono text-muted">*.example.com</code> for subdomains.
        </p>
      </Card>

      <Card title="Deployment readiness" icon={Server}>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {readiness.map((item) => (
            <div
              key={item.label}
              className={cn(
                "flex items-start gap-3 rounded-xl border p-3",
                item.ok
                  ? "border-white/[0.06] bg-white/[0.02]"
                  : "border-warn/20 bg-warn/[0.035]",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border",
                  item.ok
                    ? "border-good/25 bg-good/[0.08] text-good"
                    : "border-warn/25 bg-warn/[0.08] text-warn",
                )}
              >
                {item.ok ? <Check size={10} /> : <AlertTriangle size={10} />}
              </span>
              <div>
                <p className="text-[10.5px] font-medium text-[#d6dfe8]">{item.label}</p>
                <p className="mt-0.5 text-[9.5px] leading-relaxed text-dim">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-xl border border-ice/15 bg-ice/[0.035] p-3">
          <p className="flex items-center gap-1.5 text-[10.5px] font-medium text-ice">
            <ShieldCheck size={12} /> After changing any environment variable
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-[#a4bfc4]">
            Trigger a redeploy (Vercel does not hot-reload Function environment variables). Then
            verify <code className="font-mono">GET /api/health</code> and run one analyzer request
            against a controlled URL.
          </p>
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Safety boundaries" icon={Lock}>
          <ul className="space-y-2.5">
            {[
              "No CAPTCHA, Turnstile, hCaptcha, or reCAPTCHA solving.",
              "No login, paywall, or access-control bypass.",
              "No token decryption, guessing, or forgery.",
              "No cookie/session collection or replay.",
              "No private IP, localhost, or cloud metadata access.",
              "No JavaScript execution or persistent browser.",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-[11px] leading-relaxed text-muted">
                <ShieldCheck size={12} className="mt-0.5 shrink-0 text-lime" />
                {item}
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Vercel compatibility" icon={SettingsIcon}>
          <ul className="space-y-2.5">
            {[
              "Next.js App Router with Node.js Route Handlers.",
              "Fetch-based HTTP engine; no Chromium or native browser dependency.",
              "Streaming NDJSON for live progress; polling for stored records.",
              "No background workers and no localhost dependency.",
              "History via Postgres when provided; safe memory fallback otherwise.",
              "Security headers and CSP applied from next.config.ts.",
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-[11px] leading-relaxed text-muted">
                <Check size={12} className="mt-0.5 shrink-0 text-good" />
                {item}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
