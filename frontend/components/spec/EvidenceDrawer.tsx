"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink, FileWarning, Quote, X } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/Badge";
import type { Sentiment, Severity, Signal } from "@/types";

function sourceBadge(source: string): {
  tone: NonNullable<Parameters<typeof Badge>[0]["tone"]>;
  label: string;
} {
  const s = source.toLowerCase();
  if (s.includes("interview")) return { tone: "blue", label: source };
  if (s.includes("support") || s.includes("ticket"))
    return { tone: "neutral", label: source };
  if (s.includes("review")) return { tone: "green", label: source };
  if (s.includes("nps")) return { tone: "warn", label: source };
  return { tone: "muted", label: source };
}

function severityTone(s: Severity): NonNullable<Parameters<typeof Badge>[0]["tone"]> {
  if (s === "high") return "danger";
  if (s === "medium") return "warn";
  return "muted";
}

function sentimentTone(
  s: Sentiment
): NonNullable<Parameters<typeof Badge>[0]["tone"]> {
  if (s === "positive") return "green";
  if (s === "negative") return "danger";
  return "muted";
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  const diff = Date.now() - date.getTime();
  if (Number.isNaN(diff)) return "";
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

export type EvidenceDrawerProps = {
  open: boolean;
  signalId: string | null;
  signal?: Signal;
  onOpenChange: (open: boolean) => void;
};

export function EvidenceDrawer({
  open,
  signalId,
  signal,
  onOpenChange,
}: EvidenceDrawerProps) {
  const found = Boolean(signal);
  const src = signal ? sourceBadge(signal.source_type) : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-heading/40 backdrop-blur-sm" />
        <Dialog.Content
          className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-border bg-bg shadow-[0_-12px_40px_-12px_rgba(27,45,80,0.25)] outline-none"
          aria-describedby={undefined}
        >
          <div className="shrink-0 border-b border-border px-5 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="eyebrow mb-1">Evidence</p>
                <Dialog.Title className="font-serif text-[18px] font-medium leading-tight text-heading">
                  {found ? "Supporting signal" : "Signal not found"}
                </Dialog.Title>
                {signalId && (
                  <p
                    className="mt-1.5 truncate font-mono text-[11.5px] text-muted"
                    title={signalId}
                  >
                    signal:{signalId}
                  </p>
                )}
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

            {signal && src && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge tone={src.tone}>{src.label}</Badge>
                <Badge tone={severityTone(signal.severity)} dot>
                  <span className="capitalize">{signal.severity}</span> severity
                </Badge>
                <Badge tone={sentimentTone(signal.sentiment)}>
                  {signal.sentiment}
                </Badge>
                <span className="ml-auto text-[11px] text-muted/80">
                  {formatRelativeTime(signal.created_at)}
                </span>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {!signal ? (
              <div className="rounded-lg border border-dashed border-border bg-surface/60 px-4 py-8 text-center">
                <FileWarning
                  className="mx-auto h-5 w-5 text-muted/70"
                  aria-hidden
                />
                <p className="mt-3 text-[13px] text-body">
                  This signal isn’t loaded for the current sprint.
                </p>
                <p className="mt-1.5 text-[12px] text-muted">
                  It may belong to another sprint, or wasn’t paginated in yet.
                  Try re-opening the page or check the Signal library.
                </p>
              </div>
            ) : (
              <>
                <h4 className="eyebrow mb-3 flex items-center gap-1.5">
                  <Quote className="h-3 w-3" />
                  Quote
                </h4>
                <article className="rounded-lg border border-border bg-surface/60 px-4 py-3">
                  <p className="text-[14px] leading-relaxed text-body">
                    “{signal.raw_text}”
                  </p>
                  {signal.user_id_ref && (
                    <p className="mt-3 font-mono text-[11.5px] text-muted">
                      — {signal.user_id_ref}
                    </p>
                  )}
                </article>

                {signal.source_file && (
                  <div className="mt-4">
                    <p className="eyebrow mb-1.5">Source</p>
                    <p
                      className="truncate rounded-md border border-border bg-bg px-3 py-1.5 font-mono text-[12px] text-body"
                      title={signal.source_file}
                    >
                      {signal.source_file}
                    </p>
                  </div>
                )}

                {signal.tags.length > 0 && (
                  <div className="mt-4">
                    <p className="eyebrow mb-1.5">Tags</p>
                    <div className="flex flex-wrap gap-1.5">
                      {signal.tags.map((t) => (
                        <Badge key={t} tone="muted">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-border bg-surface/40 px-5 py-3">
            <div className="flex flex-col gap-2">
              {signal && (
                <Link
                  href={`/upload?signal=${signal.id}`}
                  onClick={() => onOpenChange(false)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-bg py-2 text-[13px] font-medium text-primary transition-colors hover:border-border-2 hover:text-primary-h"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  View in Signal Library
                </Link>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="w-full rounded-lg border border-border bg-bg py-2 text-[13px] font-medium text-body transition-colors hover:border-border-2 hover:text-heading"
                >
                  Close
                </button>
              </Dialog.Close>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
