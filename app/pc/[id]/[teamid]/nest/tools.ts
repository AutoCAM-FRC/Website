"use client";

import { useEffect, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import { addLibraryMills, sortMills, type EndMill, type LibraryTool } from "./endMills";

export * from "./endMills";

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
        addLibraryMills(found, library.name, ((await res.json()) as { data?: LibraryTool[] }).data ?? []);
      }
      return sortMills(found);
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

/** Short label like “⌀ 0.236”. */
export function diameterLabel(diameter: number): string {
  return `⌀ ${Number(diameter.toFixed(3))}`;
}
