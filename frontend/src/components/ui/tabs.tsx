import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@/lib/utils";

export const Tabs = TabsPrimitive.Root;

export const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "hud-theme-transition inline-flex h-8 items-stretch rounded-none border border-[var(--hud-hairline)] bg-[#060911]",
      className
    )}
    {...props}
  />
));
TabsList.displayName = "TabsList";

export const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "hud-theme-transition inline-flex items-center justify-center whitespace-nowrap rounded-none border-r border-[var(--hud-hairline-dim)] px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6E7E94] tabular-nums last:border-r-0 hover:bg-[#0A101D] hover:text-[#D8E2EE] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--hud-accent)] data-[state=active]:bg-[var(--hud-accent)] data-[state=active]:text-[#060911]",
      className
    )}
    {...props}
  />
));
TabsTrigger.displayName = "TabsTrigger";

export const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn("mt-0 focus-visible:outline-none", className)}
    {...props}
  />
));
TabsContent.displayName = "TabsContent";
