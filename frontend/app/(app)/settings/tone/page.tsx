"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Calculator, Save, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import {
  FieldLabel,
  SelectInput,
  TextArea,
} from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";

// PRD §4 / DB-level enum. Lowercase wire values; UI shows title-cased labels.
type StyleValue = "professional" | "direct" | "warm";

type ToneState = {
  style: StyleValue;
  engineer_voice: string;
  exec_voice: string;
};

type RiceState = {
  weight_reach: number;
  weight_impact: number;
  weight_confidence: number;
  weight_effort: number;
};

const DEFAULT_TONE: ToneState = {
  style: "professional",
  engineer_voice: "",
  exec_voice: "",
};

const DEFAULT_RICE: RiceState = {
  weight_reach: 1.0,
  weight_impact: 1.0,
  weight_confidence: 1.0,
  weight_effort: 1.0,
};

const STYLE_OPTIONS: { value: StyleValue; label: string; hint: string }[] = [
  {
    value: "professional",
    label: "Professional",
    hint: "Neutral, structured, business-appropriate.",
  },
  {
    value: "direct",
    label: "Direct",
    hint: "Plainspoken, terse, action-first.",
  },
  {
    value: "warm",
    label: "Warm",
    hint: "Empathetic, contextual, slightly conversational.",
  },
];

const RICE_FIELDS: {
  key: keyof RiceState;
  label: string;
  description: string;
}[] = [
  {
    key: "weight_reach",
    label: "Reach",
    description: "How many users this affects per quarter.",
  },
  {
    key: "weight_impact",
    label: "Impact",
    description: "How meaningful the effect is per affected user.",
  },
  {
    key: "weight_confidence",
    label: "Confidence",
    description: "How sure we are the data is correct.",
  },
  {
    key: "weight_effort",
    label: "Effort",
    description: "How costly delivery is — divides the score.",
  },
];

// Fixed PRD example: reach=100, impact=2, confidence=0.8, effort=3
const RICE_EXAMPLE = { reach: 100, impact: 2, confidence: 0.8, effort: 3 };

function computeRiceScore(weights: RiceState): number {
  const numerator =
    RICE_EXAMPLE.reach *
    weights.weight_reach *
    (RICE_EXAMPLE.impact * weights.weight_impact) *
    (RICE_EXAMPLE.confidence * weights.weight_confidence);
  const denominator = RICE_EXAMPLE.effort * weights.weight_effort;
  if (denominator <= 0) return 0;
  return numerator / denominator;
}

const NUMBER_FORMAT = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
});

function clampWeight(n: number): number {
  if (Number.isNaN(n)) return 1.0;
  if (n < 0.5) return 0.5;
  if (n > 2.0) return 2.0;
  return Math.round(n * 10) / 10;
}

export default function ToneSettingsPage() {
  const router = useRouter();
  const [tone, setTone] = useState<ToneState>(DEFAULT_TONE);
  const [rice, setRice] = useState<RiceState>(DEFAULT_RICE);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savingTone, setSavingTone] = useState(false);
  const [savingRice, setSavingRice] = useState(false);

  const [toneSavedAt, setToneSavedAt] = useState<number | null>(null);
  const [riceSavedAt, setRiceSavedAt] = useState<number | null>(null);

  const [toneError, setToneError] = useState<string | null>(null);
  const [riceError, setRiceError] = useState<string | null>(null);

  // Initial load: fetch tone + rice in parallel.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [toneRes, riceRes] = await Promise.all([
          api.get<Partial<ToneState>>("/settings/tone"),
          api.get<Partial<RiceState>>("/settings/rice"),
        ]);
        if (cancelled) return;
        setTone({
          style:
            (toneRes.style as StyleValue | undefined) ?? DEFAULT_TONE.style,
          engineer_voice: toneRes.engineer_voice ?? "",
          exec_voice: toneRes.exec_voice ?? "",
        });
        setRice({
          weight_reach: riceRes.weight_reach ?? DEFAULT_RICE.weight_reach,
          weight_impact: riceRes.weight_impact ?? DEFAULT_RICE.weight_impact,
          weight_confidence:
            riceRes.weight_confidence ?? DEFAULT_RICE.weight_confidence,
          weight_effort: riceRes.weight_effort ?? DEFAULT_RICE.weight_effort,
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setLoadError(
          err instanceof Error ? err.message : "Failed to load settings",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const previewScore = useMemo(() => computeRiceScore(rice), [rice]);
  const baselineScore = useMemo(() => computeRiceScore(DEFAULT_RICE), []);
  const delta = previewScore - baselineScore;

  const handleStyleChange = (e: ChangeEvent<HTMLSelectElement>): void => {
    setTone((prev) => ({ ...prev, style: e.target.value as StyleValue }));
  };

  const handleVoiceChange =
    (key: "engineer_voice" | "exec_voice") =>
    (e: ChangeEvent<HTMLTextAreaElement>): void => {
      setTone((prev) => ({ ...prev, [key]: e.target.value }));
    };

  const handleRiceChange =
    (key: keyof RiceState) =>
    (e: ChangeEvent<HTMLInputElement>): void => {
      const next = clampWeight(Number(e.target.value));
      setRice((prev) => ({ ...prev, [key]: next }));
    };

  const handleResetRice = (): void => {
    setRice(DEFAULT_RICE);
  };

  const saveTone = async (): Promise<void> => {
    setToneError(null);
    setSavingTone(true);
    try {
      await api.put<ToneState>("/settings/tone", {
        style: tone.style,
        engineer_voice: tone.engineer_voice,
        exec_voice: tone.exec_voice,
      });
      setToneSavedAt(Date.now());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setToneError(err instanceof Error ? err.message : "Failed to save tone");
    } finally {
      setSavingTone(false);
    }
  };

  const saveRice = async (): Promise<void> => {
    setRiceError(null);
    setSavingRice(true);
    try {
      await api.put<RiceState>("/settings/rice", rice);
      setRiceSavedAt(Date.now());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setRiceError(err instanceof Error ? err.message : "Failed to save RICE");
    } finally {
      setSavingRice(false);
    }
  };

  return (
    <div className="max-w-4xl">
      <PageHeader
        eyebrow="Settings · Tone & RICE"
        title="Tone & RICE"
        description="Tune the voice every Lumen comm uses, and the weights that drive prioritisation. Both apply the moment they're saved."
      />

      {loadError && (
        <InlineMessage tone="danger" className="mb-6">
          {loadError}
        </InlineMessage>
      )}

      {loading ? (
        <div className="space-y-6">
          {[0, 1].map((i) => (
            <Card key={i}>
              <CardBody className="space-y-3">
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-24 w-full" />
              </CardBody>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Tone card */}
          <Card>
            <CardHeader>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md bg-tag-blue-bg text-tag-blue-text">
                  <Volume2 className="h-3.5 w-3.5" />
                </span>
                <div>
                  <h2 className="font-serif text-[17px] font-medium text-heading">
                    Tone profile
                  </h2>
                  <p className="text-[13px] text-muted">
                    Used when Lumen drafts comms, exec summaries, and engineer
                    handoffs.
                  </p>
                </div>
              </div>
            </CardHeader>
            <CardBody className="space-y-5">
              <div>
                <FieldLabel htmlFor="tone-style">Style</FieldLabel>
                <SelectInput
                  id="tone-style"
                  value={tone.style}
                  onChange={handleStyleChange}
                  className="max-w-xs"
                >
                  {STYLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </SelectInput>
                <p className="mt-1.5 text-[12px] text-muted">
                  {
                    STYLE_OPTIONS.find((o) => o.value === tone.style)
                      ?.hint
                  }
                </p>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <FieldLabel
                    htmlFor="engineer-voice"
                    hint="How Lumen addresses engineers"
                  >
                    Engineer voice
                  </FieldLabel>
                  <TextArea
                    id="engineer-voice"
                    rows={5}
                    placeholder='e.g. "Lead with the technical context. Reference exact files and APIs. Skip pleasantries."'
                    value={tone.engineer_voice}
                    onChange={handleVoiceChange("engineer_voice")}
                  />
                </div>
                <div>
                  <FieldLabel
                    htmlFor="exec-voice"
                    hint="How Lumen addresses executives"
                  >
                    Exec voice
                  </FieldLabel>
                  <TextArea
                    id="exec-voice"
                    rows={5}
                    placeholder='e.g. "Open with the business outcome. Quantify reach + revenue. One paragraph max before the ask."'
                    value={tone.exec_voice}
                    onChange={handleVoiceChange("exec_voice")}
                  />
                </div>
              </div>

              {toneError && (
                <InlineMessage tone="danger">{toneError}</InlineMessage>
              )}

              <div className="flex items-center justify-end gap-3">
                {toneSavedAt && !toneError && (
                  <span className="text-[12px] text-tag-green-text">
                    Saved · {new Date(toneSavedAt).toLocaleTimeString()}
                  </span>
                )}
                <Button
                  variant="primary"
                  onClick={saveTone}
                  isLoading={savingTone}
                  iconLeft={
                    !savingTone ? <Save className="h-3.5 w-3.5" /> : undefined
                  }
                >
                  {savingTone ? "Saving…" : "Save tone"}
                </Button>
              </div>
            </CardBody>
          </Card>

          {/* RICE card */}
          <Card>
            <CardHeader>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md bg-tag-purple-bg text-tag-purple-text">
                  <Calculator className="h-3.5 w-3.5" />
                </span>
                <div>
                  <h2 className="font-serif text-[17px] font-medium text-heading">
                    RICE weights
                  </h2>
                  <p className="text-[13px] text-muted">
                    Weights multiply each RICE factor before scoring. Defaults
                    are 1.0 — adjust to match how your team prioritises.
                  </p>
                </div>
              </div>
            </CardHeader>
            <CardBody className="space-y-6">
              <div className="space-y-5">
                {RICE_FIELDS.map((field) => (
                  <div key={field.key}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                      <div className="flex items-baseline gap-2">
                        <FieldLabel
                          htmlFor={`rice-${field.key}`}
                          className="mb-0"
                        >
                          {field.label}
                        </FieldLabel>
                        <span className="text-[11px] text-muted">
                          {field.description}
                        </span>
                      </div>
                      <span className="font-mono text-[13px] tabular-nums text-heading">
                        ×{NUMBER_FORMAT.format(rice[field.key])}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-muted">0.5</span>
                      <input
                        id={`rice-${field.key}`}
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.1}
                        value={rice[field.key]}
                        onChange={handleRiceChange(field.key)}
                        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-surface accent-primary"
                        aria-label={`${field.label} weight`}
                      />
                      <span className="text-[11px] text-muted">2.0</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Live preview */}
              <div className="rounded-lg border border-dashed border-border bg-surface px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Live preview
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      Sample feature · reach {RICE_EXAMPLE.reach}, impact{" "}
                      {RICE_EXAMPLE.impact}, confidence {RICE_EXAMPLE.confidence},
                      effort {RICE_EXAMPLE.effort}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-[22px] font-medium tabular-nums text-heading">
                      {previewScore.toFixed(2)}
                    </p>
                    <p className="font-mono text-[11px] text-muted">
                      baseline {baselineScore.toFixed(2)}
                      {delta !== 0 && (
                        <span
                          className={
                            delta > 0
                              ? "ml-2 text-tag-green-text"
                              : "ml-2 text-danger-text"
                          }
                        >
                          {delta > 0 ? "+" : ""}
                          {delta.toFixed(2)}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {riceError && (
                <InlineMessage tone="danger">{riceError}</InlineMessage>
              )}

              <div className="flex items-center justify-between gap-3">
                <Button
                  variant="ghost"
                  onClick={handleResetRice}
                  disabled={savingRice}
                >
                  Reset to defaults
                </Button>
                <div className="flex items-center gap-3">
                  {riceSavedAt && !riceError && (
                    <span className="text-[12px] text-tag-green-text">
                      Saved · {new Date(riceSavedAt).toLocaleTimeString()}
                    </span>
                  )}
                  <Button
                    variant="primary"
                    onClick={saveRice}
                    isLoading={savingRice}
                    iconLeft={
                      !savingRice ? (
                        <Save className="h-3.5 w-3.5" />
                      ) : undefined
                    }
                  >
                    {savingRice ? "Saving…" : "Save weights"}
                  </Button>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      )}
    </div>
  );
}
