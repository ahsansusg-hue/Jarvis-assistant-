import React, { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export type ToastTone = "ok" | "warn" | "error";

export interface ToastMessage {
  id: string;
  text: string;
  tone?: ToastTone;
}

interface ToastHostProps {
  toast: ToastMessage | null;
}

/**
 * Lightweight, flat matte bottom-center toast (3000ms auto-dismiss).
 * Uses transform + opacity transitions only (zero glow, zero glassmorphism).
 */
export const ToastHost: React.FC<ToastHostProps> = ({ toast }) => {
  const [rendered, setRendered] = useState<ToastMessage | null>(toast);
  const [visible, setVisible] = useState<boolean>(Boolean(toast));

  useEffect(() => {
    if (toast) {
      setRendered(toast);
      const raf = window.requestAnimationFrame(() => {
        setVisible(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }

    setVisible(false);
    const hideTimer = window.setTimeout(() => {
      setRendered(null);
    }, 240);
    return () => window.clearTimeout(hideTimer);
  }, [toast]);

  if (!rendered) return null;

  const tone = rendered.tone ?? "ok";

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed bottom-28 left-1/2 z-50 -translate-x-1/2 pb-[env(safe-area-inset-bottom)] lg:bottom-5 lg:pb-0"
    >
      <div
        style={{
          transitionProperty: "transform, opacity",
          transitionDuration: "260ms",
          transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)",
          transform: visible ? "translateY(0) scale(1)" : "translateY(14px) scale(0.96)",
          opacity: visible ? 1 : 0,
        }}
        className="flex max-w-[90vw] items-center gap-2 border border-[#27272a] bg-[#09090b] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[#fafafa]"
      >
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 shrink-0",
            tone === "error"
              ? "bg-[#fca5a5]"
              : tone === "warn"
                ? "bg-[#a1a1aa]"
                : "bg-[#fafafa]"
          )}
        />
        <span className="truncate">{rendered.text}</span>
      </div>
    </div>
  );
};
