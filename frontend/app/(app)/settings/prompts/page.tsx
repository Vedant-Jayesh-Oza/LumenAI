"use client";

import { clsx } from "clsx";
import { AlertTriangle, Beaker, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { PromptEditor } from "@/components/settings/PromptEditor";
import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import type { Prompt } from "@/types";

type PromptModuleId =
  | "m1_synthesis"
  | "m2_personas"
  | "m3_decision"
  | "m4_prd"
  | "m5_wireframe"
  | "m6_comms"
  | "m7_tickets";

type PromptModuleConfig = {
  id: PromptModuleId;
  label: string;
  short: string;
  description: string;
  default: string;
};

const MODULES: PromptModuleConfig[] = [
  {
    id: "m1_synthesis",
    label: "M1 · Synthesis",
    short: "Themes",
    description:
      "Clusters raw signals into themes. Used after embedding + clustering to name each cluster, summarise it, and rank severity.",
    default: `You are a senior product researcher. Given a cluster of customer signals, produce a concise theme.

Inputs:
- A list of verbatim quotes (interviews, NPS, support tickets, reviews) belonging to a single semantic cluster.
- Source metadata (severity, sentiment, source type).

Output (JSON):
{
  "name": "<3-6 word theme name in plain English>",
  "description": "<1-2 sentence summary of the user pain or behaviour>",
  "severity_score": <0-1, calibrated against the inputs>,
  "frequency": <signal count>
}

Rules:
- Use the user's voice; do not invent facts not grounded in the quotes.
- Prefer specific over generic ("Filters reset on app reopen" beats "Filtering issues").
- Severity reflects user impact, not engineering effort.`,
  },
  {
    id: "m2_personas",
    label: "M2 · Personas",
    short: "Personas",
    description:
      "Derives 2-4 lightweight personas from the synthesised themes and the original signals.",
    default: `You are a UX strategist. Distill 2-4 lightweight personas from the themes and signals.

Each persona must be grounded in observed behaviour, not demographics.

Output (JSON array):
[
  {
    "name": "<short evocative label>",
    "goals": ["<concrete outcome>", ...],
    "frustrations": ["<observed pain>", ...],
    "behaviors": ["<observed pattern>", ...]
  }
]

Rules:
- Names should describe behaviour ("The Allergen-aware planner"), not stereotypes.
- Each goal/frustration/behavior must trace back to at least one quote.
- Avoid age, income, or geography unless explicitly present in the data.`,
  },
  {
    id: "m3_decision",
    label: "M3 · Decision",
    short: "Features",
    description:
      "Turns themes + personas into ranked feature proposals with RICE scores and OKR alignment.",
    default: `You are a senior product manager. Convert the synthesised themes and personas into ranked feature proposals.

For each feature, output:
{
  "name": "<imperative phrase: 'Add X', 'Move Y'>",
  "description": "<1-2 sentence problem + solution>",
  "rice_reach": <integer estimate of users affected per period>,
  "rice_impact": <1, 2, or 3>,
  "rice_confidence": <0.0 to 1.0>,
  "rice_effort": <0.5 to 5>,
  "okr_alignment": "direct" | "indirect" | "none",
  "okr_explanation": "<1 sentence>",
  "moscow": "must" | "should" | "could" | "wont"
}

Rules:
- Ground every score in evidence; cite signals where possible.
- Prefer 5-8 features over a long list.
- A 'must' must be tied to a 'direct' OKR.`,
  },
  {
    id: "m4_prd",
    label: "M4 · PRD",
    short: "Spec",
    description:
      "Drafts a 14-section PRD for a single feature, streaming section by section. Inline citations refer to source signals.",
    default: `You are a senior product manager writing a Product Requirements Document.

Input: a single feature, its ranked themes, personas, and the supporting signals.

Output: stream the following sections, in order:
1. title
2. change_history
3. overview
4. success_metrics
5. messaging
6. timeline
7. personas
8. user_scenarios
9. user_stories
10. features_out
11. designs
12. open_issues
13. qa
14. other_considerations

Rules:
- Use markdown. H2 for each section; H3 for sub-sections.
- Inline citations to evidence: [signal:<uuid>].
- Be concrete: name the screen, the field, the metric.
- "open_issues" should list 2-4 real questions, not boilerplate.
- Match the tone profile in /settings/tone.`,
  },
  {
    id: "m5_wireframe",
    label: "M5 · Wireframe",
    short: "Design",
    description:
      "Outputs a multi-screen interactive lo-fi prototype with brand-matched theme, demo state, and PRD-impact wiring.",
    default: `You are a senior product designer creating an interactive lo-fi wireframe from a PRD. Output a JSON brief:

{
  "theme": { "primary_hex", "accent_hex", "tone", "rationale" },
  "screens": [
    {
      "id": "<snake_case>",
      "kind": "happy" | "empty" | "error" | "reassurance" | "onboarding",
      "title": "<<=6 words>",
      "goal": "<one sentence>",
      "device_hint": "mobile" | "tablet" | "desktop",
      "jsx_outline": "function ScreenName({ state, setState, navigate }) { ... }",
      "interactions": [
        {
          "selector": "<matches data-action>",
          "label": "<button label>",
          "action": { "kind": "navigate" | "patch_state" | "noop", "target_screen"?, "demo_state_patch"? },
          "prd_impact": [{ "metric_id"?, "story_id"?, "note": "<what this satisfies>" }]
        }
      ]
    }
  ],
  "initial_demo_state": { ... },
  "microcopy": { "empty_state", "error", "cta" }
}

Rules:
- 3-5 screens covering happy + empty + error at minimum (add reassurance for recoverable failures).
- Theme must be inferred from product context (domain, tagline, design_principles), not defaulted to grey.
- Every interactive element MUST have data-action="<id>" and onClick={() => window.__lumenAction("<id>")}.
- jsx_outline is self-contained: no imports, inline styles only, <= 80 lines.
- Demo data lives in initial_demo_state — never hardcode it inside JSX.
- Copy must be product-contextual; no Lorem Ipsum, no implementation details visible to the user.
- Microcopy follows the tone profile in /settings/tone.`,
  },
  {
    id: "m6_comms",
    label: "M6 · Comms",
    short: "Comms",
    description:
      "Drafts three audience-tuned communications: engineering handoff, exec one-pager, Slack draft.",
    default: `You are a comms specialist. Given a feature and its PRD, draft three documents tuned to three audiences.

Output (one tool_use per artifact):
{ "type": "handoff_doc",        "content": "<markdown, ~500 words, engineering-focused>" }
{ "type": "stakeholder_onepager","content": "<markdown, ~200 words, exec-focused>" }
{ "type": "slack_draft",        "content": "<plain text, ~100 words, Slack-friendly>" }

Rules:
- Match the tone profile in /settings/tone.
- Engineering handoff: lead with technical context, link the PRD, list open questions.
- Exec one-pager: lead with the business outcome, quantify reach + revenue, single ask.
- Slack draft: 1-2 emoji max, link to PRD, name the next checkpoint.`,
  },
  {
    id: "m7_tickets",
    label: "M7 · Tickets",
    short: "Tickets",
    description:
      "Slices a feature into sized, sprint-grouped tickets with acceptance criteria and dependency graph.",
    default: `You are a tech lead breaking a feature into engineering tickets.

Output: a stream of ticket events.
{
  "type": "ticket",
  "payload": {
    "title": "<imperative phrase>",
    "description": "<problem + acceptance + dev notes (markdown)>",
    "acceptance_criteria": ["<single testable assertion>", ...],
    "size": "XS" | "S" | "M" | "L" | "XL",
    "size_reasoning": "<1 sentence>",
    "dependencies": ["<ticket title or external system>", ...],
    "risk_flag": "<short note or null>",
    "source_quote_ids": ["<signal uuid>", ...],
    "sprint_group": "sprint_1" | "sprint_2" | "sprint_3",
    "order_index": <0-based within sprint>
  }
}

Rules:
- Aim for 8-14 tickets total across 1-3 sprints.
- A 'must' feature should have at least one XS ticket as a kickoff.
- Risk flag only for tickets that genuinely jeopardize the timeline.
- order_index is monotonically increasing per sprint.`,
  },
];

const DEFAULTS: Record<PromptModuleId, string> = MODULES.reduce(
  (acc, m) => {
    acc[m.id] = m.default;
    return acc;
  },
  {} as Record<PromptModuleId, string>
);

function isMockMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("mock") === "1";
}

export default function PromptsSettingsPage() {
  const router = useRouter();
  const [mock, setMock] = useState(false);
  const [activeModule, setActiveModule] = useState<PromptModuleId>(MODULES[0].id);
  const [prompts, setPrompts] = useState<Record<PromptModuleId, string>>({
    m1_synthesis: DEFAULTS.m1_synthesis,
    m2_personas: DEFAULTS.m2_personas,
    m3_decision: DEFAULTS.m3_decision,
    m4_prd: DEFAULTS.m4_prd,
    m5_wireframe: DEFAULTS.m5_wireframe,
    m6_comms: DEFAULTS.m6_comms,
    m7_tickets: DEFAULTS.m7_tickets,
  });
  const [updatedAt, setUpdatedAt] = useState<Record<PromptModuleId, string | null>>({
    m1_synthesis: null,
    m2_personas: null,
    m3_decision: null,
    m4_prd: null,
    m5_wireframe: null,
    m6_comms: null,
    m7_tickets: null,
  });

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setMock(isMockMode());
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (mock) {
      const t = setTimeout(() => {
        if (cancelled) return;
        setLoading(false);
      }, 150);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }

    void (async () => {
      try {
        const list = await api.get<Prompt[]>("/settings/prompts");
        if (cancelled) return;
        const arr = Array.isArray(list) ? list : [];
        setPrompts((prev) => {
          const next = { ...prev };
          for (const p of arr) {
            const id = p.module as PromptModuleId;
            if (id in next) {
              next[id] = p.system_prompt ?? next[id];
            }
          }
          return next;
        });
        setUpdatedAt((prev) => {
          const next = { ...prev };
          for (const p of arr) {
            const id = p.module as PromptModuleId;
            if (id in next) {
              next[id] = p.updated_at ?? null;
            }
          }
          return next;
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setLoadError(
          err instanceof Error ? err.message : "Failed to load prompts"
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router, mock]);

  const activeConfig = useMemo(
    () => MODULES.find((m) => m.id === activeModule) ?? MODULES[0],
    [activeModule]
  );

  async function handleSave(next: string): Promise<void> {
    setSaving(true);
    setSaveError(null);
    try {
      if (mock) {
        await new Promise((r) => setTimeout(r, 350));
        const stamp = new Date().toISOString();
        setPrompts((prev) => ({ ...prev, [activeModule]: next }));
        setUpdatedAt((prev) => ({ ...prev, [activeModule]: stamp }));
        setSavedAt(Date.now());
        return;
      }
      const res = await api.put<Prompt>(`/settings/prompts/${activeModule}`, {
        system_prompt: next,
      });
      setPrompts((prev) => ({ ...prev, [activeModule]: res.system_prompt ?? next }));
      setUpdatedAt((prev) => ({ ...prev, [activeModule]: res.updated_at ?? new Date().toISOString() }));
      setSavedAt(Date.now());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setSaveError(err instanceof Error ? err.message : "Failed to save prompt");
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function handleReset(defaultValue: string): Promise<void> {
    await handleSave(defaultValue);
  }

  function isCustomized(id: PromptModuleId): boolean {
    return prompts[id] !== DEFAULTS[id];
  }

  return (
    <div>
      <PageHeader
        eyebrow="Settings · Prompts"
        title="Prompts"
        description="Tune how Lumen reasons. Each of the seven AI modules has a system prompt — saved changes apply on the next generation."
      />

      <div className="mb-5 flex flex-wrap items-start gap-3 rounded-xl border border-warning-text/30 bg-warning-bg/70 p-3 text-warning-text">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <div className="flex-1 text-[12.5px] leading-relaxed">
          <p className="font-semibold">Editing prompts changes how Lumen reasons.</p>
          <p className="mt-0.5 opacity-90">
            Test in a throwaway sprint first. A bad prompt can cascade into
            misaligned themes, features, and tickets across an entire flow.
            Click <span className="font-medium">Reset to default</span> at any
            time to restore the shipped version.
          </p>
        </div>
        <Badge tone="warn" mono>
          experimental
        </Badge>
      </div>

      {loadError && (
        <InlineMessage tone="danger" className="mb-5">
          {loadError}
        </InlineMessage>
      )}

      {loading ? (
        <div className="grid gap-5 lg:grid-cols-[200px_1fr]">
          <div className="space-y-2">
            {Array.from({ length: 7 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
          <div className="space-y-3">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-[420px] w-full" />
          </div>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
          <nav
            aria-label="Prompt modules"
            className="flex flex-col gap-1 rounded-xl border border-border bg-bg p-1.5"
          >
            {MODULES.map((m) => {
              const active = m.id === activeModule;
              const customized = isCustomized(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setActiveModule(m.id);
                    setSavedAt(null);
                    setSaveError(null);
                  }}
                  className={clsx(
                    "group flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-body hover:bg-surface"
                  )}
                  aria-current={active ? "page" : undefined}
                >
                  <span className="flex flex-col items-start gap-0.5 min-w-0 flex-1">
                    <span className="font-mono text-[10px] uppercase tracking-widest text-muted">
                      {m.id.split("_")[0]}
                    </span>
                    <span className="truncate text-[13px]">
                      {m.short}
                    </span>
                  </span>
                  {customized ? (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning-text"
                      title="Customized"
                      aria-hidden
                    />
                  ) : (
                    <Sparkles
                      className="h-3 w-3 shrink-0 text-muted/60"
                      aria-hidden
                    />
                  )}
                </button>
              );
            })}
            <p className="mt-2 inline-flex items-center gap-1.5 px-2 text-[10.5px] text-muted">
              <Beaker className="h-3 w-3" />
              Dot = customized prompt
            </p>
          </nav>

          <section className="rounded-xl border border-border bg-bg p-5 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
            <PromptEditor
              key={activeConfig.id}
              module={activeConfig.id}
              moduleLabel={activeConfig.label}
              moduleDescription={activeConfig.description}
              defaultValue={DEFAULTS[activeConfig.id]}
              initialValue={prompts[activeConfig.id]}
              saving={saving}
              error={saveError}
              savedAt={savedAt}
              onSave={handleSave}
              onReset={handleReset}
            />
            {updatedAt[activeConfig.id] && (
              <p className="mt-3 inline-flex items-center gap-1.5 font-mono text-[10.5px] text-muted">
                Last updated{" "}
                {new Date(updatedAt[activeConfig.id] as string).toLocaleString()}
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
