import { getToken } from "@/lib/auth";
import type { SSEEvent } from "@/types";

const DEFAULT_API =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export interface SSEOptions {
  url: string;
  onEvent: (event: SSEEvent) => void;
  onError?: (error: Error) => void;
  onDone?: () => void;
  maxRetries?: number;
  /** Base delay; each retry uses `retryDelayMs * 2^attemptIndex`. */
  retryDelayMs?: number;
  /** POST /synthesize and similar return an SSE body with `text/event-stream`. */
  method?: "GET" | "POST";
  body?: string;
  headers?: Record<string, string>;
  /**
   * When the stream ends before a `done` event, the helper can poll
   * `GET /api/v1/jobs/{job_id}/status` to decide whether to finish or reconnect.
   */
  jobId?: string;
  apiBaseUrl?: string;
  getToken?: () => string | null;
  /**
   * When reconnection gives up, wire this to a toast (e.g. Radix) with a
   * "Retry" action that invokes `retry`.
   */
  onRetriesExhausted?: (args: { error: Error; retry: () => void }) => void;
}

export type SSEConnection = {
  /** Abort the in-flight request and stop retrying. */
  close: () => void;
  /**
   * Start again from a clean state (for a toast Retry). Safe after exhausted.
   */
  retry: () => void;
};

function authHeader(getTokenFn: () => string | null): Record<string, string> {
  const t = getTokenFn();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

/**
 * Best-effort parse of one SSE "block" (lines delimited by \\n, event terminated by blank line in stream).
 */
function parseSseBlock(block: string): { eventName?: string; data: string } | null {
  const trimmed = block.trim();
  if (!trimmed) {
    return null;
  }
  const dataLines: string[] = [];
  let eventName: string | undefined;
  for (const raw of trimmed.split(/\r?\n/)) {
    if (raw.startsWith("data:")) {
      dataLines.push(raw.replace(/^data:\s?/, ""));
    } else if (raw.startsWith("event:")) {
      eventName = raw.replace(/^event:\s?/, "").trim();
    }
  }
  if (dataLines.length === 0) {
    return null;
  }
  return { eventName, data: dataLines.join("\n") };
}

function parseSSEventJson(data: string): SSEEvent | null {
  const t = data.trim();
  if (!t || t === "[DONE]") {
    return null;
  }
  try {
    return JSON.parse(t) as SSEEvent;
  } catch {
    return null;
  }
}

/**
 * Yields `data` payloads for each SSE event in the body stream.
 */
async function* iterateSseData(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const parsed = parseSseBlock(raw);
      if (parsed?.data) {
        yield parsed.data;
      }
    }
  }
  if (buffer.trim() && !signal.aborted) {
    const parsed = parseSseBlock(buffer);
    if (parsed?.data) {
      yield parsed.data;
    }
  }
}

type PollOutcome = "succeeded" | "failed" | "running" | "unknown";

async function pollJobStatus(
  apiBase: string,
  jobId: string,
  getTokenFn: () => string | null
): Promise<PollOutcome> {
  const res = await fetch(`${apiBase}/api/v1/jobs/${jobId}/status`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      ...authHeader(getTokenFn),
    },
  });
  if (!res.ok) {
    throw new Error(`Job status ${res.status}: ${res.statusText}`);
  }
  const body = (await res.json()) as { status?: string; state?: string };
  const s = String(body.status ?? body.state ?? "")
    .toLowerCase()
    .trim();
  if (["succeeded", "success", "completed", "done"].includes(s)) {
    return "succeeded";
  }
  if (["failed", "error", "cancelled", "canceled"].includes(s)) {
    return "failed";
  }
  if (["pending", "running", "processing", "queued", "in_progress"].includes(s)) {
    return "running";
  }
  return "unknown";
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Subscribes to a Server-Sent Events stream using `fetch` (supports `Authorization`).
 * On unexpected disconnect, applies exponential backoff and optionally polls job status
 * before reconnecting or finishing.
 */
export function connectSSE(userOptions: SSEOptions): SSEConnection {
  if (typeof window === "undefined") {
    return {
      close: () => {},
      retry: () => {},
    };
  }

  const maxRetries = userOptions.maxRetries ?? 3;
  const baseDelayMs = userOptions.retryDelayMs ?? 1000;
  const apiBase = userOptions.apiBaseUrl ?? DEFAULT_API;
  const getTokenFn = userOptions.getToken ?? (() => getToken());

  let closed = false;
  let reconnectAttempt = 0;
  let runGeneration = 0;
  let currentAbort: AbortController | null = null;

  const startRun = (): void => {
    runGeneration += 1;
    const myGen = runGeneration;
    void runLoop(myGen);
  };

  const runLoop = async (myGen: number): Promise<void> => {
    let sawDone = false;

    while (!closed && !sawDone) {
      if (myGen !== runGeneration) {
        return;
      }
      if (reconnectAttempt > 0) {
        const delay = baseDelayMs * 2 ** (reconnectAttempt - 1);
        await sleep(delay);
        if (closed || sawDone) {
          return;
        }
        if (myGen !== runGeneration) {
          return;
        }
      }

      currentAbort = new AbortController();
      const { signal } = currentAbort;
      let streamEndedWithoutDone = false;

      try {
        const method = userOptions.method ?? "GET";
        const requestHeaders: Record<string, string> = {
          Accept: "text/event-stream",
          ...authHeader(getTokenFn),
        };
        if (method === "POST") {
          requestHeaders["Content-Type"] = "application/json";
        }
        if (userOptions.headers) {
          Object.assign(requestHeaders, userOptions.headers);
        }

        const res = await fetch(userOptions.url, {
          method,
          headers: requestHeaders,
          body: method === "POST" ? (userOptions.body ?? "{}") : undefined,
          signal,
        });

        if (!res.ok) {
          let message = `Request failed: ${res.status} ${res.statusText}`;
          try {
            const text = await res.text();
            if (text) {
              const parsed = JSON.parse(text) as { detail?: unknown };
              if (typeof parsed.detail === "string") {
                message = parsed.detail;
              }
            }
          } catch {
            /* use default message */
          }
          userOptions.onError?.(new Error(message));
          return;
        }

        const body = res.body;
        if (!body) {
          userOptions.onError?.(new Error("Response has no body (expected SSE)"));
          return;
        }

        for await (const data of iterateSseData(body, signal)) {
          if (closed || myGen !== runGeneration) {
            return;
          }
          const event = parseSSEventJson(data);
          if (!event) {
            continue;
          }
          userOptions.onEvent(event);
          if (event.type === "done") {
            sawDone = true;
            userOptions.onDone?.();
            return;
          }
        }
        if (!sawDone) {
          streamEndedWithoutDone = true;
        }
      } catch (e) {
        if (closed) {
          return;
        }
        if (e instanceof Error && e.name === "AbortError") {
          return;
        }
        if (!sawDone) {
          streamEndedWithoutDone = true;
        }
      }

      if (closed || sawDone) {
        return;
      }

      if (streamEndedWithoutDone && userOptions.jobId) {
        try {
          const poll = await pollJobStatus(
            apiBase,
            userOptions.jobId,
            getTokenFn
          );
          if (poll === "succeeded") {
            userOptions.onDone?.();
            return;
          }
          if (poll === "failed") {
            const err = new Error("Job finished with a failed status");
            userOptions.onError?.(err);
            return;
          }
          if (poll === "running") {
            reconnectAttempt = 0;
            continue;
          }
        } catch (pollErr) {
          const err =
            pollErr instanceof Error
              ? pollErr
              : new Error("Job status request failed");
          reconnectAttempt += 1;
          if (reconnectAttempt > maxRetries) {
            emitExhausted(err);
            return;
          }
          userOptions.onError?.(err);
          continue;
        }
      }

      if (!streamEndedWithoutDone) {
        return;
      }

      reconnectAttempt += 1;
      if (reconnectAttempt > maxRetries) {
        const err = new Error(
          "SSE disconnected before a done event; retries exhausted"
        );
        emitExhausted(err);
        return;
      }
    }
  };

  const emitExhausted = (error: Error): void => {
    if (closed) {
      return;
    }
    userOptions.onError?.(error);
    const retry = (): void => {
      if (closed) {
        return;
      }
      reconnectAttempt = 0;
      startRun();
    };
    if (userOptions.onRetriesExhausted) {
      userOptions.onRetriesExhausted({ error, retry });
    }
  };

  startRun();

  return {
    close: () => {
      closed = true;
      currentAbort?.abort();
    },
    retry: () => {
      if (closed) {
        return;
      }
      reconnectAttempt = 0;
      currentAbort?.abort();
      startRun();
    },
  };
}
