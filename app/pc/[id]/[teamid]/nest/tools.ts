"use client";

import { useEffect, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import { CUTTER_CLEARANCE } from "./engine";

/** An end mill a sheet can be contoured with. */
export interface EndMill {
  /** Stable across libraries: same description and diameter is the same cutter. */
  id: string;
  name: string;
  /** Inches. */
  diameter: number;
  /** Tool libraries (machines) that carry it. */
  libraries: string[];
  /** Pre-selected for CAM in at least one library. */
  preselected: boolean;
}

export interface LibraryTool {
  description?: string;
  type?: string;
  unit?: string;
  default_selected?: boolean;
  geometry?: { DC?: number | string };
}

/** Inches per tool-library unit, as the runner reads it (templateTools._tool_units). */
function unitScale(unit: string | undefined): number | null {
  const u = (unit ?? "").toLowerCase();
  if (["inches", "inch", "in"].includes(u)) return 1;
  if (["millimeters", "millimeter", "millimetres", "millimetre", "mm"].includes(u)) return 1 / 25.4;
  return null;
}

/** A library tool's cutting diameter in inches, or null if it doesn't say. */
export function diameterOf(tool: LibraryTool): number | null {
  const raw = typeof tool.geometry?.DC === "string" ? parseFloat(tool.geometry.DC) : tool.geometry?.DC;
  const scale = unitScale(tool.unit);
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0 || scale === null) return null;
  return raw * scale;
}

/** An end mill's id, from its library entry: the same in the nest and in CAM's tool list. Null when it isn't an end mill with a size. */
export function endMillId(tool: LibraryTool): string | null {
  if (!/end ?mill/i.test(tool.type ?? "")) return null;
  const diameter = diameterOf(tool);
  if (diameter === null) return null;
  const name = (tool.description ?? "").trim() || `${diameter.toFixed(3)} in end mill`;
  return `${name}@${diameter.toFixed(4)}`;
}

/** The part spacing a cutter needs: the runner refuses it unless diameter + clearance fits. */
export function spacingFor(mill: EndMill): number {
  return Number((mill.diameter + CUTTER_CLEARANCE).toFixed(4));
}

/** End mills in the team's tool libraries for this material, smallest first. */
export function useEndMills(teamId: string | number | null, material: string | null) {
  const [state, setState] = useState<{ key: string; mills: EndMill[]; error: string | null } | null>(null);
  const key = `${teamId}:${material}`;

  useEffect(() => {
    if (teamId === null || !material) return;
    let cancelled = false;
    (async () => {
      const [materialsRes, librariesRes] = await Promise.all([
        demoFetch(`/api/teams/${teamId}/materials`),
        demoFetch(`/api/teams/${teamId}/tools`),
      ]);
      if (!materialsRes.ok || !librariesRes.ok) throw new Error("Couldn’t load your tool libraries.");
      const materials = (await materialsRes.json()) as Array<{ id: number; name: string }>;
      const libraries = (await librariesRes.json()) as Array<{ id: number; name: string; material_ids?: number[] }>;
      const materialIds = new Set(materials.filter((m) => m.name === material).map((m) => m.id));
      const mine = libraries.filter((l) => (l.material_ids ?? []).some((id) => materialIds.has(id)));
      const found = new Map<string, EndMill>();
      for (const library of mine) {
        const res = await demoFetch(`/api/tools/${library.id}/library`);
        if (!res.ok) continue;
        const data = ((await res.json()) as { data?: LibraryTool[] }).data ?? [];
        for (const tool of data) {
          const id = endMillId(tool);
          const diameter = diameterOf(tool);
          if (id === null || diameter === null) continue;
          const name = (tool.description ?? "").trim() || `${diameter.toFixed(3)} in end mill`;
          const prior = found.get(id);
          found.set(id, {
            id,
            name,
            diameter,
            libraries: [...new Set([...(prior?.libraries ?? []), library.name])],
            preselected: Boolean(prior?.preselected || tool.default_selected),
          });
        }
      }
      return [...found.values()].sort((a, b) => a.diameter - b.diameter || a.name.localeCompare(b.name));
    })()
      .then((mills) => !cancelled && setState({ key, mills, error: null }))
      .catch((err: Error) => !cancelled && setState({ key, mills: [], error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [key, teamId, material]);

  const current = state?.key === key ? state : null;
  return { mills: current?.mills ?? [], loading: !current, error: current?.error ?? null };
}

/**
 * Until someone picks one, the default is the largest end mill CAM pre-selects:
 * a layout spaced for it lets CAM use every pre-selected cutter.
 */
export function suggestedMill(mills: EndMill[]): EndMill | null {
  const pre = mills.filter((m) => m.preselected);
  const pool = pre.length ? pre : mills;
  return pool.length ? pool.reduce((a, b) => (b.diameter > a.diameter ? b : a)) : null;
}

/** Short label like “⌀ 0.236”. */
export function diameterLabel(diameter: number): string {
  return `⌀ ${Number(diameter.toFixed(3))}`;
}
