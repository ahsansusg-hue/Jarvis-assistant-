import * as React from "react";
import * as SwitchPrimitives from "@radix-ui/react-switch";
import { cn } from "@/lib/utils";

export const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    ref={ref}
    className={cn(
      "hud-theme-transition peer inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-none border border-[var(--hud-hairline)] bg-[#060911] p-0.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hud-accent)] disabled:cursor-not-allowed disabled:opacity-45 data-[state=checked]:border-[var(--hud-accent)] data-[state=checked]:bg-[#0A101D]",
      className
    )}
    {...props}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "hud-theme-transition pointer-events-none block h-3.5 w-3.5 rounded-none bg-[#5A6A80] transition-transform duration-150 data-[state=checked]:translate-x-5 data-[state=checked]:bg-[var(--hud-accent)] data-[state=unchecked]:translate-x-0"
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = "Switch";
