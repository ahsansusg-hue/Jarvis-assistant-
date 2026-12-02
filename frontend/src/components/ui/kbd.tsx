import * as React from "react";
import { cn } from "@/lib/utils";

export const Kbd = React.forwardRef<
  HTMLElement,
  React.HTMLAttributes<HTMLElement>
>(({ className, ...props }, ref) => (
  <kbd
    ref={ref}
    className={cn(
      "inline-flex h-4 min-w-4 items-center justify-center rounded-none border border-struct bg-panel-recessed px-1 font-mono text-[9px] font-medium uppercase tracking-[0.06em] text-[var(--hud-ink-secondary)] tabular-nums",
      className
    )}
    {...props}
  />
));
Kbd.displayName = "Kbd";

export const KbdGroup: React.FC<React.HTMLAttributes<HTMLSpanElement>> = ({
  className,
  ...props
}) => (
  <span
    className={cn("inline-flex items-center gap-1", className)}
    {...props}
  />
);
