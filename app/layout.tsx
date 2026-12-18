import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

// A per-request CSP nonce means every page is rendered per request (a cached page would carry a stale nonce).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Travex — Livestock Intelligence",
    template: "%s · Travex",
  },
  description:
    "Enterprise IoT livestock tracking, virtual fencing and herd telemetry for multi-tenant operations.",
};

export const viewport: Viewport = {
  themeColor: "#020617",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`dark ${GeistSans.variable} ${GeistMono.variable}`}
    >
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        {children}
      </body>
    </html>
  );
}
