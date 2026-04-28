"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AppShell } from "@/components/layout/AppShell";
import { api, ApiError } from "@/lib/api";
import { getToken, getUser, setUser } from "@/lib/auth";
import {
  PROJECT_CONTEXT_EVENT,
  clearActiveProject,
  persistActiveProject,
  readActiveProjectId,
} from "@/lib/projectContext";
import { ensureSprintForProject } from "@/lib/sprintResolve";
import type { Project } from "@/types";

const PROJECT_HOME_ROUTES = new Set(["/projects", "/projects/new"]);

function pathExempt(pathname: string): boolean {
  if (pathname === "/login") return true;
  if (PROJECT_HOME_ROUTES.has(pathname)) return true;
  if (pathname.startsWith("/settings")) return true;
  return pathname.startsWith("/projects/");
}

type AppLayoutProps = { children: ReactNode };

export default function AppLayout({ children }: AppLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [resolving, setResolving] = useState<boolean>(!pathExempt(pathname));
  const lastResolvedRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!getToken()) {
      router.replace("/login");
      return;
    }

    // Mandatory product gate: every authenticated user must complete
    // M0 product setup before entering the app shell.
    const cachedUser = getUser();
    if (cachedUser && !cachedUser.has_product) {
      router.replace("/onboarding");
      return;
    }

    if (pathExempt(pathname)) {
      setResolving(false);
      return;
    }

    const projectId = readActiveProjectId();
    if (!projectId) {
      router.replace("/projects");
      return;
    }

    if (lastResolvedRef.current === projectId) {
      setResolving(false);
      return;
    }

    setResolving(true);
    void (async () => {
      try {
        const project = await api.get<Project>(`/projects/${projectId}`);
        persistActiveProject(project);
        lastResolvedRef.current = project.id;
        await ensureSprintForProject(project.id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          clearActiveProject();
          router.replace("/projects");
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        if (err instanceof ApiError && err.status === 409) {
          // Backend says no product yet — sync local cache and redirect.
          if (cachedUser) setUser({ ...cachedUser, has_product: false });
          router.replace("/onboarding");
          return;
        }
      } finally {
        setResolving(false);
      }
    })();
  }, [pathname, router]);

  // Refresh resolved project_id when localStorage changes elsewhere
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (): void => {
      lastResolvedRef.current = null;
    };
    window.addEventListener(PROJECT_CONTEXT_EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(PROJECT_CONTEXT_EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, []);

  if (resolving) {
    return (
      <AppShell>
        <div className="flex h-[60vh] items-center justify-center text-muted">
          <div className="flex items-center gap-3">
            <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />
            <span className="text-sm">Loading project…</span>
          </div>
        </div>
      </AppShell>
    );
  }

  return <AppShell>{children}</AppShell>;
}
