"use client";

import { clsx } from "clsx";
import {
  forwardRef,
  type InputHTMLAttributes,
  type LabelHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

const inputBase =
  "w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-heading outline-none placeholder:text-muted/80 transition-[border-color,box-shadow,background-color] duration-150 hover:border-border-2 focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted";

type FieldLabelProps = LabelHTMLAttributes<HTMLLabelElement> & {
  required?: boolean;
  hint?: string;
  children: ReactNode;
};

export function FieldLabel({
  required,
  hint,
  className,
  children,
  ...rest
}: FieldLabelProps) {
  return (
    <label
      className={clsx(
        "mb-1.5 flex items-baseline justify-between gap-2 text-xs font-medium text-body",
        className
      )}
      {...rest}
    >
      <span>
        {children}
        {required && <span className="ml-1 text-danger-text">*</span>}
      </span>
      {hint && <span className="text-[11px] font-normal text-muted">{hint}</span>}
    </label>
  );
}

type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
};

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ className, invalid, ...rest }, ref) => (
    <input
      ref={ref}
      className={clsx(
        inputBase,
        invalid && "border-danger-text/50 focus:border-danger-text focus:ring-danger-text/20",
        className
      )}
      {...rest}
    />
  )
);
TextInput.displayName = "TextInput";

type TextAreaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  invalid?: boolean;
};

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(
  ({ className, invalid, rows = 3, ...rest }, ref) => (
    <textarea
      ref={ref}
      rows={rows}
      className={clsx(
        inputBase,
        "resize-y leading-relaxed",
        invalid && "border-danger-text/50 focus:border-danger-text focus:ring-danger-text/20",
        className
      )}
      {...rest}
    />
  )
);
TextArea.displayName = "TextArea";

type SelectInputProps = SelectHTMLAttributes<HTMLSelectElement>;

export const SelectInput = forwardRef<HTMLSelectElement, SelectInputProps>(
  ({ className, children, ...rest }, ref) => (
    <select
      ref={ref}
      className={clsx(
        inputBase,
        "appearance-none bg-[image:linear-gradient(45deg,transparent_50%,var(--color-muted)_50%),linear-gradient(135deg,var(--color-muted)_50%,transparent_50%)] bg-[length:5px_5px,5px_5px] bg-[position:calc(100%-15px)_calc(50%-2px),calc(100%-10px)_calc(50%-2px)] bg-no-repeat pr-9",
        className
      )}
      {...rest}
    >
      {children}
    </select>
  )
);
SelectInput.displayName = "SelectInput";
