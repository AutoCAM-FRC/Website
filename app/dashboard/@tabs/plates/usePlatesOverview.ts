"use client";

import { useEffect, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import type { Team } from "@/app/types";
import type { NestCounts, NestDoc, NestSheetDoc } from "@/lib/nesting/nestDoc";

export type ProgressBucket = "ready" | "running" | "attention" | "notSent";

export interface CategoryRow {
  id: number;
  material: string;
  thickness: number;
  uniqueParts: number;
  leftToPlace: number;
  plateCount: number;
  progress: Record<ProgressBucket, number>;
}

/**
 * Where a sheet stands, as its material page shows it (see lockedStatus in
 * nest/SheetCam.tsx): a sheet not sent to CAM yet, or a sent one's CAM state.
 */
function sheetBucket(sheet: NestSheetDoc): ProgressBucket {
  if (!sheet.locked) return "notSent";
  if (sheet.camJob?.status === "done") return "ready";
  if (sheet.camJob?.status === "failed" || (!sheet.camJob && sheet.arrange?.status === "failed")) return "attention";
  // Waiting on a choice for a hole or corner the tools can't cut as drawn.
  if (!sheet.camJob && sheet.decisions?.open.length) return "attention";
  return "running";
}

/** Copies of each part on a sheet not sent yet, from its shared saved layout. */
function draftCounts(sheet: NestSheetDoc): NestCounts {
  if (sheet.locked) return {};
  const settled = sheet.layout?.settled as { run?: { result?: { counts?: NestCounts } } } | undefined;
  return settled?.run?.result?.counts ?? {};
}

async function getJson<T>(url: string): Promise<T> {
  const res = await demoFetch(url);
  if (!res.ok) throw new Error(`${url} failed (${res.status})`);
  return (await res.json()) as T;
}

async function loadRow(cat: { id: number; material: string; thickness: number }): Promise<CategoryRow> {
  // The same nest its material page shows: only its sheets, with their CAM state.
  const nest = await getJson<NestDoc>(`/api/pc/${cat.id}/nest`);
  const progress: Record<ProgressBucket, number> = { ready: 0, running: 0, attention: 0, notSent: 0 };
  const onDrafts: Record<string, number> = {};
  for (const sheet of nest.sheets) {
    progress[sheetBucket(sheet)] += 1;
    for (const [id, n] of Object.entries(draftCounts(sheet))) onDrafts[id] = (onDrafts[id] ?? 0) + n;
  }
  // `available` already leaves out copies on sheets sent to CAM; take off the ones laid out on drafts too.
  const leftToPlace = Object.entries(nest.available).reduce((sum, [id, n]) => sum + Math.max(0, n - (onDrafts[id] ?? 0)), 0);
  return {
    id: cat.id,
    material: cat.material,
    thickness: Number(cat.thickness),
    uniqueParts: Object.keys(nest.available).length,
    leftToPlace,
    plateCount: nest.sheets.length,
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
