import * as React from "react";
import { cn } from "@/lib/utils";

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "hud-theme-transition flex h-9 w-full rounded-none border border-struct bg-panel-recessed px-2.5 text-[11px] text-foreground tabular-nums placeholder:text-[var(--hud-ink-muted)] focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 lg:h-8",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";
