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
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MODE_DEFINITIONS, MODE_ORDER, useModeColor } from "@/context/ModeContext";
import { cn } from "@/lib/utils";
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
    <header className="hud-theme-transition flex shrink-0 flex-col gap-2 border-b border-struct bg-canvas px-2.5 py-2 lg:h-11 lg:flex-row lg:items-center lg:justify-between lg:gap-3 lg:px-3 lg:py-0">
      {/* Left: System Identifier + 4-Mode Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap lg:justify-start lg:gap-2.5">
        <div className="hud-theme-transition flex h-8 items-center gap-2.5 border border-struct bg-panel px-2.5">
          <span
            className="hud-theme-transition size-1.5 shrink-0 bg-primary"
            aria-hidden="true"
          />
          <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground tabular-nums">
            JARVIS
          </span>
          <Separator orientation="vertical" className="h-3.5" />
          <span className="hud-theme-transition whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.14em] text-[var(--hud-ink-secondary)] tabular-nums">
            {palette.code}
          </span>
        </div>

        <Tabs
          value={mode}
          onValueChange={(val) => onModeChange(val as JarvisMode)}
          className="max-w-full overflow-x-auto"
        >
          <TabsList aria-label="Operational modes">
            {MODE_ORDER.map((m) => (
              <TabsTrigger key={m} value={m} className="px-2.5 sm:px-3">
                {MODE_DEFINITIONS[m].label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {/* Right: Restrained Instrument Controls */}
      <div className="flex flex-wrap items-center justify-end gap-2 lg:flex-nowrap">
        <ButtonGroup>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleGeometry}
            title="Switch Core Geometry (Tab)"
          >
            <Box data-icon="inline-start" className="text-primary" />
            <span>{coreGeometry === "sphere" ? "SPHERE" : "REACTOR"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleStack}
            title="Toggle Stack Separation (E)"
            className={cn(
              stackState === "exploded" &&
                "border-primary bg-panel-elevated text-primary"
            )}
          >
            <Layers data-icon="inline-start" />
            <span>{stackState === "exploded" ? "EXPLODED" : "LOCKED"}</span>
          </Button>
        </ButtonGroup>

        <ButtonGroup>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleMic}
            title="Toggle Voice Capture (M)"
            className={cn(
              isListening &&
                "border-status-ok bg-panel-elevated text-status-ok"
            )}
          >
            {isListening ? (
              <Mic data-icon="inline-start" className="text-status-ok" />
            ) : (
              <MicOff
                data-icon="inline-start"
                className="text-[var(--hud-ink-muted)]"
              />
            )}
            <span>{isListening ? "MIC LIVE" : "MIC"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenDiagnostics}
            title="System Settings & Diagnostics"
          >
            <Activity
              data-icon="inline-start"
              className={cn(
                connectionState === "connected"
                  ? "text-status-ok"
                  : "text-[var(--hud-ink-muted)]"
              )}
            />
            <span>SYSTEM</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8 lg:size-7"
            onClick={onTogglePanel}
            title={panelOpen ? "Hide Panel (C)" : "Show Panel (C)"}
            aria-label="Toggle right telemetry panel"
          >
            {panelOpen ? <PanelRightClose /> : <PanelRightOpen />}
          </Button>
        </ButtonGroup>
      </div>
    </header>
  );
};