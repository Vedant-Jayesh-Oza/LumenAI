"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Card, CardBody } from "@/components/ui/Card";
import { FieldLabel, TextArea, TextInput } from "@/components/ui/Field";
import { InlineMessage } from "@/components/ui/Toast";
import { api, ApiError } from "@/lib/api";
import { getToken, getUser, setUser } from "@/lib/auth";
import type { BusinessModel, Product } from "@/types";

const BUSINESS_MODELS: BusinessModel[] = [
  "B2C Freemium",
  "B2C Paid",
  "B2B SaaS",
  "B2B Enterprise",
  "Marketplace",
  "Other",
];

export default function OnboardingPage() {
  const router = useRouter();
  const [productName, setProductName] = useState("");
  const [tagline, setTagline] = useState("");
  const [domain, setDomain] = useState("");
  const [businessModel, setBusinessModel] = useState<BusinessModel | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    // Live-check the backend instead of trusting cached has_product, which can
    // be stale after a DB reset or when navigating here directly.
    void (async () => {
      try {
        await api.get<Product>("/product");
        // Product exists — sync cache and bounce to projects.
        const cached = getUser();
        if (cached) setUser({ ...cached, has_product: true });
        router.replace("/projects");
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          // No product yet — show the form. Sync stale cache if needed.
          const cached = getUser();
          if (cached?.has_product) setUser({ ...cached, has_product: false });
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
        }
      }
    })();
  }, [router]);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!productName.trim() || !tagline.trim() || !domain.trim() || !businessModel) {
      setError("All four fields are required.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await api.post<Product>("/product", {
        product_name: productName.trim(),
        tagline: tagline.trim(),
        domain: domain.trim(),
        business_model: businessModel,
      });
      const cached = getUser();
      if (cached) setUser({ ...cached, has_product: true });
      router.replace("/projects");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/login");
        return;
      }
      setError(err instanceof Error ? err.message : "Could not save product.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="brand-bg flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl">
        <div className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-border bg-bg/80 px-3 py-1 text-[11px] font-medium text-primary">
          <Sparkles className="h-3 w-3" />
          Onboarding · M0 Product setup
        </div>

        <h1 className="font-serif text-[32px] font-medium leading-tight tracking-tight text-heading">
          Tell us about your product.
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-body">
          Lumen grounds every prompt — clustering, RICE, PRDs, comms — in this
          context. You can refine it any time from Settings → Product.
        </p>

        <Card className="mt-6">
          <CardBody>
            <form onSubmit={submit} className="space-y-5">
              <div>
                <FieldLabel htmlFor="product_name" required>
                  Product name
                </FieldLabel>
                <TextInput
                  id="product_name"
                  placeholder="e.g. MealMate"
                  autoFocus
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  required
                />
              </div>

              <div>
                <FieldLabel htmlFor="tagline" required hint="One sentence">
                  Tagline
                </FieldLabel>
                <TextArea
                  id="tagline"
                  placeholder="Healthy meal plans for busy families on a budget."
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  rows={2}
                  required
                />
              </div>

              <div>
                <FieldLabel htmlFor="domain" required>
                  Domain / industry
                </FieldLabel>
                <TextInput
                  id="domain"
                  placeholder="Consumer health, Fintech, DevTools…"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  required
                />
              </div>

              <div>
                <FieldLabel htmlFor="business_model" required>
                  Business model
                </FieldLabel>
                <select
                  id="business_model"
                  value={businessModel}
                  onChange={(e) =>
                    setBusinessModel(e.target.value as BusinessModel | "")
                  }
                  required
                  className="block w-full rounded-md border border-border bg-bg px-3 py-2 text-[14px] text-body shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="" disabled>
                    Select one…
                  </option>
                  {BUSINESS_MODELS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {error && <InlineMessage tone="danger">{error}</InlineMessage>}

              <div className="flex justify-end pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={submitting}
                  iconRight={
                    !submitting ? <ArrowRight className="h-3.5 w-3.5" /> : undefined
                  }
                >
                  {submitting ? "Saving…" : "Continue to projects"}
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        <p className="mt-4 text-center text-[12px] text-muted">
          You can add audience, principles, competitors and more from Settings →
          Product after this.
        </p>
      </div>
    </main>
  );
}
