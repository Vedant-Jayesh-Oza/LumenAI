"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  DEVICE_WIDTHS,
  type WireframeBrief,
  type WireframeDevice,
  type WireframeScreen,
  type WireframeTheme,
} from "./wireframeTypes";

/**
 * Builds a self-contained HTML doc that renders one screen's JSX inside a
 * sandboxed iframe. The host injects:
 *   - `state` (the live demo state, merged across patch_state actions)
 *   - `setState(patch)` — shallow merge helper
 *   - `navigate(screenId)` — postMessages to the parent
 *   - `window.__lumenAction(selector)` — looked up against the screen's
 *     interactions[] and dispatched as navigate / patch_state / noop.
 *
 * Babel-standalone transpiles JSX in-browser. We avoid `eval` and untrusted
 * code execution on the parent origin via the `sandbox="allow-scripts"`
 * attribute on the iframe element (set in the parent component).
 */
function buildScreenSrcDoc(
  screen: WireframeScreen,
  theme: WireframeTheme,
  state: Record<string, unknown>
): string {
  const jsx = screen.jsx_outline ?? "";
  const componentNameMatch =
    jsx.match(/function\s+([A-Z][A-Za-z0-9_]*)/) ??
    jsx.match(/const\s+([A-Z][A-Za-z0-9_]*)\s*=/);
  const componentName = componentNameMatch?.[1] ?? "Screen";

  const interactionsJson = JSON.stringify(screen.interactions ?? []);
  const stateJson = JSON.stringify(state ?? {});
  const themeJson = JSON.stringify(theme);
  const screenIdJson = JSON.stringify(screen.id);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  html, body { margin: 0; padding: 0; background: #FFFFFF; color: #1B2D50; }
  body { font: 13px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  * { box-sizing: border-box; }
  #root { width: 100%; min-height: 100vh; }
  .__lumen-err { color: #8C1F1F; background: #FDECEA; padding: 10px 12px; border-radius: 8px; font-family: ui-monospace, monospace; font-size: 11px; white-space: pre-wrap; line-height: 1.45; margin: 16px; }
  .__lumen-toast { position: fixed; left: 50%; transform: translateX(-50%); top: 12px; background: #1B2D50; color: #fff; padding: 6px 12px; border-radius: 999px; font-size: 12px; box-shadow: 0 4px 12px rgba(27,45,80,0.15); animation: __lumenToastIn 160ms ease both; }
  @keyframes __lumenToastIn { from { opacity: 0; transform: translate(-50%, -6px); } to { opacity: 1; transform: translate(-50%, 0); } }
</style>
</head>
<body>
<div id="root"></div>
<script>
  window.addEventListener('error', function (ev) {
    var err = ev && ev.error;
    var msg = (err && err.message) || (ev && ev.message) || 'Unknown error';
    var stack = (err && err.stack) ? String(err.stack) : '';
    try { parent.postMessage({ type: 'lumen-wireframe-error', message: String(msg), stack: stack }, '*'); } catch (_) {}
    var el = document.getElementById('root');
    if (el) {
      var safe = String(msg).replace(/</g,'&lt;');
      el.innerHTML = '<pre class="__lumen-err">' + safe + (stack ? ('\\n\\n' + stack.replace(/</g,'&lt;')) : '') + '</pre>';
    }
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var msg = (ev && ev.reason && ev.reason.message) ? ev.reason.message : String(ev && ev.reason);
    try { parent.postMessage({ type: 'lumen-wireframe-error', message: msg }, '*'); } catch (_) {}
  });
</script>
<script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
<script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
<!--
  Only the react preset is loaded. We DO NOT use preset-env because:
   1. The iframe runs in a modern browser — every JS feature the LLM emits
      (object spread, template literals, destructuring, arrow fns) is native.
   2. preset-env without targets inlines helpers like \`_objectSpread2\` and
      can throw obscure internal errors (e.g. "reading 'es'") under some
      babel-standalone versions when transpiling spread + destructuring.
-->
<script type="text/babel" data-presets="react">
try {
  const __INTERACTIONS = ${interactionsJson};
  const __INITIAL_STATE = ${stateJson};
  const __THEME = ${themeJson};
  const __SCREEN_ID = ${screenIdJson};

${jsx}

  function __LumenHost() {
    const [state, setStateRaw] = React.useState(__INITIAL_STATE);
    const [toastTick, setToastTick] = React.useState(0);
    const stateRef = React.useRef(state);
    React.useEffect(() => { stateRef.current = state; }, [state]);

    const setState = React.useCallback(function (patch) {
      setStateRaw(function (prev) {
        const next = Object.assign({}, prev || {}, patch || {});
        return next;
      });
    }, []);

    const navigate = React.useCallback(function (screenId) {
      try { parent.postMessage({ type: 'lumen-wf-navigate', screen: screenId, from: __SCREEN_ID }, '*'); } catch (_) {}
    }, []);

    React.useEffect(function () {
      window.__lumenAction = function (selector) {
        const it = __INTERACTIONS.find(function (i) { return i.selector === selector; });
        if (!it) {
          try { parent.postMessage({ type: 'lumen-wf-clicked', selector: selector, screen: __SCREEN_ID, unknown: true }, '*'); } catch (_) {}
          return;
        }
        try { parent.postMessage({ type: 'lumen-wf-clicked', selector: selector, screen: __SCREEN_ID }, '*'); } catch (_) {}
        const action = it.action || { kind: 'noop' };
        if (action.kind === 'navigate' && action.target_screen) {
          navigate(action.target_screen);
          return;
        }
        if (action.kind === 'patch_state' && action.demo_state_patch) {
          setState(action.demo_state_patch);
          try { parent.postMessage({ type: 'lumen-wf-patch', patch: action.demo_state_patch, from: __SCREEN_ID }, '*'); } catch (_) {}
          if (action.demo_state_patch && typeof action.demo_state_patch.toast === 'string') {
            setToastTick(function (n) { return n + 1; });
          }
          return;
        }
      };
      return function () { try { delete window.__lumenAction; } catch (_) {} };
    }, [navigate, setState]);

    // Auto-clear toast after a beat so PMs can re-trigger it.
    React.useEffect(function () {
      if (!state || !state.toast) return;
      const t = setTimeout(function () { setStateRaw(function (prev) { return Object.assign({}, prev, { toast: null }); }); }, 1800);
      return function () { clearTimeout(t); };
    }, [state && state.toast, toastTick]);

    const props = { state: state, setState: setState, navigate: navigate };
    return (
      <React.Fragment>
        {React.createElement(${componentName}, props)}
        {state && state.toast ? <div className="__lumen-toast">{state.toast}</div> : null}
      </React.Fragment>
    );
  }

  const __root = ReactDOM.createRoot(document.getElementById('root'));
  __root.render(<__LumenHost />);
  parent.postMessage({ type: 'lumen-wireframe-ready', screen: __SCREEN_ID }, '*');
} catch (e) {
  var el = document.getElementById('root');
  var msg = (e && e.message) ? e.message : String(e);
  if (el) { el.innerHTML = '<pre class="__lumen-err">' + msg + '</pre>'; }
  try { parent.postMessage({ type: 'lumen-wireframe-error', message: msg }, '*'); } catch (_) {}
}
</script>
</body>
</html>`;
}

export type WireframeCanvasProps = {
  brief: WireframeBrief;
  screen: WireframeScreen;
  device: WireframeDevice;
  /**
   * Live demo state managed by the parent so screen swaps preserve user
   * actions (e.g. clicking "Add filter" on Happy → switching to Empty →
   * coming back keeps the filter applied).
   */
  demoState: Record<string, unknown>;
  onPatchDemoState: (patch: Record<string, unknown>) => void;
  onNavigate: (screenId: string) => void;
  onClick: (info: { selector: string; screen: string }) => void;
  onRenderError: (message: string | null) => void;
  /** Whether to render the iframe at full bleed (lightbox) vs. boxed (panel). */
  layout: "panel" | "lightbox";
};

/**
 * Owns ONE iframe. Re-builds srcDoc whenever the active screen, device, theme,
 * or demo state changes. Listens for postMessages from the runtime and routes
 * them back to the parent.
 */
export function WireframeCanvas({
  brief,
  screen,
  device,
  demoState,
  onPatchDemoState,
  onNavigate,
  onClick,
  onRenderError,
  layout,
}: WireframeCanvasProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [internalError, setInternalError] = useState<string | null>(null);

  const srcDoc = useMemo(
    () => buildScreenSrcDoc(screen, brief.theme, demoState),
    [screen, brief.theme, demoState]
  );

  useEffect(() => {
    setInternalError(null);
    onRenderError(null);
  }, [screen.id, onRenderError]);

  useEffect(() => {
    function onMessage(e: MessageEvent): void {
      const data = e.data as unknown;
      if (!data || typeof data !== "object" || !("type" in data)) return;
      const t = (data as { type: string }).type;

      if (t === "lumen-wireframe-error") {
        const m =
          ("message" in data && typeof (data as { message?: unknown }).message === "string"
            ? (data as { message: string }).message
            : "") || "Lo-fi preview failed to render";
        const stack =
          "stack" in data && typeof (data as { stack?: unknown }).stack === "string"
            ? (data as { stack: string }).stack
            : "";
        if (stack) {
          // eslint-disable-next-line no-console
          console.warn("[Lumen wireframe iframe error]\n" + m + "\n" + stack);
        }
        setInternalError(m);
        onRenderError(m);
        return;
      }
      if (t === "lumen-wf-navigate") {
        const target =
          "screen" in data && typeof (data as { screen?: unknown }).screen === "string"
            ? (data as { screen: string }).screen
            : null;
        if (target) onNavigate(target);
        return;
      }
      if (t === "lumen-wf-clicked") {
        const sel =
          "selector" in data && typeof (data as { selector?: unknown }).selector === "string"
            ? (data as { selector: string }).selector
            : null;
        const sc =
          "screen" in data && typeof (data as { screen?: unknown }).screen === "string"
            ? (data as { screen: string }).screen
            : screen.id;
        if (sel) onClick({ selector: sel, screen: sc });
        return;
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onNavigate, onClick, onRenderError, screen.id]);

  // When a navigate or patch_state action mutates state inside the iframe,
  // we don't actually need to do anything here for navigate (the parent
  // listens for 'lumen-wf-navigate' above). For patch_state, the iframe
  // already merged the patch in its own React tree — we just need the parent
  // to remember it across screen swaps. We achieve that by also forwarding
  // the patch via a separate message. (See: window.__lumenAction implementation
  // posts 'lumen-wf-clicked'; we extend it to forward the patch payload too.)
  useEffect(() => {
    function onPatchMessage(e: MessageEvent): void {
      const data = e.data as unknown;
      if (!data || typeof data !== "object" || !("type" in data)) return;
      if ((data as { type: string }).type !== "lumen-wf-patch") return;
      const patch =
        "patch" in data && typeof (data as { patch?: unknown }).patch === "object"
          ? ((data as { patch: Record<string, unknown> }).patch ?? {})
          : {};
      onPatchDemoState(patch);
    }
    window.addEventListener("message", onPatchMessage);
    return () => window.removeEventListener("message", onPatchMessage);
  }, [onPatchDemoState]);

  const widthPx = DEVICE_WIDTHS[device];
  const isMobile = device === "mobile";

  // Lightbox lets the iframe stretch tall; panel mode caps height so the
  // PRD editor on the left stays in view.
  const heightClass =
    layout === "lightbox"
      ? "h-[min(80vh,1100px)]"
      : "h-[640px] min-h-[500px]";

  return (
    <div
      className={
        layout === "lightbox"
          ? "flex w-full justify-center overflow-auto p-6"
          : "flex w-full justify-center overflow-auto bg-surface-2/40 p-3"
      }
    >
      <div
        className={
          isMobile
            ? "rounded-[28px] border border-border-2/80 bg-white p-2 shadow-[0_10px_28px_-12px_rgba(27,45,80,0.18)]"
            : "rounded-2xl border border-border bg-white shadow-[0_4px_18px_-8px_rgba(27,45,80,0.18)]"
        }
        style={{ width: widthPx + (isMobile ? 16 : 0) }}
      >
        <iframe
          ref={iframeRef}
          key={`${screen.id}-${device}-${brief.theme.primary_hex}`}
          title={`Lo-fi wireframe — ${screen.title}`}
          srcDoc={srcDoc}
          sandbox="allow-scripts"
          className={`${heightClass} w-full ${
            isMobile ? "rounded-[22px]" : "rounded-xl"
          } border-0 bg-white`}
          style={{ width: widthPx }}
        />
      </div>
      {internalError && (
        <p className="sr-only" aria-live="polite">
          Wireframe render error: {internalError}
        </p>
      )}
    </div>
  );
}
