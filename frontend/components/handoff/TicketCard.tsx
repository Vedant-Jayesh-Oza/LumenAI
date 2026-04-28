"use client";

import { clsx } from "clsx";
import { AlertTriangle, ChevronDown, GitBranch, Quote } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import type { Ticket, TicketSize } from "@/types";

const sizeToneFor: Record<TicketSize, NonNullable<Parameters<typeof Badge>[0]["tone"]>> = {
  XS: "muted",
  S: "blue",
  M: "primary",
  L: "warn",
  XL: "danger",
};

export type TicketCardProps = {
  ticket: Ticket;
  index?: number;
};

export function TicketCard({ ticket, index }: TicketCardProps) {
  const [open, setOpen] = useState(false);

  return (
    <article
      className={clsx(
        "rounded-lg border border-border bg-bg shadow-[0_1px_2px_rgba(27,45,80,0.04)]",
        "transition-[border-color,box-shadow] duration-150 hover:border-border-2"
      )}
      data-ticket-id={ticket.id}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group flex w-full items-start gap-3 px-3 py-2.5 text-left"
      >
        <span className="mt-0.5 inline-flex h-5 min-w-6 shrink-0 items-center justify-center rounded-md bg-surface-2 px-1.5 font-mono text-[10.5px] tabular-nums text-muted">
          {typeof index === "number"
            ? `#${String(index + 1).padStart(2, "0")}`
            : `#${(ticket.order_index ?? 0) + 1}`}
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="line-clamp-2 text-[13.5px] font-medium leading-snug text-heading">
            {ticket.title}
          </h4>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={sizeToneFor[ticket.size]} mono>
              {ticket.size}
            </Badge>
            {ticket.dependencies.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface/60 px-1.5 py-0.5 font-mono text-[10.5px] text-muted">
                <GitBranch className="h-3 w-3" />
                {ticket.dependencies.length} dep{ticket.dependencies.length === 1 ? "" : "s"}
              </span>
            )}
            {ticket.risk_flag && (
              <span className="inline-flex items-center gap-1 rounded-md bg-warning-bg px-1.5 py-0.5 font-mono text-[10.5px] text-warning-text">
                <AlertTriangle className="h-3 w-3" />
                Risk
              </span>
            )}
            {ticket.source_quote_ids.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-tag-blue-bg px-1.5 py-0.5 font-mono text-[10.5px] text-tag-blue-text">
                <Quote className="h-2.5 w-2.5" />
                {ticket.source_quote_ids.length}
              </span>
            )}
          </div>
        </div>
        <ChevronDown
          className={clsx(
            "mt-1 h-3.5 w-3.5 shrink-0 text-muted transition-transform",
            open && "rotate-180"
          )}
          aria-hidden
        />
      </button>

      {open && (
        <div className="space-y-3 border-t border-border/60 px-3 py-3">
          <section>
            <p className="eyebrow mb-1">Description</p>
            <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-body">
              {ticket.description}
            </p>
          </section>

          {ticket.acceptance_criteria.length > 0 && (
            <section>
              <p className="eyebrow mb-1.5">Acceptance criteria</p>
              <ul className="space-y-1">
                {ticket.acceptance_criteria.map((c, i) => (
                  <li
                    key={`${ticket.id}-ac-${i}`}
                    className="flex items-start gap-2 text-[12.5px] leading-relaxed text-body"
                  >
                    <span className="mt-1 inline-block h-1 w-1 shrink-0 rounded-full bg-muted" />
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {ticket.size_reasoning && (
            <section>
              <p className="eyebrow mb-1">Sizing rationale</p>
              <p className="text-[12px] italic leading-relaxed text-muted">
                {ticket.size_reasoning}
              </p>
            </section>
          )}

          {ticket.dependencies.length > 0 && (
            <section>
              <p className="eyebrow mb-1.5">Dependencies</p>
              <ul className="flex flex-wrap gap-1.5">
                {ticket.dependencies.map((d) => (
                  <li
                    key={`${ticket.id}-dep-${d}`}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-bg px-1.5 py-0.5 font-mono text-[11px] text-body"
                  >
                    <GitBranch className="h-3 w-3 text-muted" />
                    {d}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {ticket.risk_flag && (
            <section className="rounded-md border border-warning-text/20 bg-warning-bg/60 px-3 py-2">
              <p className="mb-0.5 inline-flex items-center gap-1 font-mono text-[10.5px] uppercase tracking-widest text-warning-text">
                <AlertTriangle className="h-3 w-3" /> Risk flag
              </p>
              <p className="text-[12.5px] leading-relaxed text-warning-text/90">
                {ticket.risk_flag}
              </p>
            </section>
          )}

          {ticket.source_quote_ids.length > 0 && (
            <section>
              <p className="eyebrow mb-1.5">Source quotes</p>
              <ul className="flex flex-wrap gap-1.5">
                {ticket.source_quote_ids.map((id) => (
                  <li
                    key={`${ticket.id}-q-${id}`}
                    className="inline-flex items-center gap-1 rounded-md bg-tag-blue-bg px-1.5 py-0.5 font-mono text-[10.5px] text-tag-blue-text"
                    title={id}
                  >
                    <Quote className="h-2.5 w-2.5" />
                    {id.slice(0, 8)}…
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </article>
  );
}
