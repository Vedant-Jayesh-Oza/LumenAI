"use client";

import { clsx } from "clsx";
import { RotateCcw, Save } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { InlineMessage } from "@/components/ui/Toast";

const NUMBER_FORMAT = new Intl.NumberFormat();

export type PromptEditorProps = {
  module: string;
  moduleLabel: string;
  moduleDescription?: string;
  defaultValue: string;
  initialValue: string;
  onSave: (next: string) => Promise<void>;
  onReset?: (defaultValue: string) => Promise<void> | void;
  saving?: boolean;
  error?: string | null;
  savedAt?: number | null;
};

export function PromptEditor({
  module,
  moduleLabel,
  moduleDescription,
  defaultValue,
  initialValue,
  onSave,
  onReset,
  saving = false,
  error = null,
  savedAt = null,
}: PromptEditorProps) {
  const [value, setValue] = useState(initialValue);
  const lastSavedRef = useRef<string>(initialValue);

  useEffect(() => {
    setValue(initialValue);
    lastSavedRef.current = initialValue;
  }, [initialValue, module]);

  const dirty = value !== lastSavedRef.current;
  const isDefault = value === defaultValue;
  const charCount = value.length;
  const wordCount = useMemo(
    () => (value.trim() ? value.trim().split(/\s+/).length : 0),
    [value]
  );

  async function handleSave(): Promise<void> {
    if (!dirty || saving) return;
    await onSave(value);
    lastSavedRef.current = value;
  }

  async function handleReset(): Promise<void> {
    setValue(defaultValue);
    if (onReset) {
      await onReset(defaultValue);
      lastSavedRef.current = defaultValue;
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[10.5px] uppercase tracking-widest text-muted">
            {module}
          </p>
          <h3 className="font-serif text-[17px] font-medium leading-tight text-heading">
            {moduleLabel}
          </h3>
          {moduleDescription && (
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              {moduleDescription}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11.5px] text-muted">
          <span className="font-mono tabular-nums">
            {NUMBER_FORMAT.format(charCount)} chars
          </span>
          <span aria-hidden>·</span>
          <span className="font-mono tabular-nums">
            {NUMBER_FORMAT.format(wordCount)} words
          </span>
          {!isDefault && (
            <span className="rounded-md bg-warning-bg px-1.5 py-0.5 font-mono text-[10.5px] text-warning-text">
              Custom
            </span>
          )}
        </div>
      </div>

      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        spellCheck={false}
        className={clsx(
          "block w-full resize-y rounded-lg border bg-bg p-3 font-mono text-[12.5px] leading-relaxed text-body outline-none",
          "min-h-[420px] focus:ring-2 focus:ring-primary/20",
          dirty
            ? "border-primary/40 focus:border-primary"
            : "border-border focus:border-primary"
        )}
        rows={20}
        aria-label={`${moduleLabel} system prompt`}
      />

      {error && (
        <InlineMessage tone="danger" title="Save failed">
          {error}
        </InlineMessage>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          onClick={() => void handleReset()}
          disabled={saving || isDefault}
          iconLeft={<RotateCcw className="h-3.5 w-3.5" />}
        >
          Reset to default
        </Button>
        <div className="flex items-center gap-3">
          {savedAt && !error && !dirty && (
            <span className="text-[12px] text-tag-green-text">
              Saved · {new Date(savedAt).toLocaleTimeString()}
            </span>
          )}
          {dirty && !saving && (
            <span className="font-mono text-[11.5px] text-warning-text">
              Unsaved changes
            </span>
          )}
          <Button
            variant="primary"
            onClick={() => void handleSave()}
            disabled={!dirty || saving}
            isLoading={saving}
            iconLeft={
              !saving ? <Save className="h-3.5 w-3.5" /> : undefined
            }
          >
            {saving ? "Saving…" : "Save prompt"}
          </Button>
        </div>
      </div>
    </div>
  );
}
