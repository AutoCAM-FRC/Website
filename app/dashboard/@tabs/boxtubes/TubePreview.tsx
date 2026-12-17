"use client";

import { useEffect, useRef, useState } from "react";
import type { Orientation } from "./useTubeCamSetup";
import styles from "./tubeCam.module.css";

type Mesh = { positions: Float32Array; indices: Uint32Array };
type Model = { longAxis: number; meshes: Mesh[] };
type PreviewResult = Model | { error: string };

type Point = [number, number, number];

function project(x: number, y: number, z: number, longAxis: number, vertical: boolean): Point {
  if (longAxis === 1) [x, y] = [y, -x];
  if (longAxis === 2) [x, z] = [z, -x];
  const a = 0.5;
  const b = -0.28;
  const side = x * Math.cos(b) + z * Math.sin(b);
  const depth = -x * Math.sin(b) + z * Math.cos(b);
  const up = y * Math.cos(a) - depth * Math.sin(a);
  const near = y * Math.sin(a) + depth * Math.cos(a);
  return vertical ? [-up, side, near] : [side, up, near];
}

/** Draw an orthographic view of the STEP mesh along the selected machine axis. */
function ModelPreview({ model, vertical }: { model: Model; vertical: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const triangles: Array<{ a: Point; b: Point; c: Point; z: number; color: string }> = [];
    for (const { positions, indices } of model.meshes) {
      const points: Point[] = [];
      for (let i = 0; i < positions.length; i += 3) {
        points.push(project(positions[i], positions[i + 1], positions[i + 2], model.longAxis, vertical));
      }
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [points[indices[i]], points[indices[i + 1]], points[indices[i + 2]]];
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const length = Math.hypot(...normal);
        if (!length) continue;
        const light = Math.max(0, (-0.25 * normal[0] + 0.45 * normal[1] + 0.8 * normal[2]) / length);
        const shade = Math.round(97 + 112 * light);
        triangles.push({ a, b, c, z: a[2] + b[2] + c[2], color: `rgb(${shade} ${shade + 8} ${shade + 15})` });
      }
    }
    triangles.sort((a, b) => a.z - b.z);

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      const scale = Math.min(canvas.width, canvas.height) * 0.86;
      ctx.setTransform(scale, 0, 0, -scale, canvas.width / 2, canvas.height / 2);
      ctx.lineWidth = 0.5 / Math.max(scale, 1);
      for (const { a, b, c, color } of triangles) {
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.lineTo(c[0], c[1]);
        ctx.closePath();
        ctx.fillStyle = ctx.strokeStyle = color;
        ctx.fill();
        ctx.stroke();
      }
    };
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [model, vertical]);
  return <canvas ref={ref} className={styles.softwarePreview} aria-hidden />;
}

export function TubePreview({ tubeId, orientation }: { tubeId: number; orientation: Orientation }) {
  const [result, setResult] = useState<PreviewResult | null>(null);
  const vertical = orientation === "vertical";
  useEffect(() => {
    let worker: Worker;
    try {
      worker = new Worker("/tube-step-worker.js");
    } catch {
      const timer = window.setTimeout(() => setResult({ error: "The browser could not start the STEP preview." }), 0);
      return () => window.clearTimeout(timer);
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
        <ModelPreview model={result} vertical={vertical} />
      ) : (
        <p className={styles.previewNote} role="status">{result ? result.error : "Loading STEP preview…"}</p>
      )}
      <figcaption className={styles.previewAxis}>{vertical ? "Vertical · Y axis" : "Horizontal · X axis"}</figcaption>
    </figure>
  );
}
