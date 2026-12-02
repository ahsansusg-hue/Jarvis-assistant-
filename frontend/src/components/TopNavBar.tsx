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
import { ButtonGroup } from "@/components/ui/button-group";
import { Kbd } from "@/components/ui/kbd";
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
    <header className="hud-theme-transition flex shrink-0 flex-col gap-2 border-b border-struct bg-panel px-2.5 py-2 lg:h-12 lg:flex-row lg:items-center lg:justify-between lg:gap-3 lg:px-3 lg:py-0">
      {/* Left: System Status Identifier + 4-Mode shadcn Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-nowrap lg:justify-start lg:gap-2.5">
        <div className="hud-theme-transition flex h-9 items-center gap-2 border border-struct bg-panel-recessed px-2.5 lg:h-8">
          <span
            className="hud-theme-transition size-2 shrink-0 bg-primary"
            aria-hidden="true"
          />
          <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-[0.14em] text-foreground tabular-nums">
            JARVIS //{" "}
            <span className="hud-theme-transition text-primary">
              {palette.label}
            </span>
          </span>
          <Badge variant="muted" className="hidden xl:inline-flex">
            {palette.code}
          </Badge>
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

      {/* Right: Unified CAD Instrument ButtonGroups */}
      <div className="flex flex-wrap items-center justify-end gap-2 lg:flex-nowrap">
        <ButtonGroup>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onToggleGeometry}
            title="Switch 3D Core Geometry (Tab)"
          >
            <Box data-icon="inline-start" className="text-primary" />
            <span>{coreGeometry === "sphere" ? "SPHERE" : "REACTOR"}</span>
            <Kbd className="hidden sm:inline-flex">TAB</Kbd>
          </Button>

          <Button
            type="button"
            variant={stackState === "exploded" ? "default" : "outline"}
            size="sm"
            onClick={onToggleStack}
            title="Toggle Axial Stack Separation (E)"
          >
            <Layers data-icon="inline-start" />
            <span>{stackState === "exploded" ? "EXPLODED" : "LOCKED"}</span>
            <Kbd
              className={cn(
                "hidden sm:inline-flex",
                stackState === "exploded" &&
                  "border-primary-foreground/30 bg-transparent text-primary-foreground"
              )}
            >
              E
            </Kbd>
          </Button>
        </ButtonGroup>

        <ButtonGroup>
          <Button
            type="button"
            variant={isListening ? "default" : "outline"}
            size="sm"
            onClick={onToggleMic}
            title="Toggle Voice / Push-To-Talk Capture (M)"
          >
            {isListening ? (
              <Mic data-icon="inline-start" />
            ) : (
              <MicOff
                data-icon="inline-start"
                className="text-[var(--hud-ink-muted)]"
              />
            )}
            <span>{isListening ? "PTT: LIVE" : "VOICE / PTT"}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenDiagnostics}
            title="Open Hardware Diagnostics & Mode Configuration"
          >
            <Activity
              data-icon="inline-start"
              className={cn(
                connectionState === "connected"
                  ? "text-status-ok"
                  : "text-primary"
              )}
            />
            <span>TELEMETRY</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8 lg:size-7"
            onClick={onTogglePanel}
            title={
              panelOpen
                ? "Collapse Telemetry Panel (C)"
                : "Expand Telemetry Panel (C)"
            }
            aria-label="Toggle right telemetry panel"
          >
            {panelOpen ? <PanelRightClose /> : <PanelRightOpen />}
          </Button>
        </ButtonGroup>
      </div>
    </header>
  );
};
