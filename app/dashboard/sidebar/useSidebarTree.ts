"use client";

import { useEffect, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";

export interface SidebarCategory {
  id: number;
  material: string;
  thickness: number;
  plateCount: number | null;
}

export interface SidebarEpic {
  epic: string;
  count: number;
}

export interface SidebarTree {
  categories: SidebarCategory[] | null;
  epics: SidebarEpic[] | null;
  error: boolean;
}

const EMPTY: SidebarTree = { categories: null, epics: null, error: false };

async function loadCategories(teamId: number): Promise<SidebarCategory[]> {
  const res = await demoFetch(`/api/teams/${teamId}/pc`);
  if (!res.ok) throw new Error(`Categories failed (${res.status})`);
  const list = (await res.json()) as Array<{ id: number; material: string; thickness: number }>;
  const counts = await Promise.all(
    list.map(async (cat) => {
      try {
        const plates = await demoFetch(`/api/pc/${cat.id}/plates`);
        // Only the nest's sheets: the ones the material page shows. Older plates aren't shown there.
        return plates.ok ? ((await plates.json()) as Array<{ nest?: unknown }>).filter((p) => p.nest != null).length : null;
      } catch {
        return null;
      }
    })
  );
  return list
    .map((cat, i) => ({ id: cat.id, material: cat.material, thickness: Number(cat.thickness), plateCount: counts[i] }))
    .sort((a, b) => a.material.localeCompare(b.material) || a.thickness - b.thickness);
}

async function loadEpics(teamId: number): Promise<SidebarEpic[]> {
  const res = await demoFetch(`/api/teams/${teamId}/boxTubes`);
  if (!res.ok) throw new Error(`Box tubes failed (${res.status})`);
  const tubes = (await res.json()) as Array<{ epic?: string | null }>;
  const counts = new Map<string, number>();
  for (const tube of tubes) {
    const epic = tube.epic?.trim();
    if (epic) counts.set(epic, (counts.get(epic) ?? 0) + 1);
  }
  return [...counts]
    .map(([epic, count]) => ({ epic, count }))
    .sort((a, b) => a.epic.localeCompare(b.epic));
}

/** Children for the Plates and Box tubes rows; reloads when categories or drafts change. */
export function useSidebarTree(): SidebarTree {
  const { team, categoriesVersion, draftCount } = useDashboardEvents();
  const [tree, setTree] = useState<SidebarTree & { teamId: number | null }>({ ...EMPTY, teamId: null });
  const teamId = team?.id ?? null;

  useEffect(() => {
    if (teamId == null) return;
    let active = true;
    Promise.all([loadCategories(teamId), loadEpics(teamId)])
      .then(([categories, epics]) => {
        if (active) setTree({ categories, epics, error: false, teamId });
      })
      .catch((err) => {
        console.error("Sidebar tree failed to load:", err);
        if (active) setTree((prev) => ({ ...prev, error: true, teamId }));
      });
    return () => {
      active = false;
    };
  }, [teamId, categoriesVersion, draftCount]);

  // A different team's list must never flash under the current one.
  return tree.teamId === teamId ? tree : EMPTY;
}
