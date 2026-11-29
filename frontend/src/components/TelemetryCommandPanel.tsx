import React, { useEffect, useRef, useState } from "react";
import { CheckSquare, CornerDownLeft, Square, Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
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
  onToggleCallouts: () => void;
}

interface MetricRowProps {
  label: string;
  value: string;
  subValue: string;
  percent: number | null;
}

const MetricCell: React.FC<MetricRowProps> = ({
  label,
  value,
  subValue,
  percent,
}) => {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  return (
    <div className="hud-theme-transition border border-[var(--hud-hairline-dim)] bg-[#060911] p-2">
      <div className="flex items-center justify-between text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
        <span>{label}</span>
        <span className="text-[#D8E2EE] tabular-nums">{value}</span>
      </div>
      <div className="mt-1.5 h-1 w-full bg-[#0D1524]">
        <div
          className="hud-theme-transition h-full bg-[var(--hud-accent)] transition-[width] duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
      <div className="mt-1 truncate text-[9px] text-[#56667D] tabular-nums">
        {subValue}
      </div>
    </div>
  );
};

function levelTagStyle(level: LogLevel): string {
  switch (level) {
    case "CMD":
      return "text-[#D8E2EE]";
    case "JRV":
      return "text-[var(--hud-accent)]";
    case "MOD":
      return "text-[#FF7A00]";
    case "ERR":
      return "text-[#EF4444]";
    default:
      return "text-[#6E7E94]";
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
  onToggleCallouts,
}) => {
  const [command, setCommand] = useState("");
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
    <aside className="hud-theme-transition flex h-full w-full flex-col border-l border-[var(--hud-hairline)] bg-[#080D18]">
      {/* Section Header */}
      <div className="hud-theme-transition flex h-9 shrink-0 items-center justify-between border-b border-[var(--hud-hairline-dim)] bg-[#060911] px-3">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D8E2EE]">
          SYS TELEMETRY // TERMINAL
        </span>
        <Badge
          variant={connectionState === "connected" ? "outline" : "muted"}
        >
          {connectionState === "connected" ? "LIVE WS" : "MOCK BUS"}
        </Badge>
      </div>

      {/* 2x2 Hardware Metrics Grid */}
      <div className="hud-theme-transition grid shrink-0 grid-cols-2 gap-1.5 border-b border-[var(--hud-hairline-dim)] p-2.5">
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

      {/* Synced Task Queue Strip */}
      <div className="hud-theme-transition shrink-0 border-b border-[var(--hud-hairline-dim)] bg-[#060911] px-3 py-2">
        <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.12em]">
          <span className="text-[#7D8DA3]">
            TASKS.JSON // {openTasks} OPEN / {tasks.length} TOTAL
          </span>
          <button
            type="button"
            onClick={onToggleCallouts}
            className="hud-theme-transition text-[9px] text-[var(--hud-accent)] hover:underline"
          >
            {showCallouts ? "[HIDE PINS]" : "[PIN TO CORE]"}
          </button>
        </div>

        <div className="mt-1.5 flex max-h-24 flex-col gap-1 overflow-y-auto">
          {tasks.map((task) => {
            const done = task.status === "completed";
            return (
              <button
                key={task.id}
                type="button"
                onClick={() => onToggleTask(task.id)}
                className="flex items-center gap-2 border border-transparent px-1 py-0.5 text-left text-[11px] hover:border-[var(--hud-hairline-dim)] hover:bg-[#080D18]"
              >
                {done ? (
                  <CheckSquare className="h-3 w-3 shrink-0 text-[#56667D]" />
                ) : (
                  <Square className="h-3 w-3 shrink-0 text-[var(--hud-accent)]" />
                )}
                <span className="text-[10px] text-[#56667D] tabular-nums">
                  {String(task.id).padStart(2, "0")}
                </span>
                <span
                  className={`truncate ${
                    done ? "text-[#5E6E82] line-through" : "text-[#D8E2EE]"
                  }`}
                >
                  {task.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Streaming Assistant & Telemetry Log */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="hud-theme-transition flex h-7 shrink-0 items-center justify-between border-b border-[var(--hud-hairline-dim)] px-3 text-[9px] uppercase tracking-[0.12em] text-[#5F7087]">
          <span className="flex items-center gap-1.5">
            <Terminal className="h-3 w-3 text-[var(--hud-accent)]" />
            STREAMING LOGS // {telemetry.ollamaModel}
          </span>
          <span className="tabular-nums">{telemetry.timestamp}</span>
        </div>

        <ScrollArea className="flex-1 bg-[#060911] px-2.5 py-2">
          <div className="flex flex-col gap-1.5 text-[11px] leading-relaxed">
            {logs.map((entry) => (
              <div
                key={entry.id}
                className="border-l border-[var(--hud-hairline-dim)] pl-2"
              >
                <div className="flex items-center gap-2 text-[9px] uppercase tracking-[0.1em] tabular-nums">
                  <span className="text-[#536378]">{entry.timestamp}</span>
                  <span className={`font-semibold ${levelTagStyle(entry.level)}`}>
                    [{entry.level}]
                  </span>
                </div>
                <p className="break-words text-[11px] text-[#CBD5E1]">
                  {entry.message}
                </p>
              </div>
            ))}
            <div ref={logEndRef} />
          </div>
        </ScrollArea>
      </div>

      {/* Command Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="hud-theme-transition flex shrink-0 items-center gap-1.5 border-t border-[var(--hud-hairline)] bg-[#080D18] p-2.5"
      >
        <Input
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="CMD // e.g. status, mode gaming, add task ..."
          aria-label="JARVIS command input"
        />
        <Button type="submit" variant="default" size="sm" className="h-8 px-3">
          <CornerDownLeft className="h-3.5 w-3.5" />
          <span>EXEC</span>
        </Button>
      </form>
    </aside>
  );
};
