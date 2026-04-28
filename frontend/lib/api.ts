/**
 * Shared API client. Wraps `fetch` with the configured base URL and a Bearer
 * token from `localStorage`. Throws `ApiError` on non-2xx responses with the
 * server's `detail` field surfaced as the message when present.
 */
import { clearSession, getToken } from "@/lib/auth";

const DEFAULT_API =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export const API_BASE_URL = DEFAULT_API;
export const API_PREFIX = "/api/v1";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(message: string, status: number, detail: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

export interface ApiRequestInit extends Omit<RequestInit, "body" | "headers"> {
  body?: unknown;
  headers?: Record<string, string>;
  /** Attach Authorization header when a token is present. Default: true. */
  auth?: boolean;
  /** Skip JSON serialization (e.g. multipart). Default: false. */
  raw?: boolean;
  /** Skip JSON parsing on the response. Default: false. */
  rawResponse?: boolean;
}

function buildUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  const prefixed = path.startsWith("/api/")
    ? path
    : `${API_PREFIX}${path.startsWith("/") ? path : `/${path}`}`;
  return `${API_BASE_URL}${prefixed}`;
}

async function parseError(res: Response): Promise<ApiError> {
  let detail: unknown = null;
  let message = `Request failed: ${res.status} ${res.statusText}`;
  try {
    const text = await res.text();
    if (text) {
      try {
        const parsed = JSON.parse(text) as { detail?: unknown };
        detail = parsed.detail ?? parsed;
        if (typeof parsed.detail === "string") {
          message = parsed.detail;
        }
      } catch {
        message = text.slice(0, 200);
        detail = text;
      }
    }
  } catch {
    /* ignore */
  }
  return new ApiError(message, res.status, detail);
}

export async function apiFetch<T>(
  path: string,
  init: ApiRequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.headers ?? {}),
  };

  const useAuth = init.auth ?? true;
  if (useAuth) {
    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let body: BodyInit | undefined;
  if (init.body !== undefined && init.body !== null) {
    if (init.raw) {
      body = init.body as BodyInit;
    } else if (
      typeof FormData !== "undefined" &&
      init.body instanceof FormData
    ) {
      body = init.body;
    } else {
      headers["Content-Type"] = headers["Content-Type"] ?? "application/json";
      body = JSON.stringify(init.body);
    }
  }

  const res = await fetch(buildUrl(path), {
    ...init,
    headers,
    body,
  });

  if (res.status === 401 && useAuth) {
    clearSession();
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  if (init.rawResponse) {
    return res as unknown as T;
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export const api = {
  get: <T>(path: string, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "GET" }),
  post: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "POST", body }),
  put: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "PUT", body }),
  patch: <T>(path: string, body?: unknown, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "PATCH", body }),
  delete: <T>(path: string, init?: ApiRequestInit) =>
    apiFetch<T>(path, { ...init, method: "DELETE" }),
};
