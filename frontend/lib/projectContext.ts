/**
 * Active project storage (mirrors `sprintContext.ts` for sprints).
 * The frontend keeps the active project_id in `localStorage` under
 * `lumen.project_id` (the IL checkpoint refers to it as `active_project_id`).
 */
import type { Project } from "@/types";

export const PROJECT_ID_KEY = "lumen.project_id";
export const PROJECT_NAME_KEY = "lumen.project_name";

export const PROJECT_CONTEXT_EVENT = "lumen-project-updated";

export function readActiveProjectId(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage.getItem(PROJECT_ID_KEY);
}

export function readActiveProjectName(): string {
  if (typeof window === "undefined") {
    return "";
  }
  return window.localStorage.getItem(PROJECT_NAME_KEY) ?? "";
}

export function persistActiveProject(project: Pick<Project, "id" | "name">): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(PROJECT_ID_KEY, project.id);
  window.localStorage.setItem(PROJECT_NAME_KEY, project.name ?? "");
  window.dispatchEvent(new Event(PROJECT_CONTEXT_EVENT));
}

export function clearActiveProject(): void {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(PROJECT_ID_KEY);
  window.localStorage.removeItem(PROJECT_NAME_KEY);
  window.dispatchEvent(new Event(PROJECT_CONTEXT_EVENT));
}
