"use client";

import { Sparkles } from "lucide-react";
import { useMemo } from "react";
import {
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { EmptyState } from "@/components/ui/EmptyState";
import type { Feature, RoadmapSlot } from "@/types";

export type ImpactEffortMatrixProps = {
  features: Feature[];
};

type Datum = {
  id: string;
  name: string;
  rice_score: number;
  effort: number;
  impact: number;
  roadmap_slot: RoadmapSlot;
};

const slotColor: Record<RoadmapSlot, string> = {
  now: "var(--color-primary)",
  next: "var(--color-warning-text)",
  later: "var(--color-muted)",
};

const slotLabel: Record<RoadmapSlot, string> = {
  now: "Now",
  next: "Next",
  later: "Later",
};

function deterministicJitter(seed: string, magnitude = 0.18): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const norm = (h % 1000) / 1000 - 0.5;
  return norm * magnitude * 2;
}

function effectiveRice(feature: Feature): { effort: number; impact: number } {
  const o = feature.rice_overrides ?? {};
  return {
    effort: o.effort ?? feature.rice_effort,
    impact: o.impact ?? feature.rice_impact,
  };
}

function buildData(features: Feature[]): Datum[] {
  return features.map((f) => {
    const { effort, impact } = effectiveRice(f);
    return {
      id: f.id,
      name: f.name,
      rice_score: f.rice_score,
      roadmap_slot: f.roadmap_slot,
      effort: effort + deterministicJitter(`${f.id}-x`, 0.22),
      impact: impact + deterministicJitter(`${f.id}-y`, 0.18),
    };
  });
}

function dotRadius(rice: number): number {
  if (!Number.isFinite(rice) || rice <= 0) return 5;
  if (rice >= 50) return 9;
  if (rice >= 20) return 7.5;
  if (rice >= 5) return 6;
  return 5;
}

type TooltipPayloadEntry = { payload?: Datum };
type TooltipRenderProps = {
  active?: boolean;
  payload?: ReadonlyArray<TooltipPayloadEntry>;
};

function renderMatrixTooltip(props: TooltipRenderProps) {
  const { active, payload } = props;
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-border bg-bg px-3 py-2 shadow-[0_8px_20px_-8px_rgba(27,45,80,0.18)]">
      <p className="font-serif text-[14px] font-medium leading-snug text-heading">
        {p.name}
      </p>
      <p className="mt-1 font-mono text-[11.5px] text-muted">
        RICE <span className="text-body">{p.rice_score.toFixed(1)}</span>
        <span className="mx-1.5 text-border-2">·</span>
        Impact{" "}
        <span className="text-body">
          {Math.max(1, Math.min(3, Math.round(p.impact)))}
        </span>
        <span className="mx-1.5 text-border-2">·</span>
        Effort{" "}
        <span className="text-body">
          {Math.max(1, Math.min(5, Math.round(p.effort)))}
        </span>
      </p>
      <p className="mt-1 text-[11px] text-muted">{slotLabel[p.roadmap_slot]}</p>
    </div>
  );
}

const QuadrantLabels = () => (
  <>
    <span className="pointer-events-none absolute left-[6%] top-[8%] text-[11px] font-medium uppercase tracking-[0.08em] text-tag-green-text/80">
      Quick wins
    </span>
    <span className="pointer-events-none absolute right-[6%] top-[8%] text-[11px] font-medium uppercase tracking-[0.08em] text-tag-blue-text/80">
      Big bets
    </span>
    <span className="pointer-events-none absolute bottom-[8%] left-[6%] text-[11px] font-medium uppercase tracking-[0.08em] text-muted">
      Fill-ins
    </span>
    <span className="pointer-events-none absolute bottom-[8%] right-[6%] text-[11px] font-medium uppercase tracking-[0.08em] text-danger-text/80">
      Avoid
    </span>
  </>
);

export function ImpactEffortMatrix({ features }: ImpactEffortMatrixProps) {
  const data = useMemo(() => buildData(features), [features]);

  const grouped = useMemo(() => {
    const groups: Record<RoadmapSlot, Datum[]> = {
      now: [],
      next: [],
      later: [],
    };
    for (const d of data) groups[d.roadmap_slot].push(d);
    return groups;
  }, [data]);

  // Auto-fit axes to the actual data range so a cluster of mid-range
  // features doesn't all collapse onto the same point. Pad each axis on
  // both sides and clamp into the canonical RICE ranges (effort 1-5,
  // impact 1-3) so the quadrant midlines still line up sensibly.
  const { effortDomain, impactDomain, effortMid, impactMid } = useMemo(() => {
    const effortHard: [number, number] = [1, 5];
    const impactHard: [number, number] = [1, 3];
    if (data.length === 0) {
      return {
        effortDomain: effortHard,
        impactDomain: impactHard,
        effortMid: 3,
        impactMid: 2,
      };
    }
    const efforts = data.map((d) => d.effort);
    const impacts = data.map((d) => d.impact);
    const ePad = 0.4;
    const iPad = 0.25;
    const eMin = Math.max(effortHard[0], Math.floor(Math.min(...efforts) - ePad));
    const eMax = Math.min(effortHard[1], Math.ceil(Math.max(...efforts) + ePad));
    const iMin = Math.max(impactHard[0], Math.floor(Math.min(...impacts) - iPad));
    const iMax = Math.min(impactHard[1], Math.ceil(Math.max(...impacts) + iPad));
    const eLo = eMin === eMax ? Math.max(effortHard[0], eMin - 1) : eMin;
    const eHi = eMin === eMax ? Math.min(effortHard[1], eMax + 1) : eMax;
    const iLo = iMin === iMax ? Math.max(impactHard[0], iMin - 1) : iMin;
    const iHi = iMin === iMax ? Math.min(impactHard[1], iMax + 1) : iMax;
    return {
      effortDomain: [eLo, eHi] as [number, number],
      impactDomain: [iLo, iHi] as [number, number],
      effortMid: (eLo + eHi) / 2,
      impactMid: (iLo + iHi) / 2,
    };
  }, [data]);

  if (features.length === 0) {
    return (
      <EmptyState
        icon={<Sparkles className="h-5 w-5" />}
        title="No dots yet"
        description="The matrix lights up once Lumen proposes features for the active sprint."
      />
    );
  }

  return (
    <div className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
      <div className="relative h-[340px] w-full">
        <QuadrantLabels />
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 24, right: 24, bottom: 36, left: 32 }}>
            {/* Translucent quadrant backgrounds — Quick Wins (top-left,
                low effort × high impact) is the desirable corner; Avoid
                (bottom-right, high effort × low impact) is the trap. */}
            <ReferenceArea
              x1={effortDomain[0]}
              x2={effortMid}
              y1={impactMid}
              y2={impactDomain[1]}
              fill="#10b981"
              fillOpacity={0.08}
              stroke="none"
            />
            <ReferenceArea
              x1={effortMid}
              x2={effortDomain[1]}
              y1={impactMid}
              y2={impactDomain[1]}
              fill="#6366f1"
              fillOpacity={0.08}
              stroke="none"
            />
            <ReferenceArea
              x1={effortDomain[0]}
              x2={effortMid}
              y1={impactDomain[0]}
              y2={impactMid}
              fill="#f59e0b"
              fillOpacity={0.06}
              stroke="none"
            />
            <ReferenceArea
              x1={effortMid}
              x2={effortDomain[1]}
              y1={impactDomain[0]}
              y2={impactMid}
              fill="#ef4444"
              fillOpacity={0.07}
              stroke="none"
            />
            <CartesianGrid
              strokeDasharray="3 3"
              stroke="var(--color-border)"
              opacity={0.6}
            />
            <XAxis
              type="number"
              dataKey="effort"
              name="Effort"
              domain={effortDomain}
              allowDecimals={false}
              stroke="var(--color-muted)"
              tick={{ fill: "var(--color-muted)", fontSize: 11 }}
              label={{
                value: "Effort →",
                position: "insideBottom",
                offset: -16,
                style: {
                  fill: "var(--color-muted)",
                  fontSize: 11,
                  letterSpacing: "0.04em",
                },
              }}
            />
            <YAxis
              type="number"
              dataKey="impact"
              name="Impact"
              domain={impactDomain}
              allowDecimals={false}
              stroke="var(--color-muted)"
              tick={{ fill: "var(--color-muted)", fontSize: 11 }}
              label={{
                value: "Impact →",
                position: "insideLeft",
                angle: -90,
                offset: 6,
                style: {
                  fill: "var(--color-muted)",
                  fontSize: 11,
                  letterSpacing: "0.04em",
                },
              }}
            />
            <ReferenceLine
              x={effortMid}
              stroke="var(--color-border-2)"
              strokeDasharray="2 4"
            />
            <ReferenceLine
              y={impactMid}
              stroke="var(--color-border-2)"
              strokeDasharray="2 4"
            />
            <Tooltip
              cursor={{ strokeDasharray: "3 3", stroke: "var(--color-border-2)" }}
              content={(props) =>
                renderMatrixTooltip(props as TooltipRenderProps)
              }
            />
            {(Object.keys(grouped) as RoadmapSlot[]).map((slot) => (
              <Scatter
                key={slot}
                name={slotLabel[slot]}
                data={grouped[slot].map((d) => ({
                  ...d,
                  r: dotRadius(d.rice_score),
                }))}
                fill={slotColor[slot]}
                fillOpacity={0.85}
                stroke={slotColor[slot]}
                strokeOpacity={0.4}
                strokeWidth={1}
                shape="circle"
              />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>

      <ul className="mt-3 flex flex-wrap items-center gap-3 border-t border-border/60 pt-3 text-[11.5px] text-muted">
        {(Object.keys(slotLabel) as RoadmapSlot[]).map((slot) => (
          <li key={slot} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: slotColor[slot] }}
            />
            <span>{slotLabel[slot]}</span>
          </li>
        ))}
        <li className="ml-auto font-mono text-[11px] text-muted/80">
          dot size · RICE
        </li>
      </ul>
    </div>
  );
}
