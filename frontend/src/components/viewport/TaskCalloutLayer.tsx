import React from "react";
import { ListTodo } from "lucide-react";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/lib/utils";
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
                  ? "var(--hud-border-struct)"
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
                  ? "var(--hud-border-struct)"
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
            className="hud-theme-transition pointer-events-auto absolute left-0 top-0 w-[210px] rounded-none border border-struct bg-panel px-2.5 py-1.5 text-left hover:border-primary"
            style={{ transform: "translate3d(-999px, -999px, 0)" }}
          >
            <div className="flex items-center justify-between gap-2 text-[9px] font-semibold uppercase tracking-[0.12em] tabular-nums">
              <span
                className={cn(
                  isDone ? "text-[var(--hud-ink-muted)]" : "text-primary"
                )}
              >
                T-{String(task.id).padStart(2, "0")} //{" "}
                {isDone ? "COMPLETED" : "ACTIVE"}
              </span>
              <span className="text-[var(--hud-ink-muted)]">[SYNC]</span>
            </div>
            <div
              className={cn(
                "mt-0.5 truncate text-[11px] tabular-nums",
                isDone
                  ? "text-[var(--hud-ink-muted)] line-through"
                  : "text-foreground"
              )}
            >
              {task.title}
            </div>
          </button>
        );
      })}

      {pinned.length === 0 && (
        <div className="absolute left-1/2 top-8 -translate-x-1/2">
          <Empty className="bg-panel px-4 py-3">
            <EmptyHeader>
              <EmptyMedia>
                <ListTodo />
              </EmptyMedia>
              <EmptyTitle>TASK QUEUE EMPTY</EmptyTitle>
              <EmptyDescription>No radial task callouts pinned</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      )}
    </div>
  );
};
