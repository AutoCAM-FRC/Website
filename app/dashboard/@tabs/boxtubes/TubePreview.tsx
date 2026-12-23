"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { tubeFace, type Mesh, type TubeFace } from "@/lib/tubes/tubeFace";
import type { Orientation } from "./useTubeCamSetup";
import styles from "./tubeCam.module.css";

type Flat = { x: number; y: number };
type Face = { triangles: Flat[][]; width: number; height: number };
type Loaded = TubeFace | { error: string };

/** The tube's face laid out on the machine: its length along Y (vertical) or X (horizontal). */
function layOut(face: TubeFace, vertical: boolean): Face {
  const triangles: Flat[][] = [];
  const t = face.t;
  for (let i = 0; i + 5 < t.length; i += 6) {
    const corners: Flat[] = [];
    for (let k = 0; k < 6; k += 2) {
      const [along, side] = [t[i + k], t[i + k + 1]];
      corners.push(vertical ? { x: side, y: along } : { x: along, y: side });
    }
    triangles.push(corners);
  }
  return vertical
    ? { triangles, width: face.width, height: face.length }
    : { triangles, width: face.length, height: face.width };
}

/** Draw the face flat, centred, with the machine axes from its bottom-left corner. */
function FacePreview({ tubeFace, vertical }: { tubeFace: TubeFace; vertical: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const face = useMemo(() => layOut(tubeFace, vertical), [tubeFace, vertical]);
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

      // Machine axes from the part's bottom-left corner: +X right, +Y up.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const ox = (width / 2 - (face.width * scale) / 2) / dpr;
      const oy = (height / 2 + (face.height * scale) / 2) / dpr;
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
        // Labels outside the part: +X under its arrow, +Y left of its arrow.
        ctx.font = "600 12px system-ui, sans-serif";
        ctx.textBaseline = "middle";
        ctx.textAlign = dx ? "center" : "right";
        ctx.fillText(label, dx ? tx : tx - 10, dx ? ty + 14 : ty);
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
  return <canvas ref={ref} className={styles.softwarePreview} aria-hidden />;
}

/** In the browser, as before the server worked faces out: only if the server can't. */
function faceInBrowser(tubeId: number, signal: AbortSignal): Promise<Loaded> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker("/tube-step-worker.js");
    } catch {
      resolve({ error: "The browser could not start the STEP preview." });
      return;
    }
    const done = (value: Loaded) => {
      window.clearTimeout(timeout);
      worker.terminate();
      resolve(value);
    };
    const timeout = window.setTimeout(() => done({ error: "The STEP preview took too long to load." }), 30_000);
    signal.addEventListener("abort", () => done({ error: "Cancelled" }));
    worker.onmessage = (event: MessageEvent<{ meshes: Mesh[] } | { error: string }>) => {
      if ("error" in event.data) return done(event.data);
      done(tubeFace(event.data.meshes) ?? { error: "The STEP file has no flat face to show." });
    };
    worker.onerror = () => done({ error: "The STEP preview couldn’t load." });
    worker.postMessage(tubeId);
  });
}

export function TubePreview({ tubeId, orientation }: { tubeId: number; orientation: Orientation }) {
  const [result, setResult] = useState<{ tubeId: number; value: Loaded } | null>(null);
  const vertical = orientation === "vertical";
  useEffect(() => {
    const abort = new AbortController();
    (async () => {
      let value: Loaded;
      try {
        const response = await fetch(`/api/boxTubes/${tubeId}/face`, { signal: abort.signal });
        if (response.status === 422) value = { error: "The STEP file has no flat face to show." };
        else if (!response.ok) throw new Error(String(response.status));
        else value = (await response.json()) as TubeFace;
      } catch {
        if (abort.signal.aborted) return;
        value = await faceInBrowser(tubeId, abort.signal);
      }
      if (!abort.signal.aborted) setResult({ tubeId, value });
    })();
    return () => abort.abort();
  }, [tubeId]);

  const loaded = result?.tubeId === tubeId ? result.value : null;
  return (
    <figure className={styles.preview} aria-label={vertical ? "Tube aligned along Y" : "Tube aligned along X"}>
      {loaded && !("error" in loaded) ? (
        <FacePreview tubeFace={loaded} vertical={vertical} />
      ) : (
        <p className={styles.previewNote} role="status">{loaded ? loaded.error : "Loading preview…"}</p>
      )}
    </figure>
  );
}
