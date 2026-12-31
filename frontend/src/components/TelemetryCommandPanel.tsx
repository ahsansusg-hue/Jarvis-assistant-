import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pin, Plus } from "lucide-react";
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
import type { TelemetryHistory } from "@/hooks/useJarvisSocket";
import { cn } from "@/lib/utils";
import type {
  ConnectionState,
  JarvisTask,
  LogEntry,
  LogLevel,
  SystemTelemetry,
} from "@/types/jarvis";

interface TelemetryCommandPanelProps {
  telemetry: SystemTelemetry;
  telemetryHistory: TelemetryHistory;
  logs: LogEntry[];
  tasks: JarvisTask[];
  connectionState: ConnectionState;
  showCallouts: boolean;
  onSendCommand: (text: string) => void;
  onToggleTask: (taskId: number) => void;
  onAddTask: (title: string) => void;
  onToggleCallouts: () => void;
}

interface EditorialMetricCardProps {
  label: string;
  heroValue: string;
  unit: string;
  subValue: string;
  percent: number | null;
  samples: number[];
}

const EditorialMetricCard: React.FC<EditorialMetricCardProps> = ({
  label,
  heroValue,
  unit,
  subValue,
  percent,
  samples,
}) => {
  const numeric = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const bars = samples.length >= 10 ? samples.slice(-10) : samples;
  const prev = bars.length >= 2 ? bars[bars.length - 2] : numeric;
  const delta = numeric - prev;
  const significantDelta = Math.abs(delta) >= 0.2;

  return (
    <Card className="border-struct bg-panel">
      <CardContent className="flex flex-col gap-2 p-2.5">
        <div className="flex items-center justify-between gap-1 text-[9px] font-medium uppercase tracking-[0.14em]">
          <span className="text-[var(--hud-ink-muted)]">{label}</span>
          <span
            className={cn(
              "tabular-nums",
              !significantDelta
                ? "text-[var(--hud-ink-muted)]"
                : delta > 0
                ? "text-[var(--hud-ink-secondary)]"
                : "text-delta"
            )}
          >
            {delta >= 0 ? "+" : ""}
            {delta.toFixed(1)}%
          </span>
        </div>

        <div className="flex items-baseline gap-1 tabular-nums">
          <span className="text-xl font-semibold text-foreground">{heroValue}</span>
          <span className="text-[9px] text-[var(--hud-ink-muted)]">{unit}</span>
        </div>

        <div className="flex h-8 items-end gap-1">
          {bars.map((val, idx) => {
            const isLatest = idx === bars.length - 1;
            const hPct = Math.max(12, Math.min(100, val));
            return (
              <span
                key={idx}
                className={cn(
                  "hud-theme-transition flex-1",
                  isLatest ? "bg-primary" : "bg-[#222227]"
                )}
                style={{ height: `${hPct}%` }}
              />
            );
          })}
        </div>

        <div className="flex flex-col gap-1">
          <Progress value={numeric} className="h-[2px] border-0 bg-[#18181B]" />
          <span className="truncate text-[9px] uppercase tracking-[0.08em] text-[var(--hud-ink-muted)] tabular-nums">
            {subValue}
          </span>
        </div>
      </CardContent>
    </Card>
  );
};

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

export const TelemetryCommandPanel: React.FC<TelemetryCommandPanelProps> = ({
  telemetry,
  telemetryHistory,
  logs,
  tasks,
  connectionState,
  showCallouts,
  onSendCommand,
  onToggleTask,
  onAddTask,
  onToggleCallouts,
}) => {
  const [command, setCommand] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [showTaskAdd, setShowTaskAdd] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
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
    logEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [dedupedLogs.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = command.trim();
    if (!trimmed) return;
    setHistory((prev) => [trimmed, ...prev.slice(0, 29)]);
    setHistoryIdx(-1);
    onSendCommand(trimmed);
    setCommand("");
  };

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskTitle.trim();
    if (!clean) return;
    onAddTask(clean);
    setNewTaskTitle("");
    setShowTaskAdd(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(history.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setCommand(history[nextIdx]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCommand("");
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCommand(history[nextIdx]);
      }
    }
  };

  const vramPercent =
    telemetry.vramUsedGb !== null &&
    telemetry.vramTotalGb !== null &&
    telemetry.vramTotalGb > 0
      ? (telemetry.vramUsedGb / telemetry.vramTotalGb) * 100
      : telemetry.gpuPercent;

  const openTasks = tasks.filter((t) => t.status !== "completed").length;
  const completedTasks = tasks.length - openTasks;

  return (
    <aside className="hud-theme-transition flex w-full flex-col border-t border-struct bg-canvas lg:h-full lg:border-l lg:border-t-0">
      {/* Section Header */}
      <div className="flex h-9 shrink-0 items-center justify-between bg-panel px-3">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-foreground">
          TELEMETRY
        </span>
        <span
          className={cn(
            "inline-flex items-center border border-struct bg-panel-recessed px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.12em] tabular-nums",
            connectionState === "connected"
              ? "text-status-ok"
              : "text-status-warn"
          )}
        >
          {connectionState === "connected" ? "LINK ACTIVE" : "STANDBY"}
        </span>
      </div>
      <Separator />

      {/* Hardware Telemetry Grid */}
      <div className="grid shrink-0 grid-cols-2 gap-3 p-2.5 sm:grid-cols-4 lg:grid-cols-2">
        <EditorialMetricCard
          label="CPU LOAD"
          heroValue={telemetry.cpuPercent.toFixed(0)}
          unit="%"
          subValue={`${telemetry.cpuCores}C · ${telemetry.cpuFreqMhz} MHZ`}
          percent={telemetry.cpuPercent}
          samples={telemetryHistory.cpu}
        />
        <EditorialMetricCard
          label="SYS RAM"
          heroValue={telemetry.ramUsedGb.toFixed(1)}
          unit={`/ ${telemetry.ramTotalGb.toFixed(0)} GB`}
          subValue={`ALLOC ${telemetry.ramPercent.toFixed(1)}%`}
          percent={telemetry.ramPercent}
          samples={telemetryHistory.ram}
        />
        <EditorialMetricCard
          label="GPU / VRAM"
          heroValue={
            telemetry.gpuPercent !== null
              ? telemetry.gpuPercent.toFixed(0)
              : "--"
          }
          unit="%"
          subValue={
            telemetry.vramUsedGb !== null && telemetry.vramTotalGb !== null
              ? `${telemetry.vramUsedGb.toFixed(1)} / ${telemetry.vramTotalGb.toFixed(1)} GB`
              : telemetry.gpuName
          }
          percent={vramPercent}
          samples={telemetryHistory.gpu}
        />
        <EditorialMetricCard
          label="DISK USAGE"
          heroValue={telemetry.diskUsedGb.toFixed(0)}
          unit={`/ ${telemetry.diskTotalGb.toFixed(0)} GB`}
          subValue={`USED ${telemetry.diskPercent.toFixed(1)}%`}
          percent={telemetry.diskPercent}
          samples={telemetryHistory.disk}
        />
      </div>
      <Separator />

      {/* Tasks Section */}
      <div className="flex shrink-0 flex-col gap-2 bg-panel px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 tabular-nums">
            <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--hud-ink-muted)]">
              TASKS
            </span>
            <Separator orientation="vertical" className="h-3.5" />
            <span className="text-[11px] font-medium text-foreground">
              {String(openTasks).padStart(2, "0")}{" "}
              <span className="text-[9px] uppercase tracking-[0.1em] text-[var(--hud-ink-muted)]">
                OPEN
              </span>
            </span>
            <span className="text-[11px] font-medium text-[var(--hud-ink-secondary)]">
              {String(completedTasks).padStart(2, "0")}{" "}
              <span className="text-[9px] uppercase tracking-[0.1em] text-[var(--hud-ink-muted)]">
                DONE
              </span>
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 px-2 text-[9px]"
              onClick={() => setShowTaskAdd((prev) => !prev)}
            >
              <Plus data-icon="inline-start" />
              <span>ADD</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(
                "h-6 px-2 text-[9px]",
                showCallouts && "border-primary bg-panel-elevated text-primary"
              )}
              onClick={onToggleCallouts}
            >
              <Pin data-icon="inline-start" />
              <span>{showCallouts ? "UNPIN" : "PIN"}</span>
            </Button>
          </div>
        </div>

        {showTaskAdd && (
          <form onSubmit={handleTaskSubmit}>
            <InputGroup className="h-7 lg:h-7">
              <InputGroupInput
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="Task title..."
                autoFocus
              />
              <InputGroupAddon align="inline-end" className="p-0">
                <InputGroupButton type="submit" variant="outline" size="sm">
                  ADD
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        )}

        {tasks.length === 0 ? (
          <div className="border border-dashed border-struct py-2 text-center text-[10px] uppercase tracking-[0.12em] text-[var(--hud-ink-muted)]">
            NO TASKS IN QUEUE
          </div>
        ) : (
          <div className="flex max-h-24 flex-col gap-0.5 overflow-y-auto">
            {tasks.map((task) => {
              const done = task.status === "completed";
              return (
                <div
                  key={task.id}
                  className="flex items-center gap-2 border border-transparent px-1.5 py-1 text-left text-[11px] hover:border-struct hover:bg-panel-elevated"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    aria-label={`Toggle task ${task.id}`}
                    className={cn(
                      "hud-theme-transition inline-flex size-3 shrink-0 items-center justify-center border",
                      done
                        ? "border-[#52525B] bg-panel-recessed"
                        : "border-primary bg-transparent"
                    )}
                  >
                    {done && (
                      <span className="size-1.5 bg-[var(--hud-ink-muted)]" />
                    )}
                  </button>
                  <span className="text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
                    {String(task.id).padStart(2, "0")}
                  </span>
                  <span
                    className={cn(
                      "truncate",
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
      </div>
      <Separator />

      {/* Event Log */}
      <div className="flex min-h-[140px] flex-1 flex-col bg-canvas lg:min-h-0">
        <div className="flex h-7 shrink-0 items-center justify-between bg-panel-recessed px-3 text-[9px] uppercase tracking-[0.14em] text-[var(--hud-ink-muted)]">
          <span className="font-semibold text-[var(--hud-ink-secondary)]">
            LOG
          </span>
          <span className="tabular-nums">
            {telemetry.ollamaModel} · {telemetry.timestamp}
          </span>
        </div>
        <Separator />

        <ScrollArea className="max-h-44 flex-1 bg-canvas px-2.5 py-2 lg:max-h-none">
          <div className="flex flex-col gap-2 text-[11px] leading-relaxed">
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
                <div className="min-w-0 flex-1 break-words text-[11px] text-[var(--hud-ink-secondary)]">
                  <span>{entry.message}</span>
                  {entry.actionUrl && (
                    <a
                      href={entry.actionUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex w-fit items-center border border-primary bg-panel px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.1em] text-primary"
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
      </div>

      {/* Command Input Bar */}
      <Separator />
      <form onSubmit={handleSubmit} className="shrink-0 bg-panel p-2.5">
        <InputGroup className="h-9">
          <InputGroupAddon>
            <InputGroupText className="text-[var(--hud-ink-secondary)]">
              CMD
            </InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="mode gaming, status, add task..."
            aria-label="JARVIS command input"
          />
          <InputGroupAddon align="inline-end" className="p-0">
            <InputGroupButton
              type="submit"
              variant="outline"
              size="sm"
              className="border-b-2 border-b-primary bg-panel text-foreground hover:bg-panel-elevated hover:text-primary"
            >
              RUN
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </aside>
  );
};