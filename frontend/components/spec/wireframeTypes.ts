/**
 * Shared types + adapter for the M5 wireframe brief.
 *
 * The backend can emit either the new multi-screen shape (post-T-?? rewrite)
 * or, for older artifacts, the legacy `component_spec`-style payload.
 * `normalizeWireframeBrief` coerces either into `WireframeBrief`.
 */

export type WireframeKind =
  | "happy"
  | "empty"
  | "error"
  | "reassurance"
  | "onboarding";

export type WireframeDevice = "mobile" | "tablet" | "desktop";

export type WireframeActionKind = "navigate" | "patch_state" | "noop";

export type WireframePrdImpact = {
  metric_id?: string | null;
  story_id?: string | null;
  note: string;
};

export type WireframeAction = {
  kind: WireframeActionKind;
  target_screen?: string | null;
  demo_state_patch?: Record<string, unknown> | null;
};

export type WireframeInteraction = {
  selector: string;
  label: string;
  action: WireframeAction;
  prd_impact: WireframePrdImpact[];
};

export type WireframeScreen = {
  id: string;
  kind: WireframeKind;
  title: string;
  goal: string;
  device_hint: WireframeDevice;
  jsx_outline: string;
  interactions: WireframeInteraction[];
};

export type WireframeTheme = {
  primary_hex: string;
  accent_hex: string;
  tone: string;
  rationale: string;
};

export type WireframeBrief = {
  artifact_id?: string;
  theme: WireframeTheme;
  screens: WireframeScreen[];
  initial_demo_state: Record<string, unknown>;
  microcopy: { empty_state: string; error: string; cta: string };
};

export const DEVICE_WIDTHS: Record<WireframeDevice, number> = {
  mobile: 375,
  tablet: 768,
  desktop: 1200,
};

const FALLBACK_THEME: WireframeTheme = {
  primary_hex: "#3A5F8A",
  accent_hex: "#5E7D5F",
  tone: "calm",
  rationale: "Fallback theme — Lumen design tokens.",
};

const isHex = (v: unknown): v is string =>
  typeof v === "string" && /^#[0-9A-Fa-f]{3,8}$/.test(v);

/**
 * Coerce an arbitrary backend payload into a stable WireframeBrief.
 *
 * Handles three input shapes:
 *  1. The new multi-screen payload (just passes through, with light validation).
 *  2. A legacy `{ ux_flow, component_spec, microcopy }` payload — wraps the
 *     single component as a one-screen "happy" brief.
 *  3. Garbage / partial payloads — returns a brief with `screens: []` so the
 *     UI can render an inline error instead of crashing.
 */
export function normalizeWireframeBrief(
  raw: unknown,
  artifactId?: string
): WireframeBrief {
  const empty: WireframeBrief = {
    artifact_id: artifactId,
    theme: FALLBACK_THEME,
    screens: [],
    initial_demo_state: { toast: null },
    microcopy: { empty_state: "", error: "", cta: "" },
  };

  if (!raw || typeof raw !== "object") return empty;
  const o = raw as Record<string, unknown>;

  // New shape — accept if `screens` is present (we'll defensively coerce
  // non-array values to []). The previous behaviour required an array, but
  // some LLM emissions send `null` or a half-streamed object — we still want
  // to land on the "no renderable screens" empty state rather than crash.
  const hasScreensKey =
    "screens" in o ||
    "theme" in o ||
    "initial_demo_state" in o ||
    "microcopy" in o;

  if (hasScreensKey) {
    const themeIn = (o.theme ?? {}) as Partial<WireframeTheme>;
    const theme: WireframeTheme = {
      primary_hex: isHex(themeIn.primary_hex)
        ? themeIn.primary_hex!
        : FALLBACK_THEME.primary_hex,
      accent_hex: isHex(themeIn.accent_hex)
        ? themeIn.accent_hex!
        : FALLBACK_THEME.accent_hex,
      tone: typeof themeIn.tone === "string" ? themeIn.tone : "calm",
      rationale:
        typeof themeIn.rationale === "string" ? themeIn.rationale : "",
    };

    const screensRaw: unknown[] = Array.isArray(o.screens) ? o.screens : [];
    const screens: WireframeScreen[] = screensRaw
      .map((s) => normalizeScreen(s))
      .filter((s): s is WireframeScreen => s !== null);

    const initial =
      o.initial_demo_state &&
      typeof o.initial_demo_state === "object" &&
      !Array.isArray(o.initial_demo_state)
        ? (o.initial_demo_state as Record<string, unknown>)
        : { toast: null };

    const mc = (o.microcopy ?? {}) as Partial<WireframeBrief["microcopy"]>;
    return {
      artifact_id:
        typeof o.artifact_id === "string" ? o.artifact_id : artifactId,
      theme,
      screens,
      initial_demo_state: { toast: null, ...initial },
      microcopy: {
        empty_state: mc.empty_state ?? "",
        error: mc.error ?? "",
        cta: mc.cta ?? "",
      },
    };
  }

  // Legacy single-component shape
  const legacyCs = (o.component_spec ?? {}) as Record<string, unknown>;
  const legacyJsx =
    typeof legacyCs.jsx_outline === "string" ? legacyCs.jsx_outline : "";
  if (legacyJsx) {
    const mc = (o.microcopy ?? {}) as Partial<WireframeBrief["microcopy"]>;
    return {
      artifact_id:
        typeof o.artifact_id === "string" ? o.artifact_id : artifactId,
      theme: FALLBACK_THEME,
      screens: [
        {
          id: "happy_legacy",
          kind: "happy",
          title:
            typeof legacyCs.name === "string" ? legacyCs.name : "Happy path",
          goal: "Legacy single-component preview.",
          device_hint: "mobile",
          jsx_outline: legacyJsx,
          interactions: [],
        },
      ],
      initial_demo_state: { toast: null },
      microcopy: {
        empty_state: mc.empty_state ?? "",
        error: mc.error ?? "",
        cta: mc.cta ?? "",
      },
    };
  }

  return empty;
}

function normalizeScreen(raw: unknown): WireframeScreen | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const id = typeof s.id === "string" ? s.id : null;
  const jsx = typeof s.jsx_outline === "string" ? s.jsx_outline : null;
  if (!id || !jsx) return null;

  const kind: WireframeKind = (
    typeof s.kind === "string" &&
    ["happy", "empty", "error", "reassurance", "onboarding"].includes(s.kind)
      ? s.kind
      : "happy"
  ) as WireframeKind;

  const device: WireframeDevice = (
    typeof s.device_hint === "string" &&
    ["mobile", "tablet", "desktop"].includes(s.device_hint)
      ? s.device_hint
      : "mobile"
  ) as WireframeDevice;

  const interactionsRaw = Array.isArray(s.interactions) ? s.interactions : [];
  const interactions: WireframeInteraction[] = interactionsRaw
    .map((it) => normalizeInteraction(it))
    .filter((it): it is WireframeInteraction => it !== null);

  return {
    id,
    kind,
    title: typeof s.title === "string" ? s.title : id,
    goal: typeof s.goal === "string" ? s.goal : "",
    device_hint: device,
    jsx_outline: jsx,
    interactions,
  };
}

function normalizeInteraction(raw: unknown): WireframeInteraction | null {
  if (!raw || typeof raw !== "object") return null;
  const i = raw as Record<string, unknown>;
  if (typeof i.selector !== "string" || typeof i.label !== "string")
    return null;

  const actionIn = (i.action ?? {}) as Record<string, unknown>;
  const action: WireframeAction = {
    kind:
      typeof actionIn.kind === "string" &&
      ["navigate", "patch_state", "noop"].includes(actionIn.kind)
        ? (actionIn.kind as WireframeActionKind)
        : "noop",
    target_screen:
      typeof actionIn.target_screen === "string"
        ? actionIn.target_screen
        : null,
    demo_state_patch:
      actionIn.demo_state_patch &&
      typeof actionIn.demo_state_patch === "object" &&
      !Array.isArray(actionIn.demo_state_patch)
        ? (actionIn.demo_state_patch as Record<string, unknown>)
        : null,
  };

  const impactRaw = Array.isArray(i.prd_impact) ? i.prd_impact : [];
  const prd_impact: WireframePrdImpact[] = impactRaw
    .map((im): WireframePrdImpact | null => {
      if (!im || typeof im !== "object") return null;
      const m = im as Record<string, unknown>;
      if (typeof m.note !== "string") return null;
      return {
        metric_id: typeof m.metric_id === "string" ? m.metric_id : null,
        story_id: typeof m.story_id === "string" ? m.story_id : null,
        note: m.note,
      };
    })
    .filter((im): im is WireframePrdImpact => im !== null);

  return {
    selector: i.selector,
    label: i.label,
    action,
    prd_impact,
  };
}

/**
 * The key that maps a `metric_id` / `story_id` from prd_impact to a
 * PRD section anchor in PrdEditor. Today PRD section anchors live at
 * `#prd-<sectionKey>` (see PrdEditor.anchorIdFor). We map the most common
 * ids to section keys so badge clicks scroll the editor.
 */
export function prdImpactAnchor(impact: WireframePrdImpact): string | null {
  if (impact.metric_id) return "prd-success_metrics";
  if (impact.story_id) return "prd-user_stories";
  return null;
}
