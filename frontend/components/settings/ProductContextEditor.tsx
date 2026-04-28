"use client";

import { clsx } from "clsx";
import { ChevronDown, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  FieldLabel,
  SelectInput,
  TextArea,
  TextInput,
} from "@/components/ui/Field";
import type {
  AudienceSize,
  BusinessModel,
  ExistingFeatureStatus,
  Platform,
} from "@/types";

export type ProductContextFormData = {
  product_name: string;
  tagline: string;
  domain: string;
  business_model: BusinessModel | "";
  business_model_other: string;
  target_audience: string;
  audience_size: AudienceSize | "";
  key_user_problems: string[];
  platforms: Platform[];
  tech_stack: string;
  integrations: string[];
  design_principles: string[];
  guardrails: string[];
  existing_features: {
    name: string;
    description: string;
    status: ExistingFeatureStatus;
  }[];
  auto_append_features: boolean;
  competitors: {
    name: string;
    positioning: string;
    key_features: string[];
    differentiators: string[];
  }[];
};

const BUSINESS_MODELS: BusinessModel[] = [
  "B2C Freemium",
  "B2C Paid",
  "B2B SaaS",
  "B2B Enterprise",
  "Marketplace",
  "Other",
];

const AUDIENCE_SIZES: AudienceSize[] = [
  "Hundreds",
  "Thousands",
  "Tens of thousands",
  "Hundreds of thousands",
  "Millions",
];

const PLATFORMS: Platform[] = ["Web", "iOS", "Android", "Desktop", "API"];

/** Backend `ExistingFeature.status` uses lowercase literals. */
const FEATURE_STATUS_TO_API: Record<
  ExistingFeatureStatus,
  "live" | "planned" | "deprecated"
> = {
  Live: "live",
  Planned: "planned",
  Deprecated: "deprecated",
};

const FEATURE_STATUS: ExistingFeatureStatus[] = [
  "Live",
  "Planned",
  "Deprecated",
];

export function createEmptyProductContextForm(): ProductContextFormData {
  return {
    product_name: "",
    tagline: "",
    domain: "",
    business_model: "",
    business_model_other: "",
    target_audience: "",
    audience_size: "",
    key_user_problems: ["", "", ""],
    platforms: [],
    tech_stack: "",
    integrations: [""],
    design_principles: [""],
    guardrails: [""],
    existing_features: [],
    auto_append_features: true,
    competitors: [],
  };
}

type ProductContextEditorProps =
  | {
      mode: "wizard";
      activeStep: 1 | 2 | 3 | 4 | 5 | 6;
      value: ProductContextFormData;
      onChange: (next: ProductContextFormData) => void;
      idPrefix?: string;
    }
  | {
      mode: "settings";
      value: ProductContextFormData;
      onChange: (next: ProductContextFormData) => void;
      sectionSkipped: Partial<Record<3 | 4 | 5 | 6, boolean>>;
      onMarkSkipped: (step: 3 | 4 | 5 | 6, skipped: boolean) => void;
      onSaveSection: (step: 1 | 2 | 3 | 4 | 5 | 6) => void | Promise<void>;
      saveBusyStep?: 1 | 2 | 3 | 4 | 5 | 6 | null;
      idPrefix?: string;
    };

function useFieldId(idPrefix: string) {
  const base = useId();
  return (name: string) => `${idPrefix}-${base}-${name}`;
}

type SectionCommon = {
  value: ProductContextFormData;
  onChange: (next: ProductContextFormData) => void;
  makeId: (name: string) => string;
};

function SectionTitle({
  step,
  label,
  optional,
}: {
  step: number;
  label: string;
  optional?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="font-mono text-[12px] text-muted">0{step}</span>
      <h2 className="font-serif text-[18px] font-medium text-heading">
        {label}
      </h2>
      {optional && (
        <Badge tone="muted" className="ml-1">
          optional
        </Badge>
      )}
    </div>
  );
}

function RemoveBtn({
  onClick,
  label,
}: {
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-danger-bg hover:text-danger-text"
      aria-label={label}
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  );
}

function AddBtn({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:text-primary-h"
    >
      <Plus className="h-3 w-3" />
      {children}
    </button>
  );
}

function SectionIdentity({ value, onChange, makeId }: SectionCommon) {
  return (
    <div className="space-y-4">
      <SectionTitle step={1} label="Identity" />
      <div>
        <FieldLabel htmlFor={makeId("name")} required>
          Product name
        </FieldLabel>
        <TextInput
          id={makeId("name")}
          placeholder="e.g. Lumen"
          value={value.product_name}
          onChange={(e) => onChange({ ...value, product_name: e.target.value })}
        />
      </div>
      <div>
        <FieldLabel htmlFor={makeId("tagline")}>Tagline</FieldLabel>
        <TextInput
          id={makeId("tagline")}
          placeholder="A one-line pitch"
          value={value.tagline}
          onChange={(e) => onChange({ ...value, tagline: e.target.value })}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <FieldLabel htmlFor={makeId("domain")}>Domain</FieldLabel>
          <TextInput
            id={makeId("domain")}
            placeholder="dev tooling, healthtech, …"
            value={value.domain}
            onChange={(e) => onChange({ ...value, domain: e.target.value })}
          />
        </div>
        <div>
          <FieldLabel htmlFor={makeId("bm")}>Business model</FieldLabel>
          <SelectInput
            id={makeId("bm")}
            value={value.business_model}
            onChange={(e) =>
              onChange({
                ...value,
                business_model: e.target.value as BusinessModel | "",
              })
            }
          >
            <option value="">Select…</option>
            {BUSINESS_MODELS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </SelectInput>
        </div>
      </div>
      {value.business_model === "Other" && (
        <div>
          <FieldLabel
            htmlFor={makeId("bmo")}
            hint="Stored alongside business_model"
          >
            Describe (Other)
          </FieldLabel>
          <TextInput
            id={makeId("bmo")}
            value={value.business_model_other}
            onChange={(e) =>
              onChange({ ...value, business_model_other: e.target.value })
            }
          />
        </div>
      )}
    </div>
  );
}

function SectionAudience({ value, onChange, makeId }: SectionCommon) {
  return (
    <div className="space-y-4">
      <SectionTitle step={2} label="Audience" />
      <div>
        <FieldLabel htmlFor={makeId("ta")} required>
          Target audience
        </FieldLabel>
        <TextArea
          id={makeId("ta")}
          rows={3}
          placeholder="Who, what they do, when they reach for this product"
          value={value.target_audience}
          onChange={(e) =>
            onChange({ ...value, target_audience: e.target.value })
          }
        />
      </div>
      <div>
        <FieldLabel htmlFor={makeId("as")}>Audience size</FieldLabel>
        <SelectInput
          id={makeId("as")}
          value={value.audience_size}
          onChange={(e) =>
            onChange({
              ...value,
              audience_size: e.target.value as AudienceSize | "",
            })
          }
        >
          <option value="">Select…</option>
          {AUDIENCE_SIZES.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </SelectInput>
      </div>
      <div>
        <FieldLabel hint="3–5 rows" required>
          Key user problems
        </FieldLabel>
        <ul className="space-y-2">
          {value.key_user_problems.map((row, i) => (
            <li key={i} className="flex gap-2">
              <TextInput
                placeholder={`Problem ${i + 1}`}
                value={row}
                onChange={(e) => {
                  const key_user_problems = [...value.key_user_problems];
                  key_user_problems[i] = e.target.value;
                  onChange({ ...value, key_user_problems });
                }}
              />
              {value.key_user_problems.length > 1 && (
                <RemoveBtn
                  label="Remove problem"
                  onClick={() => {
                    const key_user_problems =
                      value.key_user_problems.filter((_, j) => j !== i);
                    onChange({ ...value, key_user_problems });
                  }}
                />
              )}
            </li>
          ))}
        </ul>
        {value.key_user_problems.length < 5 && (
          <AddBtn
            onClick={() =>
              onChange({
                ...value,
                key_user_problems: [...value.key_user_problems, ""],
              })
            }
          >
            Add problem
          </AddBtn>
        )}
      </div>
    </div>
  );
}

function togglePlatform(
  value: ProductContextFormData,
  p: Platform,
  onChange: (n: ProductContextFormData) => void
) {
  const has = value.platforms.includes(p);
  const platforms = has
    ? value.platforms.filter((x) => x !== p)
    : [...value.platforms, p];
  onChange({ ...value, platforms });
}

function SectionTechnical({ value, onChange, makeId }: SectionCommon) {
  return (
    <div className="space-y-4">
      <SectionTitle step={3} label="Technical" />
      <fieldset>
        <legend className="mb-1.5 text-xs font-medium text-body">
          Platforms
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {PLATFORMS.map((plat) => {
            const active = value.platforms.includes(plat);
            return (
              <button
                type="button"
                key={plat}
                onClick={() => togglePlatform(value, plat, onChange)}
                className={clsx(
                  "rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-bg text-muted hover:border-border-2 hover:text-body"
                )}
                aria-pressed={active}
              >
                {plat}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div>
        <FieldLabel htmlFor={makeId("ts")}>Tech stack</FieldLabel>
        <TextArea
          id={makeId("ts")}
          rows={2}
          placeholder="Languages, frameworks, infrastructure"
          value={value.tech_stack}
          onChange={(e) => onChange({ ...value, tech_stack: e.target.value })}
        />
      </div>
      <div>
        <FieldLabel>Integrations</FieldLabel>
        <ul className="space-y-2">
          {value.integrations.map((row, i) => (
            <li key={i} className="flex gap-2">
              <TextInput
                placeholder={`Integration ${i + 1}`}
                value={row}
                onChange={(e) => {
                  const integrations = [...value.integrations];
                  integrations[i] = e.target.value;
                  onChange({ ...value, integrations });
                }}
              />
              <RemoveBtn
                label="Remove integration"
                onClick={() => {
                  const integrations = value.integrations.filter(
                    (_, j) => j !== i
                  );
                  onChange({ ...value, integrations });
                }}
              />
            </li>
          ))}
        </ul>
        <AddBtn
          onClick={() =>
            onChange({
              ...value,
              integrations: [...value.integrations, ""],
            })
          }
        >
          Add integration
        </AddBtn>
      </div>
    </div>
  );
}

function SectionPrinciples({ value, onChange }: SectionCommon) {
  return (
    <div className="space-y-5">
      <SectionTitle step={4} label="Principles" />
      <div>
        <FieldLabel>Design principles</FieldLabel>
        <ul className="space-y-2">
          {value.design_principles.map((row, i) => (
            <li key={i} className="flex gap-2">
              <TextInput
                placeholder="e.g. Always show why a recommendation was made"
                value={row}
                onChange={(e) => {
                  const design_principles = [...value.design_principles];
                  design_principles[i] = e.target.value;
                  onChange({ ...value, design_principles });
                }}
              />
              <RemoveBtn
                label="Remove principle"
                onClick={() => {
                  const design_principles = value.design_principles.filter(
                    (_, j) => j !== i
                  );
                  onChange({ ...value, design_principles });
                }}
              />
            </li>
          ))}
        </ul>
        <AddBtn
          onClick={() =>
            onChange({
              ...value,
              design_principles: [...value.design_principles, ""],
            })
          }
        >
          Add principle
        </AddBtn>
      </div>
      <div className="rounded-xl border border-danger-text/15 bg-danger-bg/40 p-3.5">
        <div className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium text-danger-text">
          <ShieldAlert className="h-3.5 w-3.5" />
          Guardrails
        </div>
        <ul className="space-y-2">
          {value.guardrails.map((row, i) => (
            <li key={i} className="flex gap-2">
              <TextInput
                placeholder="A rule the model must respect"
                value={row}
                onChange={(e) => {
                  const guardrails = [...value.guardrails];
                  guardrails[i] = e.target.value;
                  onChange({ ...value, guardrails });
                }}
              />
              <RemoveBtn
                label="Remove guardrail"
                onClick={() => {
                  const guardrails = value.guardrails.filter(
                    (_, j) => j !== i
                  );
                  onChange({ ...value, guardrails });
                }}
              />
            </li>
          ))}
        </ul>
        <AddBtn
          onClick={() =>
            onChange({ ...value, guardrails: [...value.guardrails, ""] })
          }
        >
          Add guardrail
        </AddBtn>
      </div>
    </div>
  );
}

function SectionFeatures({ value, onChange, makeId }: SectionCommon) {
  return (
    <div className="space-y-4">
      <SectionTitle step={5} label="Existing features" />
      <ul className="space-y-2">
        {value.existing_features.map((feat, i) => (
          <li
            key={i}
            className="space-y-2 rounded-xl border border-border bg-surface/40 p-3"
          >
            <div className="flex items-start gap-2">
              <TextInput
                placeholder="Feature name"
                value={feat.name}
                onChange={(e) => {
                  const existing_features = [...value.existing_features];
                  existing_features[i] = {
                    ...existing_features[i],
                    name: e.target.value,
                  } as (typeof existing_features)[number];
                  onChange({ ...value, existing_features });
                }}
              />
              <SelectInput
                aria-label="Feature status"
                className="w-32 shrink-0"
                value={feat.status}
                onChange={(e) => {
                  const existing_features = [...value.existing_features];
                  existing_features[i] = {
                    ...existing_features[i],
                    status: e.target.value as ExistingFeatureStatus,
                  } as (typeof existing_features)[number];
                  onChange({ ...value, existing_features });
                }}
              >
                {FEATURE_STATUS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </SelectInput>
              <RemoveBtn
                label="Remove feature"
                onClick={() => {
                  const existing_features = value.existing_features.filter(
                    (_, j) => j !== i
                  );
                  onChange({ ...value, existing_features });
                }}
              />
            </div>
            <TextInput
              placeholder="Short description"
              value={feat.description}
              onChange={(e) => {
                const existing_features = [...value.existing_features];
                existing_features[i] = {
                  ...existing_features[i],
                  description: e.target.value,
                } as (typeof existing_features)[number];
                onChange({ ...value, existing_features });
              }}
            />
          </li>
        ))}
      </ul>
      <AddBtn
        onClick={() =>
          onChange({
            ...value,
            existing_features: [
              ...value.existing_features,
              { name: "", description: "", status: "Planned" },
            ],
          })
        }
      >
        Add feature
      </AddBtn>
      <label
        className="flex items-center gap-2 text-[13px] text-body"
        htmlFor={makeId("auto-append")}
      >
        <input
          id={makeId("auto-append")}
          type="checkbox"
          className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/30"
          checked={value.auto_append_features}
          onChange={(e) =>
            onChange({ ...value, auto_append_features: e.target.checked })
          }
        />
        Automatically add completed Lumen features to this list
      </label>
    </div>
  );
}

function SectionCompetitors({ value, onChange }: SectionCommon) {
  return (
    <div className="space-y-4">
      <SectionTitle step={6} label="Competitors" optional />
      <ul className="space-y-3">
        {value.competitors.map((c, i) => (
          <li
            key={i}
            className="space-y-3 rounded-xl border border-border bg-surface/40 p-3.5"
          >
            <div className="flex items-start gap-2">
              <TextInput
                placeholder="Competitor name"
                value={c.name}
                onChange={(e) => {
                  const competitors = [...value.competitors];
                  competitors[i] = {
                    ...competitors[i],
                    name: e.target.value,
                  } as (typeof competitors)[number];
                  onChange({ ...value, competitors });
                }}
              />
              <RemoveBtn
                label="Remove competitor"
                onClick={() => {
                  const competitors = value.competitors.filter(
                    (_, j) => j !== i
                  );
                  onChange({ ...value, competitors });
                }}
              />
            </div>
            <TextInput
              placeholder="Positioning (one line)"
              value={c.positioning}
              onChange={(e) => {
                const competitors = [...value.competitors];
                competitors[i] = {
                  ...competitors[i],
                  positioning: e.target.value,
                } as (typeof competitors)[number];
                onChange({ ...value, competitors });
              }}
            />
            <div>
              <p className="mb-1.5 text-[11.5px] font-medium uppercase tracking-wide text-muted">
                Key features
              </p>
              <ul className="space-y-1.5">
                {c.key_features.map((kf, j) => (
                  <li key={j} className="flex gap-2">
                    <TextInput
                      value={kf}
                      onChange={(e) => {
                        const competitors = [...value.competitors];
                        const kfs = [...competitors[i].key_features];
                        kfs[j] = e.target.value;
                        competitors[i] = {
                          ...competitors[i],
                          key_features: kfs,
                        } as (typeof competitors)[number];
                        onChange({ ...value, competitors });
                      }}
                    />
                    <RemoveBtn
                      label="Remove key feature"
                      onClick={() => {
                        const competitors = [...value.competitors];
                        competitors[i] = {
                          ...competitors[i],
                          key_features: competitors[i].key_features.filter(
                            (_, k) => k !== j
                          ),
                        } as (typeof competitors)[number];
                        onChange({ ...value, competitors });
                      }}
                    />
                  </li>
                ))}
              </ul>
              <AddBtn
                onClick={() => {
                  const competitors = [...value.competitors];
                  competitors[i] = {
                    ...competitors[i],
                    key_features: [...competitors[i].key_features, ""],
                  } as (typeof competitors)[number];
                  onChange({ ...value, competitors });
                }}
              >
                Add key feature
              </AddBtn>
            </div>
            <div>
              <p className="mb-1.5 text-[11.5px] font-medium uppercase tracking-wide text-muted">
                Differentiators
              </p>
              <ul className="space-y-1.5">
                {c.differentiators.map((df, j) => (
                  <li key={j} className="flex gap-2">
                    <TextInput
                      value={df}
                      onChange={(e) => {
                        const competitors = [...value.competitors];
                        const dfs = [...competitors[i].differentiators];
                        dfs[j] = e.target.value;
                        competitors[i] = {
                          ...competitors[i],
                          differentiators: dfs,
                        } as (typeof competitors)[number];
                        onChange({ ...value, competitors });
                      }}
                    />
                    <RemoveBtn
                      label="Remove differentiator"
                      onClick={() => {
                        const competitors = [...value.competitors];
                        competitors[i] = {
                          ...competitors[i],
                          differentiators: competitors[
                            i
                          ].differentiators.filter((_, k) => k !== j),
                        } as (typeof competitors)[number];
                        onChange({ ...value, competitors });
                      }}
                    />
                  </li>
                ))}
              </ul>
              <AddBtn
                onClick={() => {
                  const competitors = [...value.competitors];
                  competitors[i] = {
                    ...competitors[i],
                    differentiators: [...competitors[i].differentiators, ""],
                  } as (typeof competitors)[number];
                  onChange({ ...value, competitors });
                }}
              >
                Add differentiator
              </AddBtn>
            </div>
          </li>
        ))}
      </ul>
      <AddBtn
        onClick={() =>
          onChange({
            ...value,
            competitors: [
              ...value.competitors,
              {
                name: "",
                positioning: "",
                key_features: [""],
                differentiators: [""],
              },
            ],
          })
        }
      >
        Add competitor
      </AddBtn>
    </div>
  );
}

const SECTIONS: {
  step: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  children: (p: SectionCommon) => ReactNode;
}[] = [
  { step: 1, label: "Identity", children: (p) => <SectionIdentity {...p} /> },
  { step: 2, label: "Audience", children: (p) => <SectionAudience {...p} /> },
  { step: 3, label: "Technical", children: (p) => <SectionTechnical {...p} /> },
  {
    step: 4,
    label: "Principles",
    children: (p) => <SectionPrinciples {...p} />,
  },
  {
    step: 5,
    label: "Existing features",
    children: (p) => <SectionFeatures {...p} />,
  },
  {
    step: 6,
    label: "Competitors (optional)",
    children: (p) => <SectionCompetitors {...p} />,
  },
];

function renderWizardStep(
  step: 1 | 2 | 3 | 4 | 5 | 6,
  common: SectionCommon
) {
  const entry = SECTIONS.find((s) => s.step === step);
  if (!entry) return null;
  return <div className="space-y-1">{entry.children(common)}</div>;
}

export function formDataToContextBody(
  v: ProductContextFormData
): Record<string, unknown> {
  return {
    product_name: v.product_name,
    tagline: v.tagline === "" ? null : v.tagline,
    domain: v.domain === "" ? null : v.domain,
    business_model: v.business_model === "" ? null : v.business_model,
    target_audience: v.target_audience === "" ? null : v.target_audience,
    audience_size: v.audience_size === "" ? null : v.audience_size,
    key_user_problems: v.key_user_problems
      .map((s) => s.trim())
      .filter(Boolean),
    platforms: v.platforms,
    tech_stack: v.tech_stack === "" ? null : v.tech_stack,
    integrations: v.integrations.map((s) => s.trim()).filter(Boolean),
    design_principles: v.design_principles
      .map((s) => s.trim())
      .filter(Boolean),
    guardrails: v.guardrails.map((s) => s.trim()).filter(Boolean),
    existing_features: v.existing_features
      .filter((f) => f.name.trim() || f.description.trim())
      .map((f) => ({
        name: f.name,
        description: f.description,
        status: FEATURE_STATUS_TO_API[f.status],
      })),
    auto_append_features: v.auto_append_features,
    competitors: v.competitors
      .filter(
        (c) =>
          c.name.trim() ||
          c.positioning.trim() ||
          c.key_features.some((x) => x.trim()) ||
          c.differentiators.some((x) => x.trim())
      )
      .map((c) => ({
        name: c.name,
        positioning: c.positioning,
        key_features: c.key_features.map((s) => s.trim()).filter(Boolean),
        differentiators: c.differentiators
          .map((s) => s.trim())
          .filter(Boolean),
      })),
  };
}

export function productContextPatchForSection(
  step: 1 | 2 | 3 | 4 | 5 | 6,
  v: ProductContextFormData
): Record<string, unknown> {
  const full = formDataToContextBody(v);
  switch (step) {
    case 1:
      return {
        product_name: full.product_name,
        tagline: full.tagline,
        domain: full.domain,
        business_model: full.business_model,
      };
    case 2:
      return {
        target_audience: full.target_audience,
        audience_size: full.audience_size,
        key_user_problems: full.key_user_problems,
      };
    case 3:
      return {
        platforms: full.platforms,
        tech_stack: full.tech_stack,
        integrations: full.integrations,
      };
    case 4:
      return {
        design_principles: full.design_principles,
        guardrails: full.guardrails,
      };
    case 5:
      return {
        existing_features: full.existing_features,
        auto_append_features: full.auto_append_features,
      };
    case 6:
      return { competitors: full.competitors };
    default:
      return full;
  }
}

export function sectionCompletionCount(
  v: ProductContextFormData,
  sectionSkipped: Partial<Record<3 | 4 | 5 | 6, boolean>>
): number {
  let n = 0;
  if (v.product_name.trim()) n++;
  if (v.target_audience.trim()) n++;
  if (
    sectionSkipped[3] ||
    v.platforms.length > 0 ||
    v.tech_stack.trim() !== "" ||
    v.integrations.some((s) => s.trim() !== "")
  ) {
    n++;
  }
  if (
    sectionSkipped[4] ||
    v.design_principles.some((s) => s.trim() !== "") ||
    v.guardrails.some((s) => s.trim() !== "")
  ) {
    n++;
  }
  if (
    sectionSkipped[5] ||
    v.existing_features.some((f) => f.name.trim() || f.description.trim())
  ) {
    n++;
  }
  if (sectionSkipped[6] || v.competitors.length > 0) n++;
  return n;
}

type AccordionProps = SectionCommon & {
  sectionSkipped: Partial<Record<3 | 4 | 5 | 6, boolean>>;
  onMarkSkipped: (step: 3 | 4 | 5 | 6, skipped: boolean) => void;
  onSaveSection: (step: 1 | 2 | 3 | 4 | 5 | 6) => void | Promise<void>;
  saveBusyStep?: 1 | 2 | 3 | 4 | 5 | 6 | null;
};

function SettingsSectionsAccordion(p: AccordionProps) {
  const [open, setOpen] = useState<Record<number, boolean>>({
    0: true,
    1: false,
    2: false,
    3: false,
    4: false,
    5: false,
  });
  return (
    <div className="space-y-2.5">
      {SECTIONS.map((s, i) => {
        const isOpen = open[i];
        const skippable = s.step >= 3 && s.step <= 6;
        const isSkipped =
          skippable && p.sectionSkipped[s.step as 3 | 4 | 5 | 6] === true;
        return (
          <div
            key={s.step}
            className="overflow-hidden rounded-xl border border-border bg-bg shadow-[0_1px_2px_rgba(27,45,80,0.04)]"
          >
            <button
              type="button"
              onClick={() => setOpen((o) => ({ ...o, [i]: !o[i] }))}
              className={clsx(
                "flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors",
                isOpen ? "bg-surface/60" : "hover:bg-surface/40"
              )}
              aria-expanded={isOpen}
            >
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11.5px] text-muted">
                  0{s.step}
                </span>
                <span className="text-[14px] font-medium text-heading">
                  {s.label}
                </span>
                {isSkipped && (
                  <Badge tone="muted" className="ml-1">
                    skipped
                  </Badge>
                )}
              </div>
              <ChevronDown
                className={clsx(
                  "h-4 w-4 text-muted transition-transform duration-150",
                  isOpen && "rotate-180"
                )}
              />
            </button>
            {isOpen && (
              <div className="border-t border-border px-4 py-4">
                {skippable && (
                  <label className="mb-4 flex items-center gap-2 text-[12.5px] text-body">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/30"
                      checked={
                        p.sectionSkipped[s.step as 3 | 4 | 5 | 6] === true
                      }
                      onChange={(e) =>
                        p.onMarkSkipped(
                          s.step as 3 | 4 | 5 | 6,
                          e.target.checked
                        )
                      }
                    />
                    Skip this section (counts toward completion)
                  </label>
                )}
                {s.children(p)}
                <div className="mt-5 flex justify-end border-t border-border pt-4">
                  <Button
                    variant="primary"
                    onClick={() => void p.onSaveSection(s.step)}
                    isLoading={p.saveBusyStep === s.step}
                    disabled={p.saveBusyStep === s.step}
                  >
                    {p.saveBusyStep === s.step ? "Saving…" : "Save section"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ProductContextEditor(props: ProductContextEditorProps) {
  const idPrefix =
    props.idPrefix ?? (props.mode === "wizard" ? "pc" : "pc-settings");
  const makeId = useFieldId(idPrefix);
  const { value, onChange } = props;
  const common: SectionCommon = { value, onChange, makeId };

  if (props.mode === "wizard") {
    return <div>{renderWizardStep(props.activeStep, common)}</div>;
  }

  return (
    <SettingsSectionsAccordion
      {...common}
      sectionSkipped={props.sectionSkipped}
      onMarkSkipped={props.onMarkSkipped}
      onSaveSection={props.onSaveSection}
      saveBusyStep={props.saveBusyStep}
    />
  );
}
