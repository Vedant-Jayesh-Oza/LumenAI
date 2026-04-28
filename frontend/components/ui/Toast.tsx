"use client";

import { clsx } from "clsx";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import type { ReactNode } from "react";

type Tone = "info" | "success" | "warn" | "danger";

type InlineMessageProps = {
  tone?: Tone;
  title?: string;
  children: ReactNode;
  className?: string;
};

const toneClasses: Record<Tone, string> = {
  info: "bg-tag-blue-bg/70 text-tag-blue-text border-tag-blue-text/20",
  success: "bg-tag-green-bg text-tag-green-text border-tag-green-text/20",
  warn: "bg-warning-bg text-warning-text border-warning-text/20",
  danger: "bg-danger-bg text-danger-text border-danger-text/20",
};

const Icon = ({ tone }: { tone: Tone }) => {
  const cls = "h-4 w-4 mt-0.5 shrink-0";
  if (tone === "success") return <CheckCircle2 className={cls} />;
  if (tone === "danger" || tone === "warn") return <AlertTriangle className={cls} />;
  return <Info className={cls} />;
};

export function InlineMessage({
  tone = "info",
  title,
  children,
  className,
}: InlineMessageProps) {
  return (
    <div
      role={tone === "danger" || tone === "warn" ? "alert" : "status"}
      className={clsx(
        "flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm leading-relaxed",
        toneClasses[tone],
        className
      )}
    >
      <Icon tone={tone} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        <div className={clsx(title && "mt-0.5", "text-[13px]")}>{children}</div>
      </div>
    </div>
  );
}
