export type StatusTone = {
  label: string;
  text: string;
  bg: string;
  border: string;
  dot: string;
  description: string;
};

export const statusMeta: Record<string, StatusTone> = {
  complete: {
    label: "Complete",
    text: "text-good",
    bg: "bg-good/10",
    border: "border-good/25",
    dot: "bg-good",
    description: "A terminal HTTP response was reached.",
  },
  needs_user_action: {
    label: "Needs user action",
    text: "text-warn",
    bg: "bg-warn/10",
    border: "border-warn/25",
    dot: "bg-warn",
    description: "A human verification, login, or client-side step is required.",
  },
  blocked: {
    label: "Blocked",
    text: "text-danger",
    bg: "bg-danger/10",
    border: "border-danger/25",
    dot: "bg-danger",
    description: "The destination or response was blocked by a safety rule.",
  },
  expired: {
    label: "Expired",
    text: "text-[#f2a65a]",
    bg: "bg-[#f2a65a]/10",
    border: "border-[#f2a65a]/25",
    dot: "bg-[#f2a65a]",
    description: "The upstream explicitly indicated the link is invalid.",
  },
  error: {
    label: "Error",
    text: "text-danger",
    bg: "bg-danger/10",
    border: "border-danger/25",
    dot: "bg-danger",
    description: "The analysis could not finish.",
  },
  running: {
    label: "Running",
    text: "text-ice",
    bg: "bg-ice/10",
    border: "border-ice/25",
    dot: "bg-ice",
    description: "The analysis is currently in progress.",
  },
  ok: {
    label: "OK",
    text: "text-good",
    bg: "bg-good/10",
    border: "border-good/25",
    dot: "bg-good",
    description: "No problem detected at this stage.",
  },
  redirect: {
    label: "Redirect",
    text: "text-ice",
    bg: "bg-ice/10",
    border: "border-ice/25",
    dot: "bg-ice",
    description: "The flow continued to another URL.",
  },
};

export function metaFor(status: string): StatusTone {
  return statusMeta[status] ?? statusMeta.error;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

export function formatRelative(value: string | null | undefined): string {
  if (!value) return "—";
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "—";
  const seconds = Math.round((Date.now() - timestamp) / 1000);
  if (seconds < 45) return "just now";
  if (seconds < 90) return "1 min ago";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return formatDateTime(value);
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function shortenUrl(value: string | null | undefined, max = 72): string {
  if (!value) return "—";
  if (value.length <= max) return value;
  return `${value.slice(0, Math.floor(max * 0.62))}…${value.slice(-Math.floor(max * 0.28))}`;
}

export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
