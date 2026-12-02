import * as React from "react";
import { cn } from "@/lib/utils";

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: number | null;
  max?: number;
  indicatorClassName?: string;
}

export const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ className, value = 0, max = 100, indicatorClassName, ...props }, ref) => {
    const safeMax = max > 0 ? max : 100;
    const numeric = typeof value === "number" ? value : 0;
    const pct = Math.max(0, Math.min(100, (numeric / safeMax) * 100));

    return (
      <div
        ref={ref}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={Math.round(numeric)}
        className={cn(
          "relative h-1.5 w-full overflow-hidden rounded-none border border-struct bg-panel-recessed",
          className
        )}
        {...props}
      >
        <div
          className={cn(
            "hud-theme-transition h-full bg-primary transition-[width] duration-300",
            indicatorClassName
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    );
  }
);
Progress.displayName = "Progress";
