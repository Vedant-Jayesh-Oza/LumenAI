"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LogOut } from "lucide-react";

import { clearSession, getUser } from "@/lib/auth";
import {
  PROJECT_CONTEXT_EVENT,
  PROJECT_NAME_KEY,
  readActiveProjectName,
} from "@/lib/projectContext";
import { Button } from "@/components/ui/Button";

const ROUTE_TITLES: Record<string, string> = {
  "/projects": "Projects",
  "/projects/new": "New Project",
  "/upload": "Upload",
  "/synthesis": "Synthesis",
  "/features": "Features",
  "/pipeline": "Pipeline",
  "/comms": "Comms",
  "/handoff": "Handoff",
  "/settings/prompts": "Settings · Prompts",
  "/settings/tone": "Settings · Tone & RICE",
  "/settings/product": "Settings · Product",
};

function deriveTitle(pathname: string): string {
  if (pathname.startsWith("/spec/")) return "Spec";
  return ROUTE_TITLES[pathname] ?? "Workspace";
}

function initials(name?: string): string {
  if (!name) return "U";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "U";
}

export function Topbar() {
  const router = useRouter();
  const pathname = usePathname();
  const user = getUser();
  const [projectTitle, setProjectTitle] = useState("");

  const refreshProject = useCallback(
    () => setProjectTitle(readActiveProjectName()),
    []
  );

  useEffect(() => {
    refreshProject();
  }, [refreshProject]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent): void => {
      if (e.key === PROJECT_NAME_KEY || e.key === null) refreshProject();
    };
    window.addEventListener(PROJECT_CONTEXT_EVENT, refreshProject);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PROJECT_CONTEXT_EVENT, refreshProject);
      window.removeEventListener("storage", onStorage);
    };
  }, [refreshProject]);

  const title = useMemo(() => deriveTitle(pathname), [pathname]);

  const handleLogout = (): void => {
    clearSession();
    router.push("/login");
  };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-bg/80 px-6 backdrop-blur supports-[backdrop-filter]:bg-bg/70">
      {/* Breadcrumbs / project context */}
      <div className="flex min-w-0 items-center gap-3">
        <h2 className="font-serif text-[15px] font-medium tracking-tight text-heading">
          {title}
        </h2>
        {projectTitle && (
          <>
            <span aria-hidden className="text-border-2">
              ·
            </span>
            <span className="truncate text-[12.5px] font-medium text-body">
              {projectTitle}
            </span>
          </>
        )}
      </div>

      {/* User cluster */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex items-center gap-2 rounded-full border border-border bg-surface/60 py-1 pl-1 pr-3">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10 text-[10.5px] font-semibold uppercase text-primary">
            {initials(user?.name)}
          </span>
          <span className="text-[12.5px] font-medium text-body">
            {user?.name ?? "Demo User"}
          </span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={handleLogout}
          iconLeft={<LogOut className="h-3.5 w-3.5" />}
          aria-label="Log out"
        >
          Logout
        </Button>
      </div>
    </header>
  );
}
