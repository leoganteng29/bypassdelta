import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/format";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-16 text-center", className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.08] bg-white/[0.03] text-dim">
        <Icon size={20} strokeWidth={1.6} />
      </span>
      <p className="mt-4 text-[14px] font-medium text-white">{title}</p>
      <p className="mt-1.5 max-w-sm text-[12px] leading-relaxed text-dim">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
