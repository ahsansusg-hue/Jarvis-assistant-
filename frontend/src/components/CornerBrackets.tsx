import type { CSSProperties, FC } from "react";
import { cn } from "@/lib/utils";

type CornerBracketsProps = {
  armSize?: number;
  inset?: number;
  strokeColor?: string;
  className?: string;
};

export const CornerBrackets: FC<CornerBracketsProps> = ({
  armSize = 14,
  inset = 0,
  strokeColor = "var(--hud-accent)",
  className,
}) => {
  const baseStyle: CSSProperties = {
    width: `${armSize}px`,
    height: `${armSize}px`,
    borderColor: strokeColor,
  };

  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 z-20", className)}
    >
      <span
        className="hud-theme-transition absolute border-l border-t"
        style={{ ...baseStyle, top: `${inset}px`, left: `${inset}px` }}
      />
      <span
        className="hud-theme-transition absolute border-r border-t"
        style={{ ...baseStyle, top: `${inset}px`, right: `${inset}px` }}
      />
      <span
        className="hud-theme-transition absolute border-b border-l"
        style={{ ...baseStyle, bottom: `${inset}px`, left: `${inset}px` }}
      />
      <span
        className="hud-theme-transition absolute border-b border-r"
        style={{ ...baseStyle, bottom: `${inset}px`, right: `${inset}px` }}
      />
    </div>
  );
};
