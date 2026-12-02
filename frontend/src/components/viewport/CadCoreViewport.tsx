import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { CornerBrackets } from "@/components/CornerBrackets";
import { AxialArcReactorAssembly } from "@/components/viewport/AxialArcReactorAssembly";
import { DegreeTickOverlay } from "@/components/viewport/DegreeTickOverlay";
import {
  GEODESIC_EDGE_COUNT,
  GEODESIC_NODE_COUNT,
  GeodesicSphereAssembly,
} from "@/components/viewport/GeodesicSphereAssembly";
import { SelectiveBloomEffect } from "@/components/viewport/SelectiveBloomEffect";
import { TaskCalloutLayer } from "@/components/viewport/TaskCalloutLayer";
import { useModeColor } from "@/context/ModeContext";
import { cn } from "@/lib/utils";
import type {
  ConnectionState,
  CoreGeometry,
  JarvisTask,
  StackState,
} from "@/types/jarvis";

interface CalloutProjectorProps {
  enabled: boolean;
  tasks: JarvisTask[];
  geometry: CoreGeometry;
  exploded: boolean;
  viewportWidth: number;
  viewportHeight: number;
  lineRefs: React.MutableRefObject<Record<number, SVGPolylineElement | null>>;
  dotRefs: React.MutableRefObject<Record<number, SVGRectElement | null>>;
  cardRefs: React.MutableRefObject<Record<number, HTMLButtonElement | null>>;
}

const CalloutProjector: React.FC<CalloutProjectorProps> = ({
  enabled,
  tasks,
  geometry,
  exploded,
  viewportWidth,
  viewportHeight,
  lineRefs,
  dotRefs,
  cardRefs,
}) => {
  const { camera } = useThree();
  const vec = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    if (!enabled || viewportWidth < 100 || viewportHeight < 100) return;
    const pinned = tasks.slice(0, 6);
    const t = state.clock.elapsedTime;
    const cardW = viewportWidth < 640 ? 156 : 210;
    const cardH = 44;

    pinned.forEach((task, idx) => {
      const side: "left" | "right" = idx % 2 === 0 ? "right" : "left";
      const rowIdx = Math.floor(idx / 2);
      const totalRows = Math.max(1, Math.ceil(pinned.length / 2));

      const radius = geometry === "reactor" ? 1.15 : 1.24;
      const ySpread =
        geometry === "reactor" && exploded
          ? (1 - idx / Math.max(1, pinned.length - 1)) * 1.45 - 0.72
          : ((rowIdx + 0.5) / totalRows - 0.5) * -1.35;
      const angleBase = side === "right" ? 0.38 : Math.PI - 0.38;
      const angle = angleBase + Math.sin(t * 0.25 + idx) * 0.14;

      vec.set(
        Math.cos(angle) * radius,
        ySpread,
        Math.sin(angle) * radius * 0.65
      );
      vec.project(camera);

      const ax = (vec.x * 0.5 + 0.5) * viewportWidth;
      const ay = (-vec.y * 0.5 + 0.5) * viewportHeight;

      const marginX = viewportWidth < 640 ? 10 : 24;
      const verticalStart = Math.max(54, viewportHeight * 0.18);
      const verticalSpan = Math.max(120, viewportHeight * 0.54);
      const slotY =
        totalRows === 1
          ? viewportHeight * 0.44
          : verticalStart + (rowIdx / (totalRows - 1)) * verticalSpan;

      const cardX =
        side === "right"
          ? Math.max(ax + 40, viewportWidth - cardW - marginX)
          : Math.min(ax - 40 - cardW, marginX);
      const clampedCardX = Math.max(
        10,
        Math.min(viewportWidth - cardW - 10, cardX)
      );
      const elbowX =
        side === "right"
          ? clampedCardX - 20
          : clampedCardX + cardW + 20;
      const cardCenterY = slotY + cardH * 0.5;
      const targetEdgeX =
        side === "right" ? clampedCardX : clampedCardX + cardW;

      const poly = lineRefs.current[task.id];
      if (poly) {
        poly.setAttribute(
          "points",
          `${ax.toFixed(1)},${ay.toFixed(1)} ${elbowX.toFixed(1)},${cardCenterY.toFixed(1)} ${targetEdgeX.toFixed(1)},${cardCenterY.toFixed(1)}`
        );
      }

      const dot = dotRefs.current[task.id];
      if (dot) {
        dot.setAttribute("x", (ax - 2.5).toFixed(1));
        dot.setAttribute("y", (ay - 2.5).toFixed(1));
      }

      const card = cardRefs.current[task.id];
      if (card) {
        card.style.width = `${cardW}px`;
        card.style.transform = `translate3d(${clampedCardX.toFixed(1)}px, ${slotY.toFixed(1)}px, 0)`;
      }
    });
  });

  return null;
};

const ModeReactiveRigLights: React.FC<{ accentColor: string }> = ({
  accentColor,
}) => {
  const rimLightRef = useRef<THREE.DirectionalLight>(null);
  const coreLightRef = useRef<THREE.PointLight>(null);
  const targetColor = useMemo(() => new THREE.Color(accentColor), [accentColor]);
  const liveColor = useMemo(() => new THREE.Color(accentColor), []);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    liveColor.lerp(targetColor, 1 - Math.exp(-10 * dt));
    if (rimLightRef.current) rimLightRef.current.color.copy(liveColor);
    if (coreLightRef.current) coreLightRef.current.color.copy(liveColor);
  });

  return (
    <>
      <ambientLight intensity={0.55} color="#B8C7D9" />
      <directionalLight position={[4, 6, 5]} intensity={1.35} color="#E6F0FA" />
      <directionalLight
        ref={rimLightRef}
        position={[-4, -3, -3]}
        intensity={0.75}
        color={accentColor}
      />
      <pointLight
        ref={coreLightRef}
        position={[0, 0, 0]}
        intensity={1.1}
        distance={4.5}
        color={accentColor}
      />
    </>
  );
};

interface CadCoreViewportProps {
  coreGeometry: CoreGeometry;
  stackState: StackState;
  tasks: JarvisTask[];
  isSpeaking: boolean;
  isListening: boolean;
  audioAmplitude: number;
  connectionState: ConnectionState;
  showReticle: boolean;
  showBrackets: boolean;
  showCallouts: boolean;
  onToggleCallouts: () => void;
  onToggleTask: (taskId: number) => void;
}

export const CadCoreViewport: React.FC<CadCoreViewportProps> = ({
  coreGeometry,
  stackState,
  tasks,
  isSpeaking,
  isListening,
  audioAmplitude,
  connectionState,
  showReticle,
  showBrackets,
  showCallouts,
  onToggleCallouts,
  onToggleTask,
}) => {
  const { palette } = useModeColor();
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });

  const lineRefs = useRef<Record<number, SVGPolylineElement | null>>({});
  const dotRefs = useRef<Record<number, SVGRectElement | null>>({});
  const cardRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      setSize({ width: el.clientWidth, height: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const exploded = stackState === "exploded";

  return (
    <div
      ref={containerRef}
      onDoubleClick={onToggleCallouts}
      className="hud-theme-transition cad-grid-bg relative flex h-full w-full flex-col overflow-hidden border border-struct select-none"
    >
      {showBrackets && <CornerBrackets armSize={16} inset={8} />}

      {/* Top-Left & Top-Right CAD Datum Annotations */}
      <div className="pointer-events-none absolute left-4 top-3 z-20 flex flex-col gap-0.5 text-[9px] uppercase tracking-[0.14em] tabular-nums sm:left-6 sm:top-4 sm:text-[10px]">
        <span className="text-primary">
          {coreGeometry === "sphere"
            ? `CAD-CORE // GEODESIC-${GEODESIC_NODE_COUNT} (${GEODESIC_EDGE_COUNT} EDGES)`
            : "CAD-CORE // AXIAL-REACTOR-5X"}
        </span>
        <span className="hidden text-[var(--hud-ink-muted)] sm:inline">
          BLOOM: HDR THRESHOLD 1.08 // DAMPING: 7.5HZ
        </span>
      </div>

      <div className="pointer-events-none absolute right-4 top-3 z-20 flex flex-col items-end gap-0.5 text-[9px] uppercase tracking-[0.14em] tabular-nums sm:right-6 sm:top-4 sm:text-[10px]">
        <span className="text-[var(--hud-ink-secondary)]">
          AMP: {(audioAmplitude * 100).toFixed(0).padStart(3, "0")}%
        </span>
        <span
          className={cn(
            isSpeaking
              ? "text-primary"
              : isListening
                ? "text-status-ok"
                : "text-[var(--hud-ink-muted)]"
          )}
        >
          {isSpeaking
            ? "VOICE OUT // ACTIVE"
            : isListening
              ? "PTT MIC // ARMED"
              : "CORE // NOMINAL"}
        </span>
      </div>

      {/* Concentric Degree Tick Reticle */}
      <DegreeTickOverlay visible={showReticle} />

      {/* Three.js WebGL Hardware-Accelerated Core with Selective Luminance Bloom */}
      <div className="relative min-h-0 flex-1">
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0.45, 4.45], fov: 42, near: 0.1, far: 50 }}
          gl={{
            antialias: true,
            alpha: false,
            powerPreference: "high-performance",
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.0,
          }}
        >
          <color attach="background" args={["#060911"]} />
          <ModeReactiveRigLights accentColor={palette.accent} />

          {coreGeometry === "sphere" ? (
            <GeodesicSphereAssembly
              accentColor={palette.accent}
              isSpeaking={isSpeaking}
              audioAmplitude={audioAmplitude}
              exploded={exploded}
            />
          ) : (
            <AxialArcReactorAssembly
              accentColor={palette.accent}
              isSpeaking={isSpeaking}
              audioAmplitude={audioAmplitude}
              exploded={exploded}
            />
          )}

          <SelectiveBloomEffect threshold={1.08} strength={0.4} radius={0.24} />

          <CalloutProjector
            enabled={showCallouts}
            tasks={tasks}
            geometry={coreGeometry}
            exploded={exploded}
            viewportWidth={size.width}
            viewportHeight={size.height}
            lineRefs={lineRefs}
            dotRefs={dotRefs}
            cardRefs={cardRefs}
          />

          <OrbitControls
            enableDamping
            dampingFactor={0.08}
            enablePan={false}
            minDistance={2.5}
            maxDistance={6.8}
          />
        </Canvas>
      </div>

      {/* Double-Click Radial Task Callouts */}
      <TaskCalloutLayer
        visible={showCallouts}
        tasks={tasks}
        viewportWidth={size.width}
        viewportHeight={size.height}
        lineRefs={lineRefs}
        dotRefs={dotRefs}
        cardRefs={cardRefs}
        onToggleTask={onToggleTask}
      />

      {/* Thin Bottom CAD Telemetry Status Bar */}
      <div className="hud-theme-transition z-20 flex min-h-7 shrink-0 flex-wrap items-center justify-between gap-2 border-t border-struct bg-panel px-3 py-1 text-[9px] uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)] tabular-nums sm:text-[10px]">
        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          <span>
            MODE:{" "}
            <strong className="font-semibold text-primary">
              {palette.label}
            </strong>
          </span>
          <span>
            CORE:{" "}
            <strong className="font-semibold text-foreground">
              {coreGeometry === "sphere" ? "SPHERE" : "REACTOR"}
            </strong>
          </span>
          <span>
            STACK:{" "}
            <strong className="font-semibold text-foreground">
              {exploded ? "EXPLODED" : "LOCKED"}
            </strong>
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCallouts();
            }}
            className="hud-theme-transition hover:text-primary"
          >
            CALLOUTS:{" "}
            <strong
              className={cn(
                "font-semibold",
                showCallouts ? "text-primary" : "text-[var(--hud-ink-muted)]"
              )}
            >
              {showCallouts ? `PINNED (${tasks.length})` : "OFF"}
            </strong>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span>
            LINK:{" "}
            <strong
              className={cn(
                "font-semibold",
                connectionState === "connected"
                  ? "text-status-ok"
                  : "text-status-warn"
              )}
            >
              {connectionState === "connected" ? "WS-8765 LIVE" : "STANDBY MOCK"}
            </strong>
          </span>
          <span className="hidden text-[var(--hud-ink-muted)] xl:inline">
            [TAB] CORE // [E] STACK // [DBL-CLICK] CALLOUTS // [M] PTT
          </span>
        </div>
      </div>
    </div>
  );
};
