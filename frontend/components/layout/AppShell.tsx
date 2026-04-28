"use client";

import type { ReactNode } from "react";

import { Sidebar } from "@/components/layout/Sidebar";
import { Topbar } from "@/components/layout/Topbar";
import { useSession } from "@/hooks/useSession";

type AppShellProps = { children: ReactNode };

export function AppShell({ children }: AppShellProps) {
  const { isLoading, isAuthenticated } = useSession();

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-bg">
        <div className="flex items-center gap-3 text-muted">
          <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />
          <span className="text-sm">Loading workspace…</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <div className="min-h-screen bg-bg" />;
  }

  return (
    <div className="flex h-screen overflow-hidden bg-bg">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1180px] px-7 py-7">{children}</div>
        </main>
      </div>
    </div>
  );
}
