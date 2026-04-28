"use client";

import { Loader2, ListChecks, RotateCcw } from "lucide-react";
import { useMemo } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { Ticket } from "@/types";

import { TicketCard } from "./TicketCard";

const SPRINT_ORDER = ["sprint_1", "sprint_2", "sprint_3"] as const;

function sprintLabel(group: string): string {
  if (group === "sprint_1") return "Sprint 1";
  if (group === "sprint_2") return "Sprint 2";
  if (group === "sprint_3") return "Sprint 3";
  return group;
}

export type SprintStatus = "idle" | "streaming" | "done" | "error";

export type TicketListProps = {
  tickets: Ticket[];
  /** Whole-feature streaming flag — used as a fallback when per-sprint
   * status is not provided (mock mode and initial render). */
  streaming?: boolean;
  /** Per-sprint generation status, keyed by sprint_group. */
  sprintStatus?: Partial<Record<string, SprintStatus>>;
  /** Per-sprint error message when status === "error". */
  sprintErrors?: Partial<Record<string, string>>;
  /** Per-sprint retry handler. Receives the sprint_group key. */
  onRetrySprint?: (sprintGroup: string) => void;
};

export function TicketList({
  tickets,
  streaming = false,
  sprintStatus,
  sprintErrors,
  onRetrySprint,
}: TicketListProps) {
  const grouped = useMemo(() => {
    const map = new Map<string, Ticket[]>();
    for (const t of tickets) {
      const key = t.sprint_group || "sprint_1";
      const arr = map.get(key) ?? [];
      arr.push(t);
      map.set(key, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
    }
    return map;
  }, [tickets]);

  // When the parent passes per-sprint status, rely on it for column-level
  // skeletons / error / retry surfaces. Otherwise fall back to the legacy
  // "all 3 columns spinning" behaviour (mock mode still uses this path).
  const hasPerSprintState = Boolean(sprintStatus);
  const statusFor = (key: string): SprintStatus => {
    if (sprintStatus?.[key]) return sprintStatus[key]!;
    if (grouped.has(key)) return "done";
    if (streaming) return "streaming";
    return "idle";
  };

  if (!hasPerSprintState && tickets.length === 0) {
    if (streaming) {
      return (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {SPRINT_ORDER.map((s) => (
            <section
              key={s}
              className="flex min-h-[260px] flex-col rounded-xl border border-border bg-surface/30"
            >
              <header className="flex items-baseline justify-between gap-2 border-b border-border/60 px-4 pb-2 pt-3">
                <p className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
                  {sprintLabel(s)}
                </p>
                <Loader2 className="h-3 w-3 animate-spin text-muted" />
              </header>
              <div className="flex-1 space-y-2 px-3 py-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            </section>
          ))}
        </div>
      );
    }
    return (
      <EmptyState
        icon={<ListChecks className="h-5 w-5" />}
        title="No tickets yet"
        description="Generate tickets to slice this feature into sized, sprint-grouped stories with acceptance criteria."
      />
    );
  }

  // Per-sprint mode: always render 3 columns + any unknown groups present.
  const customSprints = Array.from(grouped.keys()).filter(
    (k) => !SPRINT_ORDER.includes(k as (typeof SPRINT_ORDER)[number])
  );
  const orderedSprintKeys = [...SPRINT_ORDER, ...customSprints];

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {orderedSprintKeys.map((key) => {
        const list = grouped.get(key) ?? [];
        const status = statusFor(key);
        const error = sprintErrors?.[key];
        const isStreaming = status === "streaming";
        const isError = status === "error";
        return (
          <section
            key={key}
            className="flex min-h-[260px] flex-col rounded-xl border border-border bg-surface/30"
            aria-label={`${sprintLabel(key)} column`}
          >
            <header className="flex items-baseline justify-between gap-2 border-b border-border/60 px-4 pb-2 pt-3">
              <p className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
                {sprintLabel(key)}
              </p>
              {isStreaming ? (
                <Loader2 className="h-3 w-3 animate-spin text-muted" />
              ) : isError ? (
                <Badge tone="danger" mono>
                  failed
                </Badge>
              ) : (
                <Badge tone="muted" mono>
                  {list.length}
                </Badge>
              )}
            </header>
            <div className="flex-1 px-3 py-3">
              {list.length > 0 && (
                <ul className="space-y-2">
                  {list.map((t, i) => (
                    <li key={t.id}>
                      <TicketCard ticket={t} index={i} />
                    </li>
                  ))}
                </ul>
              )}
              {list.length === 0 && isStreaming && (
                <div className="space-y-2">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              )}
              {list.length === 0 && isError && (
                <div className="space-y-2">
                  <p className="text-[12px] text-danger">
                    {error || "Sprint generation failed."}
                  </p>
                  {onRetrySprint && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onRetrySprint(key)}
                      iconLeft={<RotateCcw className="h-3.5 w-3.5" />}
                    >
                      Retry {sprintLabel(key)}
                    </Button>
                  )}
                </div>
              )}
              {list.length === 0 && status === "idle" && (
                <p className="text-[12px] text-muted">No tickets yet.</p>
              )}
              {/* If a sprint partially succeeded but a follow-up retry
                  failed, surface a thin error banner under its tickets. */}
              {list.length > 0 && isError && error && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger/5 px-2 py-1.5">
                  <p className="text-[11.5px] text-danger truncate">
                    Retry failed: {error}
                  </p>
                  {onRetrySprint && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onRetrySprint(key)}
                      iconLeft={<RotateCcw className="h-3.5 w-3.5" />}
                    >
                      Retry
                    </Button>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
