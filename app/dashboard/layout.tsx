
import type { ReactNode } from "react";

export default function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Dashboard Shell Container */}
      <main className="flex-1">{children}</main>
    </div>
  );
}
