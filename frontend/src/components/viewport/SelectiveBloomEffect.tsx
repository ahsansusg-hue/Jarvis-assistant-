import React, { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

interface SelectiveBloomEffectProps {
  threshold?: number;
  strength?: number;
  radius?: number;
}

/**
 * Luminance-threshold post-processing pipeline using a HalfFloat HDR render target.
 * Materials below threshold (dark #060911 background, structural hairlines, gunmetal)
 * stay razor-sharp with zero washout; only selective HDR emissive parts bloom.
 */
export const SelectiveBloomEffect: React.FC<SelectiveBloomEffectProps> = ({
  threshold = 1.08,
  strength = 0.4,
  radius = 0.24,
}) => {
  const { gl, scene, camera, size } = useThree();

  const { composer, renderTarget, bloomPass } = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, size.width),
      Math.max(1, size.height),
      {
        type: THREE.HalfFloatType,
        samples: 4,
      }
    );
    const comp = new EffectComposer(gl, rt);
    const renderPass = new RenderPass(scene, camera);
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, size.width), Math.max(1, size.height)),
      strength,
      radius,
      threshold
    );
    const outputPass = new OutputPass();

    comp.addPass(renderPass);
    comp.addPass(bloom);
    comp.addPass(outputPass);

    return { composer: comp, renderTarget: rt, bloomPass: bloom };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);

  useEffect(() => {
    bloomPass.threshold = threshold;
    bloomPass.strength = strength;
    bloomPass.radius = radius;
  }, [bloomPass, threshold, strength, radius]);

  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    composer.setPixelRatio(dpr);
    composer.setSize(Math.max(1, size.width), Math.max(1, size.height));
    bloomPass.resolution.set(
      Math.max(1, size.width),
      Math.max(1, size.height)
    );
  }, [composer, bloomPass, size.width, size.height]);

  useEffect(() => {
    return () => {
      composer.dispose();
      renderTarget.dispose();
    };
  }, [composer, renderTarget]);

  useFrame((_, delta) => {
    composer.render(delta);
  }, 1);

  return null;
};
