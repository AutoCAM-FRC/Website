"use client";

import { useEffect, useMemo, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import type { Material } from "@/app/types";
import { useMachines } from "@/app/pc/[id]/[teamid]/workspace/useMachines";
import { groupTools, loadToolItems, type ToolItem } from "@/app/pc/[id]/[teamid]/workspace/useCamSetup";

export type Orientation = "vertical" | "horizontal";

const PREFERRED_MATERIAL = /alum/i;

function defaultSelection(tools: ToolItem[]): string[] {
  const defaults = tools.filter((t) => t.default_selected).map((t) => t.id);
  return defaults.length > 0 ? defaults : tools.map((t) => t.id);
}

/** Machines, material, orientation and tools for a box tube CAM job. */
export function useTubeCamSetup(teamId: number, teamMaterialId: number | null) {
  const { machines: allMachines, error: machinesError } = useMachines(String(teamId));
  const [data, setData] = useState<{ tools: ToolItem[]; materials: Material[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [machineChoice, setMachineChoice] = useState<number | null>(null);
  const [materialChoice, setMaterialChoice] = useState<number | null>(null);
  const [orientationChoice, setOrientationChoice] = useState<{ machineId: number | null; value: Orientation } | null>(null);
  const [toolChoice, setToolChoice] = useState<{ key: string; ids: string[] } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadToolItems(teamId),
      demoFetch(`/api/teams/${teamId}/materials`).then((r) => (r.ok ? (r.json() as Promise<Material[]>) : [])),
    ])
      .then(([tools, materials]) => active && setData({ tools, materials }))
      .catch((err: Error) => {
        if (!active) return;
        setData({ tools: [], materials: [] });
        setLoadError(err.message);
      });
    return () => {
      active = false;
    };
  }, [teamId]);

  const machines = useMemo(() => allMachines?.filter((m) => m.can_run_box_tubes) ?? null, [allMachines]);
  const machineId = machines?.some((m) => m.id === machineChoice) ? machineChoice : (machines?.[0]?.id ?? null);
  const machine = machines?.find((m) => m.id === machineId) ?? null;
  const machineOrientation: Orientation = machine?.box_tube_default_orientation === "horizontal" ? "horizontal" : "vertical";
  const orientation = orientationChoice && orientationChoice.machineId === machineId ? orientationChoice.value : machineOrientation;

  const materials = useMemo(() => data?.materials ?? [], [data]);
  const fallbackMaterial = teamMaterialId ?? materials.find((m) => PREFERRED_MATERIAL.test(m.name))?.id ?? materials[0]?.id ?? null;
  const materialId = materialChoice ?? fallbackMaterial;

  const tools = useMemo(() => {
    const all = data?.tools ?? [];
    const forMachine = all.filter((t) => machineId == null || !t.machine_ids?.length || t.machine_ids.includes(machineId));
    // Only narrow by material when some library is tagged with it; otherwise every library applies.
    const forMaterial = forMachine.filter((t) => materialId != null && (t.material_ids ?? []).includes(materialId));
    return forMaterial.length > 0 ? forMaterial : forMachine;
  }, [data, machineId, materialId]);

  const key = `${machineId}:${materialId}`;
  const selected = toolChoice && toolChoice.key === key ? toolChoice.ids.filter((id) => tools.some((t) => t.id === id)) : defaultSelection(tools);
  const setSelected = (ids: string[]) => setToolChoice({ key, ids });

  return {
    loading: machines === null || data === null,
    error: loadError ?? machinesError,
    machines: machines ?? [],
    machineId,
    selectMachine: setMachineChoice,
    orientation,
    selectOrientation: (value: Orientation) => setOrientationChoice({ machineId, value }),
    materials,
    materialId,
    selectMaterial: setMaterialChoice,
    tools,
    groups: groupTools(tools),
    selected,
    toggleTool: (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]),
    toggleGroup: (ids: string[]) => {
      const all = ids.every((id) => selected.includes(id));
      setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
    },
  };
}
