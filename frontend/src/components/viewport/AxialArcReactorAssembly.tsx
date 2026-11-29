import React, { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface AxialArcReactorAssemblyProps {
  accentColor: string;
  isSpeaking: boolean;
  audioAmplitude: number;
  exploded: boolean;
}

const BEZEL_SEGMENTS = 12;
const DISH_RIBS = 24;
const COLLAR_TEETH = 24;
const PIN_COUNT = 12;
const CRADLE_RIBS = 14;
const COIL_TURNS = 5;

export const AxialArcReactorAssembly: React.FC<AxialArcReactorAssemblyProps> = ({
  accentColor,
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

  const hubMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const bezelMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: accentColor,
        metalness: 0.35,
        roughness: 0.28,
      }),
    []
  );

  const pinTipMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: accentColor,
      }),
    []
  );

  useEffect(() => {
    return () => {
      bezelMaterial.dispose();
      pinTipMaterial.dispose();
    };
  }, [bezelMaterial, pinTipMaterial]);

  const targetColor = useMemo(() => new THREE.Color(accentColor), [accentColor]);
  const liveColor = useMemo(() => new THREE.Color(accentColor), []);
  const explodeProgress = useRef(exploded ? 1 : 0);
  const speechSmooth = useRef(0);

  const datumAxisGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, -1.65, 0, 0, 1.65, 0], 3)
    );
    return g;
  }, []);

  const bezelItems = useMemo(
    () =>
      Array.from({ length: BEZEL_SEGMENTS }, (_, i) => {
        const angle = (i / BEZEL_SEGMENTS) * Math.PI * 2;
        return {
          key: i,
          angle,
          x: Math.cos(angle) * 1.14,
          z: Math.sin(angle) * 1.14,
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
          x: Math.cos(angle) * 0.88,
          z: Math.sin(angle) * 0.88,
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

  const cradleRibItems = useMemo(
    () =>
      Array.from({ length: CRADLE_RIBS }, (_, i) => {
        const angle = (i / CRADLE_RIBS) * Math.PI * 2;
        return {
          key: i,
          angle,
          x: Math.cos(angle) * 0.68,
          z: Math.sin(angle) * 0.68,
        };
      }),
    []
  );

  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta);

    // Smooth mode color interpolation
    liveColor.lerp(targetColor, 1 - Math.exp(-10 * dt));
    bezelMaterial.color.copy(liveColor);
    pinTipMaterial.color.copy(liveColor);
    if (hubMatRef.current) hubMatRef.current.color.copy(liveColor);

    // Critically damped mechanical axial easing (no overshoot/bounce)
    const targetExplode = exploded ? 1 : 0;
    explodeProgress.current +=
      (targetExplode - explodeProgress.current) * (1 - Math.exp(-7.5 * dt));

    const targetSpeech = isSpeaking ? Math.max(0.2, audioAmplitude) : 0;
    speechSmooth.current +=
      (targetSpeech - speechSmooth.current) * (1 - Math.exp(-10 * dt));

    const e = explodeProgress.current;
    const lift = speechSmooth.current * 0.045;

    // Stacked vertical positions along central Y axis
    if (bezelRef.current) {
      bezelRef.current.position.y = 0.28 + e * 0.86 + lift;
      bezelRef.current.rotation.y += dt * (isSpeaking ? 0.55 : 0.24);
    }
    if (dishRef.current) {
      dishRef.current.position.y = 0.12 + e * 0.36 + lift * 0.5;
      dishRef.current.rotation.y -= dt * 0.14;
    }
    if (collarRef.current) {
      collarRef.current.position.y = -0.02 - e * 0.04;
      collarRef.current.rotation.y += dt * 0.18;
    }
    if (coilRef.current) {
      coilRef.current.position.y = -0.18 - e * 0.44 - lift * 0.4;
      coilRef.current.rotation.y -= dt * (isSpeaking ? 0.65 : 0.28);
    }
    if (cradleRef.current) {
      cradleRef.current.position.y = -0.36 - e * 0.82 - lift * 0.8;
      cradleRef.current.rotation.y += dt * 0.08;
    }

    if (axisLineMatRef.current) {
      axisLineMatRef.current.color.copy(liveColor);
      axisLineMatRef.current.opacity = 0.18 + e * 0.42;
    }

    if (rootRef.current) {
      rootRef.current.rotation.x = 0.38 + 0.04 * Math.sin(state.clock.elapsedTime * 0.4);
    }
  });

  return (
    <group ref={rootRef}>
      {/* Central CAD axial datum line */}
      <lineSegments geometry={datumAxisGeo}>
        <lineBasicMaterial
          ref={axisLineMatRef}
          color={accentColor}
          transparent
          opacity={0.2}
        />
      </lineSegments>

      {/* 1. Segmented outer illuminated bezel ring (mode-accented) */}
      <group ref={bezelRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.14, 0.032, 12, 64]} />
          <meshStandardMaterial
            color="#263345"
            metalness={0.75}
            roughness={0.32}
          />
        </mesh>
        {bezelItems.map((seg) => (
          <group
            key={seg.key}
            position={[seg.x, 0, seg.z]}
            rotation={[0, -seg.angle, 0]}
          >
            <mesh material={bezelMaterial}>
              <boxGeometry args={[0.14, 0.09, 0.44]} />
            </mesh>
            <mesh position={[-0.09, 0.01, 0]}>
              <boxGeometry args={[0.04, 0.11, 0.16]} />
              <meshStandardMaterial
                color="#B8C4D4"
                metalness={0.8}
                roughness={0.25}
              />
            </mesh>
          </group>
        ))}
        {/* Shared reactive material sync via dedicated inner ring */}
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.025, 0]}>
          <torusGeometry args={[1.02, 0.014, 8, 48]} />
          <meshBasicMaterial ref={hubMatRef} color={accentColor} />
        </mesh>
      </group>

      {/* 2. Frosted / brushed metallic diffuser dish */}
      <group ref={dishRef}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.92, 0.045, 12, 48]} />
          <meshStandardMaterial
            color="#C4D0DE"
            metalness={0.72}
            roughness={0.34}
          />
        </mesh>
        <mesh position={[0, -0.02, 0]}>
          <cylinderGeometry args={[0.9, 0.44, 0.09, 36, 1, true]} />
          <meshStandardMaterial
            color="#66768A"
            metalness={0.65}
            roughness={0.42}
            side={THREE.DoubleSide}
          />
        </mesh>
        {dishRibItems.map((rib) => (
          <mesh
            key={rib.key}
            position={[rib.x, -0.015, rib.z]}
            rotation={[0, -rib.angle, 0.28]}
          >
            <boxGeometry args={[0.38, 0.018, 0.022]} />
            <meshStandardMaterial
              color="#9EB0C4"
              metalness={0.75}
              roughness={0.28}
            />
          </mesh>
        ))}
      </group>

      {/* 3. Toothed collar ring with upright vertical pins */}
      <group ref={collarRef}>
        <mesh>
          <cylinderGeometry args={[0.84, 0.84, 0.06, 36, 1, true]} />
          <meshStandardMaterial
            color="#556578"
            metalness={0.78}
            roughness={0.32}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.82, 0.03, 10, 48]} />
          <meshStandardMaterial
            color="#8A9BB0"
            metalness={0.82}
            roughness={0.26}
          />
        </mesh>
        {collarToothItems.map((tooth) => (
          <mesh
            key={tooth.key}
            position={[tooth.x, 0, tooth.z]}
            rotation={[0, -tooth.angle, 0]}
          >
            <boxGeometry args={[0.09, 0.065, 0.06]} />
            <meshStandardMaterial
              color="#A5B4C7"
              metalness={0.8}
              roughness={0.25}
            />
          </mesh>
        ))}
        {pinItems.map((pin) => (
          <group key={pin.key} position={[pin.x, 0.08, pin.z]}>
            <mesh>
              <cylinderGeometry args={[0.018, 0.022, 0.16, 10]} />
              <meshStandardMaterial
                color="#3B82F6"
                metalness={0.65}
                roughness={0.3}
              />
            </mesh>
            <mesh position={[0, 0.09, 0]} material={pinTipMaterial}>
              <cylinderGeometry args={[0.024, 0.024, 0.028, 10]} />
            </mesh>
          </group>
        ))}
      </group>

      {/* 4. Copper electromagnetic winding spool core */}
      <group ref={coilRef}>
        <mesh>
          <cylinderGeometry args={[0.38, 0.38, 0.24, 32]} />
          <meshStandardMaterial
            color="#1E293B"
            metalness={0.8}
            roughness={0.32}
          />
        </mesh>
        <mesh position={[0, 0.12, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.45, 0.022, 10, 36]} />
          <meshStandardMaterial
            color="#94A3B8"
            metalness={0.82}
            roughness={0.24}
          />
        </mesh>
        <mesh position={[0, -0.12, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.45, 0.022, 10, 36]} />
          <meshStandardMaterial
            color="#94A3B8"
            metalness={0.82}
            roughness={0.24}
          />
        </mesh>
        {Array.from({ length: COIL_TURNS }, (_, i) => {
          const yOff = -0.072 + i * 0.036;
          return (
            <mesh key={i} position={[0, yOff, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.42, 0.024, 12, 42]} />
              <meshStandardMaterial
                color={i % 2 === 0 ? "#C87D4B" : "#E09A6A"}
                metalness={0.88}
                roughness={0.24}
              />
            </mesh>
          );
        })}
      </group>

      {/* 5. Dark multi-ribbed base cradle */}
      <group ref={cradleRef}>
        <mesh position={[0, -0.14, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.48, 0.036, 10, 36]} />
          <meshStandardMaterial
            color="#2C3B4E"
            metalness={0.78}
            roughness={0.36}
          />
        </mesh>
        <mesh position={[0, -0.16, 0]}>
          <cylinderGeometry args={[0.46, 0.42, 0.06, 28]} />
          <meshStandardMaterial
            color="#111824"
            metalness={0.7}
            roughness={0.45}
          />
        </mesh>
        {cradleRibItems.map((rib) => (
          <mesh
            key={rib.key}
            position={[rib.x, -0.02, rib.z]}
            rotation={[0, -rib.angle, -0.46]}
          >
            <boxGeometry args={[0.045, 0.34, 0.04]} />
            <meshStandardMaterial
              color="#233042"
              metalness={0.72}
              roughness={0.38}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
};
