"use client";

import React, { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, useGLTF } from "@react-three/drei";
import * as THREE from "three";

export interface PointerOffset {
  x: number;
  y: number;
}

interface SculptureMeshProps {
  url: string;
  pointerRef: React.MutableRefObject<PointerOffset>;
  onLoaded?: () => void;
}

function SculptureReliefMesh({ url, pointerRef, onLoaded }: SculptureMeshProps) {
  const { scene } = useGLTF(url);
  const pivotRef = useRef<THREE.Group>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const { camera } = useThree();

  // Clone GLB once, preserve embedded PBR textures/materials, and normalize scale/center
  const { normalizedScene, fitScale, offset } = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const targetSpan = 3.25;
    const scale = targetSpan / maxDim;

    return {
      normalizedScene: clone,
      fitScale: scale,
      offset: new THREE.Vector3(-center.x * scale, -center.y * scale, -center.z * scale),
    };
  }, [scene]);

  useEffect(() => {
    onLoaded?.();
  }, [onLoaded]);

  useFrame((state) => {
    const time = state.clock.elapsedTime;
    const px = pointerRef.current.x;
    const py = pointerRef.current.y;

    if (pivotRef.current) {
      // Minimal, restrained 2.5D bas-relief tilt tracking cursor
      const targetRotY = px * 0.22;
      const targetRotX = -py * 0.14;
      const targetPosY = Math.sin(time * 0.75) * 0.035;

      pivotRef.current.rotation.y = THREE.MathUtils.lerp(
        pivotRef.current.rotation.y,
        targetRotY,
        0.045,
      );
      pivotRef.current.rotation.x = THREE.MathUtils.lerp(
        pivotRef.current.rotation.x,
        targetRotX,
        0.045,
      );
      pivotRef.current.position.y = THREE.MathUtils.lerp(
        pivotRef.current.position.y,
        targetPosY,
        0.05,
      );
    }

    // Subtle 2.5D camera parallax depth shift
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, -px * 0.22, 0.04);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, py * 0.14, 0.04);
    camera.lookAt(0, 0, 0);

    // Cursor-reactive gallery key highlight glides across PBR surface
    if (lightRef.current) {
      lightRef.current.position.x = THREE.MathUtils.lerp(
        lightRef.current.position.x,
        px * 3.5,
        0.06,
      );
      lightRef.current.position.y = THREE.MathUtils.lerp(
        lightRef.current.position.y,
        1.2 + py * 2.2,
        0.06,
      );
    }
  });

  return (
    <>
      <pointLight
        ref={lightRef}
        position={[0, 1.2, 4.2]}
        intensity={14}
        distance={14}
        color="#f5f3ff"
      />
      <group ref={pivotRef}>
        <group position={[offset.x, offset.y, offset.z]} scale={fitScale}>
          <primitive object={normalizedScene} />
        </group>
      </group>
    </>
  );
}

interface SculptureCanvasProps {
  modelUrl?: string;
  pointerRef: React.MutableRefObject<PointerOffset>;
  onLoaded?: () => void;
}

export function SculptureCanvas({
  modelUrl = "/models/sculpture_25d_pbr.glb",
  pointerRef,
  onLoaded,
}: SculptureCanvasProps) {
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, 4.5], fov: 36, near: 0.1, far: 50 }}
      gl={{
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.08,
      }}
      className="h-full w-full"
    >
      <ambientLight intensity={0.42} />
      <directionalLight position={[2.5, 4, 4]} intensity={1.35} color="#ffffff" />
      <directionalLight position={[-4, -2, 2.5]} intensity={0.65} color="#a5b4fc" />
      <spotLight position={[0, 5, -2]} intensity={1.1} angle={0.6} penumbra={1} color="#e2e8f0" />

      <Suspense fallback={null}>
        <Environment preset="studio" environmentIntensity={0.45} />
        <SculptureReliefMesh url={modelUrl} pointerRef={pointerRef} onLoaded={onLoaded} />
      </Suspense>
    </Canvas>
  );
}
