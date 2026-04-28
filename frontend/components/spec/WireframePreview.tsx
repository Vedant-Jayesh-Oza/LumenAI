"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Layout, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api } from "@/lib/api";

import { WireframeStage } from "./WireframeStage";
import {
  normalizeWireframeBrief,
  type WireframeBrief,
} from "./wireframeTypes";

export type WireframePreviewProps = {
  featureId: string;
  mock?: boolean;
  /**
   * Optional callback so the parent (spec page) can scroll/highlight a PRD
   * section when the PM clicks a PRD-impact badge inside the wireframe.
   */
  onPrdSectionFocus?: (anchorId: string) => void;
};

function mockBrief(featureId: string): WireframeBrief {
  return {
    artifact_id: `mock-wf-${featureId}`,
    theme: {
      primary_hex: "#3FA34D",
      accent_hex: "#F4A24C",
      tone: "playful",
      rationale:
        "Mock theme — vibrant green primary + warm amber accent, evoking a consumer learning product.",
    },
    initial_demo_state: {
      activeFilters: ["vegan"],
      recipes: [
        { name: "Lentil bowl", time: "15 min", tags: ["vegan", "gluten-free"] },
        {
          name: "Tofu stir-fry",
          time: "20 min",
          tags: ["vegan", "no peanuts"],
        },
        { name: "Chickpea curry", time: "25 min", tags: ["vegan", "quick"] },
      ],
      savedCount: 0,
      toast: null,
    },
    screens: [
      {
        id: "happy_search",
        kind: "happy",
        title: "Recipe search",
        goal: "Browse recipes that already honour the user's dietary picks.",
        device_hint: "mobile",
        jsx_outline: `function RecipeSearch({ state, setState, navigate }) {
  const PRIMARY = "#3FA34D", ACCENT = "#F4A24C", SURFACE = "#FFFFFF", BORDER = "#E4E0D9", TEXT = "#1B2D50", MUTED = "#7A8696";
  return (
    <main style={{ fontFamily: "system-ui", padding: 16 }}>
      <header style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
        <h1 style={{ fontSize: 18, margin: 0, color: TEXT }}>Recipe search</h1>
        <button data-action="reset" onClick={() => window.__lumenAction("reset")} style={{ fontSize: 12, color: PRIMARY, background: "none", border: 0, cursor: "pointer" }}>Reset</button>
      </header>
      <section aria-label="Dietary filters" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
        {["vegan", "gluten-free", "no peanuts", "quick"].map((c) => {
          const on = (state.activeFilters || []).includes(c);
          return (
            <button key={c} data-action={"toggle_" + c} onClick={() => window.__lumenAction("toggle_" + c)} aria-pressed={on}
              style={{ padding: "6px 10px", borderRadius: 999, border: "1px solid " + BORDER, background: on ? PRIMARY : "#fff", color: on ? "#fff" : TEXT, fontSize: 12, cursor: "pointer" }}>{c}</button>
          );
        })}
      </section>
      <section>
        {(state.recipes || []).map((r, i) => (
          <article key={i} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: "1px solid " + BORDER }}>
            <div style={{ width: 64, height: 64, background: "#E0E0E0", borderRadius: 8, flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <h3 style={{ fontSize: 14, margin: 0, color: TEXT }}>{r.name}</h3>
              <p style={{ fontSize: 12, color: MUTED, margin: "4px 0 0" }}>{r.time} · {r.tags.join(", ")}</p>
            </div>
            <button data-action={"save_" + i} onClick={() => window.__lumenAction("save_" + i)} style={{ alignSelf: "center", padding: "6px 10px", borderRadius: 6, background: ACCENT, color: "#fff", border: 0, fontSize: 12, cursor: "pointer" }}>Save</button>
          </article>
        ))}
      </section>
      <p style={{ fontSize: 11, color: MUTED, marginTop: 12 }}>Saved this session: <strong>{state.savedCount || 0}</strong></p>
    </main>
  );
}`,
        interactions: [
          {
            selector: "reset",
            label: "Reset filters",
            action: { kind: "patch_state", demo_state_patch: { activeFilters: [] } },
            prd_impact: [
              { metric_id: "filter_usage_rate", note: "Re-engages filter loop without leaving search." },
            ],
          },
          {
            selector: "toggle_vegan",
            label: "Toggle vegan",
            action: { kind: "patch_state", demo_state_patch: { activeFilters: ["vegan"] } },
            prd_impact: [
              { metric_id: "filter_usage_rate", note: "Drives target ≥35% filter sessions." },
            ],
          },
          {
            selector: "toggle_gluten-free",
            label: "Toggle gluten-free",
            action: { kind: "patch_state", demo_state_patch: { activeFilters: ["vegan", "gluten-free"] } },
            prd_impact: [
              { story_id: "us_2", note: "Stack multiple filters (Maya's must)." },
            ],
          },
          {
            selector: "toggle_no peanuts",
            label: "Toggle no peanuts",
            action: { kind: "patch_state", demo_state_patch: { activeFilters: ["vegan", "no peanuts"], toast: "Allergen filter active" } },
            prd_impact: [
              { story_id: "us_1", note: "Persistent dietary picks (Adam's must)." },
            ],
          },
          {
            selector: "toggle_quick",
            label: "Toggle quick",
            action: { kind: "patch_state", demo_state_patch: { activeFilters: ["vegan", "quick"] } },
            prd_impact: [],
          },
          {
            selector: "save_0",
            label: "Save Lentil bowl",
            action: { kind: "patch_state", demo_state_patch: { savedCount: 1, toast: "Saved · Lentil bowl" } },
            prd_impact: [
              { metric_id: "first_save_activation", note: "Counts toward week-1 activation ↑ 30%." },
            ],
          },
          {
            selector: "save_1",
            label: "Save Tofu stir-fry",
            action: { kind: "patch_state", demo_state_patch: { savedCount: 2, toast: "Saved · Tofu stir-fry" } },
            prd_impact: [
              { metric_id: "first_save_activation", note: "Counts toward week-1 activation ↑ 30%." },
            ],
          },
          {
            selector: "save_2",
            label: "Save Chickpea curry",
            action: { kind: "patch_state", demo_state_patch: { savedCount: 3, toast: "Saved · Chickpea curry" } },
            prd_impact: [
              { metric_id: "first_save_activation", note: "Counts toward week-1 activation ↑ 30%." },
            ],
          },
        ],
      },
      {
        id: "empty_no_matches",
        kind: "empty",
        title: "No matches",
        goal: "Help the user loosen filters when nothing in the catalog fits.",
        device_hint: "mobile",
        jsx_outline: `function EmptyMatches({ state, setState, navigate }) {
  const PRIMARY = "#3FA34D", ACCENT = "#F4A24C", BORDER = "#E4E0D9", TEXT = "#1B2D50", MUTED = "#7A8696";
  return (
    <main style={{ fontFamily: "system-ui", padding: 16, textAlign: "center" }}>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 18, margin: 0, color: TEXT }}>No recipes match yet</h1>
        <p style={{ fontSize: 12, color: MUTED, marginTop: 6 }}>Your filters: {(state.activeFilters || []).join(" · ") || "none"}.</p>
      </header>
      <div style={{ width: 96, height: 96, background: "#E0E0E0", borderRadius: 12, margin: "12px auto 16px" }} />
      <p style={{ fontSize: 13, color: TEXT, margin: "0 auto", maxWidth: 280 }}>Loosen one filter, or browse weekly picks below.</p>
      <div style={{ marginTop: 16, display: "flex", gap: 8, justifyContent: "center" }}>
        <button data-action="loosen" onClick={() => window.__lumenAction("loosen")} style={{ padding: "8px 14px", borderRadius: 8, background: PRIMARY, color: "#fff", border: 0, fontSize: 13, cursor: "pointer" }}>Loosen filters</button>
        <button data-action="weekly" onClick={() => window.__lumenAction("weekly")} style={{ padding: "8px 14px", borderRadius: 8, background: "#fff", color: TEXT, border: "1px solid " + BORDER, fontSize: 13, cursor: "pointer" }}>Browse weekly picks</button>
      </div>
    </main>
  );
}`,
        interactions: [
          {
            selector: "loosen",
            label: "Loosen filters",
            action: { kind: "navigate", target_screen: "happy_search" },
            prd_impact: [
              { metric_id: "bounce_rate", note: "Keeps the user in-flow rather than bouncing." },
            ],
          },
          {
            selector: "weekly",
            label: "Browse weekly picks",
            action: { kind: "patch_state", demo_state_patch: { toast: "Showing weekly picks" } },
            prd_impact: [],
          },
        ],
      },
      {
        id: "error_conflict",
        kind: "error",
        title: "Filter conflict",
        goal: "Reassure the user and offer a one-tap fix when chips contradict.",
        device_hint: "mobile",
        jsx_outline: `function ConflictError({ state, setState, navigate }) {
  const PRIMARY = "#3FA34D", BORDER = "#E4E0D9", TEXT = "#1B2D50", MUTED = "#7A8696";
  return (
    <main style={{ fontFamily: "system-ui", padding: 16 }}>
      <div style={{ background: "#FDECEA", border: "1px solid #F5C2BD", borderRadius: 12, padding: 14 }}>
        <h1 style={{ fontSize: 16, margin: 0, color: "#8C1F1F" }}>Two filters disagree</h1>
        <p style={{ fontSize: 13, color: "#8C1F1F", marginTop: 8, marginBottom: 0 }}>"vegan" and "high-protein meat" can't both be on. Your saved recipes are safe — pick one and we'll re-run the search.</p>
      </div>
      <section style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        <button data-action="keep_vegan" onClick={() => window.__lumenAction("keep_vegan")} style={{ padding: "10px 14px", borderRadius: 8, background: PRIMARY, color: "#fff", border: 0, fontSize: 13, cursor: "pointer" }}>Keep vegan only</button>
        <button data-action="reset_chips" onClick={() => window.__lumenAction("reset_chips")} style={{ padding: "10px 14px", borderRadius: 8, background: "#fff", color: TEXT, border: "1px solid " + BORDER, fontSize: 13, cursor: "pointer" }}>Reset all filters</button>
      </section>
      <p style={{ fontSize: 11, color: MUTED, marginTop: 12 }}>Tip: you can save up to {state.savedCount || 0} recipes per session — none were lost.</p>
    </main>
  );
}`,
        interactions: [
          {
            selector: "keep_vegan",
            label: "Keep vegan only",
            action: {
              kind: "navigate",
              target_screen: "happy_search",
              demo_state_patch: { activeFilters: ["vegan"], toast: "Conflict resolved" },
            },
            prd_impact: [
              { story_id: "us_1", note: "Honours Adam's must — never show unsafe recipes." },
            ],
          },
          {
            selector: "reset_chips",
            label: "Reset all filters",
            action: {
              kind: "navigate",
              target_screen: "happy_search",
              demo_state_patch: { activeFilters: [], toast: "Filters cleared" },
            },
            prd_impact: [],
          },
        ],
      },
      {
        id: "reassure_progress",
        kind: "reassurance",
        title: "Progress preserved",
        goal: "Reassure the user that saved recipes survive a sync hiccup.",
        device_hint: "mobile",
        jsx_outline: `function ProgressReassure({ state, setState, navigate }) {
  const ACCENT = "#F4A24C", BORDER = "#E4E0D9", TEXT = "#1B2D50", MUTED = "#7A8696";
  return (
    <main style={{ fontFamily: "system-ui", padding: 16 }}>
      <div style={{ background: "#E8F2E9", border: "1px solid #B8D8BA", borderRadius: 12, padding: 14 }}>
        <h1 style={{ fontSize: 16, margin: 0, color: "#2E5430" }}>You're back online</h1>
        <p style={{ fontSize: 13, color: "#2E5430", marginTop: 8, marginBottom: 0 }}>Your <strong>{state.savedCount || 0}</strong> saved recipes and active filters are intact. Nothing was lost while we re-synced.</p>
      </div>
      <button data-action="continue" onClick={() => window.__lumenAction("continue")} style={{ marginTop: 16, padding: "10px 14px", borderRadius: 8, background: ACCENT, color: "#fff", border: 0, fontSize: 13, cursor: "pointer", width: "100%" }}>Continue searching</button>
      <p style={{ fontSize: 11, color: MUTED, marginTop: 10, textAlign: "center" }}>Pause auto-saved your filter set: {(state.activeFilters || []).join(" · ") || "none"}.</p>
    </main>
  );
}`,
        interactions: [
          {
            selector: "continue",
            label: "Continue searching",
            action: { kind: "navigate", target_screen: "happy_search" },
            prd_impact: [
              { metric_id: "bounce_rate", note: "Reassurance loop reduces post-error abandonment." },
            ],
          },
        ],
      },
    ],
    microcopy: {
      empty_state:
        "No recipes match all your dietary picks. Loosen one filter, or browse our weekly picks below.",
      error:
        "Two filters disagree — your saved recipes are safe. Pick one and we'll rerun the search.",
      cta: "Apply filters",
    },
  };
}

export function WireframePreview({
  featureId,
  mock = false,
  onPrdSectionFocus,
}: WireframePreviewProps) {
  const [brief, setBrief] = useState<WireframeBrief | null>(null);
  const [loading, setLoading] = useState(false);
  const [hydrating, setHydrating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const mockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (mockTimerRef.current) clearTimeout(mockTimerRef.current);
    },
    []
  );

  // Hydrate the most-recent saved wireframe on mount / featureId change.
  // Without this, every page reload drops the brief back to the empty state
  // even though the artifact is persisted in the DB.
  useEffect(() => {
    if (mock || !featureId) return;
    let cancelled = false;
    setHydrating(true);
    api
      .get<unknown>(`/features/${featureId}/wireframe`)
      .then((data) => {
        if (cancelled) return;
        if (!data) return;
        const o = (data ?? {}) as Record<string, unknown>;
        const artifactId =
          typeof o.artifact_id === "string" ? o.artifact_id : undefined;
        const next = normalizeWireframeBrief(data, artifactId);
        if (Array.isArray(next.screens) && next.screens.length > 0) {
          setBrief(next);
        }
      })
      .catch(() => {
        // Hydration failures are non-fatal — the user can still click Generate.
      })
      .finally(() => {
        if (!cancelled) setHydrating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [featureId, mock]);

  const onGenerate = useCallback(() => {
    setError(null);
    setBrief(null);
    setLoading(true);

    if (mock) {
      mockTimerRef.current = setTimeout(() => {
        setBrief(mockBrief(featureId));
        setLoading(false);
      }, 600);
      return;
    }

    api
      .post<unknown>(`/features/${featureId}/generate/wireframe`, {})
      .then((data) => {
        const o = (data ?? {}) as Record<string, unknown>;
        const artifactId =
          typeof o.artifact_id === "string" ? o.artifact_id : undefined;
        setBrief(normalizeWireframeBrief(data, artifactId));
      })
      .catch((err: Error) => {
        setError(err.message || "Wireframe generation failed");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [featureId, mock]);

  const headerActions = (
    <Button
      variant={brief ? "secondary" : "primary"}
      size="sm"
      onClick={onGenerate}
      isLoading={loading}
      disabled={!featureId || loading}
      iconLeft={!loading ? <Wand2 className="h-3.5 w-3.5" /> : undefined}
    >
      {loading ? "Generating…" : brief ? "Regenerate" : "Generate Wireframe"}
    </Button>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow mb-1">M5 · Design layer</p>
          <h2 className="font-serif text-[16px] font-medium text-heading">
            Interactive wireframe
          </h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Multi-screen lo-fi prototype with demo state and PRD traceability —
            grounded in your product context, the PRD, and supporting signals.
          </p>
        </div>
        {headerActions}
      </div>

      {error && (
        <InlineMessage tone="danger" title="Wireframe error">
          {error}
        </InlineMessage>
      )}

      {!brief && !loading && !hydrating && (
        <EmptyState
          variant="locked"
          icon={<Layout className="h-5 w-5" />}
          title="No wireframe yet"
          description="Click Generate Wireframe — Lumen builds a clickable lo-fi prototype across happy / empty / error / reassurance, with brand-matched theme and PRD-impact badges per CTA."
        />
      )}

      {hydrating && !brief && !loading && (
        <div className="rounded-xl border border-dashed border-border bg-surface/40 p-5 text-[12.5px] text-muted">
          Loading saved wireframe…
        </div>
      )}

      {loading && (
        <div className="space-y-3" aria-busy>
          <div className="flex items-center gap-2">
            <Skeleton className="h-7 w-28 rounded-full" />
            <Skeleton className="h-7 w-24 rounded-full" />
            <Skeleton className="h-7 w-24 rounded-full" />
            <Skeleton className="ml-auto h-7 w-32 rounded-md" />
          </div>
          <div className="rounded-xl border border-border bg-bg p-3">
            <Skeleton className="mx-auto h-[420px] w-[90%]" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        </div>
      )}

      {brief && !loading && (
        <>
          {!Array.isArray(brief.screens) || brief.screens.length === 0 ? (
            <InlineMessage tone="warn" title="Wireframe has no screens">
              The generator returned a payload with no renderable screens.
              Regenerate, or contact engineering with this feature id:{" "}
              <code className="font-mono">{featureId}</code>.
            </InlineMessage>
          ) : (
            <WireframeStage
              brief={brief}
              onPrdSectionFocus={onPrdSectionFocus}
              layout="panel"
              onRequestMaximize={() => setMaximized(true)}
            />
          )}

          <Dialog.Root open={maximized} onOpenChange={setMaximized}>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-heading/40 backdrop-blur-sm data-[state=open]:animate-[fadeIn_160ms_ease]" />
              <Dialog.Content
                aria-label="Wireframe full-screen"
                className="fixed inset-4 z-50 flex flex-col overflow-hidden rounded-2xl border border-border bg-bg shadow-[0_24px_48px_-12px_rgba(27,45,80,0.18)] focus:outline-none data-[state=open]:animate-[fadeIn_180ms_ease] sm:inset-8"
              >
                <header className="flex items-center justify-between border-b border-border px-5 py-3">
                  <div className="min-w-0">
                    <Dialog.Title className="font-serif text-[15px] font-medium text-heading">
                      Wireframe — full view
                    </Dialog.Title>
                    <Dialog.Description className="mt-0.5 text-[12px] text-muted">
                      {brief.theme.rationale ||
                        "Click through the screens to validate the PRD."}
                    </Dialog.Description>
                  </div>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-body"
                      aria-label="Close"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </Dialog.Close>
                </header>
                <div className="min-h-0 flex-1 overflow-auto p-5">
                  <WireframeStage
                    brief={brief}
                    onPrdSectionFocus={onPrdSectionFocus}
                    layout="lightbox"
                    onRequestMinimize={() => setMaximized(false)}
                  />
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </>
      )}
    </div>
  );
}
