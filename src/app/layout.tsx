import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/app-shell";

export const metadata: Metadata = {
  title: {
    default: "Delta Key Auto Flow",
    template: "%s · Delta Key Auto Flow",
  },
  description:
    "Vercel-native analyzer for Delta Key / Platoboost URL flows. Observes redirects and page stages without bypassing CAPTCHA, login, or access controls.",
  applicationName: "Delta Key Auto Flow",
  robots: { index: false, follow: false },
  icons: {
    icon: [
      {
        url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath d='M16 3 30 29H2Z' fill='%23c9f24e'/%3E%3Cpath d='M16 12l6.5 12h-13Z' fill='%2305070a'/%3E%3C/svg%3E",
      },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#05070a",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
