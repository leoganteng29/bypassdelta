import { cn } from "@/lib/format";

export function Logo({
  size = 34,
  className,
  showWordmark = true,
}: {
  size?: number;
  className?: string;
  showWordmark?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span
        className="relative inline-flex shrink-0 items-center justify-center rounded-[11px] border border-lime/20 bg-lime/[0.07]"
        style={{ width: size, height: size }}
      >
        <svg
          viewBox="0 0 40 40"
          width={size * 0.62}
          height={size * 0.62}
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M20 4.5 36 34.5H4Z"
            stroke="#c9f24e"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M20 14.5 27.4 28H12.6Z" fill="#c9f24e" />
          <circle cx="31.5" cy="9" r="2.1" fill="#72e6ef" />
        </svg>
      </span>
      {showWordmark ? (
        <span className="flex flex-col leading-none">
          <span className="text-[13.5px] font-semibold tracking-[-0.015em] text-white">
            Delta Key
          </span>
          <span className="mt-1 text-[9px] font-medium uppercase tracking-[0.22em] text-dim">
            Auto Flow
          </span>
        </span>
      ) : null}
    </span>
  );
}
