"use client";

import { clsx } from "clsx";
import { Check, FileText, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type IngestJob = {
  id: string;
  jobId: string;
  fileName: string;
  signalCount: number;
};

type IngestionProgressProps = {
  jobs: IngestJob[];
  onJobComplete?: (payload: { jobId: string; signalCount: number }) => void;
};

const STEPS = [
  { key: "upload", label: "Uploading" },
  { key: "transcribe", label: "Transcribing" },
  { key: "tag", label: "Tagging" },
  { key: "done", label: "Done" },
] as const;

const STEP_ORDER: Record<(typeof STEPS)[number]["key"], number> = {
  upload: 0,
  transcribe: 1,
  tag: 2,
  done: 3,
};

type Phase = (typeof STEPS)[number]["key"];

function IngestionRow({
  item,
  onJobComplete,
}: {
  item: IngestJob;
  onJobComplete?: (payload: { jobId: string; signalCount: number }) => void;
}) {
  const [phase, setPhase] = useState<Phase>("upload");
  const [signalCount, setSignalCount] = useState<number>(item.signalCount);
  const [countBump, setCountBump] = useState(false);
  const onDoneCb = useRef(onJobComplete);
  const reported = useRef(false);
  onDoneCb.current = onJobComplete;

  useEffect(() => {
    setCountBump(true);
    const t = window.setTimeout(() => setCountBump(false), 450);
    return () => window.clearTimeout(t);
  }, [signalCount]);

  useEffect(() => {
    const t = window.setTimeout(() => setPhase("transcribe"), 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (phase !== "transcribe") return;
    const t = window.setTimeout(() => setPhase("tag"), 200);
    return () => window.clearTimeout(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== "tag") return;
    const t = window.setTimeout(() => {
      setPhase("done");
      if (!reported.current) {
        reported.current = true;
        onDoneCb.current?.({ jobId: item.jobId, signalCount: item.signalCount });
      }
    }, 250);
    return () => window.clearTimeout(t);
  }, [item.jobId, item.signalCount, phase]);

  const cur = STEP_ORDER[phase];
  const fillPct = Math.min(100, ((cur + (phase === "done" ? 1 : 0.5)) / STEPS.length) * 100);

  return (
    <div className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
      <div className="flex items-center gap-3">
        <div
          className={clsx(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
            phase === "done"
              ? "bg-tag-green-bg text-tag-green-text"
              : "bg-tag-blue-bg text-tag-blue-text"
          )}
        >
          {phase === "done" ? (
            <Check className="h-4 w-4" />
          ) : (
            <Loader2 className="h-4 w-4 animate-spin" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <FileText className="h-3.5 w-3.5 shrink-0 text-muted" />
            <p className="truncate text-[13.5px] font-medium text-heading">
              {item.fileName}
            </p>
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            {phase === "done"
              ? `Ingested · ${signalCount} signal${
                  signalCount === 1 ? "" : "s"
                } extracted`
              : STEPS.find((s) => s.key === phase)?.label}
          </p>
        </div>
        {phase === "done" && (
          <span
            className={clsx(
              "rounded-full bg-tag-green-bg px-2.5 py-0.5 font-mono text-[12px] text-tag-green-text transition-transform duration-300",
              countBump && "scale-110"
            )}
          >
            +{signalCount}
          </span>
        )}
      </div>

      {/* Progress bar */}
      <div className="mt-3 bar-track">
        <div className="bar-fill" style={{ width: `${fillPct}%` }} />
      </div>

      {/* Step pills */}
      <ol className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
        {STEPS.map((s) => {
          const i = STEP_ORDER[s.key];
          const done = i < cur || (phase === "done" && s.key !== "done") || phase === "done";
          const current = s.key === phase;
          return (
            <li
              key={s.key}
              className={clsx(
                "rounded-full border px-2 py-0.5 transition-colors",
                phase === "done" && s.key === "done"
                  ? "border-tag-green-text/30 bg-tag-green-bg text-tag-green-text"
                  : current
                  ? "border-primary/30 bg-tag-blue-bg text-tag-blue-text"
                  : done
                  ? "border-border bg-surface text-body"
                  : "border-border text-muted"
              )}
            >
              {s.label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function IngestionProgress({
  jobs,
  onJobComplete,
}: IngestionProgressProps) {
  if (jobs.length === 0) return null;
  return (
    <section className="mt-8">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 className="font-serif text-[17px] font-medium text-heading">
          Ingestion pipeline
        </h2>
        <span className="text-[11.5px] text-muted">
          {jobs.length} job{jobs.length === 1 ? "" : "s"} running
        </span>
      </div>
      <div className="space-y-3">
        {jobs.map((j) => (
          <IngestionRow
            key={j.id}
            item={j}
            onJobComplete={onJobComplete}
          />
        ))}
      </div>
    </section>
  );
}
