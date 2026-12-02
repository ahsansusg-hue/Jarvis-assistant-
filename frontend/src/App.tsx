import React, { useCallback, useEffect, useState } from "react";
import { DiagnosticsModal } from "@/components/DiagnosticsModal";
import { TelemetryCommandPanel } from "@/components/TelemetryCommandPanel";
import { TopNavBar } from "@/components/TopNavBar";
import { CadCoreViewport } from "@/components/viewport/CadCoreViewport";
import { ModeProvider, useModeColor } from "@/context/ModeContext";
import { useJarvisSocket } from "@/hooks/useJarvisSocket";
import { cn } from "@/lib/utils";
import type { CoreGeometry, StackState } from "@/types/jarvis";

const HudWorkspace: React.FC = () => {
  const { mode, setMode } = useModeColor();
  const [coreGeometry, setCoreGeometry] = useState<CoreGeometry>("sphere");
  const [stackState, setStackState] = useState<StackState>("locked");
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState<boolean>(false);
  const [showCallouts, setShowCallouts] = useState<boolean>(false);

  const {
    connectionState,
    wsUrl,
    settings,
    tasks,
    telemetry,
    logs,
    isSpeaking,
    isListening,
    audioAmplitude,
    switchMode,
    toggleMic,
    updateSettings,
    toggleTaskStatus,
    addTask,
    unloadVram,
    sendCommand,
    appendLog,
  } = useJarvisSocket({
    activeMode: mode,
    onModeSync: setMode,
  });

  const handleToggleGeometry = useCallback(() => {
    setCoreGeometry((prev) => {
      const next: CoreGeometry = prev === "sphere" ? "reactor" : "sphere";
      appendLog(
        "SYS",
        `CORE GEOMETRY -> ${next === "sphere" ? "GEODESIC-1280 SPHERE" : "AXIAL ARC REACTOR"}`
      );
      return next;
    });
  }, [appendLog]);

  const handleToggleStack = useCallback(() => {
    setStackState((prev) => {
      const next: StackState = prev === "locked" ? "exploded" : "locked";
      if (next === "exploded" && coreGeometry === "sphere") {
        setCoreGeometry("reactor");
        appendLog(
          "SYS",
          "AXIAL STACK -> EXPLODED // SWITCHED CORE TO 5-PART ARC REACTOR"
        );
      } else {
        appendLog("SYS", `AXIAL STACK -> ${next.toUpperCase()}`);
      }
      return next;
    });
  }, [appendLog, coreGeometry]);

  const handleToggleCallouts = useCallback(() => {
    setShowCallouts((prev) => {
      const next = !prev;
      appendLog(
        "SYS",
        next
          ? `RADIAL TASK CALLOUTS PINNED (${tasks.length} TASKS)`
          : "RADIAL TASK CALLOUTS HIDDEN"
      );
      return next;
    });
  }, [appendLog, tasks.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (isInput) return;

      if (e.key === "Tab") {
        e.preventDefault();
        handleToggleGeometry();
      } else if (e.key === "e" || e.key === "E") {
        e.preventDefault();
        handleToggleStack();
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMic();
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        setPanelOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleToggleGeometry, handleToggleStack, toggleMic]);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#060911] text-[#D8E2EE]">
      <TopNavBar
        coreGeometry={coreGeometry}
        stackState={stackState}
        isListening={isListening}
        panelOpen={panelOpen}
        connectionState={connectionState}
        onModeChange={switchMode}
        onToggleGeometry={handleToggleGeometry}
        onToggleStack={handleToggleStack}
        onToggleMic={toggleMic}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
        onTogglePanel={() => setPanelOpen((prev) => !prev)}
      />

      {/* Responsive Split Workspace:
          Desktop (lg+): 70% CAD Viewport / 30% Telemetry & Command Panel
          Mobile/Tablet (<lg): Stacked CAD Viewport above collapsible Telemetry Panel */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <section
          className={cn(
            "min-h-0 min-w-0 flex-1 p-1.5 sm:p-2",
            panelOpen ? "h-[54%] lg:h-full lg:w-[70%]" : "h-full w-full"
          )}
        >
          <CadCoreViewport
            coreGeometry={coreGeometry}
            stackState={stackState}
            tasks={tasks}
            isSpeaking={isSpeaking}
            isListening={isListening}
            audioAmplitude={audioAmplitude}
            connectionState={connectionState}
            showReticle={settings.show_reticle}
            showBrackets={settings.show_brackets}
            showCallouts={showCallouts}
            onToggleCallouts={handleToggleCallouts}
            onToggleTask={toggleTaskStatus}
          />
        </section>

        {panelOpen && (
          <section className="h-[46%] min-h-0 w-full shrink-0 lg:h-full lg:w-[30%] lg:min-w-[320px] lg:max-w-[480px]">
            <TelemetryCommandPanel
              telemetry={telemetry}
              logs={logs}
              tasks={tasks}
              connectionState={connectionState}
              showCallouts={showCallouts}
              onSendCommand={sendCommand}
              onToggleTask={toggleTaskStatus}
              onAddTask={addTask}
              onToggleCallouts={handleToggleCallouts}
            />
          </section>
        )}
      </main>

      <DiagnosticsModal
        open={diagnosticsOpen}
        onOpenChange={setDiagnosticsOpen}
        telemetry={telemetry}
        settings={settings}
        wsUrl={wsUrl}
        isConnected={connectionState === "connected"}
        onSaveSettings={updateSettings}
        onUnloadVram={unloadVram}
      />
    </div>
  );
};

export function App() {
  return (
    <ModeProvider initialMode="Normal">
      <HudWorkspace />
    </ModeProvider>
  );
}

export default App;
