"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { api, ApiError } from "@/lib/api";
import { readActiveProjectId } from "@/lib/projectContext";
import {
  SPRINT_CONTEXT_EVENT,
  SPRINT_ID_KEY,
  persistSprintToStorage,
  readSprintNameFromStorage,
} from "@/lib/sprintContext";
import type { Sprint } from "@/types";

function readActiveSprintId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(SPRINT_ID_KEY);
}

export type UseSprintResult = {
  sprintId: string | null;
  sprint: Sprint | null;
  hasSprint: boolean;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
};

export function useSprint(projectIdArg?: string | null): UseSprintResult {
  const [projectId, setProjectId] = useState<string | null>(
    () => projectIdArg ?? readActiveProjectId(),
  );
  const [sprintId, setSprintId] = useState<string | null>(() =>
    readActiveSprintId(),
  );
  const [sprint, setSprint] = useState<Sprint | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  // External arg always wins for project_id changes from a parent
  useEffect(() => {
    if (projectIdArg !== undefined) {
      setProjectId(projectIdArg);
    }
  }, [projectIdArg]);

  // Listen for cross-component project/sprint changes
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onChange = (): void => {
      if (projectIdArg === undefined) {
        setProjectId(readActiveProjectId());
      }
      setSprintId(readActiveSprintId());
    };
    window.addEventListener(SPRINT_CONTEXT_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(SPRINT_CONTEXT_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [projectIdArg]);

  const resolveSprint = useCallback(async (): Promise<void> => {
    setIsLoading(true);
    setError(null);

    try {
      const cachedId = readActiveSprintId();
      if (cachedId) {
        try {
          const fresh = await api.get<Sprint>(`/sprints/${cachedId}`);
          setSprint(fresh);
          setSprintId(fresh.id);
          persistSprintToStorage(fresh);
          return;
        } catch (err) {
          // 404 = stale id; fall back to project lookup
          if (!(err instanceof ApiError) || err.status !== 404) {
            throw err;
          }
        }
      }

      if (!projectId) {
        setSprint(null);
        setSprintId(null);
        return;
      }

      const sprints = await api.get<Sprint[]>(`/projects/${projectId}/sprints`);
      if (sprints.length === 0) {
        setSprint(null);
        setSprintId(null);
        return;
      }
      const latest = sprints[0];
      setSprint(latest);
      setSprintId(latest.id);
      persistSprintToStorage(latest);
    } catch (err) {
      const e =
        err instanceof Error ? err : new Error("Failed to load sprint");
      setError(e);
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void resolveSprint();
  }, [resolveSprint]);

  const refresh = useCallback(() => resolveSprint(), [resolveSprint]);

  return useMemo(
    () => ({
      sprintId: sprint?.id ?? sprintId,
      sprint,
      hasSprint: Boolean(sprint),
      isLoading,
      error,
      refresh,
    }),
    [sprint, sprintId, isLoading, error, refresh],
  );
}

export { readActiveSprintId, readSprintNameFromStorage };
