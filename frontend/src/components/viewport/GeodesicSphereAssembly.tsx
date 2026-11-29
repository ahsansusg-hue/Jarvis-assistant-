import React, { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface GeodesicSphereAssemblyProps {
  accentColor: string;
  isSpeaking: boolean;
  audioAmplitude: number;
  exploded: boolean;
}

const NODE_COUNT = 84;
const SPHERE_RADIUS = 1.24;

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
  accentColor,
  isSpeaking,
  audioAmplitude,
  exploded,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const innerCageRef = useRef<THREE.LineSegments>(null);
  const instancedRef = useRef<THREE.InstancedMesh>(null);
  const upperBandRef = useRef<THREE.LineSegments>(null);
  const lowerBandRef = useRef<THREE.LineSegments>(null);

  const chordMatRef = useRef<THREE.LineBasicMaterial>(null);
  const meridianMatRef = useRef<THREE.LineBasicMaterial>(null);
  const nodeMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const targetColor = useMemo(() => new THREE.Color(accentColor), [accentColor]);
  const liveColor = useMemo(() => new THREE.Color(accentColor), []);
  const dimColor = useMemo(() => new THREE.Color("#060911"), []);
  const scratchColor = useMemo(() => new THREE.Color(), []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const explodeProgress = useRef(0);
  const pulseSmooth = useRef(0);

  const { points, chordGeometry, equatorGeo, upperLatGeo, lowerLatGeo, meridianGeo, innerGeo } =
    useMemo(() => {
      const pts = buildFibonacciPoints(NODE_COUNT, SPHERE_RADIUS);

      // Build crisp 1px geodesic chords between neighboring nodes
      const maxChordDistSq = (SPHERE_RADIUS * 0.58) ** 2;
      const chordVerts: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          if (pts[i].distanceToSquared(pts[j]) <= maxChordDistSq) {
            chordVerts.push(pts[i].x, pts[i].y, pts[i].z);
            chordVerts.push(pts[j].x, pts[j].y, pts[j].z);
          }
        }
      }
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(chordVerts, 3)
      );

      const makeRing = (r: number, y: number, plane: "xz" | "xy" | "yz") => {
        const g = new THREE.BufferGeometry();
        g.setAttribute(
          "position",
          new THREE.BufferAttribute(buildCirclePositions(r, y, 64, plane), 3)
        );
        return g;
      };

      const latY = 0.56 * SPHERE_RADIUS;
      const latR = Math.sqrt(Math.max(0, SPHERE_RADIUS ** 2 - latY ** 2));

      const eq = makeRing(SPHERE_RADIUS * 1.03, 0, "xz");
      const up = makeRing(latR * 1.02, latY, "xz");
      const lo = makeRing(latR * 1.02, -latY, "xz");

      // Orthogonal datum meridians
      const m1 = buildCirclePositions(SPHERE_RADIUS * 1.01, 0, 64, "xy");
      const m2 = buildCirclePositions(SPHERE_RADIUS * 1.01, 0, 64, "yz");
      const mergedMeridians = new Float32Array(m1.length + m2.length);
      mergedMeridians.set(m1, 0);
      mergedMeridians.set(m2, m1.length);
      const mGeo = new THREE.BufferGeometry();
      mGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(mergedMeridians, 3)
      );

      const ico = new THREE.IcosahedronGeometry(SPHERE_RADIUS * 0.58, 1);
      const edges = new THREE.EdgesGeometry(ico);
      ico.dispose();

      return {
        points: pts,
        chordGeometry: cGeo,
        equatorGeo: eq,
        upperLatGeo: up,
        lowerLatGeo: lo,
        meridianGeo: mGeo,
        innerGeo: edges,
      };
    }, []);

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const colorRate = 1 - Math.exp(-10 * dt);
    liveColor.lerp(targetColor, colorRate);

    // Damped speech/audio amplitude response
    const targetPulse = isSpeaking
      ? Math.max(0.2, audioAmplitude)
      : 0.03 * (0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 1.8));
    pulseSmooth.current += (targetPulse - pulseSmooth.current) * (1 - Math.exp(-12 * dt));

    // Mechanical axial band offset when exploded
    const explodeTarget = exploded ? 1 : 0;
    explodeProgress.current +=
      (explodeTarget - explodeProgress.current) * (1 - Math.exp(-7.5 * dt));

    if (rootRef.current) {
      const spinSpeed = isSpeaking ? 0.34 : 0.14;
      rootRef.current.rotation.y += dt * spinSpeed;
      rootRef.current.rotation.x = 0.22 + 0.05 * Math.sin(state.clock.elapsedTime * 0.45);
      const s = 1 + pulseSmooth.current * 0.055;
      rootRef.current.scale.setScalar(s);
    }

    if (innerCageRef.current) {
      innerCageRef.current.rotation.y -= dt * 0.26;
      innerCageRef.current.rotation.z += dt * 0.12;
    }

    if (upperBandRef.current && lowerBandRef.current) {
      const offset = explodeProgress.current * 0.42;
      upperBandRef.current.position.y = offset;
      lowerBandRef.current.position.y = -offset;
    }

    if (chordMatRef.current) {
      scratchColor.copy(dimColor).lerp(liveColor, 0.32);
      chordMatRef.current.color.copy(scratchColor);
    }
    if (meridianMatRef.current) {
      scratchColor.copy(dimColor).lerp(liveColor, 0.52);
      meridianMatRef.current.color.copy(scratchColor);
    }
    if (nodeMatRef.current) {
      nodeMatRef.current.color.copy(liveColor);
    }

    if (instancedRef.current) {
      const shellExpand = 1 + explodeProgress.current * 0.16 + pulseSmooth.current * 0.04;
      const nodeScale = 1 + pulseSmooth.current * 0.42;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        dummy.position.set(
          p.x * shellExpand,
          p.y * shellExpand,
          p.z * shellExpand
        );
        dummy.scale.setScalar(nodeScale);
        dummy.updateMatrix();
        instancedRef.current.setMatrixAt(i, dummy.matrix);
      }
      instancedRef.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group ref={rootRef}>
      {/* Geodesic 1px structural chords */}
      <lineSegments geometry={chordGeometry}>
        <lineBasicMaterial ref={chordMatRef} color={accentColor} />
      </lineSegments>

      {/* Equator & latitude datum rings */}
      <lineSegments geometry={equatorGeo}>
        <lineBasicMaterial ref={meridianMatRef} color={accentColor} />
      </lineSegments>
      <lineSegments ref={upperBandRef} geometry={upperLatGeo}>
        <lineBasicMaterial color={accentColor} transparent opacity={0.5} />
      </lineSegments>
      <lineSegments ref={lowerBandRef} geometry={lowerLatGeo}>
        <lineBasicMaterial color={accentColor} transparent opacity={0.5} />
      </lineSegments>

      {/* Orthogonal meridians */}
      <lineSegments geometry={meridianGeo}>
        <lineBasicMaterial color={accentColor} transparent opacity={0.28} />
      </lineSegments>

      {/* Inner counter-rotating polyhedral datum cage */}
      <lineSegments ref={innerCageRef} geometry={innerGeo}>
        <lineBasicMaterial color={accentColor} transparent opacity={0.45} />
      </lineSegments>

      {/* Fibonacci node array */}
      <instancedMesh
        ref={instancedRef}
        args={[undefined, undefined, NODE_COUNT]}
      >
        <octahedronGeometry args={[0.028, 0]} />
        <meshBasicMaterial ref={nodeMatRef} color={accentColor} />
      </instancedMesh>
    </group>
  );
};
