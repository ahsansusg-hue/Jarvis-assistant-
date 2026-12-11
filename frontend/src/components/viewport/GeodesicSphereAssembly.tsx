import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ModePalette } from "@/types/jarvis";

interface GeodesicSphereAssemblyProps {
  palette: ModePalette;
  isSpeaking: boolean;
  audioAmplitude: number;
  exploded: boolean;
}

export const GEODESIC_NODE_COUNT = 1280;
export const GEODESIC_EDGE_COUNT = 3182;

const SPHERE_RADIUS = 1.24;
const ACTIVE_NODE_COUNT = 48;
const TELEMETRY_VECTOR_COUNT = 16;

function buildFibonacciPoints(count: number, radius: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i) / Math.max(1, count - 1);
    const rXZ = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = i * goldenAngle;
    pts.push(
      new THREE.Vector3(
        Math.cos(theta) * rXZ * radius,
        y * radius,
        Math.sin(theta) * rXZ * radius
      )
    );
  }
  return pts;
}

function buildCirclePositions(
  radius: number,
  yOffset: number,
  segments: number,
  plane: "xz" | "xy" | "yz" = "xz"
): Float32Array {
  const arr = new Float32Array(segments * 2 * 3);
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const idx = i * 6;
    if (plane === "xz") {
      arr[idx] = Math.cos(a0) * radius;
      arr[idx + 1] = yOffset;
      arr[idx + 2] = Math.sin(a0) * radius;
      arr[idx + 3] = Math.cos(a1) * radius;
      arr[idx + 4] = yOffset;
      arr[idx + 5] = Math.sin(a1) * radius;
    } else if (plane === "xy") {
      arr[idx] = Math.cos(a0) * radius;
      arr[idx + 1] = Math.sin(a0) * radius;
      arr[idx + 2] = yOffset;
      arr[idx + 3] = Math.cos(a1) * radius;
      arr[idx + 4] = Math.sin(a1) * radius;
      arr[idx + 5] = yOffset;
    } else {
      arr[idx] = yOffset;
      arr[idx + 1] = Math.cos(a0) * radius;
      arr[idx + 2] = Math.sin(a0) * radius;
      arr[idx + 3] = yOffset;
      arr[idx + 4] = Math.cos(a1) * radius;
      arr[idx + 5] = Math.sin(a1) * radius;
    }
  }
  return arr;
}

export const GeodesicSphereAssembly: React.FC<GeodesicSphereAssemblyProps> = ({
  palette,
  isSpeaking,
  audioAmplitude,
  exploded,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const innerCageRef = useRef<THREE.Group>(null);
  const gimbalARef = useRef<THREE.Group>(null);
  const gimbalBRef = useRef<THREE.Group>(null);
  const upperBandRef = useRef<THREE.LineSegments>(null);
  const lowerBandRef = useRef<THREE.LineSegments>(null);

  const baseNodesRef = useRef<THREE.InstancedMesh>(null);
  const activeNodesRef = useRef<THREE.InstancedMesh>(null);

  const chordMatRef = useRef<THREE.LineBasicMaterial>(null);
  const meridianMatRef = useRef<THREE.LineBasicMaterial>(null);
  const bandUpperMatRef = useRef<THREE.LineBasicMaterial>(null);
  const bandLowerMatRef = useRef<THREE.LineBasicMaterial>(null);
  const gimbalAMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const gimbalBMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const baseNodeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const activeNodeMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const coreRingMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const coreKernelMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const vectorMatRef = useRef<THREE.LineBasicMaterial>(null);

  // Target multi-stop colors
  const targetShadow = useMemo(
    () => new THREE.Color(palette.shadowDeep),
    [palette.shadowDeep]
  );
  const targetMid = useMemo(() => new THREE.Color(palette.mid), [palette.mid]);
  const targetAccent = useMemo(
    () => new THREE.Color(palette.accent),
    [palette.accent]
  );
  const targetSpecular = useMemo(
    () => new THREE.Color(palette.specular),
    [palette.specular]
  );

  // Live interpolated colors (mutated in useFrame with zero React re-renders)
  const liveShadow = useMemo(() => new THREE.Color(palette.shadowDeep), []);
  const liveMid = useMemo(() => new THREE.Color(palette.mid), []);
  const liveAccent = useMemo(() => new THREE.Color(palette.accent), []);
  const liveSpecular = useMemo(() => new THREE.Color(palette.specular), []);
  const scratchColor = useMemo(() => new THREE.Color(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const explodeProgress = useRef(0);
  const pulseSmooth = useRef(0);

  const {
    points,
    activeIndices,
    chordGeometry,
    equatorGeo,
    upperLatGeo,
    lowerLatGeo,
    meridianGeo,
    innerEdgeGeo,
    innerCoreGeo,
    vectorGeo,
    axisStrutGeo,
  } = useMemo(() => {
    const pts = buildFibonacciPoints(GEODESIC_NODE_COUNT, SPHERE_RADIUS);

    const maxCandidateDistSq = (SPHERE_RADIUS * 0.24) ** 2;
    const candidates: Array<{ distSq: number; i: number; j: number }> = [];
    for (let i = 0; i < pts.length; i++) {
      const pi = pts[i];
      for (let j = i + 1; j < pts.length; j++) {
        const d2 = pi.distanceToSquared(pts[j]);
        if (d2 <= maxCandidateDistSq) {
          candidates.push({ distSq: d2, i, j });
        }
      }
    }
    candidates.sort((a, b) => a.distSq - b.distSq);
    const selected = candidates.slice(0, GEODESIC_EDGE_COUNT);

    const chordVerts = new Float32Array(selected.length * 6);
    for (let k = 0; k < selected.length; k++) {
      const a = pts[selected[k].i];
      const b = pts[selected[k].j];
      const base = k * 6;
      chordVerts[base] = a.x;
      chordVerts[base + 1] = a.y;
      chordVerts[base + 2] = a.z;
      chordVerts[base + 3] = b.x;
      chordVerts[base + 4] = b.y;
      chordVerts[base + 5] = b.z;
    }
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute("position", new THREE.BufferAttribute(chordVerts, 3));

    const makeRing = (r: number, y: number, plane: "xz" | "xy" | "yz") => {
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        "position",
        new THREE.BufferAttribute(buildCirclePositions(r, y, 96, plane), 3)
      );
      return g;
    };

    const latY = 0.56 * SPHERE_RADIUS;
    const latR = Math.sqrt(Math.max(0, SPHERE_RADIUS ** 2 - latY ** 2));

    const eq = makeRing(SPHERE_RADIUS * 1.08, 0, "xz");
    const up = makeRing(latR * 1.03, latY, "xz");
    const lo = makeRing(latR * 1.03, -latY, "xz");

    const m1 = buildCirclePositions(SPHERE_RADIUS * 1.13, 0, 96, "xy");
    const m2 = buildCirclePositions(SPHERE_RADIUS * 1.13, 0, 96, "yz");
    const mergedMeridians = new Float32Array(m1.length + m2.length);
    mergedMeridians.set(m1, 0);
    mergedMeridians.set(m2, m1.length);
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.BufferAttribute(mergedMeridians, 3));

    const outerIco = new THREE.IcosahedronGeometry(SPHERE_RADIUS * 0.62, 1);
    const outerIcoEdges = new THREE.EdgesGeometry(outerIco);
    outerIco.dispose();

    const innerOct = new THREE.IcosahedronGeometry(SPHERE_RADIUS * 0.34, 0);
    const innerOctEdges = new THREE.EdgesGeometry(innerOct);
    innerOct.dispose();

    const stride = Math.floor(GEODESIC_NODE_COUNT / ACTIVE_NODE_COUNT);
    const activeIdx = Array.from(
      { length: ACTIVE_NODE_COUNT },
      (_, idx) => (idx * stride + 7) % GEODESIC_NODE_COUNT
    );

    const vecPositions = new Float32Array(TELEMETRY_VECTOR_COUNT * 6);
    for (let k = 0; k < TELEMETRY_VECTOR_COUNT; k++) {
      const target = pts[activeIdx[(k * 3) % activeIdx.length]];
      const base = k * 6;
      vecPositions[base] = target.x * 0.28;
      vecPositions[base + 1] = target.y * 0.28;
      vecPositions[base + 2] = target.z * 0.28;
      vecPositions[base + 3] = target.x;
      vecPositions[base + 4] = target.y;
      vecPositions[base + 5] = target.z;
    }
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute("position", new THREE.BufferAttribute(vecPositions, 3));

    const axisGeo = new THREE.BufferGeometry();
    axisGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [0, -SPHERE_RADIUS * 1.32, 0, 0, SPHERE_RADIUS * 1.32, 0],
        3
      )
    );

    return {
      points: pts,
      activeIndices: activeIdx,
      chordGeometry: cGeo,
      equatorGeo: eq,
      upperLatGeo: up,
      lowerLatGeo: lo,
      meridianGeo: mGeo,
      innerEdgeGeo: outerIcoEdges,
      innerCoreGeo: innerOctEdges,
      vectorGeo: vGeo,
      axisStrutGeo: axisGeo,
    };
  }, []);

  useEffect(() => {
    if (!baseNodesRef.current) return;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      baseNodesRef.current.setMatrixAt(i, dummy.matrix);
    }
    baseNodesRef.current.instanceMatrix.needsUpdate = true;
  }, [points, dummy]);

  useEffect(() => {
    return () => {
      chordGeometry.dispose();
      equatorGeo.dispose();
      upperLatGeo.dispose();
      lowerLatGeo.dispose();
      meridianGeo.dispose();
      innerEdgeGeo.dispose();
      innerCoreGeo.dispose();
      vectorGeo.dispose();
      axisStrutGeo.dispose();
    };
  }, [
    chordGeometry,
    equatorGeo,
    upperLatGeo,
    lowerLatGeo,
    meridianGeo,
    innerEdgeGeo,
    innerCoreGeo,
    vectorGeo,
    axisStrutGeo,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const t = state.clock.elapsedTime;
    const rate = 1 - Math.exp(-9 * dt);

    liveShadow.lerp(targetShadow, rate);
    liveMid.lerp(targetMid, rate);
    liveAccent.lerp(targetAccent, rate);
    liveSpecular.lerp(targetSpecular, rate);

    const targetPulse = isSpeaking
      ? Math.max(0.24, audioAmplitude)
      : 0.04 * (0.5 + 0.5 * Math.sin(t * 1.6));
    pulseSmooth.current +=
      (targetPulse - pulseSmooth.current) * (1 - Math.exp(-12 * dt));

    const explodeTarget = exploded ? 1 : 0;
    explodeProgress.current +=
      (explodeTarget - explodeProgress.current) * (1 - Math.exp(-7.5 * dt));

    if (rootRef.current) {
      rootRef.current.rotation.y += dt * (isSpeaking ? 0.34 : 0.13);
      rootRef.current.rotation.x = 0.22 + 0.045 * Math.sin(t * 0.42);
      rootRef.current.scale.setScalar(1 + pulseSmooth.current * 0.045);
    }

    if (innerCageRef.current) {
      innerCageRef.current.rotation.y -= dt * 0.28;
      innerCageRef.current.rotation.z += dt * 0.14;
      innerCageRef.current.scale.setScalar(1 - explodeProgress.current * 0.12);
    }

    if (gimbalARef.current) {
      gimbalARef.current.rotation.z += dt * 0.22;
      gimbalARef.current.rotation.x = 0.42;
      gimbalARef.current.scale.setScalar(1 + explodeProgress.current * 0.14);
    }

    if (gimbalBRef.current) {
      gimbalBRef.current.rotation.x -= dt * 0.19;
      gimbalBRef.current.rotation.z = -0.38;
      gimbalBRef.current.scale.setScalar(1 + explodeProgress.current * 0.18);
    }

    if (upperBandRef.current && lowerBandRef.current) {
      const offset = explodeProgress.current * 0.36;
      upperBandRef.current.position.y = offset;
      lowerBandRef.current.position.y = -offset;
    }

    // Structural mesh stays grounded in shadow -> mid tonal stops (no bloom washout)
    if (chordMatRef.current) {
      scratchColor.copy(liveShadow).lerp(liveMid, 0.58);
      chordMatRef.current.color.copy(scratchColor);
    }
    if (meridianMatRef.current) {
      scratchColor.copy(liveMid).lerp(liveAccent, 0.35);
      meridianMatRef.current.color.copy(scratchColor);
    }
    if (bandUpperMatRef.current) bandUpperMatRef.current.color.copy(liveMid);
    if (bandLowerMatRef.current) bandLowerMatRef.current.color.copy(liveMid);
    if (gimbalAMatRef.current) {
      scratchColor.copy(liveShadow).lerp(liveMid, 0.65);
      gimbalAMatRef.current.color.copy(scratchColor);
    }
    if (gimbalBMatRef.current) {
      scratchColor.copy(liveShadow).lerp(liveMid, 0.42);
      gimbalBMatRef.current.color.copy(scratchColor);
    }
    if (baseNodeMatRef.current) {
      scratchColor.copy(liveMid).lerp(liveAccent, 0.45);
      baseNodeMatRef.current.color.copy(scratchColor);
    }

    // Selective HDR emissive glow (> 1.08 threshold) using accent & specular stops
    const energyGain = 2.0 + pulseSmooth.current * 1.35;
    if (activeNodeMatRef.current) {
      scratchColor.copy(liveAccent).lerp(liveSpecular, 0.45);
      activeNodeMatRef.current.color
        .copy(scratchColor)
        .multiplyScalar(energyGain);
    }
    if (vectorMatRef.current) {
      vectorMatRef.current.color
        .copy(liveAccent)
        .multiplyScalar(1.35 + pulseSmooth.current * 0.85);
    }
    if (coreRingMatRef.current) {
      coreRingMatRef.current.color.copy(liveAccent);
      coreRingMatRef.current.emissive.copy(liveAccent);
      coreRingMatRef.current.emissiveIntensity = 2.1 + pulseSmooth.current * 1.2;
    }
    if (coreKernelMatRef.current) {
      coreKernelMatRef.current.color.copy(liveSpecular);
      coreKernelMatRef.current.emissive.copy(liveSpecular);
      coreKernelMatRef.current.emissiveIntensity =
        2.5 + pulseSmooth.current * 1.4;
    }

    if (activeNodesRef.current) {
      const shellExpand = 1 + explodeProgress.current * 0.12;
      for (let k = 0; k < activeIndices.length; k++) {
        const p = points[activeIndices[k]];
        const wave = 0.85 + 0.55 * Math.sin(t * 2.6 + k * 0.45);
        dummy.position.set(
          p.x * shellExpand,
          p.y * shellExpand,
          p.z * shellExpand
        );
        dummy.scale.setScalar(wave * (1 + pulseSmooth.current * 0.5));
        dummy.updateMatrix();
        activeNodesRef.current.setMatrixAt(k, dummy.matrix);
      }
      activeNodesRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={rootRef}>
      {/* 3182 precision 1px geodesic chords */}
      <lineSegments geometry={chordGeometry}>
        <lineBasicMaterial ref={chordMatRef} color={palette.mid} />
      </lineSegments>

      {/* Latitude / Equator / Meridian datum rings */}
      <lineSegments geometry={equatorGeo}>
        <lineBasicMaterial ref={meridianMatRef} color={palette.mid} />
      </lineSegments>
      <lineSegments ref={upperBandRef} geometry={upperLatGeo}>
        <lineBasicMaterial
          ref={bandUpperMatRef}
          color={palette.mid}
          transparent
          opacity={0.48}
        />
      </lineSegments>
      <lineSegments ref={lowerBandRef} geometry={lowerLatGeo}>
        <lineBasicMaterial
          ref={bandLowerMatRef}
          color={palette.mid}
          transparent
          opacity={0.48}
        />
      </lineSegments>
      <lineSegments geometry={meridianGeo}>
        <lineBasicMaterial color={palette.mid} transparent opacity={0.28} />
      </lineSegments>
      <lineSegments geometry={axisStrutGeo}>
        <lineBasicMaterial color={palette.mid} transparent opacity={0.22} />
      </lineSegments>

      {/* Concentric mechanical CAD gimbal rings */}
      <group ref={gimbalARef}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[SPHERE_RADIUS * 1.15, 0.012, 8, 96]} />
          <meshStandardMaterial
            ref={gimbalAMatRef}
            color={palette.mid}
            metalness={0.82}
            roughness={0.3}
          />
        </mesh>
      </group>
      <group ref={gimbalBRef}>
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[SPHERE_RADIUS * 1.21, 0.009, 8, 96]} />
          <meshStandardMaterial
            ref={gimbalBMatRef}
            color={palette.shadowDeep}
            metalness={0.82}
            roughness={0.35}
          />
        </mesh>
      </group>

      {/* Inner counter-rotating polyhedral wireframe & selective emissive core */}
      <group ref={innerCageRef}>
        <lineSegments geometry={innerEdgeGeo}>
          <lineBasicMaterial color={palette.mid} transparent opacity={0.42} />
        </lineSegments>
        <lineSegments geometry={innerCoreGeo}>
          <lineBasicMaterial color={palette.accent} transparent opacity={0.55} />
        </lineSegments>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[SPHERE_RADIUS * 0.36, 0.016, 10, 64]} />
          <meshStandardMaterial
            ref={coreRingMatRef}
            color={palette.accent}
            emissive={palette.accent}
            emissiveIntensity={2.2}
            toneMapped={false}
          />
        </mesh>
        <mesh>
          <octahedronGeometry args={[SPHERE_RADIUS * 0.14, 0]} />
          <meshStandardMaterial
            ref={coreKernelMatRef}
            color={palette.specular}
            emissive={palette.specular}
            emissiveIntensity={2.6}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Selective emissive radial telemetry vectors */}
      <lineSegments geometry={vectorGeo}>
        <lineBasicMaterial
          ref={vectorMatRef}
          color={palette.accent}
          toneMapped={false}
        />
      </lineSegments>

      {/* 1280 geodesic lattice nodes */}
      <instancedMesh
        ref={baseNodesRef}
        args={[undefined, undefined, GEODESIC_NODE_COUNT]}
      >
        <octahedronGeometry args={[0.011, 0]} />
        <meshBasicMaterial ref={baseNodeMatRef} color={palette.mid} />
      </instancedMesh>

      {/* 48 active telemetry nodes (selective HDR bloom) */}
      <instancedMesh
        ref={activeNodesRef}
        args={[undefined, undefined, ACTIVE_NODE_COUNT]}
      >
        <octahedronGeometry args={[0.022, 0]} />
        <meshBasicMaterial
          ref={activeNodeMatRef}
          color={palette.specular}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
};
