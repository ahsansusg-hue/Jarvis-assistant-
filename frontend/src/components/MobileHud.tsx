import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { MODE_DEFINITIONS, MODE_ORDER, useModeColor } from "@/context/ModeContext";
import { cn } from "@/lib/utils";
import type {
  ConnectionState,
  JarvisMode,
  JarvisTask,
  LogEntry,
  LogLevel,
  RegisteredDevice,
  SystemTelemetry,
  TargetDevice,
} from "@/types/jarvis";

type MobileTab = "console" | "tasks" | "system";

interface MobileHudProps {
  connectionState: ConnectionState;
  telemetry: SystemTelemetry;
  tasks: JarvisTask[];
  logs: LogEntry[];
  isListening: boolean;
  devices: RegisteredDevice[];
  localDeviceId: string;
  targetDevice: TargetDevice;
  onTargetDeviceChange: (target: TargetDevice) => void;
  onModeChange: (mode: JarvisMode) => void;
  onToggleMic: () => void;
  onSendCommand: (text: string) => void;
  onToggleTask: (taskId: number) => void;
  onAddTask: (title: string) => void;
}

function levelColorClass(level: LogLevel): string {
  switch (level) {
    case "JRV":
      return "text-primary";
    case "MOD":
      return "text-status-warn";
    case "ERR":
      return "text-status-crit";
    default:
      return "text-[var(--hud-ink-muted)]";
  }
}

export const MobileHud: React.FC<MobileHudProps> = ({
  connectionState,
  telemetry,
  tasks,
  logs,
  isListening,
  devices,
  localDeviceId,
  targetDevice,
  onTargetDeviceChange,
  onModeChange,
  onToggleMic,
  onSendCommand,
  onToggleTask,
  onAddTask,
}) => {
  const { mode, palette } = useModeColor();
  const [activeTab, setActiveTab] = useState<MobileTab>("console");
  const [command, setCommand] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const logEndRef = useRef<HTMLDivElement>(null);

  const dedupedLogs = useMemo(() => {
    const out: LogEntry[] = [];
    for (const entry of logs) {
      const prev = out[out.length - 1];
      if (prev && prev.message === entry.message) {
        const dtMs = Math.abs((entry.createdAtMs ?? 0) - (prev.createdAtMs ?? 0));
        if (dtMs <= 1000) continue;
      }
      out.push(entry);
    }
    return out;
  }, [logs]);

  useEffect(() => {
    if (activeTab === "console") {
      logEndRef.current?.scrollIntoView({ behavior: "auto" });
    }
  }, [dedupedLogs.length, activeTab]);

  const handleCommandSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = command.trim();
    if (!clean) return;
    onSendCommand(clean);
    setCommand("");
  };

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskTitle.trim();
    if (!clean) return;
    onAddTask(clean);
    setNewTaskTitle("");
  };

  const vramPercent =
    telemetry.vramUsedGb !== null &&
    telemetry.vramTotalGb !== null &&
    telemetry.vramTotalGb > 0
      ? (telemetry.vramUsedGb / telemetry.vramTotalGb) * 100
      : (telemetry.gpuPercent ?? 0);

  const openTasks = tasks.filter((t) => t.status !== "completed").length;
  const peerOptions = useMemo(
    () =>
      devices.filter(
        (d) => !localDeviceId || d.device_id !== localDeviceId
      ),
    [devices, localDeviceId]
  );
  const activeTargetLabel = useMemo(() => {
    if (!targetDevice || targetDevice === "auto") return "AUTO";
    if (targetDevice === "local") return "LOCAL";
    if (targetDevice === "desktop") return "DESKTOP";
    if (targetDevice === "mobile") return "MOBILE";
    const found = devices.find((d) => d.device_id === targetDevice);
    return (found?.name || targetDevice).toUpperCase();
  }, [devices, targetDevice]);

  const cycleHeaderTarget = () => {
    const order: TargetDevice[] = ["auto", "desktop", "local"];
    const idx = order.indexOf(targetDevice || "auto");
    const next = order[(idx + 1) % order.length];
    onTargetDeviceChange(next);
  };

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-canvas text-foreground lg:hidden">
      {/* Single h-11 Top Bar with safe-area top inset */}
      <header className="flex min-h-11 shrink-0 items-center justify-between border-b border-struct bg-panel px-3 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center gap-2">
          <span
            className="hud-theme-transition size-1.5 shrink-0 bg-primary"
            aria-hidden="true"
          />
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground tabular-nums">
            JARVIS
          </span>
        </div>

        <Badge variant="outline" className="border-struct bg-panel-recessed">
          {palette.label}
        </Badge>

        <span
          className={cn(
            "seedance-status-pill",
            connectionState !== "connected" && "seedance-status-pill-offline"
          )}
        >
          {connectionState === "connected"
            ? "AVAILABLE"
            : connectionState === "connecting"
              ? "CONNECTING"
              : "OFFLINE"}
        </span>
      </header>

      {/* Main Full-Height Tab Viewport */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeTab === "console" && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex h-7 shrink-0 items-center justify-between border-b border-struct bg-panel-recessed px-3 text-[9px] uppercase tracking-[0.14em] text-[var(--hud-ink-muted)] tabular-nums">
              <span className="font-semibold text-[var(--hud-ink-secondary)]">
                EVENT LOG
              </span>
              <button
                type="button"
                onClick={cycleHeaderTarget}
                aria-label="Cycle command routing target"
                className="max-w-[60%] truncate border border-struct bg-panel px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-foreground active:bg-panel-elevated"
              >
                TARGET: {activeTargetLabel}
              </button>
            </div>

            <ScrollArea className="min-h-0 flex-1 bg-canvas px-3 py-2.5">
              <div className="flex flex-col gap-2 text-[12px] leading-snug">
                {dedupedLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className={cn(
                      "flex items-baseline gap-2 border-l border-struct pl-2",
                      (entry.level === "CMD" || entry.level === "JRV") && "hud-log-entry"
                    )}
                  >
                    <span className="shrink-0 text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
                      {entry.timestamp}
                    </span>
                    <span
                      className={cn(
                        "w-7 shrink-0 text-[9px] font-semibold uppercase tracking-[0.08em]",
                        levelColorClass(entry.level)
                      )}
                    >
                      {entry.level}
                    </span>
                    <div className="min-w-0 flex-1 break-words text-foreground">
                      <span>{entry.message}</span>
                      {entry.actionUrl && (
                        <a
                          href={entry.actionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex w-fit items-center border border-primary bg-panel px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-primary"
                        >
                          {entry.actionLabel || "OPEN LINK"}
                        </a>
                      )}
                    </div>
                  </div>
                ))}
                <div ref={logEndRef} />
              </div>
            </ScrollArea>

            {/* Sticky CMD Input + MIC */}
            <form
              onSubmit={handleCommandSubmit}
              className="flex shrink-0 items-stretch gap-1.5 border-t border-struct bg-panel p-2.5"
            >
              <InputGroup className="h-10 flex-1">
                <InputGroupAddon>
                  <InputGroupText className="text-[var(--hud-ink-secondary)]">
                    CMD
                  </InputGroupText>
                </InputGroupAddon>
                <InputGroupInput
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="status, mode gaming, open code..."
                  aria-label="Mobile command input"
                />
                <InputGroupAddon align="inline-end" className="p-0">
                  <InputGroupButton
                    type="submit"
                    variant="outline"
                    size="sm"
                    className="border-b-2 border-b-primary bg-panel px-2.5 text-foreground"
                  >
                    EXECUTE
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>

              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={onToggleMic}
                aria-label="Toggle voice capture"
                className={cn(
                  "size-10 shrink-0",
                  isListening &&
                    "border-status-ok bg-panel-elevated text-status-ok"
                )}
              >
                {isListening ? <Mic /> : <MicOff />}
              </Button>
            </form>
          </div>
        )}

        {activeTab === "tasks" && (
          <div className="flex min-h-0 flex-1 flex-col bg-canvas">
            <div className="flex h-8 shrink-0 items-center justify-between border-b border-struct bg-panel-recessed px-3 text-[10px] uppercase tracking-[0.14em] tabular-nums">
              <span className="font-semibold text-foreground">TASKS</span>
              <span className="text-[var(--hud-ink-muted)]">
                {String(openTasks).padStart(2, "0")} OPEN /{" "}
                {String(tasks.length).padStart(2, "0")} TOTAL
              </span>
            </div>

            <form
              onSubmit={handleTaskSubmit}
              className="shrink-0 border-b border-struct bg-panel p-2.5"
            >
              <InputGroup className="h-9">
                <InputGroupInput
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Add task to tasks.json..."
                />
                <InputGroupAddon align="inline-end" className="p-0">
                  <InputGroupButton type="submit" variant="outline" size="sm">
                    <Plus data-icon="inline-start" />
                    <span>ADD</span>
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </form>

            <ScrollArea className="min-h-0 flex-1 px-3 py-2.5">
              {tasks.length === 0 ? (
                <div className="border border-dashed border-struct py-6 text-center text-[10px] uppercase tracking-[0.12em] text-[var(--hud-ink-muted)]">
                  NO TASKS IN QUEUE
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  {tasks.map((task) => {
                    const done = task.status === "completed";
                    return (
                      <div
                        key={task.id}
                        className="flex min-h-10 items-center gap-2.5 border border-struct bg-panel px-2.5 py-2 text-left text-[12px]"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleTask(task.id)}
                          aria-label={`Toggle task ${task.id}`}
                          className={cn(
                            "hud-theme-transition inline-flex size-3.5 shrink-0 items-center justify-center border",
                            done
                              ? "border-[#52525B] bg-panel-recessed"
                              : "border-primary bg-transparent"
                          )}
                        >
                          {done && (
                            <span className="size-1.5 bg-[var(--hud-ink-muted)]" />
                          )}
                        </button>
                        <span className="text-[10px] text-[var(--hud-ink-muted)] tabular-nums">
                          {String(task.id).padStart(2, "0")}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 flex-1 break-words",
                            done
                              ? "text-[var(--hud-ink-muted)] line-through"
                              : "text-foreground"
                          )}
                        >
                          {task.title}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </div>
        )}

        {activeTab === "system" && (
          <ScrollArea className="min-h-0 flex-1 bg-canvas p-3">
            <div className="flex flex-col gap-3">
              {/* 4 Telemetry Cards */}
              <div className="grid grid-cols-2 gap-2">
                <Card>
                  <CardContent className="flex flex-col gap-1.5 p-2.5">
                    <span className="text-[9px] uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
                      CPU LOAD
                    </span>
                    <span className="text-xl font-semibold text-foreground tabular-nums">
                      {telemetry.cpuPercent.toFixed(0)}%
                    </span>
                    <Progress
                      value={telemetry.cpuPercent}
                      className="h-[2px] border-0 bg-[#18181B]"
                    />
                    <span className="truncate text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
                      {telemetry.cpuCores}C · {telemetry.cpuFreqMhz} MHZ
                    </span>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="flex flex-col gap-1.5 p-2.5">
                    <span className="text-[9px] uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
                      SYS RAM
                    </span>
                    <span className="text-xl font-semibold text-foreground tabular-nums">
                      {telemetry.ramUsedGb.toFixed(1)} GB
                    </span>
                    <Progress
                      value={telemetry.ramPercent}
                      className="h-[2px] border-0 bg-[#18181B]"
                    />
                    <span className="truncate text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
                      {telemetry.ramPercent.toFixed(1)}% /{" "}
                      {telemetry.ramTotalGb.toFixed(0)} GB
                    </span>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="flex flex-col gap-1.5 p-2.5">
                    <span className="text-[9px] uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
                      GPU / VRAM
                    </span>
                    <span className="text-xl font-semibold text-foreground tabular-nums">
                      {telemetry.gpuPercent !== null
                        ? `${telemetry.gpuPercent.toFixed(0)}%`
                        : "--"}
                    </span>
                    <Progress
                      value={vramPercent}
                      className="h-[2px] border-0 bg-[#18181B]"
                    />
                    <span className="truncate text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
                      {telemetry.vramUsedGb !== null &&
                      telemetry.vramTotalGb !== null
                        ? `${telemetry.vramUsedGb.toFixed(1)} / ${telemetry.vramTotalGb.toFixed(1)} GB`
                        : telemetry.gpuName}
                    </span>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="flex flex-col gap-1.5 p-2.5">
                    <span className="text-[9px] uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
                      DISK USAGE
                    </span>
                    <span className="text-xl font-semibold text-foreground tabular-nums">
                      {telemetry.diskUsedGb.toFixed(0)} GB
                    </span>
                    <Progress
                      value={telemetry.diskPercent}
                      className="h-[2px] border-0 bg-[#18181B]"
                    />
                    <span className="truncate text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
                      {telemetry.diskPercent.toFixed(1)}% /{" "}
                      {telemetry.diskTotalGb.toFixed(0)} GB
                    </span>
                  </CardContent>
                </Card>
              </div>

              <Separator />

              {/* 4 Mode Switcher Buttons */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
                  OPERATIONAL MODE
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {MODE_ORDER.map((m) => {
                    const active = mode === m;
                    return (
                      <Button
                        key={m}
                        type="button"
                        variant={active ? "default" : "outline"}
                        size="sm"
                        className="h-10"
                        onClick={() => onModeChange(m)}
                      >
                        {MODE_DEFINITIONS[m].label}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <Separator />

              {/* Dynamic Target Selector: AUTO / DESKTOP / LOCAL + Registered Peers */}
              <div className="flex flex-col gap-1.5">
                <span className="truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
                  TARGET: {activeTargetLabel}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["auto", "desktop", "local"] as TargetDevice[]).map((opt) => (
                    <Button
                      key={opt}
                      type="button"
                      variant="outline"
                      size="sm"
                      className={cn(
                        "h-9",
                        (targetDevice || "auto") === opt &&
                          "border-primary bg-panel-elevated text-primary"
                      )}
                      onClick={() => onTargetDeviceChange(opt)}
                    >
                      {opt.toUpperCase()}
                    </Button>
                  ))}
                </div>
                {peerOptions.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {peerOptions.map((peer) => {
                      const selected = targetDevice === peer.device_id;
                      return (
                        <Button
                          key={peer.device_id}
                          type="button"
                          variant="outline"
                          size="sm"
                          className={cn(
                            "h-9 truncate",
                            selected &&
                              "border-primary bg-panel-elevated text-primary"
                          )}
                          onClick={() => onTargetDeviceChange(peer.device_id)}
                        >
                          <span className="truncate">
                            {peer.name.toUpperCase()}
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </ScrollArea>
        )}
      </main>

      {/* Bottom 3-Tab Bar with safe-area bottom inset */}
      <nav
        aria-label="Mobile HUD navigation"
        className="grid min-h-12 shrink-0 grid-cols-3 border-t border-struct bg-panel pb-[env(safe-area-inset-bottom)]"
      >
        {(
          [
            { id: "console", label: "CONSOLE" },
            { id: "tasks", label: "TASKS" },
            { id: "system", label: "SYSTEM" },
          ] as Array<{ id: MobileTab; label: string }>
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              data-active={active}
              className={cn(
                "hud-theme-transition hud-nav-tab relative flex items-center justify-center border-r border-struct text-[10px] font-semibold uppercase tracking-[0.14em] last:border-r-0",
                active
                  ? "bg-panel-elevated text-primary"
                  : "text-[var(--hud-ink-muted)] hover:text-foreground"
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
