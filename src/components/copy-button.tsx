"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/format";

export function CopyButton({
  value,
  label = "Copy",
  copiedLabel = "Copied",
  className,
  disabled,
}: {
  value: string;
  label?: string;
  copiedLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
      window.setTimeout(() => setState("idle"), 1600);
    } catch {
      setState("error");
      window.setTimeout(() => setState("idle"), 2000);
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      disabled={disabled}
      className={cn("btn-ghost", className)}
      aria-live="polite"
    >
      {state === "copied" ? (
        <Check size={13} className="text-good" />
      ) : (
        <Copy size={13} />
      )}
      {state === "copied" ? copiedLabel : state === "error" ? "Copy failed" : label}
    </button>
  );
}
