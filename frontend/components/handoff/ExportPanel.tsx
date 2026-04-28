"use client";

import { Check, Download, FileCode2, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { InlineMessage } from "@/components/ui/Toast";
import { api } from "@/lib/api";
import type { Ticket } from "@/types";

export type ExportFormat = "markdown" | "mcp_json" | "linear_csv" | "jira_xml";

type FormatConfig = {
  id: ExportFormat;
  label: string;
  extension: string;
  mime: string;
  icon: React.ReactNode;
  description: string;
};

const FORMATS: FormatConfig[] = [
  {
    id: "markdown",
    label: "Markdown",
    extension: "md",
    mime: "text/markdown",
    icon: <FileText className="h-3.5 w-3.5" />,
    description: "Plain .md, drop into any wiki.",
  },
  {
    id: "mcp_json",
    label: "MCP JSON",
    extension: "json",
    mime: "application/json",
    icon: <FileCode2 className="h-3.5 w-3.5" />,
    description: "Structured for Cursor / Claude Code.",
  },
  {
    id: "linear_csv",
    label: "Linear CSV",
    extension: "csv",
    mime: "text/csv",
    icon: <FileSpreadsheet className="h-3.5 w-3.5" />,
    description: "Direct import into Linear.",
  },
  {
    id: "jira_xml",
    label: "Jira XML",
    extension: "xml",
    mime: "application/xml",
    icon: <FileCode2 className="h-3.5 w-3.5" />,
    description: "Atlassian importer-friendly.",
  },
];

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function csvField(s: string): string {
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function buildMarkdown(tickets: Ticket[], featureId: string): string {
  const groups = new Map<string, Ticket[]>();
  for (const t of tickets) {
    const k = t.sprint_group || "sprint_1";
    const arr = groups.get(k) ?? [];
    arr.push(t);
    groups.set(k, arr);
  }
  for (const arr of groups.values()) {
    arr.sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  }
  const sprints = Array.from(groups.keys()).sort();
  const out: string[] = [`# Tickets — ${featureId}`, ""];
  for (const s of sprints) {
    const list = groups.get(s) ?? [];
    out.push(`## ${s.replace("_", " ")}`, "");
    for (const t of list) {
      out.push(`### ${t.title}`, "");
      out.push(`**Size.** ${t.size}${t.size_reasoning ? ` — ${t.size_reasoning}` : ""}`, "");
      out.push(t.description, "");
      if (t.acceptance_criteria.length > 0) {
        out.push("**Acceptance criteria:**");
        for (const c of t.acceptance_criteria) out.push(`- ${c}`);
        out.push("");
      }
      if (t.dependencies.length > 0) {
        out.push(`**Dependencies:** ${t.dependencies.join(", ")}`, "");
      }
      if (t.risk_flag) out.push(`> ⚠️  ${t.risk_flag}`, "");
    }
  }
  return out.join("\n");
}

function buildMcpJson(tickets: Ticket[], featureId: string): string {
  return JSON.stringify(
    {
      protocol_version: "1.0",
      feature_id: featureId,
      tickets: tickets.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        acceptance_criteria: t.acceptance_criteria,
        size: t.size,
        size_reasoning: t.size_reasoning,
        dependencies: t.dependencies,
        risk_flag: t.risk_flag,
        sprint_group: t.sprint_group,
        order_index: t.order_index,
      })),
    },
    null,
    2
  );
}

function buildLinearCsv(tickets: Ticket[]): string {
  const header = ["Title", "Description", "Estimate", "Cycle", "Labels"];
  const sizeToEstimate: Record<string, string> = {
    XS: "1",
    S: "2",
    M: "3",
    L: "5",
    XL: "8",
  };
  const rows = tickets.map((t) => {
    const desc = [
      t.description,
      t.acceptance_criteria.length > 0
        ? "\n\nAcceptance:\n" + t.acceptance_criteria.map((c) => `- ${c}`).join("\n")
        : "",
      t.dependencies.length > 0 ? `\nDeps: ${t.dependencies.join(", ")}` : "",
      t.risk_flag ? `\nRisk: ${t.risk_flag}` : "",
    ].join("");
    return [
      csvField(t.title),
      csvField(desc),
      sizeToEstimate[t.size] ?? "",
      csvField(t.sprint_group || ""),
      csvField(t.risk_flag ? "risk" : ""),
    ].join(",");
  });
  return [header.join(","), ...rows].join("\n");
}

function buildJiraXml(tickets: Ticket[], featureId: string): string {
  const items = tickets.map((t) => {
    const ac = t.acceptance_criteria
      .map((c) => `      <criterion>${escapeXml(c)}</criterion>`)
      .join("\n");
    const deps = t.dependencies
      .map((d) => `      <dependency>${escapeXml(d)}</dependency>`)
      .join("\n");
    return `  <item>
    <title>${escapeXml(t.title)}</title>
    <description>${escapeXml(t.description)}</description>
    <type>Story</type>
    <priority>${t.risk_flag ? "High" : "Medium"}</priority>
    <customField name="Size">${escapeXml(t.size)}</customField>
    <customField name="Sprint">${escapeXml(t.sprint_group || "")}</customField>
    <acceptance>
${ac}
    </acceptance>
    <dependencies>
${deps}
    </dependencies>
  </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="0.92">
<channel>
<title>Lumen tickets — ${escapeXml(featureId)}</title>
${items.join("\n")}
</channel>
</rss>`;
}

function downloadBlob(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export type ExportPanelProps = {
  featureId: string | null;
  tickets: Ticket[];
  mock: boolean;
};

export function ExportPanel({ featureId, tickets, mock }: ExportPanelProps) {
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [completed, setCompleted] = useState<ExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);

  const disabled = !featureId || tickets.length === 0;

  async function onExport(fmt: FormatConfig): Promise<void> {
    if (!featureId || tickets.length === 0) return;
    setBusy(fmt.id);
    setError(null);
    setCompleted(null);
    const filename = `lumen-tickets-${featureId}.${fmt.extension}`;

    try {
      if (mock) {
        await new Promise((r) => setTimeout(r, 700 + Math.random() * 600));
        let content = "";
        if (fmt.id === "markdown") content = buildMarkdown(tickets, featureId);
        else if (fmt.id === "mcp_json") content = buildMcpJson(tickets, featureId);
        else if (fmt.id === "linear_csv") content = buildLinearCsv(tickets);
        else content = buildJiraXml(tickets, featureId);
        downloadBlob(content, filename, fmt.mime);
      } else {
        // TODO: wire to real /tickets/export once IL T-35 is reliably live.
        const res = await api.post<{ download_url: string }>(
          `/features/${featureId}/tickets/export`,
          { format: fmt.id }
        );
        if (!res?.download_url) {
          throw new Error("Server returned no download URL");
        }
        const a = document.createElement("a");
        a.href = res.download_url;
        a.download = filename;
        a.target = "_blank";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      setCompleted(fmt.id);
      setTimeout(() => setCompleted((c) => (c === fmt.id ? null : c)), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Export to ${fmt.label} failed`);
    } finally {
      setBusy((b) => (b === fmt.id ? null : b));
    }
  }

  return (
    <section className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
      <header className="mb-3 flex items-baseline justify-between gap-2">
        <div>
          <p className="eyebrow mb-1">Export</p>
          <h3 className="font-serif text-[15.5px] font-medium text-heading">
            Hand off to your tracker
          </h3>
          <p className="mt-0.5 text-[12px] text-muted">
            Pick a format — Lumen ships the same ticket payload, shaped for each tool.
          </p>
        </div>
      </header>

      {error && (
        <InlineMessage tone="danger" className="mb-3" title="Export failed">
          {error}
        </InlineMessage>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {FORMATS.map((fmt) => {
          const isBusy = busy === fmt.id;
          const isDone = completed === fmt.id;
          return (
            <Button
              key={fmt.id}
              variant="secondary"
              onClick={() => void onExport(fmt)}
              disabled={disabled || busy !== null}
              isLoading={isBusy}
              iconLeft={
                isDone ? (
                  <Check className="h-3.5 w-3.5 text-tag-green-text" />
                ) : isBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  fmt.icon
                )
              }
              className="h-auto justify-start py-2.5"
            >
              <span className="flex flex-col items-start gap-0.5 text-left">
                <span className="text-[12.5px] font-medium">
                  {isDone ? "Downloaded" : isBusy ? "Generating…" : fmt.label}
                </span>
                <span className="text-[11px] font-normal text-muted">
                  {fmt.description}
                </span>
              </span>
            </Button>
          );
        })}
      </div>

      {disabled && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-[11.5px] text-muted">
          <Download className="h-3 w-3" />
          Generate tickets first to enable exports.
        </p>
      )}
    </section>
  );
}
