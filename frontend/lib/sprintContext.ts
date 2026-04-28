import type { Sprint } from "@/types";

export const SPRINT_ID_KEY = "lumen.sprint_id";
export const SPRINT_NAME_KEY = "lumen.sprint_name";
export const SPRINT_NORTH_KEY = "lumen.sprint_north_star";
export const SPRINT_OKRS_KEY = "lumen.sprint_okrs";

export const SPRINT_CONTEXT_EVENT = "lumen-sprint-updated";

export type OkrLens = { key_result: string; target: string };

export function readSprintOkrLens(): {
  name: string;
  north: string;
  okrs: OkrLens[];
} {
  if (typeof window === "undefined") {
    return { name: "", north: "", okrs: [] };
  }
  const name = localStorage.getItem(SPRINT_NAME_KEY) ?? "";
  const north = localStorage.getItem(SPRINT_NORTH_KEY) ?? "";
  try {
    const raw = localStorage.getItem(SPRINT_OKRS_KEY) ?? "[]";
    const okrs = JSON.parse(raw) as OkrLens[];
    return { name, north, okrs: Array.isArray(okrs) ? okrs : [] };
  } catch {
    return { name, north, okrs: [] };
  }
}

export function readSprintNameFromStorage(): string {
  if (typeof window === "undefined") {
    return "";
  }
  return localStorage.getItem(SPRINT_NAME_KEY) ?? "";
}

export function persistSprintToStorage(s: Sprint): void {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.setItem(SPRINT_ID_KEY, s.id);
  localStorage.setItem(SPRINT_NAME_KEY, s.name);
  localStorage.setItem(SPRINT_NORTH_KEY, s.north_star ?? "");
  localStorage.setItem(SPRINT_OKRS_KEY, JSON.stringify(s.okrs ?? []));
  window.dispatchEvent(new Event(SPRINT_CONTEXT_EVENT));
}

export function clearActiveSprint(): void {
  if (typeof window === "undefined") {
    return;
  }
  localStorage.removeItem(SPRINT_ID_KEY);
  localStorage.removeItem(SPRINT_NAME_KEY);
  localStorage.removeItem(SPRINT_NORTH_KEY);
  localStorage.removeItem(SPRINT_OKRS_KEY);
  window.dispatchEvent(new Event(SPRINT_CONTEXT_EVENT));
}
