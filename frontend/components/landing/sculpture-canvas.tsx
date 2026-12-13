"use client";

import React, { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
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
  const { camera, viewport } = useThree();

  // Preserve original GLB materials without adding lighting effects; normalize dimensions
  const { normalizedScene, bounds } = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        const mat = mesh.material;
        if (mat && !Array.isArray(mat) && "metalness" in mat) {
          const std = mat as THREE.MeshStandardMaterial;
          // Ensure non-reflective even shading when no environment map is present
          std.metalness = Math.min(std.metalness ?? 0, 0.1);
          std.roughness = Math.max(std.roughness ?? 0.85, 0.8);
          std.needsUpdate = true;
        }
      }
    });

    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    return {
      normalizedScene: clone,
      bounds: {
        size,
        min: box.min.clone(),
        center,
      },
    };
  }, [scene]);

  // Fit height to viewport and flush-align left edge directly against viewport x = -width/2
  const { fitScale, pos } = useMemo(() => {
    const scale = (viewport.height * 0.9) / Math.max(bounds.size.y, 0.001);
    const leftEdgeX = -viewport.width / 2 - bounds.min.x * scale;
    const centerY = -bounds.center.y * scale;
    const centerZ = -bounds.center.z * scale;
    return {
      fitScale: scale,
      pos: [leftEdgeX, centerY, centerZ] as [number, number, number],
    };
  }, [viewport.height, viewport.width, bounds]);

  useEffect(() => {
    onLoaded?.();
  }, [onLoaded]);

  useFrame(() => {
    const px = pointerRef.current.x;
    const py = pointerRef.current.y;

    if (pivotRef.current) {
      // Very subtle, heavily damped 2.5D parallax response
      const targetRotY = px * 0.03;
      const targetRotX = -py * 0.02;

      pivotRef.current.rotation.y = THREE.MathUtils.lerp(
        pivotRef.current.rotation.y,
        targetRotY,
        0.02,
      );
      pivotRef.current.rotation.x = THREE.MathUtils.lerp(
        pivotRef.current.rotation.x,
        targetRotX,
        0.02,
      );
    }

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, -px * 0.025, 0.02);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, py * 0.015, 0.02);
    camera.lookAt(0, 0, 0);
  });

  return (
    <group ref={pivotRef}>
      <group position={pos} scale={fitScale}>
        <primitive object={normalizedScene} />
      </group>
    </group>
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
      camera={{ position: [0, 0, 4.6], fov: 36, near: 0.1, far: 50 }}
      gl={{
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
        toneMapping: THREE.NoToneMapping,
      }}
      className="h-full w-full"
    >
      {/* Flat, neutral illumination only — zero colored glow, rim, or moving spot effects */}
      <ambientLight intensity={2.2} color="#ffffff" />
      <directionalLight position={[0, 1.5, 5]} intensity={0.45} color="#ffffff" />

      <Suspense fallback={null}>
        <SculptureReliefMesh url={modelUrl} pointerRef={pointerRef} onLoaded={onLoaded} />
      </Suspense>
    </Canvas>
  );
}
