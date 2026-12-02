import * as React from "react";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export const FieldSet = React.forwardRef<
  HTMLFieldSetElement,
  React.FieldsetHTMLAttributes<HTMLFieldSetElement>
>(({ className, ...props }, ref) => (
  <fieldset
    ref={ref}
    className={cn(
      "flex flex-col gap-2.5 border border-struct bg-panel-recessed p-3.5",
      className
    )}
    {...props}
  />
));
FieldSet.displayName = "FieldSet";

export const FieldLegend = React.forwardRef<
  HTMLLegendElement,
  React.HTMLAttributes<HTMLLegendElement>
>(({ className, ...props }, ref) => (
  <legend
    ref={ref}
    className={cn(
      "px-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-foreground tabular-nums",
      className
    )}
    {...props}
  />
));
FieldLegend.displayName = "FieldLegend";

export const FieldGroup: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  ...props
}) => (
  <div className={cn("flex flex-col gap-3", className)} {...props} />
);

export const Field = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    orientation?: "vertical" | "horizontal";
  }
>(({ className, orientation = "vertical", ...props }, ref) => (
  <div
    ref={ref}
    data-orientation={orientation}
    className={cn(
      "flex gap-1.5",
      orientation === "horizontal"
        ? "flex-row items-center justify-between gap-3"
        : "flex-col",
      className
    )}
    {...props}
  />
));
Field.displayName = "Field";

export const FieldLabel = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => (
  <label
    ref={ref}
    className={cn(
      "text-[9px] font-medium uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)] tabular-nums",
      className
    )}
    {...props}
  />
));
FieldLabel.displayName = "FieldLabel";

export const FieldDescription: React.FC<
  React.HTMLAttributes<HTMLParagraphElement>
> = ({ className, ...props }) => (
  <p
    className={cn(
      "text-[10px] text-[var(--hud-ink-muted)] tabular-nums",
      className
    )}
    {...props}
  />
);

export const FieldSeparator: React.FC<
  React.HTMLAttributes<HTMLDivElement>
> = ({ className, ...props }) => (
  <Separator className={cn("my-0.5", className)} {...props} />
);
