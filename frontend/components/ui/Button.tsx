"use client";

import { clsx } from "clsx";
import { Loader2 } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  isLoading?: boolean;
  iconLeft?: ReactNode;
  iconRight?: ReactNode;
};

const sizeClasses: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-10 px-4 text-sm gap-2",
};

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-primary text-white shadow-[inset_0_-1px_0_rgba(0,0,0,0.18)] hover:bg-primary-h disabled:opacity-50",
  secondary:
    "bg-bg text-body border border-border hover:bg-surface hover:text-heading hover:border-border-2 disabled:opacity-60",
  ghost:
    "bg-transparent text-muted hover:bg-surface hover:text-body disabled:opacity-60",
  danger:
    "bg-danger-bg text-danger-text border border-danger-text/20 hover:bg-danger-bg/80 disabled:opacity-60",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "secondary",
      size = "md",
      isLoading = false,
      iconLeft,
      iconRight,
      className,
      disabled,
      children,
      type = "button",
      ...rest
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        className={clsx(
          "inline-flex items-center justify-center rounded-lg font-medium",
          "transition-[background-color,border-color,color,box-shadow,transform] duration-150",
          "active:translate-y-px disabled:cursor-not-allowed",
          sizeClasses[size],
          variantClasses[variant],
          className
        )}
        {...rest}
      >
        {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : iconLeft}
        {children}
        {!isLoading && iconRight}
      </button>
    );
  }
);
Button.displayName = "Button";
