"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useCallback, useEffect, useState } from "react";
import { Plus, Sparkles, Target, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { FieldLabel, TextInput } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/PageHeader";
import { InlineMessage } from "@/components/ui/Toast";
import { DropZone } from "@/components/upload/DropZone";
import { IngestionProgress, type IngestJob } from "@/components/upload/IngestionProgress";
import { SignalLibrary } from "@/components/upload/SignalLibrary";
import { getToken } from "@/lib/auth";
import { persistSprintToStorage, SPRINT_ID_KEY } from "@/lib/sprintContext";
import type { Sprint } from "@/types";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const PROJECT_ID_KEY = "lumen.project_id";

type OkrRow = { key_result: string; target: string };

export default function UploadPage() {
  const [sprintId, setSprintId] = useState("");
  const [sprintModalOpen, setSprintModalOpen] = useState(false);
  const [ingestJobs, setIngestJobs] = useState<IngestJob[]>([]);
  const [libraryRefresh, setLibraryRefresh] = useState(0);

  const [sprintName, setSprintName] = useState("");
  const [northStar, setNorthStar] = useState("");
  const [okrs, setOkrs] = useState<OkrRow[]>([
    { key_result: "", target: "" },
    { key_result: "", target: "" },
  ]);
  const [sprintSaving, setSprintSaving] = useState(false);
  const [sprintError, setSprintError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = localStorage.getItem(SPRINT_ID_KEY) ?? "";
    setSprintId(id);
    const search = new URLSearchParams(window.location.search);
    const openFromWizard = search.get("openSprintModal") === "1";
    if (openFromWizard) {
      window.history.replaceState({}, "", "/upload");
      setSprintModalOpen(true);
    }
  }, []);

  const onUploadSuccess = useCallback(
    (args: { fileName: string; job: { job_id: string; signal_count?: number } }) => {
      if (!args.job.job_id) return;
      setIngestJobs((prev) => [
        ...prev,
        {
          id: globalThis.crypto.randomUUID(),
          jobId: args.job.job_id,
          fileName: args.fileName,
          signalCount: args.job.signal_count ?? 0,
        },
      ]);
    },
    []
  );

  const onJobComplete = useCallback(() => setLibraryRefresh((k) => k + 1), []);

  const addOkr = (): void =>
    setOkrs((rows) => [...rows, { key_result: "", target: "" }]);

  const removeOkr = (i: number): void =>
    setOkrs((rows) => rows.filter((_, j) => j !== i));

  const updateOkr = (i: number, field: keyof OkrRow, v: string): void =>
    setOkrs((rows) => {
      const next = [...rows];
      if (next[i]) next[i] = { ...next[i], [field]: v };
      return next;
    });

  const submitSprint = async (): Promise<void> => {
    if (!sprintName.trim()) {
      setSprintError("Sprint name is required.");
      return;
    }
    const projectId = localStorage.getItem(PROJECT_ID_KEY);
    if (!projectId) {
      setSprintError("No project_id found. Complete product setup first.");
      return;
    }
    setSprintError(null);
    setSprintSaving(true);
    const token = getToken();
    try {
      const response = await fetch(
        `${API_BASE}/api/v1/projects/${projectId}/sprints`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            name: sprintName.trim(),
            north_star: northStar.trim() || null,
            okrs: okrs
              .filter((r) => r.key_result.trim() || r.target.trim())
              .map((r) => ({
                key_result: r.key_result.trim(),
                target: r.target.trim(),
              })),
          }),
        }
      );
      if (!response.ok)
        throw new Error((await response.text()) || `Failed (${response.status})`);
      const s = (await response.json()) as Sprint;
      persistSprintToStorage(s);
      setSprintId(s.id);
      setSprintModalOpen(false);
    } catch (e) {
      setSprintError(e instanceof Error ? e.message : "Could not create sprint");
    } finally {
      setSprintSaving(false);
    }
  };

  return (
    <div>
      {/* Sprint creation modal */}
      <Dialog.Root
        open={sprintModalOpen}
        onOpenChange={setSprintModalOpen}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-heading/40 backdrop-blur-sm" />
          <Dialog.Content
            className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border border-border bg-bg shadow-[0_24px_48px_-12px_rgba(27,45,80,0.18)] max-h-[90vh] flex flex-col"
          >
            <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border px-6 py-5">
              <div>
                <Dialog.Title className="font-serif text-[20px] font-medium text-heading">
                  Create sprint
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-[13px] text-muted">
                  Name your sprint and pin its north-star metric before ingesting.
                </Dialog.Description>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-md p-1 text-muted transition-colors hover:bg-surface-2 hover:text-body"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              <div className="space-y-5">
                <div>
                  <FieldLabel htmlFor="sprint-name" required>
                    Sprint name
                  </FieldLabel>
                  <TextInput
                    id="sprint-name"
                    placeholder="e.g. Q2 onboarding sprint"
                    value={sprintName}
                    onChange={(e) => setSprintName(e.target.value)}
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="north-star">North-star metric</FieldLabel>
                  <TextInput
                    id="north-star"
                    placeholder="e.g. +20% week-1 activation"
                    value={northStar}
                    onChange={(e) => setNorthStar(e.target.value)}
                  />
                </div>

                <div>
                  <FieldLabel hint="One row per key result">OKRs</FieldLabel>
                  <ul className="space-y-2">
                    {okrs.map((row, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <TextInput
                          placeholder="Key result"
                          value={row.key_result}
                          onChange={(e) =>
                            updateOkr(i, "key_result", e.target.value)
                          }
                        />
                        <TextInput
                          placeholder="Target"
                          className="w-28 shrink-0"
                          value={row.target}
                          onChange={(e) => updateOkr(i, "target", e.target.value)}
                        />
                        {okrs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeOkr(i)}
                            className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-danger-bg hover:text-danger-text"
                            aria-label="Remove OKR"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={addOkr}
                    className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:text-primary-h"
                  >
                    <Plus className="h-3 w-3" />
                    Add OKR
                  </button>
                </div>

                {sprintError && (
                  <InlineMessage tone="danger">{sprintError}</InlineMessage>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-surface/50 px-6 py-4">
              <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
                <Target className="h-3.5 w-3.5" />
                Pinned to your sidebar OKR lens
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => setSprintModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void submitSprint()}
                  isLoading={sprintSaving}
                >
                  {sprintSaving ? "Saving…" : "Create sprint"}
                </Button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Page chrome */}
      <PageHeader
        eyebrow="M1 · Signal ingestion"
        title="Upload"
        description="Add transcripts, tickets, and reviews — Lumen tags every signal with severity, sentiment, and source so synthesis has clean inputs."
        actions={
          <Button
            variant="secondary"
            iconLeft={<Sparkles className="h-3.5 w-3.5" />}
            onClick={() => setSprintModalOpen(true)}
          >
            {sprintId ? "Edit sprint" : "Start sprint"}
          </Button>
        }
      />

      <div className="max-w-3xl">
        <DropZone sprintId={sprintId} onUploadSuccess={onUploadSuccess} />
        <IngestionProgress
          jobs={ingestJobs}
          onJobComplete={onJobComplete}
        />
      </div>

      <SignalLibrary sprintId={sprintId} refreshKey={libraryRefresh} />
    </div>
  );
}
