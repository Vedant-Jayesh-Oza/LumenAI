"use client";

import { clsx } from "clsx";
import {
  File as FileIcon,
  FileAudio,
  FileSpreadsheet,
  FileText,
  Upload as UploadIcon,
  UploadCloud,
  X,
} from "lucide-react";
import { useCallback, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/Button";
import { InlineMessage } from "@/components/ui/Toast";
import { getToken } from "@/lib/auth";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const ACCEPT = [".txt", ".pdf", ".docx", ".csv"] as const;
const DEFAULT_SOURCE = "interview";

const SOURCE_OPTIONS = [
  { value: "interview", label: "Interview" },
  { value: "support_ticket", label: "Support ticket" },
  { value: "app_review", label: "App review" },
  { value: "nps", label: "NPS" },
  { value: "other", label: "Other" },
] as const;

function extension(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i).toLowerCase();
}

function isAllowedFile(file: File): boolean {
  return (ACCEPT as readonly string[]).includes(extension(file.name));
}

function fileTypeIcon(name: string) {
  const ext = extension(name);
  if (ext === ".csv") return <FileSpreadsheet className="h-4 w-4 text-muted" />;
  if (ext === ".mp3" || ext === ".m4a" || ext === ".wav")
    return <FileAudio className="h-4 w-4 text-muted" />;
  if (ext === ".pdf" || ext === ".docx" || ext === ".txt")
    return <FileText className="h-4 w-4 text-muted" />;
  return <FileIcon className="h-4 w-4 text-muted" />;
}

function bytesToReadable(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export type IngestFileResponse = {
  job_id: string;
  signal_count?: number;
  status?: string;
};

type StagedFile = { file: File; source: string };

type DropZoneProps = {
  sprintId: string;
  onUploadSuccess?: (result: { fileName: string; job: IngestFileResponse }) => void;
};

export function DropZone({ sprintId, onUploadSuccess }: DropZoneProps) {
  const [files, setFiles] = useState<StagedFile[]>([]);
  // In single-file mode this is the source for the lone file. In multi-file
  // mode it doubles as the "Apply to all" bulk-setter — changing it also
  // pushes the new value across every queued row.
  const [bulkSource, setBulkSource] = useState<string>(DEFAULT_SOURCE);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const isMulti = files.length > 1;

  const addFiles = useCallback(
    (list: FileList | File[]) => {
      const next: StagedFile[] = [];
      let skipped = "";
      for (const f of list) {
        if (!isAllowedFile(f)) {
          skipped = f.name;
          continue;
        }
        next.push({ file: f, source: bulkSource });
      }
      if (skipped) {
        setError(
          `Skipped “${skipped}” — only ${ACCEPT.join(", ")} are supported.`,
        );
      }
      if (next.length > 0) {
        setFiles((prev) => [...prev, ...next]);
        if (!skipped) setError(null);
      }
    },
    [bulkSource],
  );

  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  };

  const setRowSource = (index: number, source: string): void => {
    setFiles((prev) =>
      prev.map((row, i) => (i === index ? { ...row, source } : row)),
    );
  };

  const handleBulkSourceChange = (next: string): void => {
    setBulkSource(next);
    // Single-file mode: keep the lone row in sync with the global picker.
    // Multi-file mode: the picker acts as "Apply to all" — push to every row.
    setFiles((prev) => prev.map((row) => ({ ...row, source: next })));
  };

  const uploadFile = async (entry: StagedFile): Promise<void> => {
    if (!sprintId) {
      setError("Create a sprint before uploading.");
      return;
    }
    const formData = new FormData();
    formData.append("file", entry.file, entry.file.name);
    formData.append("source_type", entry.source);
    const token = getToken();
    const response = await fetch(
      `${API_BASE}/api/v1/sprints/${sprintId}/ingest/file`,
      {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      }
    );
    if (!response.ok) {
      const text = await response.text();
      throw new Error(text || `Upload failed (${response.status})`);
    }
    const job = (await response.json()) as IngestFileResponse;
    onUploadSuccess?.({ fileName: entry.file.name, job });
  };

  const handleUploadAll = async (): Promise<void> => {
    if (files.length === 0) {
      setError("Add at least one file.");
      return;
    }
    if (files.some((row) => !row.source)) {
      setError("Assign a source to every file before uploading.");
      return;
    }
    setError(null);
    setIsUploading(true);
    try {
      for (const entry of files) {
        await uploadFile(entry);
      }
      setFiles([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  const allTagged = files.every((row) => Boolean(row.source));

  return (
    <div className="space-y-3">
      {/* Drop target */}
      <div
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={() => setIsDragging(false)}
        className={clsx(
          "relative flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors duration-150",
          isDragging
            ? "border-primary bg-tag-blue-bg/40"
            : "border-border-2/80 bg-surface/40 hover:border-primary/50 hover:bg-surface"
        )}
      >
        <div
          className={clsx(
            "flex h-11 w-11 items-center justify-center rounded-xl border transition-colors",
            isDragging
              ? "border-primary bg-bg text-primary"
              : "border-border bg-bg text-muted"
          )}
        >
          <UploadCloud className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <div>
          <p className="text-[15px] font-medium text-heading">
            Drop interviews, tickets, or reviews
          </p>
          <p className="mt-1 text-[12.5px] text-muted">
            or pick from disk —{" "}
            <span className="font-mono text-[11.5px]">{ACCEPT.join(" · ")}</span>
          </p>
        </div>
        <label className="cursor-pointer">
          <input
            type="file"
            className="sr-only"
            accept={ACCEPT.join(",")}
            multiple
            onChange={(e) => {
              if (e.target.files?.length) {
                addFiles(e.target.files);
                e.target.value = "";
              }
            }}
          />
          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-bg px-3 text-[12.5px] font-medium text-body transition-colors hover:border-primary hover:text-primary">
            Browse files
          </span>
        </label>
      </div>

      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <label
            className="text-[11.5px] font-medium uppercase tracking-wider text-muted"
            htmlFor="ingest-source-type"
          >
            {isMulti ? "Apply to all" : "Source"}
          </label>
          <select
            id="ingest-source-type"
            className="h-8 rounded-md border border-border bg-bg px-2.5 text-[13px] text-body outline-none transition-colors focus:border-primary"
            value={bulkSource}
            onChange={(e) => handleBulkSourceChange(e.target.value)}
          >
            {SOURCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <span className="hidden text-[12px] text-muted/80 sm:inline">
          {files.length === 0
            ? "Tagged on the next pipeline pass."
            : isMulti
              ? `${files.length} files ready · tag each below`
              : "1 file ready"}
        </span>

        <Button
          variant="primary"
          size="md"
          className="ml-auto"
          onClick={() => void handleUploadAll()}
          disabled={isUploading || files.length === 0 || !sprintId || !allTagged}
          isLoading={isUploading}
          iconLeft={!isUploading ? <UploadIcon className="h-3.5 w-3.5" /> : undefined}
        >
          {isUploading
            ? "Uploading…"
            : `Upload${files.length > 0 ? ` · ${files.length}` : ""}`}
        </Button>
      </div>

      {!sprintId && (
        <InlineMessage tone="warn">
          Create a sprint above to enable file upload.
        </InlineMessage>
      )}

      {error && <InlineMessage tone="danger">{error}</InlineMessage>}

      {/* Staged files list */}
      {files.length > 0 && (
        <ul className="overflow-hidden rounded-xl border border-border bg-bg shadow-[0_1px_2px_rgba(27,45,80,0.04)] divide-y divide-border">
          {files.map((row, i) => (
            <li
              key={`${row.file.name}-${i}`}
              className="flex items-center gap-3 px-4 py-2.5"
            >
              {fileTypeIcon(row.file.name)}
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-body">
                {row.file.name}
              </span>
              {isMulti && (
                <select
                  className="h-7 shrink-0 rounded-md border border-border bg-bg px-2 text-[12px] text-body outline-none transition-colors focus:border-primary"
                  value={row.source}
                  onChange={(e) => setRowSource(i, e.target.value)}
                  aria-label={`Source for ${row.file.name}`}
                >
                  {SOURCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
              <span className="shrink-0 text-[11.5px] text-muted">
                {bytesToReadable(row.file.size)}
              </span>
              <button
                type="button"
                onClick={() =>
                  setFiles((prev) => prev.filter((_, j) => j !== i))
                }
                className="shrink-0 rounded-md p-1 text-muted transition-colors hover:bg-surface-2 hover:text-danger-text"
                aria-label={`Remove ${row.file.name}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
