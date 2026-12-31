import React, { useCallback, useEffect, useState } from "react";
import { DiagnosticsModal } from "@/components/DiagnosticsModal";
import { FirstRunSetup } from "@/components/FirstRunSetup";
import { MobileHud } from "@/components/MobileHud";
import { TelemetryCommandPanel } from "@/components/TelemetryCommandPanel";
import { ToastHost } from "@/components/ToastHost";
import { TopNavBar } from "@/components/TopNavBar";
import { CadCoreViewport } from "@/components/viewport/CadCoreViewport";
import { ModeProvider, useModeColor } from "@/context/ModeContext";
import { useJarvisSocket } from "@/hooks/useJarvisSocket";
import {
  clearSetupQueryParam,
  hasCompletedSetup,
  isSetupForcedByUrl,
  resetLocalSetup,
} from "@/lib/localConfig";
import { resetBridgeLlmConfig } from "@/lib/llmPresets";
import { cn } from "@/lib/utils";
import type { CoreGeometry, JarvisSettings, StackState } from "@/types/jarvis";

const HudWorkspace: React.FC<{ onResetSetup: () => void }> = ({
  onResetSetup,
}) => {
  const { mode, setMode } = useModeColor();
  const [coreGeometry, setCoreGeometry] = useState<CoreGeometry>("sphere");
  const [stackState, setStackState] = useState<StackState>("locked");
  const [panelOpen, setPanelOpen] = useState<boolean>(true);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState<boolean>(false);
  const [showCallouts, setShowCallouts] = useState<boolean>(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const {
    connectionState,
    wsUrl,
    settings,
    tasks,
    telemetry,
    telemetryHistory,
    logs,
    isSpeaking,
    isListening,
    audioAmplitude,
    targetDevice,
    setTargetDevice,
    switchMode,
    toggleMic,
    updateSettings,
    toggleTaskStatus,
    addTask,
    unloadVram,
    sendCommand,
    appendLog,
    installedApps,
    requestApps,
    devices,
    localDeviceId,
    requestDevices,
    pingDevice,
    toast,
  } = useJarvisSocket({
    activeMode: mode,
    onModeSync: setMode,
  });

  const handleToggleGeometry = useCallback(() => {
    const next: CoreGeometry = coreGeometry === "sphere" ? "reactor" : "sphere";
    setCoreGeometry(next);
    appendLog(
      "SYS",
      `CORE: ${next === "sphere" ? "GEODESIC 1280" : "AXIAL REACTOR"}`
    );
  }, [appendLog, coreGeometry]);

  const handleToggleStack = useCallback(() => {
    const next: StackState = stackState === "locked" ? "exploded" : "locked";
    setStackState(next);
    if (next === "exploded" && coreGeometry === "sphere") {
      setCoreGeometry("reactor");
      appendLog("SYS", "STACK: EXPLODED (AXIAL REACTOR)");
    } else {
      appendLog("SYS", `STACK: ${next.toUpperCase()}`);
    }
  }, [appendLog, coreGeometry, stackState]);

  const handleToggleCallouts = useCallback(() => {
    const next = !showCallouts;
    setShowCallouts(next);
    appendLog(
      "SYS",
      next
        ? `TASK CALLOUTS PINNED (${tasks.length})`
        : "TASK CALLOUTS HIDDEN"
    );
  }, [appendLog, showCallouts, tasks.length]);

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

  if (!isDesktop) {
    return (
      <>
        <MobileHud
          connectionState={connectionState}
          telemetry={telemetry}
          tasks={tasks}
          logs={logs}
          isListening={isListening}
          devices={devices}
          localDeviceId={localDeviceId}
          targetDevice={targetDevice}
          onTargetDeviceChange={setTargetDevice}
          onModeChange={switchMode}
          onToggleMic={toggleMic}
          onSendCommand={sendCommand}
          onToggleTask={toggleTaskStatus}
          onAddTask={addTask}
        />
        <ToastHost toast={toast} />
      </>
    );
  }

  return (
    <div className="hidden h-dvh w-screen flex-col overflow-hidden bg-canvas text-foreground lg:flex">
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

      {/* Right above <main> in HudWorkspace (or inside TopNavBar) */}
<div className="flex items-center justify-between border-b border-zinc-800/80 bg-black px-4 py-2">
  <span className="font-mono text-[12px] uppercase tracking-[0.14em] text-zinc-400">
    J.A.R.V.I.S. · {mode}
  </span>
  <span
    className={cn(
      "seedance-status-pill",
      connectionState !== "connected" && "seedance-status-pill-offline"
    )}
  >
    {connectionState === "connected" ? "AVAILABLE" : connectionState.toUpperCase()}
  </span>
</div>
      {/* Responsive Split Workspace:
          Desktop (lg+): 70% CAD Viewport / 30% Telemetry & Command Panel
          Mobile/Tablet (<lg): Stacked CAD Viewport above collapsible Telemetry Panel */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
            <section
            className={cn(
              "min-h-[40vh] min-w-0 flex-1 p-1.5 sm:p-2 seedance-reveal hud-theme-transition",
              panelOpen ? "lg:h-full lg:w-[70%]" : "h-full w-full"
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
          <section className="max-h-[55vh] min-h-0 w-full shrink-0 overflow-y-auto seedance-reveal hud-theme-transition lg:h-full lg:max-h-none lg:w-[30%] lg:min-w-[320px] lg:max-w-[480px] lg:overflow-hidden">
            <TelemetryCommandPanel
              telemetry={telemetry}
              telemetryHistory={telemetryHistory}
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
        settings={settings as unknown as Record<string, unknown>}
        wsUrl={wsUrl}
        isConnected={connectionState === "connected"}
        installedApps={installedApps}
        onRequestApps={requestApps}
        devices={devices}
        localDeviceId={localDeviceId}
        onRequestDevices={requestDevices}
        onPingDevice={pingDevice}
        onSaveSettings={(next) => updateSettings(next as unknown as JarvisSettings)}
        onUnloadVram={unloadVram}
        onResetSetup={onResetSetup}
      />
      <ToastHost toast={toast} />
    </div>
  );
};

export function App() {
  const [setupComplete, setSetupComplete] = useState<boolean>(
    () => hasCompletedSetup() && !isSetupForcedByUrl()
  );

  const handleSetupComplete = () => {
    clearSetupQueryParam();
    setSetupComplete(true);
  };

  const handleResetSetup = () => {
    resetLocalSetup();
    void resetBridgeLlmConfig();
    setSetupComplete(false);
  };

  if (!setupComplete) {
    return (
      <ModeProvider initialMode="Normal">
        <FirstRunSetup onComplete={handleSetupComplete} />
      </ModeProvider>
    );
  }

  return (
    <ModeProvider initialMode="Normal">
      <HudWorkspace onResetSetup={handleResetSetup} />
    </ModeProvider>
  );
}

export default App;
