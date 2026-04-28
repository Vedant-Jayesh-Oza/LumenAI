"use client";

import { clsx } from "clsx";
import { LayoutGrid, Network } from "lucide-react";

export type SynthesisView = "cards" | "graph";

type ViewToggleProps = {
  value: SynthesisView;
  onChange: (next: SynthesisView) => void;
  className?: string;
};

const TABS: { id: SynthesisView; label: string; icon: typeof LayoutGrid }[] = [
  { id: "cards", label: "Cards", icon: LayoutGrid },
  { id: "graph", label: "Graph", icon: Network },
];

export function ViewToggle({ value, onChange, className }: ViewToggleProps) {
  return (
    <div
      className={clsx(
        "inline-flex rounded-lg border border-border bg-surface p-1",
        className
      )}
      role="tablist"
      aria-label="Synthesis view"
    >
      {TABS.map(({ id, label, icon: Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            id={`synthesis-view-${id}`}
            onClick={() => onChange(id)}
            className={clsx(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-all duration-150",
              active
                ? "bg-bg text-heading shadow-[0_1px_2px_rgba(27,45,80,0.06)]"
                : "text-muted hover:text-body"
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
