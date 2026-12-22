"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Orientation } from "./useTubeCamSetup";
import styles from "./tubeCam.module.css";

type Mesh = { positions: Float32Array; indices: Uint32Array };
type Model = { longAxis: number; meshes: Mesh[] };
type PreviewResult = Model | { error: string };

type Flat = { x: number; y: number };
type Face = { triangles: Flat[][]; width: number; height: number };

/**
 * One side of the tube, seen dead on: the face looking at the widest side,
 * with the long axis along machine Y (vertical) or X (horizontal). Only the
 * near wall is kept, so holes show through instead of showing the far wall.
 */
function frontFace(model: Model, vertical: boolean): Face | null {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of model.meshes) {
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      if (positions[i] < min[axis]) min[axis] = positions[i];
      if (positions[i] > max[axis]) max[axis] = positions[i];
    }
  }
  const size = max.map((value, axis) => value - min[axis]);
  const long = model.longAxis;
  const [a, b] = [0, 1, 2].filter((axis) => axis !== long);
  // Look along the thinner of the two short sides, so the wider side faces us.
  const [view, across] = size[a] <= size[b] ? [a, b] : [b, a];
  const near = max[view] - size[view] * 0.3;

  const triangles: Flat[][] = [];
  for (const { positions, indices } of model.meshes) {
    const at = (index: number) => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
    for (let i = 0; i < indices.length; i += 3) {
      const [p, q, r] = [at(indices[i]), at(indices[i + 1]), at(indices[i + 2])];
      if (p[view] < near || q[view] < near || r[view] < near) continue;
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const length = Math.hypot(...normal);
      // The outside of the near wall only: its inside, the walls of holes and the
      // tube's sides face away or are edge-on.
      if (!length || normal[view] / length < 0.5) continue;
      triangles.push(
        [p, q, r].map((point) => {
          const along = point[long] - (min[long] + max[long]) / 2;
          const side = point[across] - (min[across] + max[across]) / 2;
          return vertical ? { x: side, y: along } : { x: along, y: side };
        })
      );
    }
  }
  if (!triangles.length) return null;
  return vertical
    ? { triangles, width: size[across], height: size[long] }
    : { triangles, width: size[long], height: size[across] };
}

/** Draw the face flat, centred, with the machine axes at the bottom left. */
function FacePreview({ model, vertical }: { model: Model; vertical: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const face = useMemo(() => frontFace(model, vertical), [model, vertical]);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !face) return;
    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      const { width, height } = canvas;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // The part: fit inside the panel, leaving room for the axes.
      const margin = 64 * dpr;
      const scale = Math.min((width - 2 * margin) / face.width, (height - 2 * margin) / face.height);
      ctx.setTransform(scale, 0, 0, -scale, width / 2, height / 2);
      ctx.fillStyle = "#c9cac7";
      // One path, so neighbouring triangles leave no hairline seams.
      ctx.beginPath();
      for (const [p, q, r] of face.triangles) {
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.lineTo(r.x, r.y);
        ctx.closePath();
      }
      ctx.fill();

      // Machine axes from the origin: +X right, +Y up.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const ox = 28;
      const oy = canvas.clientHeight - 84;
      const arm = 46;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      const arrow = (dx: number, dy: number, color: string, label: string) => {
        const [tx, ty] = [ox + dx * arm, oy - dy * arm];
        ctx.strokeStyle = ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(tx + dx * 6, ty - dy * 6);
        ctx.lineTo(tx - dy * 4, ty - dx * 4);
        ctx.lineTo(tx + dy * 4, ty + dx * 4);
        ctx.closePath();
        ctx.fill();
        ctx.font = "600 12px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        ctx.textAlign = dx ? "left" : "center";
        ctx.fillText(label, tx + dx * 12, ty - dy * 14);
      };
      arrow(1, 0, "#e5484d", "+X");
      arrow(0, 1, "#46a758", "+Y");
      ctx.fillStyle = "#d4d4d0";
      ctx.beginPath();
      ctx.arc(ox, oy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    };
    const observer = new ResizeObserver(render);
    observer.observe(canvas);
    render();
    return () => observer.disconnect();
  }, [face]);
  if (!face) return <p className={styles.previewNote}>The STEP file has no flat face to show.</p>;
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
        <FacePreview model={result} vertical={vertical} />
      ) : (
        <p className={styles.previewNote} role="status">{result ? result.error : "Loading STEP preview…"}</p>
      )}
      <figcaption className={styles.previewAxis}>{vertical ? "Vertical · Y axis" : "Horizontal · X axis"}</figcaption>
    </figure>
  );
}
