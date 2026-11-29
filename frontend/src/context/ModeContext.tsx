import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { hexToRgb, lerpHex } from "@/lib/utils";
import type { JarvisMode, ModePalette } from "@/types/jarvis";

export const MODE_DEFINITIONS: Record<
  JarvisMode,
  { accent: string; label: string; code: string }
> = {
  Normal: {
    accent: "#00E5FF",
    label: "NORMAL",
    code: "STD-OPS",
  },
  Gaming: {
    accent: "#FF7A00",
    label: "GAMING",
    code: "MAX-FPS",
  },
  Productivity: {
    accent: "#00FF9D",
    label: "PRODUCTIVITY",
    code: "CAD-ENG",
  },
  Batla: {
    accent: "#B829FF",
    label: "BATLA",
    code: "GATE-UV",
  },
};

export const MODE_ORDER: JarvisMode[] = [
  "Normal",
  "Gaming",
  "Productivity",
  "Batla",
];

function buildModePalette(mode: JarvisMode): ModePalette {
  const def = MODE_DEFINITIONS[mode];
  const accent = def.accent;
  const [r, g, b] = hexToRgb(accent);

  return {
    mode,
    label: def.label,
    code: def.code,
    accent,
    accentRgb: `${r}, ${g}, ${b}`,
    bright: lerpHex(accent, "#E6F4F8", 0.35),
    hairline: lerpHex("#060911", accent, 0.34),
    hairlineDim: lerpHex("#060911", accent, 0.16),
    surface: "#080D18",
    surfaceElevated: "#0A101D",
  };
}

interface ModeContextValue {
  mode: JarvisMode;
  palette: ModePalette;
  setMode: (mode: JarvisMode) => void;
}

const ModeContext = createContext<ModeContextValue | null>(null);

export const ModeProvider: React.FC<{
  initialMode?: JarvisMode;
  children: React.ReactNode;
}> = ({ initialMode = "Normal", children }) => {
  const [mode, setMode] = useState<JarvisMode>(initialMode);

  const palette = useMemo(() => buildModePalette(mode), [mode]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--hud-accent", palette.accent);
    root.style.setProperty("--hud-accent-rgb", palette.accentRgb);
    root.style.setProperty("--hud-bright", palette.bright);
    root.style.setProperty("--hud-hairline", palette.hairline);
    root.style.setProperty("--hud-hairline-dim", palette.hairlineDim);
    root.style.setProperty("--hud-surface", palette.surface);
    root.style.setProperty("--hud-surface-elevated", palette.surfaceElevated);
  }, [palette]);

  const value = useMemo(() => ({ mode, palette, setMode }), [mode, palette]);

  return <ModeContext.Provider value={value}>{children}</ModeContext.Provider>;
};

export function useModeColor(): ModeContextValue {
  const ctx = useContext(ModeContext);
  if (!ctx) {
    throw new Error("useModeColor must be used inside ModeProvider");
  }
  return ctx;
}
