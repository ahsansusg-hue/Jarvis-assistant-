import React, { useEffect, useRef, useState } from "react";
import {
  CheckSquare,
  CornerDownLeft,
  ListTodo,
  Plus,
  Square,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
  logs: LogEntry[];
  tasks: JarvisTask[];
  connectionState: ConnectionState;
  showCallouts: boolean;
  onSendCommand: (text: string) => void;
  onToggleTask: (taskId: number) => void;
  onAddTask: (title: string) => void;
  onToggleCallouts: () => void;
}

interface MetricCellProps {
  label: string;
  value: string;
  subValue: string;
  percent: number | null;
}

const MetricCell: React.FC<MetricCellProps> = ({
  label,
  value,
  subValue,
  percent,
}) => {
  const numeric = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const indicatorClass =
    numeric >= 90
      ? "bg-status-crit"
      : numeric >= 75
        ? "bg-status-warn"
        : "bg-primary";

  return (
    <Card>
      <CardContent className="flex flex-col gap-1.5 p-2">
        <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)]">
          <span>{label}</span>
          <span className="font-semibold text-foreground tabular-nums">
            {value}
          </span>
        </div>
        <Progress value={numeric} indicatorClassName={indicatorClass} />
        <div className="truncate text-[9px] text-[var(--hud-ink-muted)] tabular-nums">
          {subValue}
        </div>
      </CardContent>
    </Card>
  );
};

function levelBadgeVariant(
  level: LogLevel
): "outline" | "active" | "muted" | "warn" | "alert" {
  switch (level) {
    case "JRV":
      return "outline";
    case "MOD":
      return "warn";
    case "ERR":
      return "alert";
    default:
      return "muted";
  }
}

export const TelemetryCommandPanel: React.FC<TelemetryCommandPanelProps> = ({
  telemetry,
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

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "auto" });
  }, [logs.length]);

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

  return (
    <aside className="hud-theme-transition flex h-full w-full flex-col border-t border-struct bg-panel lg:border-l lg:border-t-0">
      {/* Header */}
      <div className="flex h-9 shrink-0 items-center justify-between bg-panel-recessed px-3">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-foreground">
          SYS TELEMETRY // TERMINAL
        </span>
        <Badge variant={connectionState === "connected" ? "ok" : "warn"}>
          {connectionState === "connected" ? "LIVE WS" : "STANDBY"}
        </Badge>
      </div>
      <Separator />

      {/* Hardware Telemetry Grid */}
      <div className="grid shrink-0 grid-cols-2 gap-1.5 p-2.5 sm:grid-cols-4 lg:grid-cols-2">
        <MetricCell
          label="CPU LOAD"
          value={`${telemetry.cpuPercent.toFixed(0)}%`}
          subValue={`${telemetry.cpuCores} CORES // ${telemetry.cpuFreqMhz} MHZ`}
          percent={telemetry.cpuPercent}
        />
        <MetricCell
          label="SYS RAM"
          value={`${telemetry.ramPercent.toFixed(0)}%`}
          subValue={`${telemetry.ramUsedGb.toFixed(1)} / ${telemetry.ramTotalGb.toFixed(0)} GB`}
          percent={telemetry.ramPercent}
        />
        <MetricCell
          label="GPU / VRAM"
          value={
            telemetry.gpuPercent !== null
              ? `${telemetry.gpuPercent.toFixed(0)}%`
              : "N/A"
          }
          subValue={
            telemetry.vramUsedGb !== null && telemetry.vramTotalGb !== null
              ? `${telemetry.vramUsedGb.toFixed(1)} / ${telemetry.vramTotalGb.toFixed(1)} GB VRAM`
              : telemetry.gpuName
          }
          percent={vramPercent}
        />
        <MetricCell
          label="DISK I/O"
          value={`${telemetry.diskPercent.toFixed(0)}%`}
          subValue={`${telemetry.diskUsedGb.toFixed(0)} / ${telemetry.diskTotalGb.toFixed(0)} GB`}
          percent={telemetry.diskPercent}
        />
      </div>
      <Separator />

      {/* Synced Task Queue */}
      <div className="flex shrink-0 flex-col gap-1.5 bg-panel-recessed px-3 py-2">
        <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.12em]">
          <span className="text-[var(--hud-ink-secondary)]">
            TASKS.JSON // {openTasks} OPEN / {tasks.length} TOTAL
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 px-1.5 text-[9px]"
              onClick={() => setShowTaskAdd((prev) => !prev)}
            >
              <Plus data-icon="inline-start" />
              <span>ADD</span>
            </Button>
            <Button
              type="button"
              variant={showCallouts ? "outline" : "ghost"}
              size="sm"
              className="h-5 px-1.5 text-[9px]"
              onClick={onToggleCallouts}
            >
              <span>{showCallouts ? "UNPIN" : "PIN CORE"}</span>
            </Button>
          </div>
        </div>

        {showTaskAdd && (
          <form onSubmit={handleTaskSubmit}>
            <InputGroup className="h-7 lg:h-7">
              <InputGroupInput
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="New task title..."
                autoFocus
              />
              <InputGroupAddon align="inline-end" className="p-0">
                <InputGroupButton type="submit" size="sm">
                  LOG
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        )}

        {tasks.length === 0 ? (
          <Empty className="py-2.5">
            <EmptyHeader>
              <EmptyMedia>
                <ListTodo />
              </EmptyMedia>
              <EmptyTitle>NO QUEUED TASKS</EmptyTitle>
              <EmptyDescription>Add a task to sync with tasks.json</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex max-h-24 flex-col gap-1 overflow-y-auto">
            {tasks.map((task) => {
              const done = task.status === "completed";
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className="flex items-center gap-2 border border-transparent px-1 py-0.5 text-left text-[11px] hover:border-struct hover:bg-panel"
                >
                  {done ? (
                    <CheckSquare className="size-3 shrink-0 text-[var(--hud-ink-muted)]" />
                  ) : (
                    <Square className="size-3 shrink-0 text-primary" />
                  )}
                  <span className="text-[10px] text-[var(--hud-ink-muted)] tabular-nums">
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
                </button>
              );
            })}
          </div>
        )}
      </div>
      <Separator />

      {/* Streaming Telemetry & Assistant Log */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-7 shrink-0 items-center justify-between px-3 text-[9px] uppercase tracking-[0.12em] text-[var(--hud-ink-muted)]">
          <span className="flex items-center gap-1.5">
            <Terminal className="size-3 text-primary" />
            STREAMING LOGS // {telemetry.ollamaModel}
          </span>
          <span className="tabular-nums">{telemetry.timestamp}</span>
        </div>
        <Separator />

        <ScrollArea className="flex-1 bg-panel-recessed px-2.5 py-2">
          <div className="flex flex-col gap-2 text-[11px] leading-relaxed">
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col gap-0.5 border-l border-struct pl-2"
              >
                <div className="flex items-center gap-2 text-[9px] uppercase tracking-[0.1em] tabular-nums">
                  <span className="text-[var(--hud-ink-muted)]">
                    {entry.timestamp}
                  </span>
                  <Badge
                    variant={levelBadgeVariant(entry.level)}
                    className="px-1 py-0 text-[8px]"
                  >
                    {entry.level}
                  </Badge>
                </div>
                <p className="break-words text-[11px] text-foreground/90">
                  {entry.message}
                </p>
              </div>
            ))}
            <div ref={logEndRef} />
          </div>
        </ScrollArea>
      </div>

      {/* Command Input Bar using InputGroup */}
      <Separator />
      <form onSubmit={handleSubmit} className="shrink-0 bg-panel p-2.5">
        <InputGroup>
          <InputGroupAddon>
            <InputGroupText>CMD&gt;</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="status, mode gaming, add task ..."
            aria-label="JARVIS command input"
          />
          <InputGroupAddon align="inline-end" className="p-0">
            <InputGroupButton type="submit" size="sm">
              <CornerDownLeft data-icon="inline-start" />
              <span>EXEC</span>
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </aside>
  );
};
