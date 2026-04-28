import { clearActiveProject } from "@/lib/projectContext";
import { clearActiveSprint } from "@/lib/sprintContext";

const TOKEN_KEY = "lumen.token";
const USER_KEY = "lumen.user";

export type SessionUser = {
  user_id: string;
  name: string;
  email: string;
  token: string;
  has_product: boolean;
};

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

export function getToken(): string | null {
  if (!isBrowser()) return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  if (!isBrowser()) return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}

export function getUser(): SessionUser | null {
  if (!isBrowser()) return null;
  const raw = window.localStorage.getItem(USER_KEY);
  if (!raw) return null;

  try {
    return JSON.parse(raw) as SessionUser;
  } catch {
    return null;
  }
}

export function setUser(user: SessionUser): void {
  if (!isBrowser()) return;
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

/**
 * Wipe ALL client-side session state: auth token, cached user, active
 * project selection, and active sprint selection. Use on logout and at the
 * start of any new authentication flow to prevent prior-user state from
 * leaking into the next session (breadcrumbs, hooks, etc.).
 */
export function clearSession(): void {
  if (!isBrowser()) return;
  clearActiveSprint();
  clearActiveProject();
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}
