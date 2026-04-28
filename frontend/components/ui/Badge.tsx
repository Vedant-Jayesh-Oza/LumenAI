import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

type Tone = "neutral" | "blue" | "green" | "warn" | "danger" | "muted" | "primary";

const toneClasses: Record<Tone, string> = {
  neutral: "bg-surface-2 text-body",
  blue: "bg-tag-blue-bg text-tag-blue-text",
  green: "bg-tag-green-bg text-tag-green-text",
  warn: "bg-warning-bg text-warning-text",
  danger: "bg-danger-bg text-danger-text",
  muted: "bg-surface-2 text-muted",
  primary: "bg-primary/10 text-primary",
};

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: Tone;
  mono?: boolean;
  dot?: boolean;
  children: ReactNode;
};

export function Badge({
  tone = "neutral",
  mono = false,
  dot = false,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight",
        mono && "font-mono tracking-tight",
        toneClasses[tone],
        className
      )}
      {...rest}
    >
      {dot && (
        <span
          aria-hidden
          className={clsx(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            tone === "danger"
              ? "bg-danger-text"
              : tone === "warn"
              ? "bg-warning-text"
              : tone === "green"
              ? "bg-tag-green-text"
              : tone === "blue"
              ? "bg-tag-blue-text"
              : tone === "primary"
              ? "bg-primary"
              : "bg-muted"
          )}
        />
      )}
      {children}
    </span>
  );
}
