import React from "react";
import type { JarvisTask } from "@/types/jarvis";

export interface ProjectedTaskCoord {
  id: number;
  ax: number;
  ay: number;
  side: "left" | "right";
  slotY: number;
}

interface TaskCalloutLayerProps {
  visible: boolean;
  tasks: JarvisTask[];
  viewportWidth: number;
  viewportHeight: number;
  lineRefs: React.MutableRefObject<Record<number, SVGPolylineElement | null>>;
  dotRefs: React.MutableRefObject<Record<number, SVGRectElement | null>>;
  cardRefs: React.MutableRefObject<Record<number, HTMLButtonElement | null>>;
  onToggleTask: (taskId: number) => void;
}

export const TaskCalloutLayer: React.FC<TaskCalloutLayerProps> = ({
  visible,
  tasks,
  viewportWidth,
  viewportHeight,
  lineRefs,
  dotRefs,
  cardRefs,
  onToggleTask,
}) => {
  if (!visible) return null;

  const pinned = tasks.slice(0, 6);

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      <svg
        width={viewportWidth}
        height={viewportHeight}
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        {pinned.map((task) => (
          <g key={task.id}>
            <polyline
              ref={(el) => {
                lineRefs.current[task.id] = el;
              }}
              fill="none"
              stroke={
                task.status === "completed"
                  ? "var(--hud-hairline)"
                  : "var(--hud-accent)"
              }
              strokeWidth="1"
              points="0,0 0,0 0,0"
            />
            <rect
              ref={(el) => {
                dotRefs.current[task.id] = el;
              }}
              width="5"
              height="5"
              x="-10"
              y="-10"
              fill={
                task.status === "completed"
                  ? "var(--hud-hairline)"
                  : "var(--hud-accent)"
              }
            />
          </g>
        ))}
      </svg>

      {pinned.map((task) => {
        const isDone = task.status === "completed";
        return (
          <button
            key={task.id}
            ref={(el) => {
              cardRefs.current[task.id] = el;
            }}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleTask(task.id);
            }}
            title="Click to toggle task status"
            className="hud-theme-transition pointer-events-auto absolute left-0 top-0 w-[210px] rounded-none border border-[var(--hud-hairline)] bg-[#080D18] px-2.5 py-1.5 text-left hover:border-[var(--hud-accent)]"
            style={{ transform: "translate3d(-999px, -999px, 0)" }}
          >
            <div className="flex items-center justify-between gap-2 text-[9px] font-semibold uppercase tracking-[0.12em] tabular-nums">
              <span
                className={
                  isDone ? "text-[#6E7E94]" : "text-[var(--hud-accent)]"
                }
              >
                T-{String(task.id).padStart(2, "0")} //{" "}
                {isDone ? "COMPLETED" : "ACTIVE"}
              </span>
              <span className="text-[#56667D]">[SYNC]</span>
            </div>
            <div
              className={`mt-0.5 truncate text-[11px] tabular-nums ${
                isDone ? "text-[#6E7E94] line-through" : "text-[#D8E2EE]"
              }`}
            >
              {task.title}
            </div>
          </button>
        );
      })}

      {pinned.length === 0 && (
        <div className="absolute left-1/2 top-6 -translate-x-1/2 border border-[var(--hud-hairline)] bg-[#080D18] px-3 py-1 text-[10px] uppercase tracking-[0.12em] text-[#6E7E94]">
          TASK QUEUE EMPTY // NO RADIAL CALLOUTS
        </div>
      )}
    </div>
  );
};
