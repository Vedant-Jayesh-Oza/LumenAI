import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

type CardProps = HTMLAttributes<HTMLDivElement> & {
  surface?: "bg" | "surface";
  hover?: boolean;
  children: ReactNode;
};

export function Card({
  surface = "bg",
  hover = false,
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={clsx(
        "rounded-xl border border-border",
        surface === "bg" ? "bg-bg shadow-[0_1px_2px_rgba(27,45,80,0.04)]" : "bg-surface",
        hover &&
          "transition-[box-shadow,border-color,transform] duration-150 hover:border-border-2 hover:shadow-[0_4px_12px_rgba(27,45,80,0.08)]",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={clsx(
        "flex items-start justify-between gap-3 border-b border-border px-5 py-4",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardBody({
  className,
  children,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("p-5", className)} {...rest}>
      {children}
    </div>
  );
}
