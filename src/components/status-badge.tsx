import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  Clock,
  Loader2,
  X,
} from "lucide-react";
import { cn, metaFor } from "@/lib/format";

const icons: Record<string, typeof Check> = {
  complete: Check,
  ok: Check,
  needs_user_action: AlertTriangle,
  blocked: Ban,
  expired: Clock,
  error: X,
  running: Loader2,
  redirect: ArrowRight,
};

export function StatusBadge({
  status,
  size = "md",
  dotOnly = false,
  className,
}: {
  status: string;
  size?: "sm" | "md";
  dotOnly?: boolean;
  className?: string;
}) {
  const meta = metaFor(status);
  const Icon = icons[status] ?? Clock;

  if (dotOnly) {
    return (
      <span
        className={cn("inline-block rounded-full", meta.dot, size === "sm" ? "h-1.5 w-1.5" : "h-2 w-2", className)}
        aria-label={meta.label}
      />
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-medium",
        meta.bg,
        meta.border,
        meta.text,
        size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-1 text-[11px]",
        className,
      )}
    >
      <Icon
        size={size === "sm" ? 10 : 11}
        strokeWidth={2.2}
        className={status === "running" ? "animate-spin" : undefined}
      />
      {meta.label}
    </span>
  );
}

export function StatusDot({ status, className }: { status: string; className?: string }) {
  const meta = metaFor(status);
  return (
    <span className={cn("inline-flex items-center gap-1.5", meta.text, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      <span className="text-[10px] font-medium uppercase tracking-[0.12em]">{meta.label}</span>
    </span>
  );
}
