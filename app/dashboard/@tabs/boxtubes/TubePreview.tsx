"use client";

import { useEffect, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import type { Orientation } from "./useTubeCamSetup";
import styles from "./tubeCam.module.css";

type Mesh = { positions: Float32Array; normals: Float32Array; indices: Uint32Array };
type Model = { longAxis: number; meshes: Mesh[] };
type PreviewResult = Model | { error: string };

function TubeModel({ model, vertical }: { model: Model; vertical: boolean }) {
  const viewport = useThree((state) => state.viewport);
  const scale = Math.min(viewport.width, viewport.height) * 0.86;
  const aligned: [number, number, number] =
    model.longAxis === 1 ? [0, 0, -Math.PI / 2] : model.longAxis === 2 ? [0, Math.PI / 2, 0] : [0, 0, 0];

  return (
    <group scale={scale} rotation={[0, 0, vertical ? Math.PI / 2 : 0]}>
      <group rotation={[0.5, -0.28, 0]}>
        <group rotation={aligned}>
          {model.meshes.map(({ positions, normals, indices }, index) => (
            <mesh key={index}>
              <bufferGeometry onUpdate={(geometry) => {
                if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
              }}>
                <bufferAttribute attach="attributes-position" args={[positions, 3]} />
                {normals.length ? <bufferAttribute attach="attributes-normal" args={[normals, 3]} /> : null}
                <bufferAttribute attach="index" args={[indices, 1]} />
              </bufferGeometry>
              <meshStandardMaterial color="#aab8c4" roughness={0.62} metalness={0.25} />
            </mesh>
          ))}
        </group>
      </group>
    </group>
  );
}

export function TubePreview({ tubeId, orientation }: { tubeId: number; orientation: Orientation }) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const vertical = orientation === "vertical";
  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker("/tube-step-worker.js");
    } catch {
      return;
    }
    const timeout = window.setTimeout(() => {
      setResult({ error: "The STEP preview took too long to load." });
      worker.terminate();
    }, 30_000);
    const finish = (value: PreviewResult) => {
      window.clearTimeout(timeout);
      setResult(value);
      worker.terminate();
    };
    worker.onmessage = (event: MessageEvent<PreviewResult>) => finish(event.data);
    worker.onerror = () => finish({ error: "The STEP preview couldn’t load." });
    worker.postMessage(tubeId);
    return () => {
      window.clearTimeout(timeout);
      worker.terminate();
    };
  }, [tubeId]);

  return (
    <figure className={styles.preview} aria-label={vertical ? "Tube aligned along Y" : "Tube aligned along X"}>
      {result && !("error" in result) ? (
        <Canvas orthographic frameloop="demand" camera={{ position: [0, 0, 10] }}
          dpr={[1, 1.75]} fallback={<p className={styles.previewNote}>3D preview unavailable on this browser.</p>}>
          <ambientLight intensity={1.2} />
          <directionalLight position={[-3, 5, 6]} intensity={3} />
          <directionalLight position={[4, -3, 3]} intensity={1} />
          <TubeModel model={result} vertical={vertical} />
        </Canvas>
      ) : (
        <p className={styles.previewNote} role="status">{result ? result.error : "Loading STEP preview…"}</p>
      )}
      <figcaption className={styles.previewAxis}>{vertical ? "Vertical · Y axis" : "Horizontal · X axis"}</figcaption>
    </figure>
  );
}
