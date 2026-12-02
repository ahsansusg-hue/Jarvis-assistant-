import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const hudButtonStyles = cva(
  "hud-theme-transition inline-flex touch-manipulation items-center justify-center gap-1.5 whitespace-nowrap rounded-none border text-[10px] font-semibold uppercase tracking-[0.1em] tabular-nums outline-none focus-visible:z-10 focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "border-primary bg-primary text-primary-foreground hover:opacity-90",
        outline:
          "border-struct bg-panel text-foreground hover:border-primary hover:bg-panel-elevated hover:text-primary",
        secondary:
          "border-struct bg-panel-elevated text-[var(--hud-ink-secondary)] hover:border-border hover:text-foreground",
        ghost:
          "border-transparent bg-transparent text-[var(--hud-ink-secondary)] hover:border-struct hover:bg-panel-elevated hover:text-foreground",
        danger:
          "border-status-crit/50 bg-panel text-status-crit hover:bg-status-crit hover:text-primary-foreground",
      },
      size: {
        default: "h-9 px-3 lg:h-8",
        sm: "h-8 px-2.5 lg:h-7",
        lg: "h-10 px-4 lg:h-9",
        icon: "size-9 p-0 lg:size-8",
      },
    },
    defaultVariants: {
      variant: "outline",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof hudButtonStyles> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Element = asChild ? Slot : "button";
    return (
      <Element
        ref={ref}
        className={cn(hudButtonStyles({ variant, size }), className)}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";
