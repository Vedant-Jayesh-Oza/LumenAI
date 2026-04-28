"use client";

import { Network } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";

import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import type { Signal, Severity, Theme } from "@/types";

const THEME_NODE_COLORS = [
  "#3A5F8A",
  "#5E7D5F",
  "#1E3D5C",
  "#2E5430",
  "#7A4E0D",
  "#8C1F1F",
  "#2E4D73",
  "#1B2D50",
  "#3B4D62",
] as const;

const ORPHAN = "#9CA8B8";

type GraphNode = {
  id: string;
  size: number;
  color: string;
  label: string;
};

type GraphLink = { source: string; target: string };

function severityToSize(s: Severity | undefined): number {
  switch (s) {
    case "high":
      return 12;
    case "medium":
      return 8;
    case "low":
    default:
      return 5;
  }
}

function buildGraph(
  themes: Theme[],
  signalById: Map<string, Signal>
): {
  nodes: GraphNode[];
  links: GraphLink[];
  themeLegend: { id: string; name: string; color: string; count: number }[];
} {
  const themeIndexById = new Map<string, number>();
  themes.forEach((t, i) => {
    themeIndexById.set(t.id, i % THEME_NODE_COLORS.length);
  });

  const signalToTheme = new Map<string, string>();
  for (const t of themes) {
    for (const sid of t.signal_ids) {
      if (!signalToTheme.has(sid)) signalToTheme.set(sid, t.id);
    }
  }

  const nodeIds = new Set<string>();
  for (const t of themes) for (const sid of t.signal_ids) nodeIds.add(sid);
  for (const id of signalById.keys()) nodeIds.add(id);

  const nodes: GraphNode[] = [];
  for (const id of nodeIds) {
    const s = signalById.get(id);
    const thId = signalToTheme.get(id);
    const color =
      thId != null
        ? THEME_NODE_COLORS[themeIndexById.get(thId) ?? 0]!
        : ORPHAN;
    const label = s
      ? s.raw_text.length > 48
        ? `${s.raw_text.slice(0, 48)}…`
        : s.raw_text
      : id;
    nodes.push({
      id,
      size: severityToSize(s?.severity),
      color,
      label: label || id,
    });
  }

  const links: GraphLink[] = [];
  for (const t of themes) {
    const ids = t.signal_ids;
    if (ids.length < 2) continue;
    const hub = ids[0]!;
    for (let i = 1; i < ids.length; i++) {
      const target = ids[i]!;
      if (nodeIds.has(hub) && nodeIds.has(target))
        links.push({ source: hub, target });
    }
  }

  const themeLegend = themes.map((t) => ({
    id: t.id,
    name: t.name,
    color: THEME_NODE_COLORS[themeIndexById.get(t.id) ?? 0]!,
    count: t.signal_ids.length,
  }));

  return { nodes, links, themeLegend };
}

export type SignalGraphCanvasProps = {
  themes: Theme[];
  signalById: Map<string, Signal>;
};

export default function SignalGraphCanvas({
  themes,
  signalById,
}: SignalGraphCanvasProps) {
  const { nodes, links, themeLegend } = useMemo(
    () => buildGraph(themes, signalById),
    [themes, signalById]
  );

  const graphData = useMemo(() => ({ nodes, links }), [nodes, links]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedSignal = selectedId ? signalById.get(selectedId) : undefined;

  const onNodeClick = useCallback((node: { id?: string | number }) => {
    if (node.id != null) setSelectedId(String(node.id));
  }, []);

  if (nodes.length === 0) {
    return (
      <EmptyState
        icon={<Network className="h-5 w-5" />}
        title="No signals to draw"
        description="Run synthesis to cluster your signals, or check that the sprint has ingested data."
      />
    );
  }

  return (
    <div className="w-full">
      <div
        className="relative h-[min(70vh,520px)] w-full min-h-[320px] overflow-hidden rounded-xl border border-border bg-gradient-to-br from-bg to-surface/60 shadow-[inset_0_1px_2px_rgba(27,45,80,0.04)]"
        style={{ touchAction: "none" as const }}
      >
        <ForceGraph2D
          graphData={graphData}
          nodeId="id"
          nodeVal="size"
          nodeColor="color"
          nodeLabel="label"
          nodeRelSize={1}
          linkColor={() => "rgba(59, 77, 98, 0.3)"}
          linkWidth={1}
          backgroundColor="transparent"
          cooldownTicks={80}
          onNodeClick={onNodeClick}
        />
        <div className="pointer-events-none absolute bottom-3 left-3 rounded-lg border border-border bg-bg/95 px-2.5 py-1.5 text-[11px] text-muted shadow-[0_1px_2px_rgba(27,45,80,0.04)] backdrop-blur">
          Click a node · drag to pan · scroll to zoom
        </div>
      </div>

      {themeLegend.length > 0 && (
        <ul
          className="mt-4 flex flex-wrap gap-1.5 text-[12px]"
          aria-label="Theme legend"
        >
          {themeLegend.map((t) => (
            <li
              key={t.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-bg px-2 py-0.5"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: t.color }}
              />
              <span className="text-body">{t.name}</span>
              <span className="font-mono text-[10.5px] text-muted">
                · {t.count}
              </span>
            </li>
          ))}
        </ul>
      )}

      {selectedId && (
        <div
          className="mt-4 rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]"
          role="status"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="eyebrow">Selected signal</p>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="text-[11.5px] text-muted hover:text-body"
            >
              Clear
            </button>
          </div>
          {selectedSignal ? (
            <>
              <p className="mt-2 text-[13.5px] leading-relaxed text-body">
                “{selectedSignal.raw_text}”
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Badge tone="blue">{selectedSignal.source_type}</Badge>
                <Badge
                  tone={
                    selectedSignal.severity === "high"
                      ? "danger"
                      : selectedSignal.severity === "medium"
                      ? "warn"
                      : "muted"
                  }
                  dot
                >
                  {selectedSignal.severity}
                </Badge>
              </div>
            </>
          ) : (
            <p className="mt-2 text-[13px] text-muted">
              This node is not in the loaded signal set yet.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
