"use client";

import { Layers, Loader2, Sparkles } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { FeatureCard } from "@/components/features/FeatureCard";
import { ImpactEffortMatrix } from "@/components/features/ImpactEffortMatrix";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { connectSSE, type SSEConnection } from "@/lib/sse";
import { SPRINT_ID_KEY } from "@/lib/sprintContext";
import type {
  Feature,
  Moscow,
  RoadmapSlot,
  SSEEvent,
} from "@/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

type RiceOverrideKey = "reach" | "impact" | "confidence" | "effort";

type PatchBody = {
  rice_overrides?: Partial<Record<RiceOverrideKey, number>>;
  roadmap_slot?: RoadmapSlot;
  pipeline_status?: string;
  moscow?: Moscow;
};

function isMockMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("mock") === "1";
}

function computeRiceScore(
  reach: number,
  impact: number,
  confidence: number,
  effort: number
): number {
  const e = Math.max(effort, 0.1);
  return Math.round(((reach * impact * confidence) / e) * 10) / 10;
}

function applyOverrides(feature: Feature, body: PatchBody): Feature {
  const next: Feature = { ...feature };
  if (body.rice_overrides) {
    const merged = { ...(feature.rice_overrides ?? {}), ...body.rice_overrides };
    next.rice_overrides = merged;
    const reach = merged.reach ?? feature.rice_reach;
    const impact = merged.impact ?? feature.rice_impact;
    const confidence = merged.confidence ?? feature.rice_confidence;
    const effort = merged.effort ?? feature.rice_effort;
    next.rice_score = computeRiceScore(reach, impact, confidence, effort);
  }
  if (body.roadmap_slot) next.roadmap_slot = body.roadmap_slot;
  if (body.moscow) next.moscow = body.moscow;
  if (body.pipeline_status) next.pipeline_status = body.pipeline_status as Feature["pipeline_status"];
  return next;
}

function makeMockFeatures(sprintId: string): Feature[] {
  const now = new Date().toISOString();
  const seeds: Array<Pick<
    Feature,
    "name" | "description" | "rice_impact" | "rice_effort" | "okr_alignment" | "okr_explanation" | "moscow" | "roadmap_slot"
  > & { reach: number; confidence: number }> = [
    {
      name: "Add dietary filter to recipe search",
      description:
        "Let users filter by allergen and diet (vegan, gluten-free) before saving a recipe — addresses the top friction in the search flow.",
      reach: 4500,
      rice_impact: 3,
      confidence: 0.9,
      rice_effort: 2,
      okr_alignment: "direct",
      okr_explanation: "Drives week-1 activation: filter usage correlates with first-save rate.",
      moscow: "must",
      roadmap_slot: "now",
    },
    {
      name: "Inline reactions on shared lists",
      description:
        "Heart/comment on each item so households can co-decide groceries without leaving the list view.",
      reach: 2400,
      rice_impact: 2,
      confidence: 0.7,
      rice_effort: 3,
      okr_alignment: "indirect",
      okr_explanation: "Lifts retention via collaboration; not directly on the north-star path.",
      moscow: "should",
      roadmap_slot: "next",
    },
    {
      name: "Bulk-import past grocery orders",
      description:
        "One-tap import from connected delivery accounts to seed the pantry on first run.",
      reach: 6800,
      rice_impact: 3,
      confidence: 0.6,
      rice_effort: 4,
      okr_alignment: "direct",
      okr_explanation: "Reduces empty-state for new users; biggest activation lever.",
      moscow: "should",
      roadmap_slot: "now",
    },
    {
      name: "Voice-only quick add",
      description:
        "Hold-to-talk widget that adds items to the active list while cooking.",
      reach: 1800,
      rice_impact: 2,
      confidence: 0.5,
      rice_effort: 4,
      okr_alignment: "none",
      okr_explanation: "Delight feature; no clean line to the activation OKR yet.",
      moscow: "could",
      roadmap_slot: "later",
    },
    {
      name: "Smart leftovers planner",
      description:
        "Suggests next-day meals from current pantry contents to reduce waste prompts.",
      reach: 3000,
      rice_impact: 2,
      confidence: 0.8,
      rice_effort: 3,
      okr_alignment: "indirect",
      okr_explanation: "Engagement driver; supports retention OKR loosely.",
      moscow: "could",
      roadmap_slot: "next",
    },
    {
      name: "Offline mode for shopping list",
      description:
        "Persist the active list locally and sync on reconnect — directly addresses lost-in-store complaints.",
      reach: 5200,
      rice_impact: 3,
      confidence: 0.85,
      rice_effort: 2,
      okr_alignment: "direct",
      okr_explanation: "Removes a hard blocker users cite when uninstalling.",
      moscow: "must",
      roadmap_slot: "now",
    },
  ];

  return seeds.map((seed, idx) => {
    const score = computeRiceScore(
      seed.reach,
      seed.rice_impact,
      seed.confidence,
      seed.rice_effort
    );
    return {
      id: `mock-feat-${idx + 1}`,
      sprint_id: sprintId,
      theme_id: null,
      name: seed.name,
      description: seed.description,
      rice_reach: seed.reach,
      rice_impact: seed.rice_impact,
      rice_confidence: seed.confidence,
      rice_effort: seed.rice_effort,
      rice_score: score,
      rice_overrides: null,
      okr_alignment: seed.okr_alignment,
      okr_explanation: seed.okr_explanation,
      roadmap_slot: seed.roadmap_slot,
      pipeline_status: "prioritized",
      moscow: seed.moscow,
      created_at: now,
    };
  });
}

function FeatureSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
      <div className="flex items-start justify-between gap-3">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-5 w-16" />
      </div>
      <Skeleton className="mt-3 h-3 w-full" />
      <Skeleton className="mt-2 h-3 w-4/5" />
      <div className="mt-4 flex gap-2">
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-16" />
        <Skeleton className="ml-auto h-7 w-20" />
      </div>
    </div>
  );
}

export default function FeaturesPage() {
  const [sprintId, setSprintId] = useState("");
  const [features, setFeatures] = useState<Feature[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mock, setMock] = useState(false);
  const connectionRef = useRef<SSEConnection | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSprintId(localStorage.getItem(SPRINT_ID_KEY) ?? "");
    setMock(isMockMode());
  }, []);

  // Fetch any features that already exist for this sprint (e.g. after refresh).
  useEffect(() => {
    let cancelled = false;
    if (!sprintId) {
      setLoadingExisting(false);
      return () => {};
    }
    if (mock) {
      // Mock mode keeps the canvas empty until "Generate" is clicked.
      setLoadingExisting(false);
      return () => {};
    }
    setLoadingExisting(true);
    void api
      .get<Feature[]>(`/sprints/${sprintId}/features`)
      .then((data) => {
        if (cancelled) return;
        setFeatures(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        // 404 / no router yet — silently ignore; user can still stream new ones.
      })
      .finally(() => {
        if (!cancelled) setLoadingExisting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sprintId, mock]);

  useEffect(
    () => () => {
      connectionRef.current?.close();
    },
    []
  );

  const sortedFeatures = useMemo(
    () => [...features].sort((a, b) => b.rice_score - a.rice_score),
    [features]
  );

  const upsertFeature = useCallback((incoming: Feature) => {
    setFeatures((prev) => {
      const idx = prev.findIndex((f) => f.id === incoming.id);
      if (idx === -1) return [...prev, incoming];
      const next = [...prev];
      next[idx] = incoming;
      return next;
    });
  }, []);

  const runMockStream = useCallback(() => {
    if (!sprintId) {
      setError("No active sprint. Create one on the Upload page.");
      return;
    }
    setError(null);
    setFeatures([]);
    setStreaming(true);
    const seeds = makeMockFeatures(sprintId);
    seeds.forEach((f, i) => {
      setTimeout(() => {
        upsertFeature(f);
        if (i === seeds.length - 1) setStreaming(false);
      }, 250 * (i + 1));
    });
  }, [sprintId, upsertFeature]);

  const runRealStream = useCallback(() => {
    if (!sprintId) {
      setError("No active sprint. Create one on the Upload page.");
      return;
    }
    connectionRef.current?.close();
    setError(null);
    setFeatures([]);
    setStreaming(true);

    const url = `${API_BASE}/api/v1/sprints/${sprintId}/decide`;
    connectionRef.current = connectSSE({
      url,
      method: "POST",
      body: "{}",
      onEvent: (event: SSEEvent) => {
        if (event.type === "feature") {
          upsertFeature(event.payload);
        }
      },
      onError: (err) => {
        setError(err.message);
        setStreaming(false);
      },
      onDone: () => {
        setStreaming(false);
      },
    });
  }, [sprintId, upsertFeature]);

  const handleDecide = useCallback(() => {
    if (mock) {
      runMockStream();
    } else {
      // TODO: wire to real /decide once BE T-24 is reliably live.
      runRealStream();
    }
  }, [mock, runMockStream, runRealStream]);

  const handlePatch = useCallback(
    async (featureId: string, body: PatchBody): Promise<void> => {
      if (mock) {
        setFeatures((prev) =>
          prev.map((f) => (f.id === featureId ? applyOverrides(f, body) : f))
        );
        return;
      }
      // TODO: real PATCH lands per PRD §5; same envelope is supported by api.patch.
      const updated = await api.patch<Feature>(`/features/${featureId}`, body);
      setFeatures((prev) =>
        prev.map((f) => (f.id === updated.id ? updated : f))
      );
    },
    [mock]
  );

  const totalCount = sortedFeatures.length;
  const generatedHeader = streaming
    ? "Streaming proposals…"
    : totalCount > 0
    ? `${totalCount} feature${totalCount === 1 ? "" : "s"} ranked by RICE`
    : "No features yet";

  return (
    <div>
      <PageHeader
        eyebrow="M3 · Feature shaping"
        title="Features"
        description="Themes graduate into features here, ranked by RICE and tagged against your active OKRs. Click any RICE badge to override the model."
        actions={
          <div className="flex flex-col items-end gap-1.5">
            <Button
              variant="primary"
              onClick={handleDecide}
              disabled={!sprintId || streaming}
              isLoading={streaming}
              iconLeft={!streaming ? <Sparkles className="h-3.5 w-3.5" /> : undefined}
            >
              {streaming ? "Generating…" : "Generate features"}
            </Button>
            {streaming && (
              <span
                className="inline-flex items-center gap-1.5 text-[11.5px] text-muted"
                aria-live="polite"
              >
                <Loader2 className="h-3 w-3 animate-spin" />
                Decisioning themes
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
          to create one before generating features.
        </InlineMessage>
      )}

      {mock && (
        <InlineMessage tone="info" className="mb-5" title="Mock mode">
          <span>
            <code className="font-mono text-[12px]">?mock=1</code> is active —
            features and PATCHes run client-side. Drop the flag once BE T-24 is
            wired.
          </span>
        </InlineMessage>
      )}

      {error && (
        <InlineMessage tone="danger" className="mb-5" title="Feature generation error">
          {error}
        </InlineMessage>
      )}

      <section className="mb-12">
        <div className="mb-4 flex items-baseline justify-between gap-2">
          <div>
            <h2 className="font-serif text-[18px] font-medium text-heading">
              Proposals
            </h2>
            <p className="mt-0.5 text-[12.5px] text-muted">{generatedHeader}</p>
          </div>
          {totalCount > 0 && (
            <Badge tone="muted" mono>
              sorted · rice desc
            </Badge>
          )}
        </div>

        {loadingExisting && features.length === 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <li key={`init-${i}`}>
                <FeatureSkeleton />
              </li>
            ))}
          </ul>
        ) : streaming && features.length === 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <li key={`stream-${i}`}>
                <FeatureSkeleton />
              </li>
            ))}
          </ul>
        ) : sortedFeatures.length === 0 ? (
          <EmptyState
            icon={<Layers className="h-5 w-5" />}
            title="No features yet"
            description="Generate feature proposals from your synthesized themes — Lumen will rank them by RICE and align them to your OKRs."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sortedFeatures.map((feature, i) => (
              <li key={feature.id}>
                <FeatureCard
                  feature={feature}
                  staggerIndex={i}
                  onPatch={handlePatch}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <div className="mb-4 flex items-baseline justify-between gap-2">
          <div>
            <h2 className="font-serif text-[18px] font-medium text-heading">
              Impact × Effort
            </h2>
            <p className="mt-0.5 text-[12.5px] text-muted">
              Quick visual of where each feature lands. Hover any dot for the
              feature name and RICE score.
            </p>
          </div>
        </div>
        <ImpactEffortMatrix features={sortedFeatures} />
      </section>
    </div>
  );
}
