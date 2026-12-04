import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/format";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("reveal flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0">
        <p className="micro flex items-center gap-2">
          <span className="h-1 w-1 rounded-full bg-lime" />
          {eyebrow}
        </p>
        <h1 className="mt-3 text-balance text-[clamp(1.7rem,4vw,2.6rem)] font-semibold leading-[1.05] tracking-[-0.04em] text-white">
          {title}
        </h1>
        {description ? (
          <p className="mt-3 max-w-2xl text-pretty text-[13.5px] leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  accent = "neutral",
  delay = 0,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon: LucideIcon;
  accent?: "neutral" | "lime" | "ice" | "warn" | "danger" | "good";
  delay?: number;
}) {
  const accents: Record<string, string> = {
    neutral: "text-muted bg-white/[0.04] border-white/[0.08]",
    lime: "text-lime bg-lime/[0.08] border-lime/20",
    ice: "text-ice bg-ice/[0.08] border-ice/20",
    warn: "text-warn bg-warn/[0.08] border-warn/20",
    danger: "text-danger bg-danger/[0.08] border-danger/20",
    good: "text-good bg-good/[0.08] border-good/20",
  };

  return (
    <div
      className="panel reveal group p-5 transition-colors hover:border-white/[0.13]"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-dim">{label}</p>
        <span className={cn("inline-flex h-8 w-8 items-center justify-center rounded-[10px] border", accents[accent])}>
          <Icon size={14} strokeWidth={1.9} />
        </span>
      </div>
      <p className="mt-4 font-mono text-[2rem] leading-none tracking-[-0.05em] text-white">
        {value}
      </p>
      {hint ? <p className="mt-2.5 text-[11px] leading-relaxed text-dim">{hint}</p> : null}
    </div>
  );
}
