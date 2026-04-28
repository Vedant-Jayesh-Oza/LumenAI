"use client";

import { Loader2, Sparkles, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { SignalGraph } from "@/components/synthesis/SignalGraph";
import { ThemeGrid } from "@/components/synthesis/ThemeGrid";
import {
  ViewToggle,
  type SynthesisView,
} from "@/components/synthesis/ViewToggle";
import { getToken } from "@/lib/auth";
import { connectSSE, type SSEConnection } from "@/lib/sse";
import { SPRINT_ID_KEY } from "@/lib/sprintContext";
import type { Persona, Signal, SSEEvent, Theme } from "@/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const SIGNALS_PAGE = 50;

type SignalsApiResponse = {
  signals: Signal[];
  total: number;
};

// Themes whose name matches "Cluster N" are unnamed fallbacks from the
// backend (the LLM didn't return a real label). Hide them entirely so the
// UI never renders a raw placeholder as if it were a finished theme.
const FALLBACK_NAME_RE = /^\s*cluster\s*\d+\s*$/i;

function isValidThemeName(name: string | null | undefined): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  return !FALLBACK_NAME_RE.test(trimmed);
}

function filterValidThemes(themes: Theme[]): Theme[] {
  const seen = new Set<string>();
  const out: Theme[] = [];
  for (const t of themes) {
    if (!isValidThemeName(t.name)) continue;
    const key = t.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function progressLabel(
  step: "embedding" | "clustering" | "naming" | "personas"
): string {
  switch (step) {
    case "embedding":
      return "Embedding signals";
    case "clustering":
      return "Clustering";
    case "naming":
      return "Naming themes";
    case "personas":
      return "Generating personas";
    default:
      return step;
  }
}

function PersonaCard({ persona }: { persona: Persona }) {
  const Section = ({
    label,
    items,
  }: {
    label: string;
    items: string[];
  }) => {
    if (items.length === 0) return null;
    return (
      <div className="mt-3">
        <p className="eyebrow">{label}</p>
        <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-body">
          {items.map((it, i) => (
            <li key={i} className="flex gap-1.5">
              <span aria-hidden className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-muted/70" />
              <span>{it}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <article className="h-full rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)] transition-[border-color,box-shadow] duration-150 hover:border-border-2 hover:shadow-[0_4px_12px_-4px_rgba(27,45,80,0.12)]">
      <div className="flex items-center gap-3">
        <div
          aria-hidden
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-tag-blue-bg font-mono text-[13px] font-medium text-tag-blue-text"
        >
          {persona.name
            .split(/\s+/)
            .map((w) => w[0])
            .filter(Boolean)
            .slice(0, 2)
            .join("")
            .toUpperCase() || "PR"}
        </div>
        <h3 className="font-serif text-[16px] font-medium leading-snug text-heading">
          {persona.name}
        </h3>
      </div>
      <Section label="Goals" items={persona.goals} />
      <Section label="Frustrations" items={persona.frustrations} />
      <Section label="Behaviors" items={persona.behaviors} />
    </article>
  );
}

export default function SynthesisPage() {
  const [sprintId, setSprintId] = useState("");
  const [themes, setThemes] = useState<Theme[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [signalById, setSignalById] = useState<Map<string, Signal>>(
    () => new Map()
  );
  const [signalsLoading, setSignalsLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [view, setView] = useState<SynthesisView>("cards");
  const connectionRef = useRef<SSEConnection | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSprintId(localStorage.getItem(SPRINT_ID_KEY) ?? "");
  }, []);

  const loadAllSignals = useCallback(async (sid: string) => {
    setSignalsLoading(true);
    const map = new Map<string, Signal>();
    let offset = 0;
    let total = Infinity;
    const token = getToken();
    try {
      while (offset < total) {
        const params = new URLSearchParams({
          limit: String(SIGNALS_PAGE),
          offset: String(offset),
        });
        const res = await fetch(
          `${API_BASE}/api/v1/sprints/${sid}/signals?${params.toString()}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : undefined }
        );
        if (!res.ok) throw new Error(`Signals ${res.status}`);
        const data = (await res.json()) as SignalsApiResponse;
        total = data.total;
        for (const s of data.signals) map.set(s.id, s);
        offset += data.signals.length;
        if (data.signals.length === 0) break;
      }
      setSignalById(map);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not load signals for theme quotes"
      );
    } finally {
      setSignalsLoading(false);
    }
  }, []);

  const loadExistingResults = useCallback(async (sid: string) => {
    const token = getToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
    try {
      const [themesRes, personasRes] = await Promise.all([
        fetch(`${API_BASE}/api/v1/sprints/${sid}/themes`, { headers }),
        fetch(`${API_BASE}/api/v1/sprints/${sid}/personas`, { headers }),
      ]);
      if (themesRes.ok) {
        const data = (await themesRes.json()) as Theme[];
        setThemes(filterValidThemes(data ?? []));
      }
      if (personasRes.ok) {
        const data = (await personasRes.json()) as Persona[];
        setPersonas(data ?? []);
      }
    } catch {
      // Non-fatal: a missing prior synthesis just leaves the lists empty.
    }
  }, []);

  useEffect(() => {
    if (!sprintId) return;
    void loadAllSignals(sprintId);
    void loadExistingResults(sprintId);
  }, [sprintId, loadAllSignals, loadExistingResults]);

  const handleSynthesize = useCallback(() => {
    if (!sprintId) {
      setError("No active sprint. Create one on the Upload page.");
      return;
    }
    connectionRef.current?.close();
    setError(null);
    setWarning(null);
    setProgress(null);
    setThemes([]);
    setPersonas([]);
    setStreaming(true);

    const url = `${API_BASE}/api/v1/sprints/${sprintId}/synthesize`;

    const onEvent = (event: SSEEvent): void => {
      if (event.type === "progress") {
        setProgress(progressLabel(event.payload.step));
        return;
      }
      if (event.type === "theme") {
        const incoming = event.payload;
        // Defensive: backend should never emit a "Cluster N" placeholder
        // anymore (see clustering.py retry/dropping logic), but if one
        // slips through we'd rather hide it than render a raw label.
        if (!isValidThemeName(incoming?.name)) return;
        setThemes((prev) => {
          const next = [...prev, incoming];
          const byId = new Map(next.map((t) => [t.id, t] as const));
          // Also dedupe by normalized name in case BE merges miss anything.
          const byName = new Map<string, Theme>();
          for (const t of byId.values()) {
            const key = (t.name ?? "").trim().toLowerCase();
            if (!byName.has(key)) byName.set(key, t);
          }
          return [...byName.values()];
        });
        return;
      }
      if (event.type === "persona") {
        setPersonas((prev) => {
          const next = [...prev, event.payload];
          const byId = new Map(next.map((p) => [p.id, p] as const));
          return [...byId.values()];
        });
      }
      if (event.type === "warning") {
        setWarning(event.payload.message);
        return;
      }
      if (event.type === "error") {
        setError(event.payload.message);
        return;
      }
    };

    connectionRef.current = connectSSE({
      url,
      method: "POST",
      body: "{}",
      onEvent,
      onError: (err) => {
        setError(err.message);
        setStreaming(false);
        setProgress(null);
      },
      onDone: () => {
        setStreaming(false);
        setProgress(null);
      },
    });
  }, [sprintId]);

  useEffect(() => {
    return () => {
      connectionRef.current?.close();
    };
  }, []);

  const totalSignals = signalById.size;

  return (
    <div>
      <PageHeader
        eyebrow="M2 · Synthesis"
        title="Synthesis"
        description="Cluster ingested signals into themes and personas. Streams live as the model works."
        actions={
          <div className="flex flex-col items-end gap-1.5">
            <Button
              variant="primary"
              onClick={handleSynthesize}
              disabled={!sprintId || streaming}
              isLoading={streaming}
              iconLeft={!streaming ? <Sparkles className="h-3.5 w-3.5" /> : undefined}
            >
              {streaming ? "Synthesizing…" : "Synthesize"}
            </Button>
            {progress && (
              <span
                className="inline-flex items-center gap-1.5 text-[11.5px] text-muted"
                aria-live="polite"
              >
                <Loader2 className="h-3 w-3 animate-spin" />
                {progress}
              </span>
            )}
          </div>
        }
      />

      {!sprintId && (
        <InlineMessage tone="warn" className="mb-5">
          No active sprint — head to{" "}
          <a className="font-medium underline underline-offset-2" href="/upload">
            Upload
          </a>{" "}
          to create one before running synthesis.
        </InlineMessage>
      )}

      {error && (
        <InlineMessage tone="danger" className="mb-5" title="Synthesis error">
          {error}
        </InlineMessage>
      )}

      {warning && (
        <InlineMessage
          tone="warn"
          className="mb-5"
          title="Persona generation skipped"
        >
          {warning}
        </InlineMessage>
      )}

      <section className="mb-12">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-serif text-[18px] font-medium text-heading">
              Themes
            </h2>
            <p className="mt-0.5 text-[12.5px] text-muted">
              {signalsLoading ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" /> Loading{" "}
                  {totalSignals} signals…
                </span>
              ) : totalSignals > 0 ? (
                <>
                  Working from{" "}
                  <Badge tone="muted" mono className="ml-0.5">
                    {totalSignals}
                  </Badge>{" "}
                  signals in this sprint.
                </>
              ) : (
                "No signals loaded yet."
              )}
            </p>
          </div>
          <ViewToggle value={view} onChange={setView} />
        </div>

        {view === "cards" ? (
          <ThemeGrid
            themes={themes}
            isStreaming={streaming}
            signalById={signalById}
          />
        ) : (
          <SignalGraph themes={themes} signalById={signalById} />
        )}
      </section>

      <section>
        <div className="mb-4 flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-[18px] font-medium text-heading">
            Personas
          </h2>
          {personas.length > 0 && (
            <span className="text-[11.5px] text-muted">
              {personas.length} generated
            </span>
          )}
        </div>
        {streaming && personas.length === 0 ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <li
                key={i}
                className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]"
              >
                <div className="flex items-center gap-3">
                  <Skeleton className="h-9 w-9 rounded-lg" />
                  <Skeleton className="h-4 w-32" />
                </div>
                <Skeleton className="mt-4 h-3 w-24" />
                <Skeleton className="mt-2 h-3 w-full" />
                <Skeleton className="mt-1.5 h-3 w-4/5" />
              </li>
            ))}
          </ul>
        ) : personas.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="Personas appear here"
            description="Run synthesis and we'll stream personas in alongside themes."
          />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {personas.map((p) => (
              <li key={p.id}>
                <PersonaCard persona={p} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
