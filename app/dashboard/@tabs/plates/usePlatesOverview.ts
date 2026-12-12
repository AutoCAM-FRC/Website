"use client";

import { useEffect, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import type { Part, Plate, PlatesJob, Team } from "@/app/types";
import { plateStatus, totalOnPlate, toAssignmentMap, type PlateStage } from "@/app/pc/[id]/[teamid]/workspace/model";

export type ProgressBucket = "ready" | "running" | "attention" | "toCam" | "toArrange";

export interface CategoryRow {
  id: number;
  material: string;
  thickness: number;
  uniqueParts: number;
  leftToPlace: number;
  plateCount: number;
  progress: Record<ProgressBucket, number>;
}

const BUCKET_OF: Record<PlateStage, ProgressBucket> = {
  empty: "toArrange",
  ready: "toArrange",
  "arrange-queued": "running",
  arranging: "running",
  "arrange-failed": "attention",
  arranged: "toCam",
  "cam-queued": "running",
  "cam-running": "running",
  "cam-failed": "attention",
  "cam-ready": "ready",
};

async function getJson<T>(url: string): Promise<T> {
  const res = await demoFetch(url);
  if (!res.ok) throw new Error(`${url} failed (${res.status})`);
  return (await res.json()) as T;
}

async function loadRow(cat: { id: number; material: string; thickness: number }): Promise<CategoryRow> {
  const [parts, plates, assignments] = await Promise.all([
    getJson<Part[]>(`/api/pc/${cat.id}/parts`),
    getJson<Plate[]>(`/api/pc/${cat.id}/plates`),
    getJson<Array<{ plate_id: number; part_id: number; quantity: number }>>(`/api/pc/${cat.id}/assignments`),
  ]);
  const onPlates = toAssignmentMap(assignments);
  const jobs = await Promise.all(plates.map((p) => getJson<PlatesJob[]>(`/api/plates/${p.id}/jobs`).catch(() => [])));
  const progress: Record<ProgressBucket, number> = { ready: 0, running: 0, attention: 0, toCam: 0, toArrange: 0 };
  plates.forEach((plate, i) => {
    progress[BUCKET_OF[plateStatus(jobs[i], totalOnPlate(onPlates[plate.id]), false).stage]] += 1;
  });
  return {
    id: cat.id,
    material: cat.material,
    thickness: Number(cat.thickness),
    uniqueParts: parts.length,
    // The server's part quantity already excludes parts saved onto plates.
    leftToPlace: parts.reduce((sum, p) => sum + p.quantity, 0),
    plateCount: plates.length,
    progress,
  };
}

/** One summary row per material and thickness for the Plates overview. */
export function usePlatesOverview(team: Team | null) {
  const [state, setState] = useState<{ teamId: number | null; rows: CategoryRow[] | null; error: string | null }>({
    teamId: null,
    rows: null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);
  const teamId = team?.id ?? null;

  useEffect(() => {
    if (teamId == null) return;
    let active = true;
    getJson<Array<{ id: number; material: string; thickness: number }>>(`/api/teams/${teamId}/pc`)
      .then((cats) => Promise.all(cats.map(loadRow)))
      .then((rows) => {
        if (!active) return;
        rows.sort((a, b) => a.material.localeCompare(b.material) || a.thickness - b.thickness);
        setState({ teamId, rows, error: null });
      })
      .catch((err: Error) => {
        console.error("Plates overview failed to load:", err);
        if (active) setState({ teamId, rows: null, error: "Couldn’t load your materials." });
      });
    return () => {
      active = false;
    };
  }, [teamId, attempt]);

  const current = state.teamId === teamId ? state : { rows: null, error: null };
  return { rows: current.rows, error: current.error, retry: () => setAttempt((n) => n + 1) };
}
