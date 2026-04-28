"use client";

import { clsx } from "clsx";
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Inbox,
  Maximize2,
  Minimize2,
  Monitor,
  Paintbrush2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { WireframeCanvas } from "./WireframeCanvas";
import {
  DEVICE_WIDTHS,
  prdImpactAnchor,
  type WireframeBrief,
  type WireframeDevice,
  type WireframeKind,
  type WireframeScreen,
} from "./wireframeTypes";

const KIND_META: Record<
  WireframeKind,
  { label: string; icon: ReactNode; tone: string }
> = {
  happy: {
    label: "Happy",
    icon: <Sparkles className="h-3 w-3" />,
    tone: "bg-tag-green-bg text-tag-green-text",
  },
  empty: {
    label: "Empty",
    icon: <Inbox className="h-3 w-3" />,
    tone: "bg-tag-blue-bg text-tag-blue-text",
  },
  error: {
    label: "Error",
    icon: <AlertTriangle className="h-3 w-3" />,
    tone: "bg-danger-bg text-danger-text",
  },
  reassurance: {
    label: "Reassure",
    icon: <ShieldCheck className="h-3 w-3" />,
    tone: "bg-warning-bg text-warning-text",
  },
  onboarding: {
    label: "Onboard",
    icon: <CheckCircle2 className="h-3 w-3" />,
    tone: "bg-surface-2 text-body",
  },
};

const DEVICE_META: Record<WireframeDevice, { label: string; icon: ReactNode }> =
  {
    mobile: { label: "Mobile", icon: <Smartphone className="h-3.5 w-3.5" /> },
    tablet: { label: "Tablet", icon: <Tablet className="h-3.5 w-3.5" /> },
    desktop: { label: "Desktop", icon: <Monitor className="h-3.5 w-3.5" /> },
  };

export type WireframeStageProps = {
  brief: WireframeBrief;
  /**
   * If provided, badge clicks will scroll to / highlight the matching PRD
   * section. Defaults to using `window.location.hash` on the spec page.
   */
  onPrdSectionFocus?: (anchorId: string) => void;
  layout: "panel" | "lightbox";
  onRequestMaximize?: () => void;
  onRequestMinimize?: () => void;
};

export function WireframeStage({
  brief,
  onPrdSectionFocus,
  layout,
  onRequestMaximize,
  onRequestMinimize,
}: WireframeStageProps) {
  const screens = useMemo<WireframeScreen[]>(
    () => (Array.isArray(brief.screens) ? brief.screens : []),
    [brief.screens]
  );
  const [activeScreenId, setActiveScreenId] = useState<string>(
    () => screens[0]?.id ?? ""
  );
  const [device, setDevice] = useState<WireframeDevice>(
    () => screens[0]?.device_hint ?? "mobile"
  );
  const [showCode, setShowCode] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [demoState, setDemoState] = useState<Record<string, unknown>>(
    () => brief.initial_demo_state ?? { toast: null }
  );
  const [lastClicked, setLastClicked] = useState<{
    selector: string;
    screen: string;
  } | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset internal state when the brief changes (regenerate).
  useEffect(() => {
    setActiveScreenId(screens[0]?.id ?? "");
    setDevice(screens[0]?.device_hint ?? "mobile");
    setDemoState(brief.initial_demo_state ?? { toast: null });
    setLastClicked(null);
    setRenderError(null);
    setShowCode(false);
  }, [brief, screens]);

  const activeScreen = useMemo<WireframeScreen | undefined>(
    () => screens.find((s) => s.id === activeScreenId) ?? screens[0],
    [screens, activeScreenId]
  );

  const handleNavigate = useCallback(
    (screenId: string) => {
      const next = screens.find((s) => s.id === screenId);
      if (!next) return;
      setActiveScreenId(next.id);
      setDevice(next.device_hint);
    },
    [screens]
  );

  const handlePatchDemoState = useCallback(
    (patch: Record<string, unknown>) => {
      setDemoState((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const handleClick = useCallback(
    (info: { selector: string; screen: string }) => {
      setLastClicked(info);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setLastClicked(null), 2400);
    },
    []
  );

  useEffect(
    () => () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    },
    []
  );

  // Focus PRD section by default via window hash. Components can override.
  const focusPrdAnchor = useCallback(
    (anchorId: string) => {
      if (onPrdSectionFocus) {
        onPrdSectionFocus(anchorId);
        return;
      }
      if (typeof document === "undefined") return;
      const el = document.getElementById(anchorId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.classList.add("ring-2", "ring-primary/40");
        setTimeout(
          () => el.classList.remove("ring-2", "ring-primary/40"),
          1400
        );
      }
    },
    [onPrdSectionFocus]
  );

  if (!activeScreen) {
    return null;
  }

  const palette = brief.theme ?? {
    primary_hex: "#3A5F8A",
    accent_hex: "#5E7D5F",
    tone: "calm",
    rationale: "",
  };
  const activeInteractions = Array.isArray(activeScreen.interactions)
    ? activeScreen.interactions
    : [];
  const flashed = lastClicked
    ? activeInteractions.find((i) => i.selector === lastClicked.selector)
    : undefined;

  return (
    <div className="space-y-3">
      {/* Header: theme strip + device toggle + maximize */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 rounded-lg border border-border bg-surface/50 px-2.5 py-1.5">
          <Paintbrush2 className="h-3.5 w-3.5 text-muted" />
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-3.5 w-3.5 rounded-full ring-1 ring-border"
              style={{ background: palette.primary_hex }}
              title={`Primary ${palette.primary_hex}`}
            />
            <span
              className="inline-block h-3.5 w-3.5 rounded-full ring-1 ring-border"
              style={{ background: palette.accent_hex }}
              title={`Accent ${palette.accent_hex}`}
            />
            <span className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
              {palette.tone}
            </span>
          </div>
        </div>

        <div
          className="ml-auto inline-flex rounded-lg border border-border bg-bg p-0.5"
          role="tablist"
          aria-label="Device frame"
        >
          {(Object.keys(DEVICE_META) as WireframeDevice[]).map((d) => {
            const active = device === d;
            return (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setDevice(d)}
                className={clsx(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] transition-colors",
                  active
                    ? "bg-surface text-heading shadow-[inset_0_0_0_1px_var(--color-border)]"
                    : "text-muted hover:text-body"
                )}
                title={`${DEVICE_META[d].label} (${DEVICE_WIDTHS[d]}px)`}
              >
                {DEVICE_META[d].icon}
                <span className="hidden sm:inline">{DEVICE_META[d].label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setShowCode((v) => !v)}
          className={clsx(
            "inline-flex items-center gap-1 rounded-md border border-border bg-bg px-2 py-1 text-[11px] font-medium transition-colors",
            showCode
              ? "text-tag-blue-text"
              : "text-muted hover:border-border-2 hover:text-body"
          )}
          disabled={Boolean(renderError)}
          aria-pressed={showCode}
        >
          <Code2 className="h-3 w-3" />
          {showCode ? "Hide JSX" : "View JSX"}
        </button>

        {layout === "panel" && onRequestMaximize && (
          <button
            type="button"
            onClick={onRequestMaximize}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-bg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-border-2 hover:text-body"
            title="Maximize wireframe"
          >
            <Maximize2 className="h-3 w-3" />
            Maximize
          </button>
        )}
        {layout === "lightbox" && onRequestMinimize && (
          <button
            type="button"
            onClick={onRequestMinimize}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-bg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-border-2 hover:text-body"
            title="Exit fullscreen"
          >
            <Minimize2 className="h-3 w-3" />
            Exit
          </button>
        )}
      </div>

      {/* Screen switcher chips */}
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="tablist"
        aria-label="Wireframe screens"
      >
        {screens.map((s) => {
          const meta = KIND_META[s.kind];
          const active = s.id === activeScreen.id;
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleNavigate(s.id)}
              className={clsx(
                "group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-all",
                active
                  ? "border-transparent text-white shadow-[0_1px_3px_rgba(27,45,80,0.18)]"
                  : "border-border bg-bg text-body hover:border-border-2"
              )}
              style={
                active
                  ? { background: palette.primary_hex }
                  : undefined
              }
            >
              <span
                className={clsx(
                  "inline-flex h-4 w-4 items-center justify-center rounded-full",
                  active ? "bg-white/20" : meta.tone
                )}
              >
                {meta.icon}
              </span>
              <span>{s.title}</span>
              <span
                className={clsx(
                  "font-mono text-[10px] uppercase tracking-widest opacity-80",
                  active ? "text-white/80" : "text-muted"
                )}
              >
                {meta.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Goal line */}
      <p className="text-[12.5px] leading-relaxed text-body">
        <span className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
          Goal ·
        </span>{" "}
        {activeScreen.goal}
      </p>

      {/* Canvas (or JSX fallback) */}
      <div
        className={clsx(
          "rounded-xl border bg-bg shadow-[0_1px_2px_rgba(27,45,80,0.04)]",
          renderError
            ? "border-danger-text/30"
            : "border-border"
        )}
      >
        {renderError && (
          <div className="border-b border-border/40 bg-warning-bg/60 px-4 py-2">
            <div className="flex items-start gap-2 text-[11.5px] text-warning-text">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                <p className="font-medium">Lo-fi preview failed to render</p>
                <p className="mt-0.5 font-mono text-[11px] opacity-80">
                  {renderError}
                </p>
                <p className="mt-1 opacity-80">
                  Showing JSX source instead — copy into your codebase to fix.
                </p>
              </div>
            </div>
          </div>
        )}

        {showCode || renderError ? (
          <pre
            className={clsx(
              "overflow-auto rounded-md bg-bg p-3 font-mono text-[11.5px] leading-relaxed text-body",
              layout === "lightbox"
                ? "max-h-[75vh] min-h-[400px]"
                : "max-h-[640px] min-h-[500px]"
            )}
          >
            <code>{activeScreen.jsx_outline}</code>
          </pre>
        ) : (
          <WireframeCanvas
            brief={brief}
            screen={activeScreen}
            device={device}
            demoState={demoState}
            onPatchDemoState={handlePatchDemoState}
            onNavigate={handleNavigate}
            onClick={handleClick}
            onRenderError={setRenderError}
            layout={layout}
          />
        )}
      </div>

      {/* PRD impact rail */}
      {activeInteractions.length > 0 && (
        <section
          aria-label="PRD impact"
          className="rounded-xl border border-border bg-surface/40 p-3"
        >
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
                PRD impact
              </span>
              <span className="text-[11.5px] text-muted">
                {activeInteractions.length} interactions on this screen
              </span>
            </div>
            {flashed && (
              <span
                className="inline-flex animate-[fadeIn_120ms_ease] items-center gap-1 rounded-full bg-tag-green-bg px-2 py-0.5 font-mono text-[10.5px] text-tag-green-text"
                aria-live="polite"
              >
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{ background: palette.primary_hex }}
                />
                Clicked: {flashed.label}
              </span>
            )}
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {activeInteractions.map((it) => {
              const isFlashed = flashed?.selector === it.selector;
              return (
                <li
                  key={it.selector}
                  className={clsx(
                    "rounded-lg border bg-bg px-3 py-2.5 transition-colors",
                    isFlashed
                      ? "border-primary/60 shadow-[0_0_0_3px_rgba(58,95,138,0.15)]"
                      : "border-border/70"
                  )}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[12.5px] font-medium text-heading">
                      {it.label}
                    </p>
                    <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
                      {it.action.kind === "navigate"
                        ? `→ ${it.action.target_screen ?? "?"}`
                        : it.action.kind === "patch_state"
                          ? "patch state"
                          : "noop"}
                    </span>
                  </div>
                  {(() => {
                    const impacts = Array.isArray(it.prd_impact)
                      ? it.prd_impact
                      : [];
                    if (impacts.length === 0) {
                      return (
                        <p className="mt-1 text-[11.5px] text-muted">
                          No PRD link — secondary action.
                        </p>
                      );
                    }
                    return (
                      <ul className="mt-1.5 space-y-1">
                        {impacts.map((im, i) => {
                          const anchor = prdImpactAnchor(im);
                          const id = im.metric_id ?? im.story_id;
                          const Tag = anchor ? "button" : "span";
                          return (
                            <li key={`${it.selector}-${i}`}>
                              <Tag
                                type={anchor ? "button" : undefined}
                                onClick={
                                  anchor
                                    ? () => focusPrdAnchor(anchor)
                                    : undefined
                                }
                                className={clsx(
                                  "inline-flex w-full items-baseline gap-1.5 rounded-md px-1.5 py-1 text-left text-[11.5px] leading-snug transition-colors",
                                  anchor
                                    ? "cursor-pointer hover:bg-tag-blue-bg/60"
                                    : "cursor-default"
                                )}
                              >
                                {id && (
                                  <span className="rounded bg-tag-blue-bg px-1 font-mono text-[10px] text-tag-blue-text">
                                    {id}
                                  </span>
                                )}
                                <span className="text-body">{im.note}</span>
                              </Tag>
                            </li>
                          );
                        })}
                      </ul>
                    );
                  })()}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
