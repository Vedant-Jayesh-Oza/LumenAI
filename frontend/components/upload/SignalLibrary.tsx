"use client";

import { Inbox } from "lucide-react";
import { useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type UIEventHandler,
} from "react";

import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { getToken } from "@/lib/auth";
import type { Sentiment, Severity, Signal } from "@/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const PAGE_SIZE = 50;

type SignalsApiResponse = {
  signals: Signal[];
  total: number;
  limit: number;
  offset: number;
};

function sourceBadge(source: string): { tone: Parameters<typeof Badge>[0]["tone"]; label: string } {
  const s = source.toLowerCase();
  if (s.includes("interview")) return { tone: "blue", label: source };
  if (s.includes("support") || s.includes("ticket"))
    return { tone: "neutral", label: source };
  if (s.includes("review")) return { tone: "green", label: source };
  if (s.includes("nps")) return { tone: "warn", label: source };
  return { tone: "muted", label: source };
}

function severityTone(s: Severity): Parameters<typeof Badge>[0]["tone"] {
  if (s === "high") return "danger";
  if (s === "medium") return "warn";
  return "muted";
}

function sentimentTone(s: Sentiment): Parameters<typeof Badge>[0]["tone"] {
  if (s === "positive") return "green";
  if (s === "negative") return "danger";
  return "muted";
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return "";
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function SignalCard({ signal }: { signal: Signal }) {
  const src = sourceBadge(signal.source_type);
  return (
    <article
      className="group rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)] transition-[border-color,box-shadow] duration-150 hover:border-border-2 hover:shadow-[0_4px_10px_-4px_rgba(27,45,80,0.08)]"
      data-signal-id={signal.id}
    >
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
        <Badge tone={src.tone}>{src.label}</Badge>
        <Badge tone={severityTone(signal.severity)} dot>
          {signal.severity}
        </Badge>
        <Badge tone={sentimentTone(signal.sentiment)}>
          {signal.sentiment}
        </Badge>
        <span className="ml-auto text-[11px] text-muted/80">
          {formatRelativeTime(signal.created_at)}
        </span>
      </div>
      <p className="line-clamp-3 text-[13.5px] leading-relaxed text-body">
        {signal.raw_text}
      </p>
      {(signal.source_file || signal.tags.length > 0) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
          {signal.source_file ? (
            <span
              title={signal.source_file}
              className="max-w-[60%] truncate font-mono text-[11px] text-muted/80"
            >
              {signal.source_file}
            </span>
          ) : (
            <span />
          )}
          {signal.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 text-[11px]">
              {signal.tags.slice(0, 4).map((t) => (
                <span
                  key={t}
                  className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-muted"
                >
                  {t}
                </span>
              ))}
              {signal.tags.length > 4 && (
                <span className="text-[10.5px] text-muted/70">
                  +{signal.tags.length - 4}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function SignalSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-bg p-4">
      <div className="mb-3 flex gap-1.5">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-14" />
      </div>
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="mt-2 h-3.5 w-[88%]" />
      <Skeleton className="mt-2 h-3.5 w-[72%]" />
    </div>
  );
}

type SignalLibraryProps = {
  sprintId: string;
  refreshKey?: number;
};

export function SignalLibrary({ sprintId, refreshKey = 0 }: SignalLibraryProps) {
  const [signals, setSignals] = useState<Signal[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadMoreLoading, setLoadMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchParams = useSearchParams();
  const highlightId = searchParams?.get("signal") ?? null;
  const highlightedRef = useRef(false);

  const fetchPage = useCallback(
    async (nextOffset: number, replace: boolean): Promise<void> => {
      if (!sprintId) return;
      const isFirst = nextOffset === 0;
      if (isFirst) setLoading(true);
      else setLoadMoreLoading(true);
      setError(null);
      const token = getToken();
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(nextOffset),
      });
      try {
        const response = await fetch(
          `${API_BASE}/api/v1/sprints/${sprintId}/signals?${params.toString()}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : undefined }
        );
        if (!response.ok) {
          throw new Error(`Signals request failed (${response.status})`);
        }
        const data = (await response.json()) as SignalsApiResponse;
        setTotal(data.total);
        setSignals((prev) =>
          replace ? data.signals : [...prev, ...data.signals]
        );
        setOffset(nextOffset + data.signals.length);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load signals");
      } finally {
        setLoading(false);
        setLoadMoreLoading(false);
      }
    },
    [sprintId]
  );

  useEffect(() => {
    if (!sprintId) return;
    setOffset(0);
    highlightedRef.current = false;
    void fetchPage(0, true);
  }, [sprintId, refreshKey, fetchPage]);

  // Scroll-to + flash highlight when arriving from /spec evidence drawer.
  useEffect(() => {
    if (!highlightId) return;
    if (highlightedRef.current) return;
    if (signals.length === 0) return;
    if (!signals.some((s) => s.id === highlightId)) return;
    const el = document.querySelector<HTMLElement>(
      `[data-signal-id="${highlightId}"]`
    );
    if (!el) return;
    highlightedRef.current = true;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-primary", "ring-offset-2");
    const timer = setTimeout(() => {
      el.classList.remove("ring-2", "ring-primary", "ring-offset-2");
    }, 2000);
    return () => clearTimeout(timer);
  }, [highlightId, signals]);

  const onScroll: UIEventHandler<HTMLDivElement> = (e) => {
    const el = e.currentTarget;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    const hasMore = signals.length < total;
    if (nearBottom && hasMore && !loadMoreLoading && !loading) {
      void fetchPage(offset, false);
    }
  };

  if (!sprintId) {
    return (
      <section className="mt-10">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-[17px] font-medium text-heading">
            Signal library
          </h2>
        </div>
        <EmptyState
          icon={<Inbox className="h-5 w-5" />}
          title="No sprint selected"
          description="Create a sprint above. The library will fill as files finish ingesting."
        />
      </section>
    );
  }

  return (
    <section className="mt-10">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="font-serif text-[17px] font-medium text-heading">
          Signal library
        </h2>
        {total > 0 && (
          <p className="text-[11.5px] text-muted">
            <span className="font-mono text-body">{signals.length}</span> /{" "}
            <span className="font-mono">{total}</span> loaded
          </p>
        )}
      </div>

      {error && (
        <InlineMessage tone="danger" className="mb-3">
          {error}
        </InlineMessage>
      )}

      {loading && signals.length === 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <SignalSkeleton key={i} />
          ))}
        </div>
      )}

      {!loading && signals.length === 0 && !error && (
        <EmptyState
          icon={<Inbox className="h-5 w-5" />}
          title="No signals yet"
          description="Drop interviews, tickets, or reviews above. Any format works — we&apos;ll tag them automatically."
        />
      )}

      {signals.length > 0 && (
        <div
          className="grid max-h-[min(60vh,520px)] gap-3 overflow-y-auto pr-1 sm:grid-cols-2"
          onScroll={onScroll}
        >
          {signals.map((s) => (
            <SignalCard key={s.id} signal={s} />
          ))}
          {loadMoreLoading &&
            Array.from({ length: 2 }).map((_, i) => (
              <SignalSkeleton key={`load-${i}`} />
            ))}
          {!loadMoreLoading && signals.length < total && (
            <p className="col-span-full py-1.5 text-center text-[11.5px] text-muted">
              Scroll to load more
            </p>
          )}
        </div>
      )}
    </section>
  );
}
