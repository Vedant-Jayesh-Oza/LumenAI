import { clsx } from "clsx";

type RiceScoreBadgeProps = {
  score: number;
  onClick?: () => void;
  isOpen?: boolean;
  isOverridden?: boolean;
  className?: string;
};

const baseClasses =
  "inline-flex items-center gap-1.5 rounded bg-tag-blue-bg px-2 py-0.5 font-mono text-[13px] font-medium leading-tight text-tag-blue-text";

export function RiceScoreBadge({
  score,
  onClick,
  isOpen,
  isOverridden,
  className,
}: RiceScoreBadgeProps) {
  const display = Number.isFinite(score) ? score.toFixed(1) : "—";
  const content = (
    <>
      <span className="text-[10px] font-semibold uppercase tracking-[0.08em] opacity-70">
        RICE
      </span>
      <span className="tabular-nums">{display}</span>
      {isOverridden && (
        <span
          aria-hidden
          className="ml-0.5 h-1 w-1 shrink-0 rounded-full bg-tag-blue-text/60"
          title="Overridden"
        />
      )}
    </>
  );

  if (!onClick) {
    return <span className={clsx(baseClasses, className)}>{content}</span>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={isOpen}
      title={isOpen ? "Hide RICE breakdown" : "Edit RICE inputs"}
      className={clsx(
        baseClasses,
        "cursor-pointer transition-[background-color,color] duration-150 hover:bg-tag-blue-bg/70",
        isOpen && "ring-2 ring-tag-blue-text/30",
        className
      )}
    >
      {content}
    </button>
  );
}
