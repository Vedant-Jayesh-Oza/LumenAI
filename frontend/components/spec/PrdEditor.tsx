"use client";

import { clsx } from "clsx";
import { Check, FileText, Loader2 } from "lucide-react";
import { useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { PrdSection } from "@/types";

export type PrdSectionKey = PrdSection["section"];

export const PRD_SECTION_ORDER: readonly PrdSectionKey[] = [
  "title",
  "change_history",
  "overview",
  "success_metrics",
  "messaging",
  "timeline",
  "personas",
  "user_scenarios",
  "user_stories",
  "features_out",
  "designs",
  "open_issues",
  "qa",
  "other_considerations",
] as const;

export const PRD_SECTION_LABEL: Record<PrdSectionKey, string> = {
  title: "Title",
  change_history: "Change History",
  overview: "Overview",
  success_metrics: "Success Metrics",
  messaging: "Messaging",
  timeline: "Timeline",
  personas: "Personas",
  user_scenarios: "User Scenarios",
  user_stories: "User Stories",
  features_out: "Features Out",
  designs: "Designs",
  open_issues: "Open Issues",
  qa: "Q&A",
  other_considerations: "Other Considerations",
};

const anchorIdFor = (section: PrdSectionKey): string => `prd-${section}`;

const SIGNAL_HREF_PREFIX = "#signal:";

/**
 * The model emits literal `[signal:<uuid>]` tokens. We rewrite them to
 * markdown links pointing at a `#signal:<uuid>` fragment so react-markdown
 * parses them as anchors; the link renderer below intercepts the prefix and
 * routes back to the host page's onSignalClick callback.
 */
function transformCitations(markdown: string): string {
  return markdown.replace(
    /\[signal:([A-Za-z0-9-]+)\]/g,
    (_, uuid: string) => `[source](${SIGNAL_HREF_PREFIX}${uuid})`
  );
}

export type PrdEditorProps = {
  sections: Partial<Record<PrdSectionKey, string>>;
  streamingSection: PrdSectionKey | null;
  isStreaming: boolean;
  onSignalClick: (signalId: string) => void;
};

export function PrdEditor({
  sections,
  streamingSection,
  isStreaming,
  onSignalClick,
}: PrdEditorProps) {
  const totalReceived = useMemo(
    () => PRD_SECTION_ORDER.filter((k) => sections[k]).length,
    [sections]
  );

  const hasAny = totalReceived > 0;

  if (!hasAny && !isStreaming) {
    return (
      <EmptyState
        icon={<FileText className="h-5 w-5" />}
        title="No PRD yet"
        description="Click Generate Spec — Lumen streams all 14 sections as the model writes them, citing the signals that motivated the feature."
      />
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[160px_1fr]">
      <aside className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-xl border border-border bg-bg p-3 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
          <div className="mb-2 flex items-baseline justify-between">
            <p className="eyebrow">Sections</p>
            <span className="font-mono text-[11px] tabular-nums text-muted">
              {totalReceived}/{PRD_SECTION_ORDER.length}
            </span>
          </div>
          <ol className="space-y-0.5">
            {PRD_SECTION_ORDER.map((key, i) => {
              const received = Boolean(sections[key]);
              const active = streamingSection === key;
              return (
                <li key={key}>
                  <a
                    href={`#${anchorIdFor(key)}`}
                    className={clsx(
                      "group flex items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] transition-colors",
                      received
                        ? "text-body hover:bg-surface-2"
                        : active
                        ? "text-primary"
                        : "text-muted/80 hover:text-muted"
                    )}
                  >
                    <span
                      className={clsx(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[9.5px]",
                        received
                          ? "bg-tag-blue-bg text-tag-blue-text"
                          : active
                          ? "bg-primary/15 text-primary"
                          : "bg-surface-2 text-muted/70"
                      )}
                    >
                      {active && !received ? (
                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      ) : received ? (
                        <Check className="h-2.5 w-2.5" strokeWidth={2.75} />
                      ) : (
                        i + 1
                      )}
                    </span>
                    <span className="truncate">{PRD_SECTION_LABEL[key]}</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </div>
      </aside>

      <article className="prd-content min-w-0 space-y-6">
        {PRD_SECTION_ORDER.map((key, i) => {
          const content = sections[key];
          const isCurrent = streamingSection === key;
          if (!content && !isCurrent && !isStreaming) return null;
          return (
            <section
              key={key}
              id={anchorIdFor(key)}
              className={clsx(
                "scroll-mt-6 rounded-xl border border-border bg-bg p-5",
                "shadow-[0_1px_2px_rgba(27,45,80,0.04)]",
                content && "fade-in"
              )}
              aria-busy={isCurrent && !content}
            >
              <header className="mb-3 flex items-baseline justify-between gap-3 border-b border-border/60 pb-2.5">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h2 className="font-serif text-[17px] font-medium text-heading">
                    {PRD_SECTION_LABEL[key]}
                  </h2>
                </div>
                {isCurrent && !content && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    streaming
                  </span>
                )}
              </header>
              {content ? (
                <div className="text-[14px] leading-relaxed text-body">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      h1: ({ children }) => (
                        <h3 className="mt-4 mb-2 font-serif text-[16px] font-medium text-heading">
                          {children}
                        </h3>
                      ),
                      h2: ({ children }) => (
                        <h4 className="mt-4 mb-2 font-serif text-[14.5px] font-medium text-heading">
                          {children}
                        </h4>
                      ),
                      h3: ({ children }) => (
                        <h5 className="mt-3 mb-1.5 text-[13px] font-semibold uppercase tracking-[0.04em] text-muted">
                          {children}
                        </h5>
                      ),
                      p: ({ children }) => (
                        <p className="my-2 leading-relaxed">{children}</p>
                      ),
                      ul: ({ children }) => (
                        <ul className="my-2 ml-4 list-disc space-y-1 marker:text-muted">
                          {children}
                        </ul>
                      ),
                      ol: ({ children }) => (
                        <ol className="my-2 ml-4 list-decimal space-y-1 marker:text-muted">
                          {children}
                        </ol>
                      ),
                      li: ({ children }) => (
                        <li className="leading-relaxed">{children}</li>
                      ),
                      blockquote: ({ children }) => (
                        <blockquote className="my-2 border-l-2 border-border pl-3 italic text-muted">
                          {children}
                        </blockquote>
                      ),
                      code: ({ children, ...rest }) => {
                        const inline = !("data-language" in (rest ?? {}));
                        if (inline) {
                          return (
                            <code className="rounded bg-surface px-1 py-0.5 font-mono text-[12px] text-heading">
                              {children}
                            </code>
                          );
                        }
                        return (
                          <code className="font-mono text-[12.5px]">
                            {children}
                          </code>
                        );
                      },
                      pre: ({ children }) => (
                        <pre className="my-2 overflow-x-auto rounded-lg border border-border bg-surface p-3 text-[12.5px] leading-relaxed">
                          {children}
                        </pre>
                      ),
                      table: ({ children }) => (
                        <div className="my-3 overflow-x-auto rounded-lg border border-border">
                          <table className="w-full border-collapse text-[13px]">
                            {children}
                          </table>
                        </div>
                      ),
                      thead: ({ children }) => (
                        <thead className="bg-surface text-left text-[12px] font-medium text-heading">
                          {children}
                        </thead>
                      ),
                      th: ({ children }) => (
                        <th className="border-b border-border px-3 py-1.5">
                          {children}
                        </th>
                      ),
                      td: ({ children }) => (
                        <td className="border-b border-border/60 px-3 py-1.5 align-top">
                          {children}
                        </td>
                      ),
                      strong: ({ children }) => (
                        <strong className="font-semibold text-heading">
                          {children}
                        </strong>
                      ),
                      a: ({ href, children, ...rest }) => {
                        if (href?.startsWith(SIGNAL_HREF_PREFIX)) {
                          const id = href.slice(SIGNAL_HREF_PREFIX.length);
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault();
                                onSignalClick(id);
                              }}
                              className="mx-0.5 inline-flex items-baseline gap-0.5 rounded bg-tag-blue-bg px-1.5 py-0 align-baseline font-mono text-[11px] font-medium text-tag-blue-text transition-colors hover:bg-tag-blue-bg/70"
                              data-signal-id={id}
                            >
                              [source]
                            </button>
                          );
                        }
                        return (
                          <a
                            {...rest}
                            href={href}
                            className="text-primary underline underline-offset-2 hover:text-primary-h"
                          >
                            {children}
                          </a>
                        );
                      },
                    }}
                  >
                    {transformCitations(content)}
                  </ReactMarkdown>
                </div>
              ) : (
                <div className="space-y-2">
                  <Skeleton className="h-3 w-[92%]" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-[78%]" />
                </div>
              )}
            </section>
          );
        })}
      </article>
    </div>
  );
}
