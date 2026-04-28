"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { clsx } from "clsx";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { InlineMessage } from "@/components/ui/Toast";
import {
  ProductContextEditor,
  createEmptyProductContextForm,
  formDataToContextBody,
  type ProductContextFormData,
} from "@/components/settings/ProductContextEditor";
import { getToken, getUser, setUser } from "@/lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

const STEP_LABELS: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: "Identity",
  2: "Audience",
  3: "Technical",
  4: "Principles",
  5: "Existing features",
  6: "Competitors",
};

type ProductWizardProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function clearFormForStep(
  form: ProductContextFormData,
  step: 1 | 2 | 3 | 4 | 5 | 6
): ProductContextFormData {
  const next = { ...form };
  switch (step) {
    case 3:
      return {
        ...next,
        platforms: [],
        tech_stack: "",
        integrations: [""],
      };
    case 4:
      return { ...next, design_principles: [""], guardrails: [""] };
    case 5:
      return { ...next, existing_features: [], auto_append_features: true };
    case 6:
      return { ...next, competitors: [] };
    default:
      return next;
  }
}

function canGoNext(
  step: 1 | 2 | 3 | 4 | 5 | 6,
  form: ProductContextFormData
): boolean {
  if (step === 1) return form.product_name.trim() !== "";
  if (step === 2) {
    const hasProblem = form.key_user_problems.some((p) => p.trim() !== "");
    return form.target_audience.trim() !== "" && hasProblem;
  }
  return true;
}

export function ProductWizard({ open, onOpenChange }: ProductWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [form, setForm] = useState<ProductContextFormData>(
    createEmptyProductContextForm
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open]);

  const handleOpenChange = (next: boolean): void => {
    onOpenChange(next);
    if (!next) {
      setStep(1);
      setForm(createEmptyProductContextForm());
    }
  };

  const goNext = (): void => {
    if (!canGoNext(step, form)) return;
    if (step < 6) setStep((s) => (s + 1) as 1 | 2 | 3 | 4 | 5 | 6);
  };

  const goBack = (): void => {
    if (step > 1) setStep((s) => (s - 1) as 1 | 2 | 3 | 4 | 5 | 6);
  };

  const skip = (): void => {
    if (step >= 3 && step <= 6) setForm((f) => clearFormForStep(f, step));
    if (step < 6) setStep((s) => (s + 1) as 1 | 2 | 3 | 4 | 5 | 6);
  };

  const submitContext = async (
    data: ProductContextFormData
  ): Promise<void> => {
    if (!canGoNext(1, data) || !canGoNext(2, data)) {
      setError("Complete steps 1 and 2 before finishing.");
      return;
    }
    setSaving(true);
    setError(null);
    const token = getToken();
    try {
      const body = formDataToContextBody(data);
      // Try PATCH first (existing product); fall back to POST (first-time setup).
      const headers = {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      let response = await fetch(`${API_BASE}/api/v1/product`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
      if (response.status === 404) {
        response = await fetch(`${API_BASE}/api/v1/product`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        });
      }
      if (!response.ok) throw new Error(`Save failed (${response.status})`);
      const cached = getUser();
      if (cached) setUser({ ...cached, has_product: true });
      onOpenChange(false);
      setStep(1);
      setForm(createEmptyProductContextForm());
      router.push("/projects");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save product"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-heading/40 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 max-h-[90vh] flex-col overflow-hidden rounded-2xl border border-border bg-bg shadow-[0_24px_48px_-12px_rgba(27,45,80,0.18)]">
          <div className="shrink-0 border-b border-border px-6 py-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow mb-1">Onboarding · M0</p>
                <Dialog.Title className="font-serif text-[22px] font-medium leading-tight text-heading">
                  Product setup
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-[13px] text-muted">
                  Step <span className="font-mono text-body">{step}</span> of 6
                  · {STEP_LABELS[step]}
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="shrink-0 rounded-md p-1 text-muted transition-colors hover:bg-surface-2 hover:text-body"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="mt-4 flex items-center gap-1.5">
              {([1, 2, 3, 4, 5, 6] as const).map((i) => {
                const isComplete = i < step;
                const isCurrent = i === step;
                return (
                  <div
                    key={i}
                    className={clsx(
                      "h-1 flex-1 rounded-full transition-colors duration-200",
                      isComplete
                        ? "bg-primary"
                        : isCurrent
                        ? "bg-primary/60"
                        : "bg-border-2/60"
                    )}
                  />
                );
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <ProductContextEditor
              mode="wizard"
              activeStep={step}
              value={form}
              onChange={setForm}
            />
            {error && (
              <InlineMessage tone="danger" className="mt-4">
                {error}
              </InlineMessage>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-surface/50 px-6 py-4">
            <Button
              variant="secondary"
              onClick={goBack}
              disabled={step === 1}
              iconLeft={<ArrowLeft className="h-3.5 w-3.5" />}
            >
              Back
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              {step < 6 ? (
                <>
                  {step >= 3 && (
                    <Button variant="ghost" onClick={skip}>
                      Skip for now
                    </Button>
                  )}
                  <Button
                    variant="primary"
                    onClick={goNext}
                    disabled={!canGoNext(step, form)}
                    iconRight={<ArrowRight className="h-3.5 w-3.5" />}
                  >
                    Next
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      void submitContext(clearFormForStep(form, 6))
                    }
                    disabled={saving}
                  >
                    Skip & finish
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => void submitContext(form)}
                    disabled={saving}
                    isLoading={saving}
                    iconRight={
                      !saving ? <Check className="h-3.5 w-3.5" /> : undefined
                    }
                  >
                    {saving ? "Saving…" : "Finish setup"}
                  </Button>
                </>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
