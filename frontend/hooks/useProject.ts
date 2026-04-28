"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { api, ApiError } from "@/lib/api";
import {
  PROJECT_CONTEXT_EVENT,
  clearActiveProject,
  persistActiveProject,
  readActiveProjectId,
} from "@/lib/projectContext";
import type { Project } from "@/types";

export type UseProjectResult = {
  projectId: string | null;
  project: Project | null;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
};

export function useProject(): UseProjectResult {
  const [projectId, setProjectId] = useState<string | null>(() =>
    readActiveProjectId(),
  );
  const [project, setProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchProject = useCallback(
    async (id: string | null): Promise<void> => {
      if (!id) {
        setProject(null);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setError(null);
      try {
        const next = await api.get<Project>(`/projects/${id}`);
        setProject(next);
        persistActiveProject(next);
      } catch (err) {
        const e =
          err instanceof Error ? err : new Error("Failed to load project");
        setError(e);
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          // Cached project ID does not belong to the current user (or no
          // longer exists). Wipe it so the breadcrumb / hooks don't keep
          // surfacing prior-session context.
          setProject(null);
          setProjectId(null);
          clearActiveProject();
        }
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void fetchProject(projectId);
  }, [projectId, fetchProject]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handler = (): void => setProjectId(readActiveProjectId());
    window.addEventListener(PROJECT_CONTEXT_EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(PROJECT_CONTEXT_EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, []);

  const refresh = useCallback(
    () => fetchProject(projectId),
    [fetchProject, projectId],
  );

  return useMemo(
    () => ({ projectId, project, isLoading, error, refresh }),
    [projectId, project, isLoading, error, refresh],
  );
}
