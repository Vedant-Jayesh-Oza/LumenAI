import { clsx } from "clsx";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/Badge";
import { PageHeader } from "@/components/ui/PageHeader";

type Phase = "phase-2" | "phase-3";

type LockedPageProps = {
  eyebrow: string;
  title: string;
  description: string;
  phase: Phase;
  module: string;
  features: { title: string; copy: string; icon: ReactNode }[];
  className?: string;
};

const PHASE_LABEL: Record<Phase, string> = {
  "phase-2": "Phase 2",
  "phase-3": "Phase 3",
};

export function LockedPage({
  eyebrow,
  title,
  description,
  phase,
  module,
  features,
  className,
}: LockedPageProps) {
  return (
    <div className={className}>
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={
          <Badge tone="muted" dot>
            Locked · {PHASE_LABEL[phase]}
          </Badge>
        }
      />

      <div className="rounded-2xl border border-dashed border-border-2/70 bg-surface/40 p-6 sm:p-8">
        <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-bg text-muted">
              <Lock className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <p className="font-mono text-[11.5px] uppercase tracking-wider text-muted">
                {module}
              </p>
              <h2 className="font-serif text-[18px] font-medium text-heading">
                Available {PHASE_LABEL[phase].toLowerCase()}
              </h2>
            </div>
          </div>
          <p className="max-w-md text-[12.5px] leading-relaxed text-muted">
            We unlock this once the upstream pipeline lands. Phase 1 wraps up
            ingestion and synthesis — the rest follows.
          </p>
        </div>

        <div
          className={clsx(
            "mt-6 grid gap-3",
            features.length >= 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2"
          )}
        >
          {features.map((f) => (
            <div
              key={f.title}
              className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]"
            >
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-tag-blue-bg text-tag-blue-text">
                  {f.icon}
                </div>
                <h3 className="text-[13.5px] font-medium text-heading">
                  {f.title}
                </h3>
              </div>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                {f.copy}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
