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
        "hud-theme-transition flex h-8 w-full rounded-none border border-[var(--hud-hairline)] bg-[#060911] px-2.5 text-[12px] text-[#D8E2EE] tabular-nums placeholder:text-[#4D5D73] focus:border-[var(--hud-accent)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-45",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";
