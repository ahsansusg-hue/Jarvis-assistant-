import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ModePalette } from "@/types/jarvis";

interface AxialArcReactorAssemblyProps {
  palette: ModePalette;
  isSpeaking: boolean;
  audioAmplitude: number;
  exploded: boolean;
}

const BEZEL_SEGMENTS = 12;
const DISH_RIBS = 24;
const COLLAR_TEETH = 24;
const PIN_COUNT = 12;
const CRADLE_RIBS = 16;
const COIL_TURNS = 6;
const STATOR_RODS = 8;

export const AxialArcReactorAssembly: React.FC<AxialArcReactorAssemblyProps> = ({
  palette,
  isSpeaking,
  audioAmplitude,
  exploded,
}) => {
  const rootRef = useRef<THREE.Group>(null);
  const bezelRef = useRef<THREE.Group>(null);
  const dishRef = useRef<THREE.Group>(null);
  const collarRef = useRef<THREE.Group>(null);
  const coilRef = useRef<THREE.Group>(null);
  const cradleRef = useRef<THREE.Group>(null);

  const axisLineMatRef = useRef<THREE.LineBasicMaterial>(null);
  const guideVectorsMatRef = useRef<THREE.LineBasicMaterial>(null);
  const wireframeMatRef = useRef<THREE.LineBasicMaterial>(null);

  const targetShadow = useMemo(
    () => new THREE.Color(palette.shadowDeep),
    [palette.shadowDeep]
  );
  const targetAmbient = useMemo(
    () => new THREE.Color(palette.ambient),
    [palette.ambient]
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

  const liveShadow = useMemo(() => new THREE.Color(palette.shadowDeep), []);
  const liveAmbient = useMemo(() => new THREE.Color(palette.ambient), []);
  const liveMid = useMemo(() => new THREE.Color(palette.mid), []);
  const liveAccent = useMemo(() => new THREE.Color(palette.accent), []);
  const liveSpecular = useMemo(() => new THREE.Color(palette.specular), []);
  const scratchColor = useMemo(() => new THREE.Color(), []);

  const explodeProgress = useRef(exploded ? 1 : 0);
  const speechSmooth = useRef(0);

  // Selective HDR emissive materials (toneMapped: false)
  const bezelGlowMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.accent,
        emissive: palette.accent,
        emissiveIntensity: 2.35,
        roughness: 0.2,
        metalness: 0.1,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const dishOpticalRingMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.accent,
        emissive: palette.accent,
        emissiveIntensity: 1.9,
        roughness: 0.25,
        metalness: 0.2,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const pinTipGlowMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.specular,
        emissive: palette.specular,
        emissiveIntensity: 2.55,
        roughness: 0.15,
        metalness: 0.1,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const plasmaCoreMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.specular,
        emissive: palette.specular,
        emissiveIntensity: 2.8,
        roughness: 0.15,
        metalness: 0.05,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Tonal machined structural materials (tinted subtly by mode shadow/mid stops)
  const gunmetalMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#1B2433",
        metalness: 0.82,
        roughness: 0.34,
      }),
    []
  );

  const brushedAlloyMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#8A99AE",
        metalness: 0.78,
        roughness: 0.32,
      }),
    []
  );

  const cradleDarkMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#111113",
        metalness: 0.76,
        roughness: 0.42,
      }),
    []
  );

  const pinShaftMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: palette.mid,
        metalness: 0.7,
        roughness: 0.28,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const {
    datumAxisGeo,
    axialGuidesGeo,
    bezelBlockEdgesGeo,
    dishRimEdgesGeo,
    collarEdgesGeo,
    flangeEdgesGeo,
    cradleBaseEdgesGeo,
  } = useMemo(() => {
    const axis = new THREE.BufferGeometry();
    axis.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, -1.75, 0, 0, 1.75, 0], 3)
    );

    const guideVerts: number[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const r = 0.96;
      guideVerts.push(
        Math.cos(a) * r,
        -1.35,
        Math.sin(a) * r,
        Math.cos(a) * r,
        1.35,
        Math.sin(a) * r
      );
    }
    const guides = new THREE.BufferGeometry();
    guides.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(guideVerts, 3)
    );

    const bBox = new THREE.BoxGeometry(0.18, 0.11, 0.44);
    const bEdges = new THREE.EdgesGeometry(bBox);
    bBox.dispose();

    const dCyl = new THREE.CylinderGeometry(0.95, 0.95, 0.04, 36, 1, true);
    const dEdges = new THREE.EdgesGeometry(dCyl);
    dCyl.dispose();

    const cCyl = new THREE.CylinderGeometry(0.85, 0.85, 0.07, 24);
    const cEdges = new THREE.EdgesGeometry(cCyl);
    cCyl.dispose();

    const fCyl = new THREE.CylinderGeometry(0.5, 0.5, 0.025, 24);
    const fEdges = new THREE.EdgesGeometry(fCyl);
    fCyl.dispose();

    const crCyl = new THREE.CylinderGeometry(0.52, 0.46, 0.07, 24);
    const crEdges = new THREE.EdgesGeometry(crCyl);
    crCyl.dispose();

    return {
      datumAxisGeo: axis,
      axialGuidesGeo: guides,
      bezelBlockEdgesGeo: bEdges,
      dishRimEdgesGeo: dEdges,
      collarEdgesGeo: cEdges,
      flangeEdgesGeo: fEdges,
      cradleBaseEdgesGeo: crEdges,
    };
  }, []);

  useEffect(() => {
    return () => {
      bezelGlowMaterial.dispose();
      dishOpticalRingMaterial.dispose();
      pinTipGlowMaterial.dispose();
      plasmaCoreMaterial.dispose();
      gunmetalMaterial.dispose();
      brushedAlloyMaterial.dispose();
      cradleDarkMaterial.dispose();
      pinShaftMaterial.dispose();
      datumAxisGeo.dispose();
      axialGuidesGeo.dispose();
      bezelBlockEdgesGeo.dispose();
      dishRimEdgesGeo.dispose();
      collarEdgesGeo.dispose();
      flangeEdgesGeo.dispose();
      cradleBaseEdgesGeo.dispose();
    };
  }, [
    bezelGlowMaterial,
    dishOpticalRingMaterial,
    pinTipGlowMaterial,
    plasmaCoreMaterial,
    gunmetalMaterial,
    brushedAlloyMaterial,
    cradleDarkMaterial,
    pinShaftMaterial,
    datumAxisGeo,
    axialGuidesGeo,
    bezelBlockEdgesGeo,
    dishRimEdgesGeo,
    collarEdgesGeo,
    flangeEdgesGeo,
    cradleBaseEdgesGeo,
  ]);

  const bezelItems = useMemo(
    () =>
      Array.from({ length: BEZEL_SEGMENTS }, (_, i) => {
        const angle = (i / BEZEL_SEGMENTS) * Math.PI * 2;
        return {
          key: i,
          angle,
          x: Math.cos(angle) * 1.15,
          z: Math.sin(angle) * 1.15,
        };
      }),
    []
  );

  const dishRibItems = useMemo(
    () =>
      Array.from({ length: DISH_RIBS }, (_, i) => {
        const angle = (i / DISH_RIBS) * Math.PI * 2;
        return {
          key: i,
          angle,
          x: Math.cos(angle) * 0.72,
          z: Math.sin(angle) * 0.72,
        };
      }),
    []
  );

  const collarToothItems = useMemo(
    () =>
      Array.from({ length: COLLAR_TEETH }, (_, i) => {
        const angle = (i / COLLAR_TEETH) * Math.PI * 2;
        return {
          key: i,
          angle,
          x: Math.cos(angle) * 0.89,
          z: Math.sin(angle) * 0.89,
        };
      }),
    []
  );

  const pinItems = useMemo(
    () =>
      Array.from({ length: PIN_COUNT }, (_, i) => {
        const angle = (i / PIN_COUNT) * Math.PI * 2;
        return {
          key: i,
          x: Math.cos(angle) * 0.7,
          z: Math.sin(angle) * 0.7,
        };
      }),
    []
  );

  const statorRodItems = useMemo(
    () =>
      Array.from({ length: STATOR_RODS }, (_, i) => {
        const angle = (i / STATOR_RODS) * Math.PI * 2;
        return {
          key: i,
          x: Math.cos(angle) * 0.47,
          z: Math.sin(angle) * 0.47,
        };
      }),
    []
  );

  const cradleRibItems = useMemo(
    () =>
      Array.from({ length: CRADLE_RIBS }, (_, i) => {
        const angle = (i / CRADLE_RIBS) * Math.PI * 2;
        return {
          key: i,
          angle,
          x: Math.cos(angle) * 0.7,
          z: Math.sin(angle) * 0.7,
        };
      }),
    []
  );

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);
    const t = state.clock.elapsedTime;
    const rate = 1 - Math.exp(-9 * dt);

    liveShadow.lerp(targetShadow, rate);
    liveAmbient.lerp(targetAmbient, rate);
    liveMid.lerp(targetMid, rate);
    liveAccent.lerp(targetAccent, rate);
    liveSpecular.lerp(targetSpecular, rate);

    const targetSpeech = isSpeaking ? Math.max(0.24, audioAmplitude) : 0;
    speechSmooth.current +=
      (targetSpeech - speechSmooth.current) * (1 - Math.exp(-11 * dt));

    const pulseBoost = 1 + speechSmooth.current * 0.65 + 0.08 * Math.sin(t * 2.2);

    // Multi-stop housing tinting
    scratchColor.set("#181A20").lerp(liveShadow, 0.42);
    cradleDarkMaterial.color.copy(scratchColor);

    scratchColor.set("#1E2430").lerp(liveAmbient, 0.35);
    gunmetalMaterial.color.copy(scratchColor);

    pinShaftMaterial.color.copy(liveMid);

    // Selective HDR emissives (accent for perimeter rings, specular for core & pins)
    bezelGlowMaterial.color.copy(liveAccent);
    bezelGlowMaterial.emissive.copy(liveAccent);
    bezelGlowMaterial.emissiveIntensity = 2.35 * pulseBoost;

    dishOpticalRingMaterial.color.copy(liveAccent);
    dishOpticalRingMaterial.emissive.copy(liveAccent);
    dishOpticalRingMaterial.emissiveIntensity = 1.9 * pulseBoost;

    pinTipGlowMaterial.color.copy(liveSpecular);
    pinTipGlowMaterial.emissive.copy(liveSpecular);
    pinTipGlowMaterial.emissiveIntensity = 2.55 * pulseBoost;

    plasmaCoreMaterial.color.copy(liveSpecular);
    plasmaCoreMaterial.emissive.copy(liveSpecular);
    plasmaCoreMaterial.emissiveIntensity = 2.85 * pulseBoost;

    if (wireframeMatRef.current) {
      scratchColor.copy(liveMid).lerp(liveAccent, 0.38);
      wireframeMatRef.current.color.copy(scratchColor);
    }

    const targetExplode = exploded ? 1 : 0;
    explodeProgress.current +=
      (targetExplode - explodeProgress.current) * (1 - Math.exp(-7.5 * dt));

    const e = explodeProgress.current;
    const lift = speechSmooth.current * 0.045;

    if (bezelRef.current) {
      bezelRef.current.position.y = 0.28 + e * 0.9 + lift;
      bezelRef.current.rotation.y += dt * (isSpeaking ? 0.56 : 0.22);
    }
    if (dishRef.current) {
      dishRef.current.position.y = 0.12 + e * 0.38 + lift * 0.5;
      dishRef.current.rotation.y -= dt * 0.15;
    }
    if (collarRef.current) {
      collarRef.current.position.y = -0.02 - e * 0.04;
      collarRef.current.rotation.y += dt * 0.18;
    }
    if (coilRef.current) {
      coilRef.current.position.y = -0.18 - e * 0.46 - lift * 0.4;
      coilRef.current.rotation.y -= dt * (isSpeaking ? 0.65 : 0.28);
    }
    if (cradleRef.current) {
      cradleRef.current.position.y = -0.37 - e * 0.86 - lift * 0.8;
      cradleRef.current.rotation.y += dt * 0.08;
    }

    if (axisLineMatRef.current) {
      axisLineMatRef.current.color.copy(liveAccent);
      axisLineMatRef.current.opacity = 0.22 + e * 0.45;
    }
    if (guideVectorsMatRef.current) {
      guideVectorsMatRef.current.color.copy(liveMid);
      guideVectorsMatRef.current.opacity = 0.14 + e * 0.38;
    }

    if (rootRef.current) {
      rootRef.current.rotation.x = 0.38 + 0.035 * Math.sin(t * 0.4);
    }
  });

  return (
    <group ref={rootRef}>
      <lineSegments geometry={datumAxisGeo}>
        <lineBasicMaterial
          ref={axisLineMatRef}
          color={palette.accent}
          transparent
          opacity={0.25}
        />
      </lineSegments>
      <lineSegments geometry={axialGuidesGeo}>
        <lineBasicMaterial
          ref={guideVectorsMatRef}
          color={palette.mid}
          transparent
          opacity={0.14}
        />
      </lineSegments>

      {/* 1. Segmented Outer Illuminated Bezel Ring */}
      <group ref={bezelRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={gunmetalMaterial}>
          <torusGeometry args={[1.15, 0.034, 12, 72]} />
        </mesh>
        <mesh
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, -0.025, 0]}
          material={bezelGlowMaterial}
        >
          <torusGeometry args={[1.03, 0.015, 10, 72]} />
        </mesh>
        <mesh
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0.03, 0]}
          material={brushedAlloyMaterial}
        >
          <torusGeometry args={[1.24, 0.012, 8, 72]} />
        </mesh>

        {bezelItems.map((seg) => (
          <group
            key={seg.key}
            position={[seg.x, 0, seg.z]}
            rotation={[0, -seg.angle, 0]}
          >
            <mesh material={gunmetalMaterial}>
              <boxGeometry args={[0.18, 0.11, 0.44]} />
            </mesh>
            <lineSegments geometry={bezelBlockEdgesGeo}>
              <lineBasicMaterial ref={wireframeMatRef} color={palette.mid} />
            </lineSegments>
            <mesh position={[-0.075, 0, 0]} material={bezelGlowMaterial}>
              <boxGeometry args={[0.045, 0.055, 0.36]} />
            </mesh>
            <mesh position={[0.08, 0.015, 0]} material={brushedAlloyMaterial}>
              <boxGeometry args={[0.04, 0.13, 0.14]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 2. Frosted / Brushed Metallic Diffuser Dish */}
      <group ref={dishRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={brushedAlloyMaterial}>
          <torusGeometry args={[0.94, 0.042, 12, 64]} />
        </mesh>
        <mesh position={[0, -0.02, 0]}>
          <cylinderGeometry args={[0.92, 0.44, 0.095, 48, 1, true]} />
          <meshStandardMaterial
            color="#52525B"
            metalness={0.68}
            roughness={0.38}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineSegments geometry={dishRimEdgesGeo} position={[0, 0.01, 0]}>
          <lineBasicMaterial
            color={palette.mid}
            transparent
            opacity={0.45}
          />
        </lineSegments>
        <mesh
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, -0.055, 0]}
          material={dishOpticalRingMaterial}
        >
          <torusGeometry args={[0.45, 0.016, 10, 48]} />
        </mesh>
        {dishRibItems.map((rib) => (
          <mesh
            key={rib.key}
            position={[rib.x, -0.015, rib.z]}
            rotation={[0, -rib.angle, 0.28]}
            material={brushedAlloyMaterial}
          >
            <boxGeometry args={[0.38, 0.018, 0.022]} />
          </mesh>
        ))}
      </group>

      {/* 3. Toothed Collar Ring with Upright Vertical Pins */}
      <group ref={collarRef}>
        <mesh material={gunmetalMaterial}>
          <cylinderGeometry args={[0.84, 0.84, 0.068, 48, 1, true]} />
        </mesh>
        <lineSegments geometry={collarEdgesGeo}>
          <lineBasicMaterial
            color={palette.mid}
            transparent
            opacity={0.42}
          />
        </lineSegments>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={brushedAlloyMaterial}>
          <torusGeometry args={[0.82, 0.028, 10, 56]} />
        </mesh>
        <mesh
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0.036, 0]}
          material={dishOpticalRingMaterial}
        >
          <torusGeometry args={[0.7, 0.008, 8, 48]} />
        </mesh>
        {collarToothItems.map((tooth) => (
          <mesh
            key={tooth.key}
            position={[tooth.x, 0, tooth.z]}
            rotation={[0, -tooth.angle, 0]}
            material={brushedAlloyMaterial}
          >
            <boxGeometry args={[0.09, 0.072, 0.055]} />
          </mesh>
        ))}
        {pinItems.map((pin) => (
          <group key={pin.key} position={[pin.x, 0.085, pin.z]}>
            <mesh material={gunmetalMaterial}>
              <cylinderGeometry args={[0.026, 0.03, 0.05, 10]} />
            </mesh>
            <mesh position={[0, 0.045, 0]} material={pinShaftMaterial}>
              <cylinderGeometry args={[0.017, 0.02, 0.14, 10]} />
            </mesh>
            <mesh position={[0, 0.125, 0]} material={pinTipGlowMaterial}>
              <cylinderGeometry args={[0.024, 0.024, 0.03, 12]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 4. Copper Electromagnetic Winding Spool Core */}
      <group ref={coilRef}>
        <mesh material={plasmaCoreMaterial}>
          <cylinderGeometry args={[0.26, 0.26, 0.25, 32]} />
        </mesh>
        <mesh
          position={[0, 0.055, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          material={plasmaCoreMaterial}
        >
          <torusGeometry args={[0.31, 0.014, 10, 48]} />
        </mesh>
        <mesh
          position={[0, -0.055, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          material={plasmaCoreMaterial}
        >
          <torusGeometry args={[0.31, 0.014, 10, 48]} />
        </mesh>

        <mesh material={gunmetalMaterial}>
          <cylinderGeometry args={[0.37, 0.37, 0.2, 32, 1, true]} />
        </mesh>
        <mesh position={[0, 0.13, 0]} material={brushedAlloyMaterial}>
          <cylinderGeometry args={[0.5, 0.5, 0.024, 32]} />
        </mesh>
        <lineSegments geometry={flangeEdgesGeo} position={[0, 0.13, 0]}>
          <lineBasicMaterial
            color={palette.accent}
            transparent
            opacity={0.45}
          />
        </lineSegments>
        <mesh position={[0, -0.13, 0]} material={brushedAlloyMaterial}>
          <cylinderGeometry args={[0.5, 0.5, 0.024, 32]} />
        </mesh>
        <lineSegments geometry={flangeEdgesGeo} position={[0, -0.13, 0]}>
          <lineBasicMaterial
            color={palette.accent}
            transparent
            opacity={0.45}
          />
        </lineSegments>

        {statorRodItems.map((rod) => (
          <mesh
            key={rod.key}
            position={[rod.x, 0, rod.z]}
            material={brushedAlloyMaterial}
          >
            <cylinderGeometry args={[0.014, 0.014, 0.26, 8]} />
          </mesh>
        ))}

        {Array.from({ length: COIL_TURNS }, (_, i) => {
          const yOff = -0.09 + i * 0.036;
          return (
            <mesh key={i} position={[0, yOff, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.425, 0.021, 12, 48]} />
              <meshStandardMaterial
                color={i % 2 === 0 ? "#C87D4B" : "#E09A6A"}
                metalness={0.88}
                roughness={0.24}
              />
            </mesh>
          );
        })}
      </group>

      {/* 5. Dark Multi-Ribbed Base Cradle */}
      <group ref={cradleRef}>
        <mesh
          position={[0, -0.14, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          material={gunmetalMaterial}
        >
          <torusGeometry args={[0.5, 0.036, 10, 48]} />
        </mesh>
        <mesh position={[0, -0.16, 0]} material={cradleDarkMaterial}>
          <cylinderGeometry args={[0.52, 0.46, 0.07, 32]} />
        </mesh>
        <lineSegments geometry={cradleBaseEdgesGeo} position={[0, -0.16, 0]}>
          <lineBasicMaterial
            color={palette.mid}
            transparent
            opacity={0.4}
          />
        </lineSegments>
        <mesh
          position={[0, -0.125, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          material={dishOpticalRingMaterial}
        >
          <torusGeometry args={[0.38, 0.009, 8, 36]} />
        </mesh>
        {cradleRibItems.map((rib) => (
          <mesh
            key={rib.key}
            position={[rib.x, -0.02, rib.z]}
            rotation={[0, -rib.angle, -0.46]}
            material={gunmetalMaterial}
          >
            <boxGeometry args={[0.044, 0.36, 0.038]} />
          </mesh>
        ))}
      </group>
    </group>
  );
};
