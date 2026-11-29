import React from "react";
import {
  Activity,
  Box,
  Layers,
  Mic,
  MicOff,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MODE_DEFINITIONS, MODE_ORDER, useModeColor } from "@/context/ModeContext";
import type {
  ConnectionState,
  CoreGeometry,
  JarvisMode,
  StackState,
} from "@/types/jarvis";

interface TopNavBarProps {
  coreGeometry: CoreGeometry;
  stackState: StackState;
  isListening: boolean;
  panelOpen: boolean;
  connectionState: ConnectionState;
  onModeChange: (mode: JarvisMode) => void;
  onToggleGeometry: () => void;
  onToggleStack: () => void;
  onToggleMic: () => void;
  onOpenDiagnostics: () => void;
  onTogglePanel: () => void;
}

export const TopNavBar: React.FC<TopNavBarProps> = ({
  coreGeometry,
  stackState,
  isListening,
  panelOpen,
  connectionState,
  onModeChange,
  onToggleGeometry,
  onToggleStack,
  onToggleMic,
  onOpenDiagnostics,
  onTogglePanel,
}) => {
  const { mode, palette } = useModeColor();

  return (
    <header className="hud-theme-transition flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--hud-hairline)] bg-[#080D18] px-3">
      {/* Left: Identity badge + 4-mode shadcn Tabs */}
      <div className="flex items-center gap-3 overflow-x-auto">
        <div className="hud-theme-transition flex h-8 items-center gap-2 border border-[var(--hud-hairline)] bg-[#060911] px-2.5">
          <span
            className="hud-theme-transition h-2 w-2 shrink-0 bg-[var(--hud-accent)]"
            aria-hidden="true"
          />
          <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D8E2EE] tabular-nums">
            [JARVIS //{" "}
            <span className="hud-theme-transition text-[var(--hud-accent)]">
              {palette.label}
            </span>
            ]
          </span>
          <Badge variant="muted" className="hidden xl:inline-flex">
            {palette.code}
          </Badge>
        </div>

        <Tabs
          value={mode}
          onValueChange={(val) => onModeChange(val as JarvisMode)}
        >
          <TabsList aria-label="Operational modes">
            {MODE_ORDER.map((m) => (
              <TabsTrigger key={m} value={m}>
                {MODE_DEFINITIONS[m].label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {/* Right: Core geometry, Stack state, Mic toggle, Diagnostics modal, Panel toggle */}
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onToggleGeometry}
          title="Switch 3D Core Geometry (Tab)"
        >
          <Box className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
          <span>CORE: {coreGeometry === "sphere" ? "SPHERE" : "REACTOR"}</span>
        </Button>

        <Button
          type="button"
          variant={stackState === "exploded" ? "default" : "outline"}
          size="sm"
          onClick={onToggleStack}
          title="Toggle Axial Stack Separation (E)"
        >
          <Layers className="h-3.5 w-3.5" />
          <span>
            STACK: {stackState === "exploded" ? "EXPLODED" : "LOCKED"}
          </span>
        </Button>

        <Button
          type="button"
          variant={isListening ? "default" : "outline"}
          size="sm"
          onClick={onToggleMic}
          title="Toggle Voice Capture (M)"
        >
          {isListening ? (
            <Mic className="h-3.5 w-3.5" />
          ) : (
            <MicOff className="h-3.5 w-3.5 text-[#7D8DA3]" />
          )}
          <span>{isListening ? "MIC: LIVE" : "VOICE / MIC"}</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenDiagnostics}
          title="Open Hardware Diagnostics & Mode Configuration"
        >
          <Activity
            className={`h-3.5 w-3.5 ${
              connectionState === "connected"
                ? "text-[#00FF9D]"
                : "text-[var(--hud-accent)]"
            }`}
          />
          <span>TELEMETRY</span>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-7 w-7"
          onClick={onTogglePanel}
          title={panelOpen ? "Collapse Telemetry Panel (C)" : "Expand Telemetry Panel (C)"}
          aria-label="Toggle right telemetry panel"
        >
          {panelOpen ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
    </header>
  );
};
