import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { hexToRgb, lerpHex } from "@/lib/utils";
import type { JarvisMode, ModePalette } from "@/types/jarvis";

interface ModeSwatchDef {
  label: string;
  code: string;
  themeTitle: string;
  shadowDeep: string;
  ambient: string;
  mid: string;
  midAlt: string;
  accent: string;
  accentInk: string;
  specular: string;
  delta: string;
}

export const MODE_DEFINITIONS: Record<JarvisMode, ModeSwatchDef> = {
  Normal: {
    label: "NORMAL",
    code: "GLACIAL-01",
    themeTitle: "GLACIAL CYAN",
    shadowDeep: "#011C40",
    ambient: "#023859",
    mid: "#26658C",
    midAlt: "#26658C",
    accent: "#54ACBF",
    accentInk: "#0A0A0B",
    specular: "#A7EBF2",
    delta: "#22C55E",
  },
  Gaming: {
    label: "GAMING",
    code: "EMBER-02",
    themeTitle: "CRIMSON EMBER",
    shadowDeep: "#181A2F",
    ambient: "#54162B",
    mid: "#37415C",
    midAlt: "#242E49",
    accent: "#B4182D",
    accentInk: "#FAFAFA",
    specular: "#FDA481",
    delta: "#FDA481",
  },
  Productivity: {
    label: "PRODUCTIVITY",
    code: "MONO-03",
    themeTitle: "EDITORIAL MONO",
    shadowDeep: "#0A0A0B",
    ambient: "#18181B",
    mid: "#27272A",
    midAlt: "#3F3F46",
    accent: "#E4E4E7",
    accentInk: "#0A0A0B",
    specular: "#FAFAFA",
    delta: "#22C55E",
  },
  Batla: {
    label: "BATLA",
    code: "ORCHID-04",
    themeTitle: "DUSK ORCHID",
    shadowDeep: "#0B1B32",
    ambient: "#0D1E4C",
    mid: "#26415E",
    midAlt: "#83A6CE",
    accent: "#C48CB3",
    accentInk: "#0A0A0B",
    specular: "#E5C9D7",
    delta: "#83A6CE",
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
  const [r, g, b] = hexToRgb(def.accent);

  return {
    mode,
    label: def.label,
    code: def.code,
    themeTitle: def.themeTitle,
    shadowDeep: def.shadowDeep,
    ambient: def.ambient,
    mid: def.mid,
    midAlt: def.midAlt,
    accent: def.accent,
    accentRgb: `${r}, ${g}, ${b}`,
    accentInk: def.accentInk,
    specular: def.specular,
    delta: def.delta,
    hairline: lerpHex("#222225", def.mid, 0.45),
    hairlineDim: lerpHex("#111113", def.ambient, 0.25),
    surface: "#111113",
    surfaceElevated: "#18181B",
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
  const [mode, setModeState] = useState<JarvisMode>(initialMode);

  const setMode = useCallback((nextMode: JarvisMode) => {
    setModeState((prev) => (prev === nextMode ? prev : nextMode));
  }, []);

  const palette = useMemo(() => buildModePalette(mode), [mode]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--hud-mode-shadow", palette.shadowDeep);
    root.style.setProperty("--hud-mode-ambient", palette.ambient);
    root.style.setProperty("--hud-mode-mid", palette.mid);
    root.style.setProperty("--hud-mode-mid-alt", palette.midAlt);
    root.style.setProperty("--hud-accent", palette.accent);
    root.style.setProperty("--hud-accent-rgb", palette.accentRgb);
    root.style.setProperty("--hud-ink-on-accent", palette.accentInk);
    root.style.setProperty("--hud-specular", palette.specular);
    root.style.setProperty("--hud-delta", palette.delta);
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
