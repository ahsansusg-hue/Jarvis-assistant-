import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const hudButtonStyles = cva(
  "hud-theme-transition inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-none border text-[11px] font-medium uppercase tracking-[0.08em] tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-[var(--hud-accent)] disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        default:
          "border-[var(--hud-accent)] bg-[var(--hud-accent)] text-[#060911] hover:opacity-90",
        outline:
          "border-[var(--hud-hairline)] bg-[#080D18] text-[#D8E2EE] hover:border-[var(--hud-accent)] hover:text-[var(--hud-accent)]",
        secondary:
          "border-[var(--hud-hairline-dim)] bg-[#0A101D] text-[#D8E2EE] hover:border-[var(--hud-hairline)]",
        ghost:
          "border-transparent bg-transparent text-[#7D8DA3] hover:border-[var(--hud-hairline-dim)] hover:bg-[#0A101D] hover:text-[#D8E2EE]",
        danger:
          "border-[#EF4444]/60 bg-[#080D18] text-[#EF4444] hover:bg-[#EF4444] hover:text-[#060911]",
      },
      size: {
        default: "h-8 px-3",
        sm: "h-7 px-2.5 text-[10px]",
        lg: "h-9 px-4",
        icon: "h-8 w-8 p-0",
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
