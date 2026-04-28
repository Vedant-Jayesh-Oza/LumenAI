/**
 * Shared helper to populate the active sprint in localStorage for a given
 * project. Tries the cached sprint first, falls back to the project's most
 * recent sprint. Best-effort — failures are swallowed so the UI degrades to
 * "No sprint yet" rather than blocking navigation.
 */
import { api, ApiError } from "@/lib/api";
import {
  SPRINT_ID_KEY,
  SPRINT_NAME_KEY,
  SPRINT_NORTH_KEY,
  SPRINT_OKRS_KEY,
  SPRINT_CONTEXT_EVENT,
  persistSprintToStorage,
} from "@/lib/sprintContext";
import type { Sprint } from "@/types";

function clearSprintStorage(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(SPRINT_ID_KEY);
  window.localStorage.removeItem(SPRINT_NAME_KEY);
  window.localStorage.removeItem(SPRINT_NORTH_KEY);
  window.localStorage.removeItem(SPRINT_OKRS_KEY);
  window.dispatchEvent(new Event(SPRINT_CONTEXT_EVENT));
}

export async function ensureSprintForProject(projectId: string): Promise<void> {
  if (typeof window === "undefined") return;
  const cachedSprintId = window.localStorage.getItem(SPRINT_ID_KEY);
  if (cachedSprintId) {
    try {
      const sprint = await api.get<Sprint>(`/sprints/${cachedSprintId}`);
      if (sprint.project_id === projectId) {
        persistSprintToStorage(sprint);
        return;
      }
      clearSprintStorage();
    } catch (err) {
      // Drop the cached sprint on any failure (404 or otherwise) and fall
      // through to the project-scoped lookup.
      void err;
      clearSprintStorage();
    }
  }
  try {
    const sprints = await api.get<Sprint[]>(`/projects/${projectId}/sprints`);
    if (sprints.length > 0) {
      persistSprintToStorage(sprints[0]);
    }
  } catch (err) {
    if (err instanceof ApiError) {
      // best-effort
    }
  }
}
