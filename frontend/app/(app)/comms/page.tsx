"use client";

import { clsx } from "clsx";
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  Loader2,
  Megaphone,
  MessageSquare,
  Pencil,
  Sparkles,
  Users,
  Wand2,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import * as Tabs from "@radix-ui/react-tabs";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { connectSSE, type SSEConnection } from "@/lib/sse";
import { SPRINT_ID_KEY } from "@/lib/sprintContext";
import type { Feature, SSEEvent } from "@/types";

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

type CommsType = "handoff_doc" | "stakeholder_onepager" | "slack_draft";

type CommsArtifact = { type: CommsType; content: string };

type CommsTabConfig = {
  id: CommsType;
  label: string;
  audience: string;
  icon: React.ReactNode;
};

const COMMS_TABS: CommsTabConfig[] = [
  {
    id: "handoff_doc",
    label: "Engineering Handoff",
    audience: "Engineering team · ~500 words",
    icon: <MessageSquare className="h-3.5 w-3.5" />,
  },
  {
    id: "stakeholder_onepager",
    label: "Stakeholder One-pager",
    audience: "CEO / execs · ~200 words",
    icon: <Megaphone className="h-3.5 w-3.5" />,
  },
  {
    id: "slack_draft",
    label: "Slack Draft",
    audience: "Eng team Slack · ~100 words",
    icon: <Users className="h-3.5 w-3.5" />,
  },
];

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

function mockContent(type: CommsType, featureName: string): string {
  switch (type) {
    case "handoff_doc":
      return `# Engineering Handoff — ${featureName}

**Context.** ${featureName} is the highest-RICE feature in this sprint and directly addresses the activation drop-off described in the PRD. Shipping it cleanly in two sprints unblocks the wider retention OKR.

**PRD link.** [PRD: ${featureName}](#)

**Scope summary.** 11 tickets across 3 sprints. Sprint 1 lays the schema migration and the chip-state persistence service. Sprint 2 ships the chip UI behind a feature flag. Sprint 3 cleans up edge cases and adds the metrics dashboard.

**Key technical decisions.**
- Persistence keyed off \`user_id\` (not session) so chips survive logout.
- New \`recipe_dietary_tags\` table — see migration in T-02.
- Search query is a server-side join; no client-side post-filter (latency budget = 120ms p95).

**Open questions.**
1. Do we need to back-fill historic recipes with structured tags, or only forward-fill new ones?
2. Who owns the analytics dashboard for filter usage metrics — eng or data?
3. The "show me this anyway" override is out of scope — confirm we can skip it for the v1 ship.

— Lumen comms generator`;
    case "stakeholder_onepager":
      return `# ${featureName} — Executive One-pager

## Why this
Users repeatedly bounce out of recipe discovery because dietary constraints aren't visible until they read the ingredient list. Three feedback channels — interviews, app reviews, support tickets — all converge on the same friction.

## What it is
A dedicated dietary-filter chip set that ships before any recipe is rendered. Users tap once, and the home feed and search both honour those rules without re-asking.

## Expected impact
- **Filter usage rate:** 0% → 35% of search sessions in week 1
- **First-save activation:** 22% → 30% (north-star metric)
- **Support tickets tagged \`dietary\`:** 14/wk → 5/wk

## Timeline
Three sprints. Behind a feature flag in Sprint 2; full rollout end of Sprint 3.

— Lumen comms generator`;
    case "slack_draft":
      return `:rocket: **Shipping ${featureName}** — the dietary filter chip work kicks off Monday.

If you're filtering recipes for vegan or allergen-aware households, this is the change they've been asking for. We've broken it into 11 tickets across 3 sprints.

[PRD: ${featureName}](#)

Please review tickets T-01 through T-04 by Thursday EOD so we can groom the rest at sprint planning.`;
  }
}

function tabIndex(type: CommsType): number {
  return COMMS_TABS.findIndex((t) => t.id === type);
}

function CopyButton({ text, disabled }: { text: string; disabled?: boolean }) {
  const [copied, setCopied] = useState(false);
  const onCopy = useCallback(async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Fallback: select+execCommand isn't worth the size penalty for hackathon
    }
  }, [text]);

  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => void onCopy()}
      disabled={disabled || !text}
      iconLeft={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

export default function CommsPage() {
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

  const [activeTab, setActiveTab] = useState<CommsType>("handoff_doc");
  const [docs, setDocs] = useState<Partial<Record<CommsType, string>>>({});
  const [editing, setEditing] = useState<Partial<Record<CommsType, boolean>>>({});
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [arrivedTypes, setArrivedTypes] = useState<Set<CommsType>>(
    () => new Set()
  );
  const [errorByType, setErrorByType] = useState<Partial<Record<CommsType, string>>>({});
  const [pendingTypes, setPendingTypes] = useState<Set<CommsType>>(
    () => new Set()
  );
  const [retryingTypes, setRetryingTypes] = useState<Set<CommsType>>(
    () => new Set()
  );
  const retryConnectionsRef = useRef<Map<CommsType, SSEConnection>>(new Map());

  const connectionRef = useRef<SSEConnection | null>(null);
  const mockTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setMock(isMockMode());
    setSprintId(localStorage.getItem(SPRINT_ID_KEY) ?? "");
  }, []);

  // Load features for the picker.
  useEffect(() => {
    let cancelled = false;

    // Mock mode short-circuits the API entirely so the page is testable
    // without a backend.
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

  const selectedFeature = useMemo(
    () => features.find((f) => f.id === selectedFeatureId) ?? null,
    [features, selectedFeatureId]
  );

  // Hydrate previously-saved comms artifacts when the selected feature changes.
  useEffect(() => {
    if (mock) return;
    if (!selectedFeatureId) return;
    let cancelled = false;
    void api
      .get<{
        feature_id: string;
        comms: Array<{ id: string; type: CommsType; content_md: string }>;
      }>(`/features/${selectedFeatureId}/comms`)
      .then((data) => {
        if (cancelled) return;
        const items = Array.isArray(data?.comms) ? data.comms : [];
        if (items.length === 0) return;
        const nextDocs: Partial<Record<CommsType, string>> = {};
        const arrived = new Set<CommsType>();
        for (const item of items) {
          if (
            item &&
            (item.type === "handoff_doc" ||
              item.type === "stakeholder_onepager" ||
              item.type === "slack_draft") &&
            typeof item.content_md === "string"
          ) {
            nextDocs[item.type] = item.content_md;
            arrived.add(item.type);
          }
        }
        if (arrived.size > 0) {
          setDocs(nextDocs);
          setArrivedTypes(arrived);
        }
      })
      .catch(() => {
        // Silent — endpoint may 404 in older deployments; user can still generate.
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFeatureId, mock]);

  const onPickFeature = useCallback(
    (id: string) => {
      setSelectedFeatureId(id);
      setDocs({});
      setEditing({});
      setArrivedTypes(new Set());
      setErrorByType({});
      setPendingTypes(new Set());
      setRetryingTypes(new Set());
      setStreamError(null);
      setStreaming(false);
      connectionRef.current?.close();
      for (const conn of retryConnectionsRef.current.values()) conn.close();
      retryConnectionsRef.current.clear();
      const params = new URLSearchParams(window.location.search);
      params.set("featureId", id);
      router.replace(`/comms?${params.toString()}`, { scroll: false });
    },
    [router]
  );

  const ingestArtifact = useCallback((doc: CommsArtifact) => {
    if (!doc || typeof doc !== "object" || !doc.type || !doc.content) return;
    const allowed: CommsType[] = ["handoff_doc", "stakeholder_onepager", "slack_draft"];
    if (!allowed.includes(doc.type)) return;
    setDocs((prev) => ({ ...prev, [doc.type]: doc.content }));
    setArrivedTypes((prev) => {
      const next = new Set(prev);
      next.add(doc.type);
      return next;
    });
    setErrorByType((prev) => {
      if (!(doc.type in prev)) return prev;
      const next = { ...prev };
      delete next[doc.type];
      return next;
    });
    setPendingTypes((prev) => {
      if (!prev.has(doc.type)) return prev;
      const next = new Set(prev);
      next.delete(doc.type);
      return next;
    });
    setRetryingTypes((prev) => {
      if (!prev.has(doc.type)) return prev;
      const next = new Set(prev);
      next.delete(doc.type);
      return next;
    });
  }, []);

  const ingestPerTypeError = useCallback((type: CommsType, message: string) => {
    setErrorByType((prev) => ({ ...prev, [type]: message }));
    setPendingTypes((prev) => {
      if (!prev.has(type)) return prev;
      const next = new Set(prev);
      next.delete(type);
      return next;
    });
    setRetryingTypes((prev) => {
      if (!prev.has(type)) return prev;
      const next = new Set(prev);
      next.delete(type);
      return next;
    });
  }, []);

  const handleSseEvent = useCallback(
    (event: SSEEvent) => {
      const ev = event as unknown as { type?: unknown; payload?: unknown };
      const payload = ev.payload;
      if (
        ev.type === "error" &&
        payload &&
        typeof payload === "object" &&
        "type" in payload &&
        typeof (payload as { type: unknown }).type === "string" &&
        "message" in payload
      ) {
        const p = payload as { type: string; message: unknown };
        const allowed: CommsType[] = [
          "handoff_doc",
          "stakeholder_onepager",
          "slack_draft",
        ];
        if (allowed.includes(p.type as CommsType)) {
          ingestPerTypeError(
            p.type as CommsType,
            String(p.message ?? "Generation failed")
          );
          return;
        }
      }
      if (
        payload &&
        typeof payload === "object" &&
        "type" in payload &&
        "content" in payload &&
        typeof (payload as { type: unknown }).type === "string" &&
        typeof (payload as { content: unknown }).content === "string"
      ) {
        ingestArtifact(payload as CommsArtifact);
      }
    },
    [ingestArtifact, ingestPerTypeError]
  );

  const runMockStream = useCallback(() => {
    if (!selectedFeature) return;
    setDocs({});
    setEditing({});
    setArrivedTypes(new Set());
    setErrorByType({});
    setPendingTypes(new Set(COMMS_TABS.map((t) => t.id)));
    setRetryingTypes(new Set());
    setStreamError(null);
    setStreaming(true);
    const featureName = selectedFeature.name;

    COMMS_TABS.forEach((tab, i) => {
      const t = setTimeout(() => {
        ingestArtifact({ type: tab.id, content: mockContent(tab.id, featureName) });
        if (i === COMMS_TABS.length - 1) setStreaming(false);
      }, 800 * (i + 1));
      mockTimersRef.current.push(t);
    });
  }, [selectedFeature, ingestArtifact]);

  const runRealStream = useCallback(() => {
    if (!selectedFeatureId) return;
    connectionRef.current?.close();
    setDocs({});
    setEditing({});
    setArrivedTypes(new Set());
    setErrorByType({});
    setPendingTypes(new Set(COMMS_TABS.map((t) => t.id)));
    setRetryingTypes(new Set());
    setStreamError(null);
    setStreaming(true);

    const url = `${API_BASE}/api/v1/features/${selectedFeatureId}/generate/comms`;
    connectionRef.current = connectSSE({
      url,
      method: "POST",
      body: JSON.stringify({
        types: ["handoff_doc", "stakeholder_onepager", "slack_draft"],
      }),
      onEvent: handleSseEvent,
      onError: (err) => {
        setStreamError(err.message);
        setStreaming(false);
        // Any types still pending after a hard stream error are marked errored
        // so the user gets a per-tile retry instead of a stuck spinner.
        setPendingTypes((prev) => {
          if (prev.size === 0) return prev;
          setErrorByType((errs) => {
            const next = { ...errs };
            for (const t of prev) if (!(t in next)) next[t] = err.message;
            return next;
          });
          return new Set();
        });
      },
      onDone: () => {
        setStreaming(false);
        // Anything still pending without an artifact or explicit per-type
        // error gets surfaced as a generic per-tile error.
        setPendingTypes((prev) => {
          if (prev.size === 0) return prev;
          setErrorByType((errs) => {
            const next = { ...errs };
            for (const t of prev) if (!(t in next)) next[t] = "Generation did not return an artifact.";
            return next;
          });
          return new Set();
        });
      },
    });
  }, [selectedFeatureId, handleSseEvent]);

  const retryType = useCallback(
    (type: CommsType) => {
      if (!selectedFeatureId) return;
      // Tear down any prior retry stream for this type so we don't leak
      // multiple concurrent connections per tile.
      retryConnectionsRef.current.get(type)?.close();

      setErrorByType((prev) => {
        if (!(type in prev)) return prev;
        const next = { ...prev };
        delete next[type];
        return next;
      });
      setPendingTypes((prev) => {
        const next = new Set(prev);
        next.add(type);
        return next;
      });
      setRetryingTypes((prev) => {
        const next = new Set(prev);
        next.add(type);
        return next;
      });

      const url = `${API_BASE}/api/v1/features/${selectedFeatureId}/generate/comms`;
      const conn = connectSSE({
        url,
        method: "POST",
        body: JSON.stringify({ types: [type] }),
        onEvent: handleSseEvent,
        onError: (err) => {
          ingestPerTypeError(type, err.message);
          retryConnectionsRef.current.delete(type);
        },
        onDone: () => {
          // If the retry stream closed without producing an artifact, surface
          // it as a tile-level error instead of leaving the spinner up.
          setPendingTypes((prev) => {
            if (!prev.has(type)) return prev;
            ingestPerTypeError(type, "Retry did not return an artifact.");
            return prev;
          });
          retryConnectionsRef.current.delete(type);
        },
      });
      retryConnectionsRef.current.set(type, conn);
    },
    [selectedFeatureId, handleSseEvent, ingestPerTypeError]
  );

  const onGenerate = useCallback(() => {
    if (!selectedFeatureId) return;
    if (mock) {
      runMockStream();
    } else {
      // TODO: wire to real /generate/comms once BE T-36 is reliably live.
      runRealStream();
    }
  }, [mock, runMockStream, runRealStream, selectedFeatureId]);

  const totalArrived = arrivedTypes.size;
  const hasAny = totalArrived > 0;

  const headerActions = (
    <Button
      variant="primary"
      onClick={onGenerate}
      isLoading={streaming}
      disabled={!selectedFeatureId || streaming}
      iconLeft={!streaming ? <Wand2 className="h-3.5 w-3.5" /> : undefined}
    >
      {streaming ? "Generating…" : hasAny ? "Regenerate" : "Generate Comms"}
    </Button>
  );

  return (
    <div>
      <PageHeader
        eyebrow="M6 · Comms"
        title="Comms"
        description="One source feature, three audiences. Lumen drafts the engineering handoff, the exec one-pager, and a Slack announcement — tone-matched to your settings."
        actions={headerActions}
      />

      {!sprintId && (
        <InlineMessage tone="warn" className="mb-5">
          No active sprint —{" "}
          <a className="font-medium underline underline-offset-2" href="/upload">
            head to Upload
          </a>{" "}
          to create one before generating comms.
        </InlineMessage>
      )}

      {mock && (
        <InlineMessage tone="info" className="mb-5" title="Mock mode">
          <span>
            <code className="font-mono text-[12px]">?mock=1</code> is active —
            comms artifacts stream from a hardcoded generator. Drop the flag
            once BE T-36 is wired.
          </span>
        </InlineMessage>
      )}

      {featuresError && (
        <InlineMessage tone="danger" className="mb-5" title="Couldn't load features">
          {featuresError}
        </InlineMessage>
      )}

      {streamError && (
        <InlineMessage tone="danger" className="mb-5" title="Comms generation error">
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
              {totalArrived}/{COMMS_TABS.length} drafts
            </Badge>
          )}
        </div>
      )}

      {!hasAny && !streaming ? (
        <EmptyState
          icon={<MessageSquare className="h-5 w-5" />}
          title="No comms drafts yet"
          description={
            selectedFeatureId
              ? "Click Generate Comms — Lumen produces the engineering handoff, the exec one-pager, and a Slack draft in three tabs."
              : "Pick a feature above, then click Generate Comms to draft all three audience-tuned documents at once."
          }
        />
      ) : (
        <Tabs.Root
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as CommsType)}
        >
          <Tabs.List
            aria-label="Comms documents"
            className="mb-4 flex flex-wrap gap-1 rounded-lg border border-border bg-surface/40 p-1"
          >
            {COMMS_TABS.map((tab) => {
              const arrived = arrivedTypes.has(tab.id);
              const idx = tabIndex(tab.id);
              return (
                <Tabs.Trigger
                  key={tab.id}
                  value={tab.id}
                  className={clsx(
                    "group inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                    "data-[state=active]:bg-bg data-[state=active]:text-heading data-[state=active]:shadow-[0_1px_2px_rgba(27,45,80,0.06)]",
                    "data-[state=inactive]:text-muted data-[state=inactive]:hover:text-body"
                  )}
                >
                  <span className="text-muted group-data-[state=active]:text-tag-blue-text">
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  <span
                    className={clsx(
                      "ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full font-mono text-[9.5px]",
                      arrived
                        ? "bg-tag-green-bg text-tag-green-text"
                        : "bg-surface-2 text-muted"
                    )}
                  >
                    {arrived ? <Check className="h-2.5 w-2.5" strokeWidth={2.75} /> : idx + 1}
                  </span>
                </Tabs.Trigger>
              );
            })}
          </Tabs.List>

          {COMMS_TABS.map((tab) => {
            const content = docs[tab.id] ?? "";
            const isEditing = Boolean(editing[tab.id]);
            const arrived = arrivedTypes.has(tab.id);
            const tileError = errorByType[tab.id];
            const isPending = pendingTypes.has(tab.id) && !arrived && !tileError;
            const isRetrying = retryingTypes.has(tab.id);

            return (
              <Tabs.Content
                key={tab.id}
                value={tab.id}
                className="rounded-xl border border-border bg-bg shadow-[0_1px_2px_rgba(27,45,80,0.04)]"
              >
                <header className="flex flex-wrap items-center gap-3 border-b border-border/60 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
                      {tab.audience}
                    </p>
                    <h3 className="font-serif text-[15.5px] font-medium text-heading">
                      {tab.label}
                    </h3>
                  </div>
                  <div className="ml-auto flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setEditing((prev) => ({ ...prev, [tab.id]: !prev[tab.id] }))
                      }
                      disabled={!arrived}
                      className={clsx(
                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                        isEditing
                          ? "border-primary/30 bg-primary/5 text-primary"
                          : "border-border bg-bg text-muted hover:border-border-2 hover:text-body"
                      )}
                    >
                      {isEditing ? (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Preview
                        </>
                      ) : (
                        <>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </>
                      )}
                    </button>
                    <CopyButton text={content} disabled={!arrived} />
                  </div>
                </header>

                <div className="p-4">
                  {!arrived ? (
                    tileError ? (
                      <div className="space-y-2">
                        <InlineMessage
                          tone="danger"
                          title={`${tab.label} failed`}
                        >
                          {tileError}
                        </InlineMessage>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => retryType(tab.id)}
                          isLoading={isRetrying}
                          disabled={isRetrying}
                          iconLeft={
                            !isRetrying ? <Wand2 className="h-3.5 w-3.5" /> : undefined
                          }
                        >
                          {isRetrying ? "Retrying…" : `Retry ${tab.label}`}
                        </Button>
                      </div>
                    ) : isPending || streaming ? (
                      <div className="space-y-2">
                        <Skeleton className="h-3 w-[35%]" />
                        <Skeleton className="h-3 w-[90%]" />
                        <Skeleton className="h-3 w-[80%]" />
                        <Skeleton className="h-3 w-[60%]" />
                        <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] text-muted">
                          <Loader2 className="h-3 w-3 animate-spin" /> Drafting{" "}
                          {tab.label.toLowerCase()}…
                        </p>
                      </div>
                    ) : (
                      <p className="text-[12.5px] text-muted">
                        Not generated yet. Click Generate Comms to produce all three drafts.
                      </p>
                    )
                  ) : isEditing ? (
                    <textarea
                      value={content}
                      onChange={(e) =>
                        setDocs((prev) => ({ ...prev, [tab.id]: e.target.value }))
                      }
                      rows={Math.max(12, Math.min(28, content.split("\n").length + 2))}
                      className="w-full resize-y rounded-lg border border-border bg-bg p-3 font-mono text-[12.5px] leading-relaxed text-body outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                      spellCheck
                    />
                  ) : (
                    <article className="prd-content text-[14px] leading-relaxed text-body">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          h1: ({ children }) => (
                            <h2 className="mt-3 mb-2 font-serif text-[18px] font-medium text-heading">
                              {children}
                            </h2>
                          ),
                          h2: ({ children }) => (
                            <h3 className="mt-4 mb-2 font-serif text-[15.5px] font-medium text-heading">
                              {children}
                            </h3>
                          ),
                          h3: ({ children }) => (
                            <h4 className="mt-3 mb-1.5 text-[13px] font-semibold uppercase tracking-[0.04em] text-muted">
                              {children}
                            </h4>
                          ),
                          p: ({ children }) => (
                            <p className="my-2 leading-relaxed">{children}</p>
                          ),
                          ul: ({ children }) => (
                            <ul className="my-2 ml-4 list-disc space-y-1 marker:text-muted">
                              {children}
                            </ul>
                          ),
                          ol: ({ children }) => (
                            <ol className="my-2 ml-4 list-decimal space-y-1 marker:text-muted">
                              {children}
                            </ol>
                          ),
                          li: ({ children }) => (
                            <li className="leading-relaxed">{children}</li>
                          ),
                          strong: ({ children }) => (
                            <strong className="font-semibold text-heading">
                              {children}
                            </strong>
                          ),
                          a: ({ href, children }) => (
                            <a
                              href={href}
                              className="text-primary underline underline-offset-2 hover:text-primary-h"
                            >
                              {children}
                            </a>
                          ),
                          code: ({ children }) => (
                            <code className="rounded bg-surface px-1 py-0.5 font-mono text-[12px] text-heading">
                              {children}
                            </code>
                          ),
                        }}
                      >
                        {content}
                      </ReactMarkdown>
                    </article>
                  )}
                </div>
              </Tabs.Content>
            );
          })}
        </Tabs.Root>
      )}
    </div>
  );
}
