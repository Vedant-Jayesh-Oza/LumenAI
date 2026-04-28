"use client";

import { ChevronDown, ListChecks, Loader2, Sparkles, Wand2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ExportPanel } from "@/components/handoff/ExportPanel";
import { TicketList, type SprintStatus } from "@/components/handoff/TicketList";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineMessage } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { connectSSE, type SSEConnection } from "@/lib/sse";
import { SPRINT_ID_KEY } from "@/lib/sprintContext";
import type { Feature, SSEEvent, Ticket } from "@/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

function isMockMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("mock") === "1";
}

function makeMockFeatureList(sprintId: string): Feature[] {
  const now = new Date().toISOString();
  const seeds: Array<{
    id: string;
    name: string;
    description: string;
    rice: number;
    moscow: Feature["moscow"];
    okr: Feature["okr_alignment"];
    roadmap: Feature["roadmap_slot"];
    status: Feature["pipeline_status"];
  }> = [
    { id: "mock-feat-1", name: "Add dietary filter to recipe search", description: "Top-RICE friction in the recipe-discovery flow.", rice: 60.8, moscow: "must", okr: "direct", roadmap: "now", status: "spec_draft" },
    { id: "mock-feat-2", name: "Offline mode for shopping list", description: "Persist the active list locally and sync on reconnect.", rice: 56.4, moscow: "must", okr: "direct", roadmap: "now", status: "prioritized" },
    { id: "mock-feat-3", name: "Bulk-import past grocery orders", description: "One-tap import from connected delivery accounts.", rice: 30.6, moscow: "should", okr: "direct", roadmap: "now", status: "prioritized" },
    { id: "mock-feat-4", name: "Inline reactions on shared lists", description: "Heart/comment on each item so households can co-decide.", rice: 11.2, moscow: "should", okr: "indirect", roadmap: "next", status: "synthesis" },
    { id: "mock-feat-5", name: "Smart leftovers planner", description: "Suggest next-day meals from current pantry contents.", rice: 16.0, moscow: "could", okr: "indirect", roadmap: "next", status: "synthesis" },
  ];
  return seeds.map((s) => ({
    id: s.id,
    sprint_id: sprintId,
    theme_id: null,
    name: s.name,
    description: s.description,
    rice_reach: 1000,
    rice_impact: 2,
    rice_confidence: 0.7,
    rice_effort: 2,
    rice_score: s.rice,
    rice_overrides: null,
    okr_alignment: s.okr,
    okr_explanation: "",
    roadmap_slot: s.roadmap,
    pipeline_status: s.status,
    moscow: s.moscow,
    created_at: now,
  }));
}

function makeMockTickets(featureId: string, featureName: string): Ticket[] {
  const now = new Date().toISOString();
  type Seed = Pick<
    Ticket,
    "title" | "description" | "acceptance_criteria" | "size" | "size_reasoning" | "dependencies" | "risk_flag" | "sprint_group" | "order_index"
  >;
  const seeds: Seed[] = [
    {
      title: `Schema migration: dietary_tags table`,
      description: `Create the \`recipe_dietary_tags\` table and the join table that links recipes to structured tags. Back-fill is out of scope.

Out of scope: front-end UI, search index update.`,
      acceptance_criteria: [
        "New tables exist in production with migration history.",
        "API exposes /tags read endpoint returning all canonical tags.",
        "Existing recipe writes don't break.",
      ],
      size: "M",
      size_reasoning: "Net-new table + a write path; no UI surface.",
      dependencies: [],
      risk_flag: null,
      sprint_group: "sprint_1",
      order_index: 0,
    },
    {
      title: `Persist user dietary preferences`,
      description: `Add \`user_dietary_prefs\` keyed by user_id. Survives logout. Default = empty array.`,
      acceptance_criteria: [
        "GET /users/me/dietary-prefs returns the chip list.",
        "PUT /users/me/dietary-prefs accepts an array of canonical tag ids.",
        "Schema is migrated cleanly.",
      ],
      size: "S",
      size_reasoning: "Single endpoint pair, minimal joins.",
      dependencies: ["#01"],
      risk_flag: null,
      sprint_group: "sprint_1",
      order_index: 1,
    },
    {
      title: `Search query: honour active dietary chips`,
      description: `Update the recipe search endpoint to filter on the joined dietary tags. Server-side join only — no client-side post-filter.`,
      acceptance_criteria: [
        "GET /recipes/search?diet=vegan,gluten-free returns only matching recipes.",
        "Empty result returns 200 with [].",
        "p95 latency under 120ms with a warm cache.",
      ],
      size: "L",
      size_reasoning: "Touches the hottest query path; needs careful indexing.",
      dependencies: ["#01", "#02"],
      risk_flag: "Search latency budget — escalate if p95 exceeds 150ms.",
      sprint_group: "sprint_1",
      order_index: 2,
    },
    {
      title: `Dietary chip UI on the search header`,
      description: `Render the chip set above the recipe results list. Tapping a chip toggles selection and re-runs the query.`,
      acceptance_criteria: [
        "Chip set renders horizontally, scroll-snaps on mobile.",
        "Toggle persists via PUT /users/me/dietary-prefs (debounced).",
        "Active chips reflected on next session.",
      ],
      size: "M",
      size_reasoning: "Single screen, fully driven by existing endpoints.",
      dependencies: ["#02", "#03"],
      risk_flag: null,
      sprint_group: "sprint_2",
      order_index: 3,
    },
    {
      title: `Empty-state copy + 'loosen filters' CTA`,
      description: `When 0 recipes match, show the microcopy from the wireframe brief and a CTA to clear constraints.`,
      acceptance_criteria: [
        "Empty state matches the locked microcopy variant.",
        "CTA clears chips and re-fires search.",
      ],
      size: "XS",
      size_reasoning: "Pure UI / state cleanup.",
      dependencies: ["#04"],
      risk_flag: null,
      sprint_group: "sprint_2",
      order_index: 4,
    },
    {
      title: `Conflict detection between contradicting chips`,
      description: `Detect known-conflicting chip pairs (e.g. "high-protein" + "vegan keto") and show the locked error microcopy.`,
      acceptance_criteria: [
        "Conflict map shipped as a config file.",
        "Banner renders above results when conflict is active.",
        "Banner offers a 'reset chips' tap.",
      ],
      size: "S",
      size_reasoning: "Static config + a banner.",
      dependencies: ["#04"],
      risk_flag: null,
      sprint_group: "sprint_2",
      order_index: 5,
    },
    {
      title: `Telemetry: filter usage events`,
      description: `Log filter_applied, filter_cleared, conflict_shown events so the activation OKR can be measured.`,
      acceptance_criteria: [
        "Events flow into the existing telemetry pipeline.",
        "Dashboard tile drafted in Looker.",
      ],
      size: "S",
      size_reasoning: "Tap into existing log pipeline.",
      dependencies: ["#04"],
      risk_flag: null,
      sprint_group: "sprint_3",
      order_index: 6,
    },
    {
      title: `Internationalize chip labels`,
      description: `Move all chip labels to the i18n bundle so non-English regions render properly. Out of scope: per-region default chips.`,
      acceptance_criteria: [
        "All visible strings come from the bundle.",
        "RTL layout verified on 1 sample locale.",
      ],
      size: "S",
      size_reasoning: "Mechanical refactor.",
      dependencies: ["#04"],
      risk_flag: null,
      sprint_group: "sprint_3",
      order_index: 7,
    },
    {
      title: `Feature-flag rollout + kill switch`,
      description: `Wrap the entire chip surface behind a feature flag with a kill switch.`,
      acceptance_criteria: [
        "Off state hides chips entirely; users see legacy search.",
        "Flag toggle propagates within 30s.",
      ],
      size: "XS",
      size_reasoning: "Trivial wrapper around the existing flag service.",
      dependencies: ["#04"],
      risk_flag: null,
      sprint_group: "sprint_3",
      order_index: 8,
    },
  ];
  return seeds.map((s, i) => ({
    id: `mock-tic-${featureId}-${i + 1}`,
    feature_id: featureId,
    title: s.title.replace(/dietary/i, featureName.toLowerCase().includes("dietary") ? "dietary" : "dietary"),
    description: s.description,
    acceptance_criteria: s.acceptance_criteria,
    size: s.size,
    size_reasoning: s.size_reasoning,
    dependencies: s.dependencies,
    risk_flag: s.risk_flag,
    source_quote_ids: [`mock-q-${(i % 3) + 1}-${featureId}`],
    sprint_group: s.sprint_group,
    order_index: s.order_index,
    created_at: now,
  }));
}

export default function HandoffPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryFeatureId = searchParams?.get("featureId") ?? null;

  const [mock, setMock] = useState(false);
  const [sprintId, setSprintId] = useState<string>("");
  const [features, setFeatures] = useState<Feature[]>([]);
  const [featuresLoading, setFeaturesLoading] = useState(true);
  const [featuresError, setFeaturesError] = useState<string | null>(null);

  const [selectedFeatureId, setSelectedFeatureId] = useState<string | null>(
    queryFeatureId
  );

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [sprintStatus, setSprintStatus] = useState<
    Partial<Record<string, SprintStatus>>
  >({});
  const [sprintErrors, setSprintErrors] = useState<
    Partial<Record<string, string>>
  >({});
  const connectionRef = useRef<SSEConnection | null>(null);
  const retryConnectionsRef = useRef<Map<string, SSEConnection>>(new Map());
  const mockTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const ALL_SPRINTS = ["sprint_1", "sprint_2", "sprint_3"] as const;

  useEffect(() => {
    if (typeof window === "undefined") return;
    setMock(isMockMode());
    setSprintId(localStorage.getItem(SPRINT_ID_KEY) ?? "");
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (mock) {
      setFeaturesLoading(true);
      const t = setTimeout(() => {
        if (cancelled) return;
        const list = makeMockFeatureList(sprintId || "mock-sprint");
        setFeatures(list);
        if (!selectedFeatureId && list.length > 0) {
          setSelectedFeatureId(list[0].id);
        }
        setFeaturesLoading(false);
      }, 150);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }

    if (!sprintId) {
      setFeaturesLoading(false);
      return () => {};
    }
    setFeaturesLoading(true);
    void api
      .get<Feature[]>(`/sprints/${sprintId}/features`)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        const sorted = [...list].sort((a, b) => b.rice_score - a.rice_score);
        setFeatures(sorted);
        if (!selectedFeatureId && sorted.length > 0) {
          setSelectedFeatureId(sorted[0].id);
        }
      })
      .catch((err: Error) => {
        setFeaturesError(err.message || "Could not load features");
      })
      .finally(() => {
        if (!cancelled) setFeaturesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sprintId, selectedFeatureId, mock]);

  useEffect(
    () => () => {
      connectionRef.current?.close();
      for (const conn of retryConnectionsRef.current.values()) conn.close();
      retryConnectionsRef.current.clear();
      for (const t of mockTimersRef.current) clearTimeout(t);
      mockTimersRef.current = [];
    },
    []
  );

  // Hydrate persisted tickets whenever the selected feature changes so the
  // user sees previously-generated tickets after a re-login or page nav.
  // Skipped in mock mode (no backend) and while a stream is in flight (the
  // SSE handler is the source of truth during generation).
  useEffect(() => {
    if (mock) return;
    if (!selectedFeatureId) {
      setTickets([]);
      return;
    }
    if (streaming) return;
    let cancelled = false;
    void api
      .get<Ticket[]>(`/features/${selectedFeatureId}/tickets`)
      .then((data) => {
        if (cancelled) return;
        setTickets(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        // 404 / empty is fine — leave tickets empty so the user can
        // generate. Don't surface a banner for "no tickets yet".
        if (!cancelled) setTickets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFeatureId, mock, streaming]);

  const selectedFeature = useMemo(
    () => features.find((f) => f.id === selectedFeatureId) ?? null,
    [features, selectedFeatureId]
  );

  const onPickFeature = useCallback(
    (id: string) => {
      setSelectedFeatureId(id);
      setTickets([]);
      setStreamError(null);
      setStreaming(false);
      setSprintStatus({});
      setSprintErrors({});
      connectionRef.current?.close();
      for (const conn of retryConnectionsRef.current.values()) conn.close();
      retryConnectionsRef.current.clear();
      const params = new URLSearchParams(window.location.search);
      params.set("featureId", id);
      router.replace(`/handoff?${params.toString()}`, { scroll: false });
    },
    [router]
  );

  const upsertTicket = useCallback((ticket: Ticket) => {
    setTickets((prev) => {
      const idx = prev.findIndex((t) => t.id === ticket.id);
      if (idx === -1) return [...prev, ticket];
      const next = [...prev];
      next[idx] = ticket;
      return next;
    });
  }, []);

  const runMockStream = useCallback(() => {
    if (!selectedFeature) return;
    setTickets([]);
    setStreamError(null);
    setStreaming(true);
    setSprintStatus({});
    setSprintErrors({});
    const seeds = makeMockTickets(selectedFeature.id, selectedFeature.name);
    seeds.forEach((t, i) => {
      const timer = setTimeout(() => {
        upsertTicket(t);
        if (i === seeds.length - 1) setStreaming(false);
      }, 220 * (i + 1));
      mockTimersRef.current.push(timer);
    });
  }, [selectedFeature, upsertTicket]);

  const handleSseEvent = useCallback(
    (event: SSEEvent, scopedSprints?: string[]) => {
      const ev = event as unknown as { type?: unknown; payload?: unknown };
      if (ev.type === "sprint_started") {
        const p = (ev.payload as { sprint_group?: string }) ?? {};
        if (p.sprint_group) {
          setSprintStatus((prev) => ({ ...prev, [p.sprint_group!]: "streaming" }));
          setSprintErrors((prev) => {
            if (!(p.sprint_group! in prev)) return prev;
            const next = { ...prev };
            delete next[p.sprint_group!];
            return next;
          });
        }
        return;
      }
      if (ev.type === "sprint_done") {
        const p = (ev.payload as { sprint_group?: string }) ?? {};
        if (p.sprint_group) {
          setSprintStatus((prev) => ({ ...prev, [p.sprint_group!]: "done" }));
        }
        return;
      }
      if (ev.type === "sprint_error") {
        const p = (ev.payload as { sprint_group?: string; message?: string }) ?? {};
        if (p.sprint_group) {
          setSprintStatus((prev) => ({ ...prev, [p.sprint_group!]: "error" }));
          setSprintErrors((prev) => ({
            ...prev,
            [p.sprint_group!]: p.message || "Sprint generation failed.",
          }));
        }
        return;
      }
      if (ev.type === "ticket") {
        upsertTicket(ev.payload as Ticket);
        return;
      }
      if (ev.type === "error") {
        // Whole-stream error. If this was a scoped retry, blame just that
        // column; otherwise surface a top-level error banner.
        const message =
          ((ev.payload as { message?: string })?.message) || "Generation failed";
        if (scopedSprints && scopedSprints.length > 0) {
          setSprintStatus((prev) => {
            const next = { ...prev };
            for (const sg of scopedSprints) next[sg] = "error";
            return next;
          });
          setSprintErrors((prev) => {
            const next = { ...prev };
            for (const sg of scopedSprints) next[sg] = message;
            return next;
          });
        } else {
          setStreamError(message);
        }
      }
    },
    [upsertTicket]
  );

  const runRealStream = useCallback(() => {
    if (!selectedFeatureId) return;
    connectionRef.current?.close();
    for (const conn of retryConnectionsRef.current.values()) conn.close();
    retryConnectionsRef.current.clear();
    setTickets([]);
    setStreamError(null);
    setStreaming(true);
    // Mark all 3 columns as streaming up front so the user sees activity
    // even before the backend's `sprint_started` events arrive.
    setSprintStatus(
      Object.fromEntries(ALL_SPRINTS.map((s) => [s, "streaming"])) as Record<
        string,
        SprintStatus
      >
    );
    setSprintErrors({});

    const url = `${API_BASE}/api/v1/features/${selectedFeatureId}/generate/tickets`;
    connectionRef.current = connectSSE({
      url,
      method: "POST",
      body: "{}",
      onEvent: (event) => handleSseEvent(event),
      onError: (err) => {
        setStreamError(err.message);
        setStreaming(false);
        // Any sprint still streaming becomes errored so its column gets
        // a retry button instead of a stuck spinner.
        setSprintStatus((prev) => {
          const next = { ...prev };
          let mutated = false;
          for (const sg of ALL_SPRINTS) {
            if (next[sg] === "streaming") {
              next[sg] = "error";
              mutated = true;
            }
          }
          if (!mutated) return prev;
          setSprintErrors((errs) => {
            const e = { ...errs };
            for (const sg of ALL_SPRINTS) {
              if (next[sg] === "error" && !e[sg]) e[sg] = err.message;
            }
            return e;
          });
          return next;
        });
      },
      onDone: () => {
        setStreaming(false);
        // Treat any sprint still flagged as streaming as a silent failure
        // (backend never emitted sprint_done). Surfaces a retry button.
        setSprintStatus((prev) => {
          const next = { ...prev };
          let mutated = false;
          for (const sg of ALL_SPRINTS) {
            if (next[sg] === "streaming") {
              next[sg] = "error";
              mutated = true;
            }
          }
          if (!mutated) return prev;
          setSprintErrors((errs) => {
            const e = { ...errs };
            for (const sg of ALL_SPRINTS) {
              if (next[sg] === "error" && !e[sg]) {
                e[sg] = "Sprint did not return any tickets.";
              }
            }
            return e;
          });
          return next;
        });
      },
    });
  }, [selectedFeatureId, handleSseEvent]);

  const runSprintRetry = useCallback(
    (sprintGroup: string) => {
      if (!selectedFeatureId) return;
      retryConnectionsRef.current.get(sprintGroup)?.close();
      // Drop tickets for this sprint so the column resets to skeleton.
      setTickets((prev) => prev.filter((t) => t.sprint_group !== sprintGroup));
      setSprintStatus((prev) => ({ ...prev, [sprintGroup]: "streaming" }));
      setSprintErrors((prev) => {
        if (!(sprintGroup in prev)) return prev;
        const next = { ...prev };
        delete next[sprintGroup];
        return next;
      });

      const url = `${API_BASE}/api/v1/features/${selectedFeatureId}/generate/tickets?sprint=${encodeURIComponent(
        sprintGroup
      )}`;
      const conn = connectSSE({
        url,
        method: "POST",
        body: "{}",
        onEvent: (event) => handleSseEvent(event, [sprintGroup]),
        onError: (err) => {
          setSprintStatus((prev) => ({ ...prev, [sprintGroup]: "error" }));
          setSprintErrors((prev) => ({ ...prev, [sprintGroup]: err.message }));
          retryConnectionsRef.current.delete(sprintGroup);
        },
        onDone: () => {
          setSprintStatus((prev) => {
            if (prev[sprintGroup] !== "streaming") return prev;
            // Backend ended without sprint_done — mark error.
            setSprintErrors((errs) => ({
              ...errs,
              [sprintGroup]:
                errs[sprintGroup] || "Retry did not return any tickets.",
            }));
            return { ...prev, [sprintGroup]: "error" };
          });
          retryConnectionsRef.current.delete(sprintGroup);
        },
      });
      retryConnectionsRef.current.set(sprintGroup, conn);
    },
    [selectedFeatureId, handleSseEvent]
  );

  const onGenerate = useCallback(() => {
    if (!selectedFeatureId) return;
    if (mock) {
      runMockStream();
    } else {
      // TODO: wire to real /generate/tickets once IL T-34 is reliably live.
      runRealStream();
    }
  }, [mock, runMockStream, runRealStream, selectedFeatureId]);

  const ticketCount = tickets.length;
  const headerActions = (
    <Button
      variant="primary"
      onClick={onGenerate}
      isLoading={streaming}
      disabled={!selectedFeatureId || streaming}
      iconLeft={!streaming ? <Wand2 className="h-3.5 w-3.5" /> : undefined}
    >
      {streaming ? "Generating…" : ticketCount > 0 ? "Regenerate" : "Generate Tickets"}
    </Button>
  );

  return (
    <div>
      <PageHeader
        eyebrow="M7 · Handoff"
        title="Handoff"
        description="Slice the active feature into sprint-grouped tickets — sized, dependency-aware, and ready to export to your tracker."
        actions={headerActions}
      />

      {!sprintId && (
        <InlineMessage tone="warn" className="mb-5">
          No active sprint —{" "}
          <a className="font-medium underline underline-offset-2" href="/upload">
            head to Upload
          </a>{" "}
          to create one before generating tickets.
        </InlineMessage>
      )}

      {mock && (
        <InlineMessage tone="info" className="mb-5" title="Mock mode">
          <span>
            <code className="font-mono text-[12px]">?mock=1</code> is active —
            tickets stream from a hardcoded generator and exports build
            client-side. Drop the flag once IL T-34 / T-35 are wired.
          </span>
        </InlineMessage>
      )}

      {featuresError && (
        <InlineMessage tone="danger" className="mb-5" title="Couldn't load features">
          {featuresError}
        </InlineMessage>
      )}

      {streamError && (
        <InlineMessage tone="danger" className="mb-5" title="Ticket generation error">
          {streamError}
        </InlineMessage>
      )}

      {sprintId && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-bg p-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-3.5 w-3.5 text-muted" aria-hidden />
            <p className="text-[12px] font-medium text-body">Source feature</p>
          </div>
          <div className="relative min-w-[260px] flex-1 sm:flex-none">
            <select
              value={selectedFeatureId ?? ""}
              onChange={(e) => onPickFeature(e.target.value)}
              disabled={featuresLoading || features.length === 0}
              className="w-full appearance-none rounded-lg border border-border bg-bg px-3 py-1.5 pr-8 text-[13px] text-heading outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted"
            >
              {features.length === 0 && (
                <option value="">
                  {featuresLoading ? "Loading features…" : "No features yet"}
                </option>
              )}
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} · RICE {f.rice_score.toFixed(1)}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              aria-hidden
            />
          </div>
          {selectedFeature && (
            <Badge tone="muted" mono className="ml-auto">
              {ticketCount} ticket{ticketCount === 1 ? "" : "s"}
            </Badge>
          )}
        </div>
      )}

      {!selectedFeatureId && features.length === 0 && !featuresLoading ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title="No features in this sprint"
          description="Generate features on the Features page first, then return here to slice them into tickets."
        />
      ) : (
        <div className="space-y-5">
          <TicketList
            tickets={tickets}
            streaming={streaming}
            sprintStatus={mock ? undefined : sprintStatus}
            sprintErrors={mock ? undefined : sprintErrors}
            onRetrySprint={mock ? undefined : runSprintRetry}
          />

          {streaming && tickets.length > 0 && (
            <p className="inline-flex items-center gap-1.5 text-[12px] text-muted">
              <Loader2 className="h-3 w-3 animate-spin" />
              Streaming additional tickets…
            </p>
          )}

          {ticketCount > 0 && !streaming && (
            <ExportPanel
              featureId={selectedFeatureId}
              tickets={tickets}
              mock={mock}
            />
          )}
        </div>
      )}
    </div>
  );
}
