import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { CornerBrackets } from "@/components/CornerBrackets";
import { AxialArcReactorAssembly } from "@/components/viewport/AxialArcReactorAssembly";
import { DegreeTickOverlay } from "@/components/viewport/DegreeTickOverlay";
import { GeodesicSphereAssembly } from "@/components/viewport/GeodesicSphereAssembly";
import { TaskCalloutLayer } from "@/components/viewport/TaskCalloutLayer";
import { useModeColor } from "@/context/ModeContext";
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
    const cardW = 210;
    const cardH = 44;

    pinned.forEach((task, idx) => {
      const side: "left" | "right" = idx % 2 === 0 ? "right" : "left";
      const rowIdx = Math.floor(idx / 2);
      const totalRows = Math.max(1, Math.ceil(pinned.length / 2));

      // Anchor on 3D core surface
      const radius = geometry === "reactor" ? 1.12 : 1.24;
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

      const marginX = 24;
      const verticalStart = Math.max(56, viewportHeight * 0.18);
      const verticalSpan = Math.max(140, viewportHeight * 0.56);
      const slotY =
        totalRows === 1
          ? viewportHeight * 0.44
          : verticalStart + (rowIdx / (totalRows - 1)) * verticalSpan;

      const cardX =
        side === "right"
          ? Math.max(ax + 54, viewportWidth - cardW - marginX)
          : Math.min(ax - 54 - cardW, marginX);
      const clampedCardX = Math.max(
        14,
        Math.min(viewportWidth - cardW - 14, cardX)
      );
      const elbowX =
        side === "right"
          ? clampedCardX - 24
          : clampedCardX + cardW + 24;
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
        card.style.transform = `translate3d(${clampedCardX.toFixed(1)}px, ${slotY.toFixed(1)}px, 0)`;
      }
    });
  });

  return null;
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
      className="hud-theme-transition cad-grid-bg relative flex h-full w-full flex-col overflow-hidden border border-[var(--hud-hairline-dim)] select-none"
    >
      {showBrackets && <CornerBrackets armSize={18} inset={10} />}

      {/* Top-Left & Top-Right CAD Datum Annotations */}
      <div className="pointer-events-none absolute left-6 top-5 z-20 flex flex-col gap-0.5 text-[10px] uppercase tracking-[0.14em] tabular-nums">
        <span className="text-[var(--hud-accent)]">
          CAD-CORE // {coreGeometry === "sphere" ? "GEODESIC-84" : "AXIAL-REACTOR-5X"}
        </span>
        <span className="text-[#5F7087]">
          PROJ: PERSPECTIVE FOV 42 // DAMPING: 7.5Hz
        </span>
      </div>

      <div className="pointer-events-none absolute right-6 top-5 z-20 flex flex-col items-end gap-0.5 text-[10px] uppercase tracking-[0.14em] tabular-nums">
        <span className="text-[#8A9BB0]">
          AUDIO AMP: {(audioAmplitude * 100).toFixed(0).padStart(3, "0")}%
        </span>
        <span
          className={
            isSpeaking
              ? "text-[var(--hud-accent)]"
              : isListening
                ? "text-[#00FF9D]"
                : "text-[#5F7087]"
          }
        >
          {isSpeaking
            ? "VOICE OUT // ACTIVE"
            : isListening
              ? "VAD MIC // ARMED"
              : "CORE // NOMINAL"}
        </span>
      </div>

      {/* Concentric Degree Tick Reticle */}
      <DegreeTickOverlay visible={showReticle} />

      {/* Three.js WebGL Hardware-Accelerated Core */}
      <div className="relative flex-1">
        <Canvas
          dpr={[1, 2]}
          camera={{ position: [0, 0.45, 4.35], fov: 42, near: 0.1, far: 50 }}
          gl={{
            antialias: true,
            alpha: false,
            powerPreference: "high-performance",
            toneMapping: THREE.NoToneMapping,
          }}
        >
          <color attach="background" args={["#060911"]} />
          <ambientLight intensity={0.75} color="#CBD5E1" />
          <directionalLight position={[4, 6, 5]} intensity={1.55} color="#F8FAFC" />
          <directionalLight position={[-4, -3, -3]} intensity={0.65} color={palette.accent} />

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
            minDistance={2.6}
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
      <div className="hud-theme-transition z-20 flex h-7 shrink-0 items-center justify-between border-t border-[var(--hud-hairline-dim)] bg-[#080D18] px-3 text-[10px] uppercase tracking-[0.12em] text-[#7D8DA3] tabular-nums">
        <div className="flex items-center gap-4">
          <span>
            MODE:{" "}
            <strong className="font-semibold text-[var(--hud-accent)]">
              {palette.label}
            </strong>
          </span>
          <span>
            CORE:{" "}
            <strong className="font-semibold text-[#D8E2EE]">
              {coreGeometry === "sphere" ? "SPHERE" : "REACTOR"}
            </strong>
          </span>
          <span>
            STACK:{" "}
            <strong className="font-semibold text-[#D8E2EE]">
              {exploded ? "EXPLODED" : "LOCKED"}
            </strong>
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCallouts();
            }}
            className="hud-theme-transition hover:text-[var(--hud-accent)]"
          >
            CALLOUTS:{" "}
            <strong
              className={
                showCallouts
                  ? "font-semibold text-[var(--hud-accent)]"
                  : "font-semibold text-[#6E7E94]"
              }
            >
              {showCallouts ? `PINNED (${tasks.length})` : "OFF"}
            </strong>
          </button>
        </div>

        <div className="hidden items-center gap-3 md:flex">
          <span>
            LINK:{" "}
            <strong
              className={
                connectionState === "connected"
                  ? "font-semibold text-[#00FF9D]"
                  : "font-semibold text-[#FF7A00]"
              }
            >
              {connectionState === "connected" ? "WS-8765 LIVE" : "STANDBY MOCK"}
            </strong>
          </span>
          <span className="text-[#536378]">
            [TAB] CORE // [E] STACK // [DBL-CLICK] CALLOUTS // [M] MIC
          </span>
        </div>
      </div>
    </div>
  );
};
