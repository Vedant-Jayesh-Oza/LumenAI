"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as Dialog from "@radix-ui/react-dialog";
import { clsx } from "clsx";
import {
  ArrowRight,
  ExternalLink,
  GripVertical,
  Workflow,
  X,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { OkrAlignmentTag } from "@/components/features/OkrAlignmentTag";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import { SPRINT_ID_KEY } from "@/lib/sprintContext";
import type { Feature, Moscow, PipelineStatus, RoadmapSlot } from "@/types";

const ROADMAP_COLUMNS: Array<{ id: RoadmapSlot; label: string; hint: string }> = [
  { id: "now", label: "Now", hint: "Active sprint commitments." },
  { id: "next", label: "Next", hint: "Queued for the upcoming sprint." },
  { id: "later", label: "Later", hint: "On the radar — not committed." },
];

const PIPELINE_STATUS_LABEL: Record<PipelineStatus, string> = {
  ingestion: "Ingestion",
  synthesis: "Synthesis",
  prioritized: "Prioritized",
  spec_draft: "Spec Draft",
  handoff: "Handoff",
  done: "Done",
};

const moscowToneFor: Record<Moscow, NonNullable<Parameters<typeof Badge>[0]["tone"]>> = {
  must: "danger",
  should: "warn",
  could: "blue",
  wont: "muted",
};

const moscowLabelFor: Record<Moscow, string> = {
  must: "Must",
  should: "Should",
  could: "Could",
  wont: "Won’t",
};

function isMockMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("mock") === "1";
}

function makePipelineMock(sprintId: string): Feature[] {
  const now = new Date().toISOString();
  const seeds: Array<{
    name: string;
    status: PipelineStatus;
    rice: number;
    moscow: Moscow;
    okr: Feature["okr_alignment"];
    roadmap: RoadmapSlot;
    description: string;
  }> = [
    {
      name: "Add dietary filter to recipe search",
      status: "spec_draft",
      rice: 60.8,
      moscow: "must",
      okr: "direct",
      roadmap: "now",
      description: "Let users filter by allergen and diet before browsing recipes.",
    },
    {
      name: "Offline mode for shopping list",
      status: "prioritized",
      rice: 56.4,
      moscow: "must",
      okr: "direct",
      roadmap: "now",
      description: "Persist the active list locally and sync on reconnect.",
    },
    {
      name: "Bulk-import past grocery orders",
      status: "prioritized",
      rice: 30.6,
      moscow: "should",
      okr: "direct",
      roadmap: "now",
      description: "One-tap import from connected delivery accounts to seed the pantry.",
    },
    {
      name: "Inline reactions on shared lists",
      status: "synthesis",
      rice: 11.2,
      moscow: "should",
      okr: "indirect",
      roadmap: "next",
      description: "Heart/comment on each item so households can co-decide groceries.",
    },
    {
      name: "Smart leftovers planner",
      status: "synthesis",
      rice: 16.0,
      moscow: "could",
      okr: "indirect",
      roadmap: "next",
      description: "Suggest next-day meals from current pantry contents.",
    },
    {
      name: "Voice-only quick add",
      status: "ingestion",
      rice: 4.5,
      moscow: "could",
      okr: "none",
      roadmap: "later",
      description: "Hold-to-talk widget that adds items while cooking.",
    },
    {
      name: "Recipe rating import (Yelp / IG)",
      status: "ingestion",
      rice: 6.7,
      moscow: "could",
      okr: "none",
      roadmap: "later",
      description: "Pull review-derived ratings to seed personalized rankings.",
    },
    {
      name: "Pantry waste alerts",
      status: "handoff",
      rice: 24.0,
      moscow: "should",
      okr: "direct",
      roadmap: "now",
      description: "Warn when items are about to expire based on purchase logs.",
    },
    {
      name: "Onboarding tour rewrite",
      status: "done",
      rice: 18.0,
      moscow: "should",
      okr: "direct",
      roadmap: "now",
      description: "Trim the first-run tour to three screens, key activation moments only.",
    },
  ];
  return seeds.map((s, i) => ({
    id: `mock-pl-${i + 1}`,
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
    okr_explanation:
      s.okr === "direct"
        ? "Drives the activation OKR directly via the north-star metric."
        : s.okr === "indirect"
        ? "Lifts retention indirectly; complementary to the active OKR set."
        : "No clean line to a current OKR yet.",
    roadmap_slot: s.roadmap,
    pipeline_status: s.status,
    moscow: s.moscow,
    created_at: now,
  }));
}

function RoadmapBoardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div
          key={i}
          className="flex h-[280px] flex-col rounded-xl border border-border bg-surface/30"
        >
          <div className="border-b border-border/60 px-4 py-3">
            <Skeleton className="h-3 w-20" />
          </div>
          <div className="space-y-2 p-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

type PatchBody = {
  pipeline_status?: PipelineStatus;
  roadmap_slot?: RoadmapSlot;
};

type FeatureDrawerProps = {
  feature: Feature | null;
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onPatch: (id: string, body: PatchBody) => Promise<void>;
};

function FeatureDrawer({
  feature,
  open,
  busy,
  onOpenChange,
  onPatch,
}: FeatureDrawerProps) {
  const found = Boolean(feature);

  const onMoveRoadmap = useCallback(
    async (slot: RoadmapSlot) => {
      if (!feature || feature.roadmap_slot === slot) return;
      await onPatch(feature.id, { roadmap_slot: slot });
    },
    [feature, onPatch]
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-heading/40 backdrop-blur-sm" />
        <Dialog.Content
          className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-border bg-bg shadow-[0_-12px_40px_-12px_rgba(27,45,80,0.25)] outline-none"
          aria-describedby={undefined}
        >
          <div className="shrink-0 border-b border-border px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="eyebrow mb-1">Feature detail</p>
                <Dialog.Title className="font-serif text-[18px] font-medium leading-snug text-heading">
                  {feature?.name ?? "No feature selected"}
                </Dialog.Title>
                {feature && (
                  <p className="mt-1.5 truncate font-mono text-[11.5px] text-muted">
                    feature:{feature.id}
                  </p>
                )}
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1 text-muted transition-colors hover:bg-surface-2 hover:text-body"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            {feature && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge tone="primary" mono>
                  RICE {feature.rice_score.toFixed(1)}
                </Badge>
                <OkrAlignmentTag alignment={feature.okr_alignment} />
                <Badge tone={moscowToneFor[feature.moscow]} dot>
                  {moscowLabelFor[feature.moscow]}
                </Badge>
                <Badge tone="muted" mono>
                  {PIPELINE_STATUS_LABEL[feature.pipeline_status] ??
                    feature.pipeline_status}
                </Badge>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {!found ? (
              <p className="text-[13px] text-muted">
                This feature isn’t loaded for the current sprint.
              </p>
            ) : (
              feature && (
                <>
                  <section>
                    <p className="eyebrow mb-1.5">Description</p>
                    <p className="text-[13.5px] leading-relaxed text-body">
                      {feature.description}
                    </p>
                  </section>

                  <section>
                    <p className="eyebrow mb-1.5">RICE breakdown</p>
                    <dl className="grid grid-cols-2 gap-2 text-[12.5px]">
                      {[
                        ["Reach", feature.rice_reach],
                        ["Impact", feature.rice_impact],
                        ["Confidence", feature.rice_confidence],
                        ["Effort", feature.rice_effort],
                      ].map(([k, v]) => (
                        <div
                          key={String(k)}
                          className="rounded-md border border-border bg-surface/40 px-2.5 py-1.5"
                        >
                          <dt className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
                            {k}
                          </dt>
                          <dd className="mt-0.5 font-mono text-[13px] tabular-nums text-heading">
                            {String(v)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>

                  {feature.okr_explanation && (
                    <section>
                      <p className="eyebrow mb-1.5">OKR rationale</p>
                      <p className="text-[12.5px] leading-relaxed text-body">
                        {feature.okr_explanation}
                      </p>
                    </section>
                  )}

                  <section>
                    <p className="eyebrow mb-1.5">Roadmap slot</p>
                    <div
                      role="group"
                      aria-label="Move feature roadmap slot"
                      className="inline-flex rounded-lg border border-border bg-bg p-0.5"
                    >
                      {ROADMAP_COLUMNS.map((c) => {
                        const active = feature.roadmap_slot === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => void onMoveRoadmap(c.id)}
                            disabled={busy || active}
                            className={clsx(
                              "rounded-md px-3 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed",
                              active
                                ? "bg-primary text-white"
                                : "text-muted hover:text-body"
                            )}
                          >
                            {c.label}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </>
              )
            )}
          </div>

          <div className="shrink-0 border-t border-border bg-surface/40 px-5 py-3">
            <div className="flex flex-col gap-2">
              {feature && (
                <Link
                  href={`/spec/${feature.id}`}
                  onClick={() => onOpenChange(false)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary py-2 text-[13px] font-medium text-white transition-colors hover:bg-primary-h"
                >
                  Generate Spec
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
              {feature && (
                <Link
                  href={`/handoff?featureId=${feature.id}`}
                  onClick={() => onOpenChange(false)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-bg py-2 text-[13px] font-medium text-primary transition-colors hover:border-border-2 hover:text-primary-h"
                >
                  Generate Tickets
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="w-full rounded-lg border border-border bg-bg py-2 text-[13px] font-medium text-body transition-colors hover:border-border-2 hover:text-heading"
                >
                  Close
                </button>
              </Dialog.Close>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type RoadmapBoardProps = {
  features: Feature[];
  onCardClick: (f: Feature) => void;
  onMove: (featureId: string, slot: RoadmapSlot) => void;
};

const ROADMAP_SLOTS: ReadonlyArray<RoadmapSlot> = ["now", "next", "later"];

function isRoadmapSlot(value: unknown): value is RoadmapSlot {
  return typeof value === "string" && (ROADMAP_SLOTS as readonly string[]).includes(value);
}

type RoadmapCardProps = {
  feature: Feature;
  onCardClick: (f: Feature) => void;
  isOverlay?: boolean;
};

function RoadmapCard({ feature, onCardClick, isOverlay = false }: RoadmapCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: feature.id,
    data: { type: "feature", featureId: feature.id, slot: feature.roadmap_slot },
    disabled: isOverlay,
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      role="button"
      tabIndex={0}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-drag-handle]")) return;
        onCardClick(feature);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        if ((e.target as HTMLElement).closest("[data-drag-handle]")) return;
        e.preventDefault();
        onCardClick(feature);
      }}
      data-feature-id={feature.id}
      className={clsx(
        "group relative w-full cursor-pointer rounded-lg border border-border bg-bg p-3 text-left",
        "shadow-[0_1px_2px_rgba(27,45,80,0.04)] transition-[border-color,box-shadow,transform] duration-150",
        "hover:-translate-y-0.5 hover:border-border-2 hover:shadow-[0_6px_14px_-6px_rgba(27,45,80,0.18)]",
        isDragging && !isOverlay && "opacity-30",
        isOverlay && "rotate-1 cursor-grabbing border-primary/40 shadow-[0_12px_24px_-8px_rgba(27,45,80,0.28)]"
      )}
    >
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          {...attributes}
          {...listeners}
          data-drag-handle
          aria-label={`Drag ${feature.name}`}
          className={clsx(
            "mt-0.5 flex h-4 w-4 shrink-0 cursor-grab items-center justify-center rounded text-muted/60",
            "opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100",
            "active:cursor-grabbing"
          )}
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical className="h-3 w-3" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <h4 className="line-clamp-2 text-[13.5px] font-medium leading-tight text-heading">
              {feature.name}
            </h4>
            <span className="shrink-0 rounded-md border border-border bg-surface/60 px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-heading">
              {feature.rice_score.toFixed(1)}
            </span>
          </div>
          <p className="line-clamp-2 text-[12px] leading-relaxed text-body">
            {feature.description}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <OkrAlignmentTag alignment={feature.okr_alignment} />
            <Badge tone={moscowToneFor[feature.moscow]} dot>
              {moscowLabelFor[feature.moscow]}
            </Badge>
            <Badge tone="muted" mono className="ml-auto">
              {PIPELINE_STATUS_LABEL[feature.pipeline_status] ?? feature.pipeline_status}
            </Badge>
          </div>
        </div>
      </div>
    </div>
  );
}

type RoadmapColumnProps = {
  slot: RoadmapSlot;
  label: string;
  hint: string;
  features: Feature[];
  onCardClick: (f: Feature) => void;
};

function RoadmapColumn({ slot, label, hint, features, onCardClick }: RoadmapColumnProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `slot:${slot}`,
    data: { type: "column", slot },
  });

  return (
    <section
      className="flex min-h-[280px] flex-col rounded-xl border border-border bg-surface/30"
      aria-label={`${label} column`}
    >
      <header className="flex items-baseline justify-between gap-2 border-b border-border/60 px-4 pb-2 pt-3">
        <div>
          <p className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
            {label}
          </p>
          <p className="mt-0.5 text-[12px] text-muted/80">{hint}</p>
        </div>
        <Badge tone="muted" mono>
          {features.length}
        </Badge>
      </header>
      <div
        ref={setNodeRef}
        data-slot-id={slot}
        className={clsx(
          "flex-1 space-y-2 px-3 py-3 transition-colors duration-100",
          isOver && "bg-primary/5"
        )}
      >
        <SortableContext
          items={features.map((f) => f.id)}
          strategy={verticalListSortingStrategy}
        >
          {features.length === 0 ? (
            <div
              className={clsx(
                "flex h-20 items-center justify-center rounded-lg border border-dashed border-border-2/60 text-[12px] text-muted/80",
                isOver && "border-primary/50 bg-primary/5 text-primary"
              )}
            >
              {isOver ? "Drop here" : "Empty for now"}
            </div>
          ) : (
            features.map((f) => (
              <RoadmapCard key={f.id} feature={f} onCardClick={onCardClick} />
            ))
          )}
        </SortableContext>
      </div>
    </section>
  );
}

function RoadmapBoard({ features, onCardClick, onMove }: RoadmapBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const grouped = useMemo(() => {
    const map = new Map<RoadmapSlot, Feature[]>();
    for (const c of ROADMAP_COLUMNS) map.set(c.id, []);
    for (const f of features) {
      const slot: RoadmapSlot = isRoadmapSlot(f.roadmap_slot)
        ? f.roadmap_slot
        : "later";
      map.get(slot)?.push(f);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => b.rice_score - a.rice_score);
    }
    return map;
  }, [features]);

  const activeFeature = useMemo(
    () => (activeId ? features.find((f) => f.id === activeId) ?? null : null),
    [activeId, features]
  );

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;

    const featureId = String(active.id);
    const feature = features.find((f) => f.id === featureId);
    if (!feature) return;

    // Drop target may be a column (data.type=column, slot=...) OR another
    // card (data.type=feature, slot=...). Both expose `slot` so we don't
    // care which one fired.
    const overData = over.data?.current as
      | { type?: string; slot?: RoadmapSlot }
      | undefined;

    let nextSlot: RoadmapSlot | null = null;
    if (overData?.slot && isRoadmapSlot(overData.slot)) {
      nextSlot = overData.slot;
    } else if (typeof over.id === "string" && over.id.startsWith("slot:")) {
      const tail = over.id.slice("slot:".length);
      if (isRoadmapSlot(tail)) nextSlot = tail;
    }

    if (!nextSlot || nextSlot === feature.roadmap_slot) return;
    onMove(featureId, nextSlot);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {ROADMAP_COLUMNS.map((col) => (
          <RoadmapColumn
            key={col.id}
            slot={col.id}
            label={col.label}
            hint={col.hint}
            features={grouped.get(col.id) ?? []}
            onCardClick={onCardClick}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeFeature ? (
          <RoadmapCard feature={activeFeature} onCardClick={() => {}} isOverlay />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

export default function PipelinePage() {
  const [sprintId, setSprintId] = useState("");
  const [mock, setMock] = useState(false);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  const [activeFeatureId, setActiveFeatureId] = useState<string | null>(null);
  const [drawerBusy, setDrawerBusy] = useState(false);

  const lastFeaturesRef = useRef<Feature[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setSprintId(localStorage.getItem(SPRINT_ID_KEY) ?? "");
    setMock(isMockMode());
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!sprintId) {
      setLoading(false);
      return () => {};
    }

    setLoading(true);
    setError(null);

    if (mock) {
      const t = setTimeout(() => {
        if (cancelled) return;
        const seeded = makePipelineMock(sprintId);
        setFeatures(seeded);
        lastFeaturesRef.current = seeded;
        setLoading(false);
      }, 250);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }

    void api
      .get<Feature[]>(`/sprints/${sprintId}/features`)
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setFeatures(list);
        lastFeaturesRef.current = list;
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message || "Could not load features");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sprintId, mock]);

  const patchFeature = useCallback(
    async (featureId: string, body: PatchBody): Promise<void> => {
      setMoveError(null);
      const prev = lastFeaturesRef.current;
      const optimistic = prev.map((f) =>
        f.id === featureId ? { ...f, ...body } : f
      );
      setFeatures(optimistic);
      lastFeaturesRef.current = optimistic;

      if (mock) return;

      try {
        const updated = await api.patch<Feature>(`/features/${featureId}`, body);
        setFeatures((cur) => {
          const next = cur.map((f) => (f.id === updated.id ? updated : f));
          lastFeaturesRef.current = next;
          return next;
        });
      } catch (err) {
        setMoveError(err instanceof Error ? err.message : "Update failed");
        setFeatures(prev);
        lastFeaturesRef.current = prev;
        throw err;
      }
    },
    [mock]
  );

  const handleRoadmapMove = useCallback(
    async (featureId: string, slot: RoadmapSlot): Promise<void> => {
      try {
        await patchFeature(featureId, { roadmap_slot: slot });
      } catch {
        // patchFeature already rolled state back & set moveError.
      }
    },
    [patchFeature]
  );

  const handleDrawerPatch = useCallback(
    async (featureId: string, body: PatchBody): Promise<void> => {
      setDrawerBusy(true);
      try {
        await patchFeature(featureId, body);
      } catch {
        // surfaced via moveError
      } finally {
        setDrawerBusy(false);
      }
    },
    [patchFeature]
  );

  const handleCardClick = useCallback((f: Feature) => {
    setActiveFeatureId(f.id);
  }, []);

  const totalCount = features.length;
  const activeFeature = useMemo(
    () => features.find((f) => f.id === activeFeatureId) ?? null,
    [features, activeFeatureId]
  );

  const description = useMemo(() => {
    if (loading) return "Loading the pipeline…";
    if (totalCount === 0)
      return "No features yet — generate some on the Features page first.";
    return `${totalCount} feature${totalCount === 1 ? "" : "s"} on the roadmap. Drag cards across Now / Next / Later, or click any card to open detail.`;
  }, [loading, totalCount]);

  return (
    <div>
      <PageHeader
        eyebrow="M3.5 · Delivery pipeline"
        title="Pipeline"
        description={description}
      />

      {!sprintId && (
        <InlineMessage tone="warn" className="mb-5">
          No active sprint —{" "}
          <a className="font-medium underline underline-offset-2" href="/upload">
            head to Upload
          </a>{" "}
          to create one before opening the pipeline.
        </InlineMessage>
      )}

      {mock && (
        <InlineMessage tone="info" className="mb-5" title="Mock mode">
          <span>
            <code className="font-mono text-[12px]">?mock=1</code> is active —
            cards persist client-side only; PATCH calls are skipped.
          </span>
        </InlineMessage>
      )}

      {error && (
        <InlineMessage tone="danger" className="mb-5" title="Couldn't load pipeline">
          {error}
        </InlineMessage>
      )}

      {moveError && (
        <InlineMessage tone="danger" className="mb-5" title="Move failed">
          {moveError} — your card was rolled back.
        </InlineMessage>
      )}

      {loading ? (
        <RoadmapBoardSkeleton />
      ) : totalCount === 0 ? (
        <EmptyState
          icon={<Workflow className="h-5 w-5" />}
          title="No features in the pipeline"
          description="Once you generate feature proposals on the Features page, they show up here. Drag them between Now → Next → Later to shape the roadmap."
        />
      ) : (
        <RoadmapBoard
          features={features}
          onCardClick={handleCardClick}
          onMove={handleRoadmapMove}
        />
      )}

      <FeatureDrawer
        feature={activeFeature}
        open={Boolean(activeFeatureId)}
        busy={drawerBusy}
        onOpenChange={(o) => {
          if (!o) setActiveFeatureId(null);
        }}
        onPatch={handleDrawerPatch}
      />
    </div>
  );
}
