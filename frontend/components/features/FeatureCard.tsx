"use client";

import { clsx } from "clsx";
import { ChevronDown, RefreshCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { Badge } from "@/components/ui/Badge";
import { FieldLabel, SelectInput, TextInput } from "@/components/ui/Field";
import type { Feature, Moscow, RoadmapSlot } from "@/types";

import { OkrAlignmentTag } from "./OkrAlignmentTag";
import { RiceScoreBadge } from "./RiceScoreBadge";

type RiceOverrideKey = "reach" | "impact" | "confidence" | "effort";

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

const roadmapLabelFor: Record<RoadmapSlot, string> = {
  now: "Now",
  next: "Next",
  later: "Later",
};

const riceFieldHints: Record<RiceOverrideKey, string> = {
  reach: "people / period",
  impact: "1–3",
  confidence: "0–1",
  effort: "1–5",
};

const riceFieldLabel: Record<RiceOverrideKey, string> = {
  reach: "Reach",
  impact: "Impact",
  confidence: "Confidence",
  effort: "Effort",
};

function clampNumber(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function computeRiceScore(
  reach: number,
  impact: number,
  confidence: number,
  effort: number
): number {
  const e = Math.max(effort, 0.1);
  const raw = (reach * impact * confidence) / e;
  return Math.round(raw * 10) / 10;
}

function effectiveRiceValues(feature: Feature): Record<RiceOverrideKey, number> {
  const o = feature.rice_overrides ?? {};
  return {
    reach: o.reach ?? feature.rice_reach,
    impact: o.impact ?? feature.rice_impact,
    confidence: o.confidence ?? feature.rice_confidence,
    effort: o.effort ?? feature.rice_effort,
  };
}

export type FeatureCardProps = {
  feature: Feature;
  staggerIndex?: number;
  onPatch: (
    featureId: string,
    body: {
      rice_overrides?: Partial<Record<RiceOverrideKey, number>>;
      roadmap_slot?: RoadmapSlot;
      pipeline_status?: string;
      moscow?: Moscow;
    }
  ) => Promise<void>;
};

export function FeatureCard({
  feature,
  staggerIndex = 0,
  onPatch,
}: FeatureCardProps) {
  const [open, setOpen] = useState(false);
  const [busyField, setBusyField] = useState<RiceOverrideKey | "roadmap" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  const navigateToSpec = () => {
    router.push(`/spec/${feature.id}`);
  };

  const onCardClick = (e: ReactMouseEvent<HTMLElement>) => {
    // Allow cmd/ctrl/middle click to be handled natively by the inner anchor.
    if (e.defaultPrevented) return;
    navigateToSpec();
  };

  const onCardKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      navigateToSpec();
    }
  };

  const stop = (e: ReactMouseEvent | KeyboardEvent) => {
    e.stopPropagation();
  };

  const effective = useMemo(() => effectiveRiceValues(feature), [feature]);
  const [draft, setDraft] = useState<Record<RiceOverrideKey, string>>({
    reach: String(effective.reach ?? ""),
    impact: String(effective.impact ?? ""),
    confidence: String(effective.confidence ?? ""),
    effort: String(effective.effort ?? ""),
  });

  useEffect(() => {
    setDraft({
      reach: String(effective.reach ?? ""),
      impact: String(effective.impact ?? ""),
      confidence: String(effective.confidence ?? ""),
      effort: String(effective.effort ?? ""),
    });
  }, [effective.reach, effective.impact, effective.confidence, effective.effort]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    },
    []
  );

  const overridden = Boolean(
    feature.rice_overrides &&
      Object.values(feature.rice_overrides).some((v) => v !== null && v !== undefined)
  );

  const previewScore = useMemo(() => {
    const r = Number(draft.reach);
    const i = Number(draft.impact);
    const c = Number(draft.confidence);
    const e = Number(draft.effort);
    if ([r, i, c, e].some((n) => !Number.isFinite(n))) return feature.rice_score;
    return computeRiceScore(r, i, c, e);
  }, [draft, feature.rice_score]);

  async function commitOverride(field: RiceOverrideKey, raw: string): Promise<void> {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;

    const ranges: Record<RiceOverrideKey, [number, number]> = {
      reach: [0, 1_000_000],
      impact: [1, 3],
      confidence: [0, 1],
      effort: [0.1, 5],
    };
    const [min, max] = ranges[field];
    const clamped = clampNumber(num, min, max);

    if (clamped === effective[field]) return;

    setBusyField(field);
    setError(null);
    try {
      await onPatch(feature.id, {
        rice_overrides: { [field]: clamped },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
      setDraft((d) => ({ ...d, [field]: String(effective[field]) }));
    } finally {
      setBusyField(null);
    }
  }

  function onDraftChange(field: RiceOverrideKey, value: string): void {
    setDraft((d) => ({ ...d, [field]: value }));
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void commitOverride(field, value);
    }, 600);
  }

  async function resetOverrides(): Promise<void> {
    setBusyField("reach");
    setError(null);
    try {
      await onPatch(feature.id, {
        rice_overrides: {
          reach: feature.rice_reach,
          impact: feature.rice_impact,
          confidence: feature.rice_confidence,
          effort: feature.rice_effort,
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setBusyField(null);
    }
  }

  async function onRoadmapChange(e: ChangeEvent<HTMLSelectElement>): Promise<void> {
    const next = e.target.value as RoadmapSlot;
    if (next === feature.roadmap_slot) return;
    setBusyField("roadmap");
    setError(null);
    try {
      await onPatch(feature.id, { roadmap_slot: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyField(null);
    }
  }

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={onCardClick}
      onKeyDown={onCardKeyDown}
      aria-label={`Open spec for ${feature.name}`}
      className={clsx(
        "theme-card-stagger group relative h-full cursor-pointer rounded-xl border border-border bg-bg p-4",
        "shadow-[0_1px_2px_rgba(27,45,80,0.04)]",
        "transition-[border-color,box-shadow,transform] duration-150",
        "hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[0_8px_20px_-8px_rgba(27,45,80,0.22)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
      )}
      style={{ animationDelay: `${Math.min(staggerIndex, 8) * 60}ms` }}
      data-feature-id={feature.id}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <h3 className="font-serif text-[17px] font-medium leading-snug text-heading">
          {feature.name}
        </h3>
        <div onClick={stop} onKeyDown={stop}>
          <RiceScoreBadge
            score={open ? previewScore : feature.rice_score}
            onClick={() => setOpen((v) => !v)}
            isOpen={open}
            isOverridden={overridden}
          />
        </div>
      </div>

      <p className="line-clamp-2 text-[13px] leading-relaxed text-body">
        {feature.description}
      </p>

      {open && (
        <div
          className="mt-3 rounded-lg border border-border bg-surface/60 p-3"
          onClick={stop}
          onKeyDown={stop}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="eyebrow">RICE breakdown</p>
            <button
              type="button"
              onClick={() => void resetOverrides()}
              disabled={!overridden || busyField !== null}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted transition-colors hover:text-body disabled:cursor-not-allowed disabled:opacity-60"
              title="Reset to model defaults"
            >
              <RefreshCcw className="h-3 w-3" />
              Reset
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {(Object.keys(riceFieldLabel) as RiceOverrideKey[]).map((k) => (
              <div key={k}>
                <FieldLabel hint={riceFieldHints[k]}>
                  {riceFieldLabel[k]}
                </FieldLabel>
                <TextInput
                  type="number"
                  inputMode="decimal"
                  step={k === "confidence" ? "0.05" : k === "effort" ? "0.5" : "1"}
                  value={draft[k]}
                  onChange={(e) => onDraftChange(k, e.target.value)}
                  onBlur={(e) => void commitOverride(k, e.target.value)}
                  disabled={busyField !== null && busyField !== k}
                  className="font-mono text-[13px]"
                />
              </div>
            ))}
          </div>
          {error && (
            <p className="mt-2 text-[11.5px] text-danger-text" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
        <OkrAlignmentTag alignment={feature.okr_alignment} />
        <Badge tone={moscowToneFor[feature.moscow]} dot>
          {moscowLabelFor[feature.moscow]}
        </Badge>

        <label
          className="ml-auto inline-flex items-center gap-1.5"
          onClick={stop}
          onKeyDown={stop}
        >
          <span className="sr-only">Roadmap slot</span>
          <span className="relative">
            <SelectInput
              value={feature.roadmap_slot}
              onChange={(e) => void onRoadmapChange(e)}
              disabled={busyField !== null}
              className={clsx(
                "h-7 py-0! pr-7 text-[12px] font-medium",
                "min-w-[88px] cursor-pointer"
              )}
              aria-label="Roadmap slot"
            >
              {(Object.keys(roadmapLabelFor) as RoadmapSlot[]).map((slot) => (
                <option key={slot} value={slot}>
                  {roadmapLabelFor[slot]}
                </option>
              ))}
            </SelectInput>
            <ChevronDown
              className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted"
              aria-hidden
            />
          </span>
        </label>
      </div>
    </article>
  );
}
