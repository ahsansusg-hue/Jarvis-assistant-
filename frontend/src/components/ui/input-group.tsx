import * as React from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const InputGroup = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-slot="input-group"
    className={cn(
      "hud-theme-transition flex h-9 w-full items-stretch rounded-none border border-struct bg-panel-recessed focus-within:border-primary lg:h-8",
      className
    )}
    {...props}
  />
));
InputGroup.displayName = "InputGroup";

export const InputGroupAddon = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    align?: "inline-start" | "inline-end";
  }
>(({ className, align = "inline-start", ...props }, ref) => (
  <div
    ref={ref}
    data-align={align}
    className={cn(
      "flex shrink-0 items-center bg-panel px-2 text-[10px] font-medium uppercase tracking-[0.1em] text-[var(--hud-ink-muted)] tabular-nums",
      align === "inline-start" ? "border-r border-struct" : "border-l border-struct",
      className
    )}
    {...props}
  />
));
InputGroupAddon.displayName = "InputGroupAddon";

export const InputGroupText: React.FC<
  React.HTMLAttributes<HTMLSpanElement>
> = ({ className, ...props }) => (
  <span
    className={cn(
      "inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary",
      className
    )}
    {...props}
  />
);

export const InputGroupInput = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "min-w-0 flex-1 rounded-none border-0 bg-transparent px-2.5 text-[11px] text-foreground tabular-nums placeholder:text-[var(--hud-ink-muted)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-45",
      className
    )}
    {...props}
  />
));
InputGroupInput.displayName = "InputGroupInput";

export const InputGroupButton = React.forwardRef<
  HTMLButtonElement,
  ButtonProps
>(({ className, variant = "default", size = "sm", ...props }, ref) => (
  <Button
    ref={ref}
    variant={variant}
    size={size}
    className={cn("h-full border-0", className)}
    {...props}
  />
));
InputGroupButton.displayName = "InputGroupButton";
