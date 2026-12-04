"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  History,
  LayoutDashboard,
  ScanSearch,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/format";

const navItems = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/analyzer", label: "Analyzer", icon: ScanSearch },
  { href: "/history", label: "History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="relative min-h-screen">
      <div className="atmosphere" aria-hidden="true" />
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-lime focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-black"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[258px] flex-col border-r border-white/[0.06] bg-[#05070a]/80 px-5 py-6 backdrop-blur-xl lg:flex">
        <Link href="/" aria-label="Delta Key Auto Flow dashboard" className="px-1">
          <Logo size={38} />
        </Link>

        <nav className="mt-10 flex flex-col gap-1.5" aria-label="Primary">
          <p className="micro mb-2 px-3">Workspace</p>
          {navItems.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors",
                  active
                    ? "bg-white/[0.055] text-white"
                    : "text-muted hover:bg-white/[0.035] hover:text-white",
                )}
              >
                {active ? (
                  <span className="absolute left-0 top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-lime" />
                ) : null}
                <Icon
                  size={16}
                  strokeWidth={1.8}
                  className={active ? "text-lime" : "text-dim group-hover:text-muted"}
                />
                {item.label}
                {item.href === "/analyzer" ? (
                  <span className="ml-auto rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-dim">
                    NEW
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto space-y-4">
          <div className="panel-flat p-4">
            <div className="flex items-center gap-2">
              <ShieldCheck size={14} className="text-lime" />
              <span className="text-[11px] font-semibold text-white">Safety boundary</span>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-dim">
              No CAPTCHA solving, no login bypass, no forged tokens. Analysis stops when human
              action is required.
            </p>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="font-mono text-[10px] text-dim">v1.0.0</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-dim">
              <span className="h-1.5 w-1.5 rounded-full bg-good" />
              Vercel Node
            </span>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.06] bg-[#05070a]/80 px-5 backdrop-blur-xl lg:hidden">
        <Link href="/" aria-label="Delta Key Auto Flow dashboard">
          <Logo size={32} />
        </Link>
        <span className="chip">
          <span className="h-1.5 w-1.5 rounded-full bg-good" />
          Vercel
        </span>
      </header>

      <main id="main" className="relative z-10 pb-28 lg:pl-[258px] lg:pb-10">
        <div className="mx-auto w-full max-w-[1420px] px-5 py-7 sm:px-7 lg:px-10 lg:py-10">
          {children}
        </div>
      </main>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#06090d]/92 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-between">
          {navItems.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-[64px] flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-[10px] font-medium",
                  active ? "text-lime" : "text-dim",
                )}
              >
                <Icon size={19} strokeWidth={active ? 2.1 : 1.7} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
