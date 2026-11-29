import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeStyles = cva(
  "hud-theme-transition inline-flex items-center rounded-none border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] tabular-nums",
  {
    variants: {
      variant: {
        active:
          "border-[var(--hud-accent)] bg-[var(--hud-accent)] text-[#060911]",
        outline:
          "border-[var(--hud-hairline)] bg-[#060911] text-[var(--hud-accent)]",
        muted:
          "border-[var(--hud-hairline-dim)] bg-[#0A101D] text-[#7D8DA3]",
        alert:
          "border-[#EF4444] bg-[#080D18] text-[#EF4444]",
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
