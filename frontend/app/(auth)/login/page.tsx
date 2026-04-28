"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { FieldLabel, TextInput } from "@/components/ui/Field";
import { InlineMessage } from "@/components/ui/Toast";
import { clearSession, getToken, getUser, setToken, setUser } from "@/lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

type AuthMode = "login" | "register";
type AuthResponse = {
  user_id: string;
  name: string;
  email: string;
  token: string;
  has_product: boolean;
};

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!getToken()) return;
    const cached = getUser();
    router.replace(cached?.has_product ? "/projects" : "/onboarding");
  }, [router]);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const endpoint =
      mode === "register" ? "/api/v1/auth/register" : "/api/v1/auth/login";
    const payload =
      mode === "register" ? { name, email, password } : { email, password };

    try {
      const response = await fetch(`${API_BASE}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(text || `Auth failed (${response.status})`);
      }
      const data = (await response.json()) as AuthResponse;
      // Wipe any prior-user project/sprint selection so the next user never
      // inherits stale breadcrumb context. Always-clear is safer than diffing
      // by user_id (covers the case where the cached user record is stale or
      // missing entirely).
      clearSession();
      setToken(data.token);
      setUser(data);
      router.push(data.has_product ? "/projects" : "/onboarding");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="brand-bg relative flex min-h-screen items-center justify-center px-4 py-10">
      {/* Decorative grid */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 [background-image:linear-gradient(rgba(27,45,80,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(27,45,80,0.04)_1px,transparent_1px)] [background-size:40px_40px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_70%)]"
      />

      <div className="relative z-10 grid w-full max-w-5xl items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
        {/* Left — value prop */}
        <div className="hidden lg:block">
          <div className="mb-5 inline-flex items-center gap-1.5 rounded-full border border-border bg-bg/80 px-3 py-1 text-[11px] font-medium text-primary backdrop-blur">
            <Sparkles className="h-3 w-3" />
            AI product copilot · v0.1
          </div>
          <h1 className="font-serif text-[44px] font-medium leading-[1.05] tracking-tight text-heading">
            From raw user signals
            <br />
            <span className="italic text-primary">to dev-ready specs.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-body">
            Lumen ingests interviews, support tickets, and reviews — then
            clusters them into themes, scores features with RICE, and ships a
            14-section PRD with citations back to every quote.
          </p>

          <ul className="mt-8 space-y-3 text-sm text-muted">
            {[
              "Cluster signals into themes & personas",
              "Generate RICE-scored feature shortlists",
              "Stream PRDs, wireframes, comms in one flow",
            ].map((line) => (
              <li key={line} className="flex items-center gap-2.5">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                {line}
              </li>
            ))}
          </ul>
        </div>

        {/* Right — auth card */}
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-7 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-base font-semibold text-white">
              L
            </div>
            <p className="font-serif text-xl font-medium text-heading">Lumen</p>
          </div>

          <div className="rounded-2xl border border-border bg-bg/95 p-6 shadow-[0_8px_32px_-8px_rgba(27,45,80,0.12)] backdrop-blur sm:p-7">
            <div className="mb-6">
              <h2 className="font-serif text-[22px] font-medium tracking-tight text-heading">
                {mode === "login" ? "Welcome back" : "Create your workspace"}
              </h2>
              <p className="mt-1 text-[13px] text-muted">
                {mode === "login"
                  ? "Sign in to continue your product discovery."
                  : "Set up an account to ingest your first signals."}
              </p>
            </div>

            {/* Mode toggle — Linear-style */}
            <div
              role="tablist"
              aria-label="Authentication mode"
              className="mb-5 grid grid-cols-2 rounded-lg border border-border bg-surface p-0.5"
            >
              {(["login", "register"] as AuthMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                    setError(null);
                  }}
                  className={`rounded-md py-1.5 text-[13px] font-medium transition-colors ${
                    mode === m
                      ? "bg-bg text-heading shadow-sm"
                      : "text-muted hover:text-body"
                  }`}
                >
                  {m === "login" ? "Sign in" : "Create account"}
                </button>
              ))}
            </div>

            <form onSubmit={submit} className="space-y-4">
              {mode === "register" && (
                <div>
                  <FieldLabel htmlFor="name" required>
                    Name
                  </FieldLabel>
                  <TextInput
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Sarah Chen"
                    autoComplete="name"
                    required
                  />
                </div>
              )}

              <div>
                <FieldLabel htmlFor="email" required>
                  Work email
                </FieldLabel>
                <TextInput
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  autoComplete="email"
                  required
                />
              </div>

              <div>
                <FieldLabel
                  htmlFor="password"
                  required
                  hint={mode === "register" ? "Min. 6 characters" : undefined}
                >
                  Password
                </FieldLabel>
                <TextInput
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  minLength={mode === "register" ? 6 : undefined}
                  required
                />
              </div>

              {error && (
                <InlineMessage tone="danger">{error}</InlineMessage>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                isLoading={isSubmitting}
                iconRight={
                  !isSubmitting ? <ArrowRight className="h-3.5 w-3.5" /> : undefined
                }
                className="w-full"
              >
                {isSubmitting
                  ? "Please wait…"
                  : mode === "login"
                  ? "Sign in to Lumen"
                  : "Create account"}
              </Button>
            </form>

            <p className="mt-5 text-center text-[12px] text-muted">
              By continuing you agree to Lumen&apos;s terms of use.
            </p>
          </div>

          <p className="mt-4 text-center text-[12px] text-muted">
            Need help? Ping the integration lead in{" "}
            <span className="text-body">#lumen-build</span>.
          </p>
        </div>
      </div>
    </main>
  );
}
