import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeStyles = cva(
  "hud-theme-transition inline-flex items-center gap-1 rounded-none border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] tabular-nums",
  {
    variants: {
      variant: {
        active: "border-primary bg-primary text-primary-foreground",
        outline: "border-border bg-panel-recessed text-primary",
        muted:
          "border-struct bg-panel-recessed text-[var(--hud-ink-secondary)]",
        ok: "border-status-ok/40 bg-panel-recessed text-status-ok",
        warn: "border-status-warn/40 bg-panel-recessed text-status-warn",
        alert: "border-status-crit/50 bg-panel-recessed text-status-crit",
      },
    },
    defaultVariants: {
      variant: "outline",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeStyles> {}

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant,
  ...props
}) => (
  <span className={cn(badgeStyles({ variant }), className)} {...props} />
);
