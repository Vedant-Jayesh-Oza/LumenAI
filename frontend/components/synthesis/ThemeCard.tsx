"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { clsx } from "clsx";
import { ArrowUpRight, Quote, X } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import type { Severity, Signal, Theme } from "@/types";

function severityFromScore(score: number): Severity {
  const n = score > 1 ? score / 10 : score;
  if (n >= 0.66) return "high";
  if (n >= 0.33) return "medium";
  return "low";
}

function severityTone(s: Severity): Parameters<typeof Badge>[0]["tone"] {
  if (s === "high") return "danger";
  if (s === "medium") return "warn";
  return "muted";
}

export type ThemeCardProps = {
  theme: Theme;
  staggerIndex: number;
  signalById: Map<string, Signal>;
};

export function ThemeCard({ theme, staggerIndex, signalById }: ThemeCardProps) {
  const [open, setOpen] = useState(false);
  const sev = severityFromScore(theme.severity_score);
  const count = theme.signal_ids?.length ?? 0;
  const quotes = (theme.signal_ids ?? [])
    .map((id) => signalById.get(id))
    .filter(Boolean) as Signal[];
  const previewQuote = quotes[0];

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="theme-card-stagger group block w-full text-left"
          style={{ animationDelay: `${Math.min(staggerIndex, 8) * 60}ms` }}
        >
          <article
            className={clsx(
              "relative h-full cursor-pointer rounded-xl border border-border bg-bg p-4",
              "shadow-[0_1px_2px_rgba(27,45,80,0.04)]",
              "transition-[border-color,box-shadow,transform] duration-150",
              "hover:-translate-y-0.5 hover:border-border-2 hover:shadow-[0_8px_20px_-8px_rgba(27,45,80,0.18)]"
            )}
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h3 className="font-serif text-[17px] font-medium leading-snug text-heading group-hover:text-primary">
                {theme.name}
              </h3>
              <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-muted/70 transition-colors group-hover:text-primary" />
            </div>
            <p className="line-clamp-2 text-[13px] leading-relaxed text-body">
              {theme.description}
            </p>
            {previewQuote && (
              <p className="mt-3 line-clamp-2 border-l-2 border-border pl-2.5 text-[12px] italic leading-relaxed text-muted">
                “{previewQuote.raw_text}”
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
              <Badge tone="neutral" mono>
                {count} signal{count === 1 ? "" : "s"}
              </Badge>
              <Badge tone={severityTone(sev)} dot>
                <span className="capitalize">{sev}</span> severity
              </Badge>
              {theme.frequency > 0 && (
                <Badge tone="muted" mono>
                  freq {theme.frequency}
                </Badge>
              )}
            </div>
          </article>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-heading/40 backdrop-blur-sm" />
        <Dialog.Content className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-border bg-bg shadow-[0_-12px_40px_-12px_rgba(27,45,80,0.25)] outline-none">
          <div className="shrink-0 border-b border-border px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="eyebrow mb-1">Theme detail</p>
                <Dialog.Title className="font-serif text-[20px] font-medium leading-tight text-heading">
                  {theme.name}
                </Dialog.Title>
                <Dialog.Description className="mt-1.5 text-[13px] leading-relaxed text-body">
                  {theme.description}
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
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="neutral" mono>
                {count} signal{count === 1 ? "" : "s"}
              </Badge>
              <Badge tone={severityTone(sev)} dot>
                <span className="capitalize">{sev}</span> severity
              </Badge>
              {theme.frequency > 0 && (
                <Badge tone="muted" mono>
                  freq {theme.frequency}
                </Badge>
              )}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <h4 className="eyebrow mb-3 flex items-center gap-1.5">
              <Quote className="h-3 w-3" />
              Supporting quotes
            </h4>
            {quotes.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border bg-surface/60 px-4 py-6 text-center text-[13px] text-muted">
                No signal text loaded yet. Ingest data on Upload, then re-run
                synthesis.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {quotes.map((s) => (
                  <li
                    key={s.id}
                    className="rounded-lg border border-border bg-surface/60 px-3 py-2.5"
                  >
                    <p className="text-[13px] leading-relaxed text-body">
                      “{s.raw_text}”
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {s.source_type && (
                        <Badge tone="blue">{s.source_type}</Badge>
                      )}
                      <Badge
                        tone={
                          s.severity === "high"
                            ? "danger"
                            : s.severity === "medium"
                            ? "warn"
                            : "muted"
                        }
                      >
                        {s.severity}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {(theme.signal_ids?.length ?? 0) > quotes.length && (
              <p className="mt-3 text-[11.5px] text-muted">
                {theme.signal_ids.length - quotes.length} signal(s) not yet
                loaded — load more from the Signal library.
              </p>
            )}
          </div>
          <div className="shrink-0 border-t border-border bg-surface/40 px-5 py-3">
            <Dialog.Close asChild>
              <button
                type="button"
                className="w-full rounded-lg border border-border bg-bg py-2 text-[13px] font-medium text-body transition-colors hover:border-border-2 hover:text-heading"
              >
                Close
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
