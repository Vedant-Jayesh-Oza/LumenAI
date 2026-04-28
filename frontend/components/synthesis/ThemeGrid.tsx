"use client";

import { Sparkles } from "lucide-react";
import { useMemo } from "react";

import { EmptyState } from "@/components/ui/EmptyState";
import type { Signal, Theme } from "@/types";

import { ThemeCard } from "./ThemeCard";

export type ThemeGridProps = {
  themes: Theme[];
  isStreaming: boolean;
  signalById: Map<string, Signal>;
  skeletonCount?: number;
};

function sortThemes(t: Theme[]): Theme[] {
  return [...t].sort(
    (a, b) =>
      b.severity_score * b.frequency - a.severity_score * a.frequency
  );
}

function ThemeSkeleton() {
  return (
    <div className="rounded-xl border border-border bg-bg p-4 shadow-[0_1px_2px_rgba(27,45,80,0.04)]">
      <div className="skeleton h-5 w-2/3" />
      <div className="mt-3 skeleton h-3 w-full" />
      <div className="mt-2 skeleton h-3 w-4/5" />
      <div className="mt-4 flex gap-2">
        <div className="skeleton h-5 w-20" />
        <div className="skeleton h-5 w-24" />
      </div>
    </div>
  );
}

export function ThemeGrid({
  themes,
  isStreaming,
  signalById,
  skeletonCount = 6,
}: ThemeGridProps) {
  const sorted = useMemo(() => sortThemes(themes), [themes]);
  const showSkeletons = isStreaming && sorted.length === 0;

  if (!showSkeletons && sorted.length === 0) {
    return (
      <EmptyState
        icon={<Sparkles className="h-5 w-5" />}
        title="No themes yet"
        description="Run synthesis to cluster the current sprint's signals into themes and personas."
      />
    );
  }

  return (
    <section>
      {showSkeletons && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: skeletonCount }, (_, i) => (
            <li key={`sk-${i}`}>
              <ThemeSkeleton />
            </li>
          ))}
        </ul>
      )}
      {sorted.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sorted.map((theme, i) => (
            <li key={theme.id}>
              <ThemeCard
                theme={theme}
                staggerIndex={i}
                signalById={signalById}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
