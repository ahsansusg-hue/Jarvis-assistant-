import * as React from "react";
import { cn } from "@/lib/utils";

export const Empty: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div
    className={cn(
      "flex flex-col items-center justify-center gap-1.5 border border-dashed border-struct bg-panel-recessed px-3 py-4 text-center",
      className
    )}
    {...props}
  />
);

export const EmptyHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div
    className={cn("flex flex-col items-center gap-1", className)}
    {...props}
  />
);

export const EmptyMedia: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div
    className={cn(
      "flex size-7 items-center justify-center border border-struct bg-panel text-[var(--hud-ink-muted)] [&_svg]:size-3.5",
      className
    )}
    {...props}
  />
);

export const EmptyTitle: React.FC<
  React.HTMLAttributes<HTMLParagraphElement>
> = ({ className, ...props }) => (
  <p
    className={cn(
      "text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)]",
      className
    )}
    {...props}
  />
);

export const EmptyDescription: React.FC<
  React.HTMLAttributes<HTMLParagraphElement>
> = ({ className, ...props }) => (
  <p
    className={cn("text-[10px] text-[var(--hud-ink-muted)]", className)}
    {...props}
  />
);
