"use client";

import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ProductWizard } from "@/components/onboarding/ProductWizard";
import {
  ProductContextEditor,
  createEmptyProductContextForm,
  productContextPatchForSection,
  sectionCompletionCount,
  type ProductContextFormData,
} from "@/components/settings/ProductContextEditor";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { InlineMessage } from "@/components/ui/Toast";
import { getToken } from "@/lib/auth";
import type { ExistingFeatureStatus, Product } from "@/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

function apiFeatureStatusToForm(status: string): ExistingFeatureStatus {
  switch (status.toLowerCase()) {
    case "live":
      return "Live";
    case "planned":
      return "Planned";
    case "deprecated":
      return "Deprecated";
    default:
      return "Planned";
  }
}

function productContextToForm(
  p: Product | null
): ProductContextFormData {
  if (!p) return createEmptyProductContextForm();
  return {
    product_name: p.product_name ?? "",
    tagline: p.tagline ?? "",
    domain: p.domain ?? "",
    business_model: p.business_model ?? "",
    business_model_other: "",
    target_audience: p.target_audience ?? "",
    audience_size: p.audience_size ?? "",
    key_user_problems:
      p.key_user_problems && p.key_user_problems.length > 0
        ? p.key_user_problems
        : [""],
    platforms: p.platforms ? [...p.platforms] : [],
    tech_stack: p.tech_stack ?? "",
    integrations:
      p.integrations && p.integrations.length > 0 ? p.integrations : [""],
    design_principles:
      p.design_principles && p.design_principles.length > 0
        ? p.design_principles
        : [""],
    guardrails:
      p.guardrails && p.guardrails.length > 0 ? p.guardrails : [""],
    existing_features: p.existing_features
      ? p.existing_features.map((f) => ({
          ...f,
          status: apiFeatureStatusToForm(f.status),
        }))
      : [],
    auto_append_features: p.auto_append_features,
    competitors:
      p.competitors && p.competitors.length > 0
        ? p.competitors.map((c) => ({
            name: c.name,
            positioning: c.positioning,
            key_features:
              c.key_features.length > 0 ? c.key_features : [""],
            differentiators:
              c.differentiators.length > 0 ? c.differentiators : [""],
          }))
        : [],
  };
}

export default function ProductSettingsPage() {
  const [form, setForm] = useState<ProductContextFormData>(
    createEmptyProductContextForm
  );
  const [sectionSkipped, setSectionSkipped] = useState<
    Partial<Record<3 | 4 | 5 | 6, boolean>>
  >({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadBusy, setLoadBusy] = useState(true);
  const [saveBusy, setSaveBusy] = useState<1 | 2 | 3 | 4 | 5 | 6 | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const load = useCallback(async () => {
    setLoadBusy(true);
    setLoadError(null);
    const token = getToken();
    try {
      const response = await fetch(`${API_BASE}/api/v1/product`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (response.status === 404) {
        setForm(createEmptyProductContextForm());
        return;
      }
      if (!response.ok) throw new Error(`Load failed (${response.status})`);
      const data = (await response.json()) as Product;
      setForm(productContextToForm(data));
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : "Failed to load product"
      );
    } finally {
      setLoadBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const completed = sectionCompletionCount(form, sectionSkipped);
  const completePct = Math.round((completed / 6) * 100);

  const onSaveSection = async (
    step: 1 | 2 | 3 | 4 | 5 | 6
  ): Promise<void> => {
    setSaveMsg(null);
    const token = getToken();
    setSaveBusy(step);
    try {
      const patch = productContextPatchForSection(step, form);
      const response = await fetch(`${API_BASE}/api/v1/product`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error(`Save failed (${response.status})`);
      setSaveMsg("Section saved.");
      void load();
    } catch (e) {
      setLoadError(
        e instanceof Error ? e.message : "Could not save this section"
      );
    } finally {
      setSaveBusy(null);
    }
  };

  if (loadBusy) {
    return (
      <div>
        <PageHeader
          eyebrow="Settings · Product"
          title="Product context"
          description="The single source of truth that grounds every Lumen prompt and artifact."
        />
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="Settings · Product"
        title="Product context"
        description="Identity, audience, principles, and guardrails. Lumen reads this for every M0–M7 prompt."
        actions={
          <Button
            variant="secondary"
            iconLeft={<Sparkles className="h-3.5 w-3.5" />}
            onClick={() => setWizardOpen(true)}
          >
            Open setup wizard
          </Button>
        }
      />

      <div className="mb-6 flex flex-col gap-2 rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-medium text-heading">
            Setup progress
          </p>
          <p className="font-mono text-[12px] text-body">
            {completed}<span className="text-muted"> / 6</span>
          </p>
        </div>
        <div className="bar-track">
          <div
            className="bar-fill transition-[width] duration-300"
            style={{ width: `${completePct}%` }}
          />
        </div>
        <p className="text-[11.5px] text-muted">
          Sections marked complete or skipped count toward setup.
        </p>
      </div>

      {loadError && (
        <InlineMessage tone="danger" className="mb-4">
          {loadError}
        </InlineMessage>
      )}
      {saveMsg && (
        <InlineMessage tone="success" className="mb-4">
          {saveMsg}
        </InlineMessage>
      )}

      <ProductContextEditor
        mode="settings"
        value={form}
        onChange={setForm}
        sectionSkipped={sectionSkipped}
        onMarkSkipped={(st, sk) => {
          setSectionSkipped((prev) => ({ ...prev, [st]: sk }));
        }}
        onSaveSection={onSaveSection}
        saveBusyStep={saveBusy}
      />

      <ProductWizard open={wizardOpen} onOpenChange={setWizardOpen} />
    </div>
  );
}
