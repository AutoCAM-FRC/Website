"use client";

import { useEffect, useMemo, useState } from "react";
import { demoFetch } from "@/lib/demo/client";
import { useMachines, type MachineInfo } from "./useMachines";
import { diameterOf, endMillId, type LibraryTool } from "../nest/tools";

export interface ToolItem {
  id: string;
  name: string;
  guid: string;
  libraryId: number;
  libraryName: string;
  /** Fusion tool type, e.g. "flat end mill" or "drill". */
  type?: string;
  default_selected?: boolean;
  /** End mills only: the nest's id for this cutter, and its diameter in inches. */
  millId?: string;
  diameter?: number;
  machine_ids?: number[];
  material_ids?: number[];
}

export interface ToolGroup {
  libraryId: number;
  libraryName: string;
  tools: ToolItem[];
}

interface ToolLibrary {
  id: number;
  name: string;
  machine_ids?: number[];
  material_ids?: number[];
}

/** Expands each team tool library into the individual tools Fusion can use. */
export async function loadToolItems(teamId: string | number): Promise<ToolItem[]> {
  const res = await demoFetch(`/api/teams/${teamId}/tools`);
  if (!res.ok) throw new Error((await res.text()) || "Couldn’t load tool libraries.");
  const libraries = (await res.json()) as ToolLibrary[];
  const items = await Promise.all(
    libraries.map(async (library) => {
      try {
        const libraryRes = await demoFetch(`/api/tools/${library.id}/library`);
        if (!libraryRes.ok) {
          console.error("Failed to load tool library", library.id, await libraryRes.text());
          return [];
        }
        const data = (await libraryRes.json()) as { data?: Array<LibraryTool & { guid?: string }> };
        if (!Array.isArray(data.data)) return [];
        return data.data.map((tool, index) => {
          const guid = tool.guid ?? `tool-${index + 1}`;
          return {
            id: `${library.id}:${guid}`,
            name: tool.description || `Tool ${index + 1}`,
            guid,
            libraryId: library.id,
            libraryName: library.name,
            type: typeof tool.type === "string" ? tool.type : undefined,
            default_selected: Boolean(tool.default_selected),
            millId: endMillId(tool) ?? undefined,
            diameter: endMillId(tool) ? (diameterOf(tool) ?? undefined) : undefined,
            machine_ids: library.machine_ids,
            material_ids: library.material_ids,
          };
        });
      } catch (err) {
        console.error("Error loading tool library", library.id, err);
        return [];
      }
    })
  );
  return items.flat();
}

export function groupTools(tools: ToolItem[]): ToolGroup[] {
  const groups = new Map<number, ToolGroup>();
  for (const tool of tools) {
    const group = groups.get(tool.libraryId) ?? { libraryId: tool.libraryId, libraryName: tool.libraryName, tools: [] };
    groups.set(tool.libraryId, { ...group, tools: [...group.tools, tool] });
  }
  return [...groups.values()];
}

function defaultSelection(tools: ToolItem[]): string[] {
  const defaults = tools.filter((t) => t.default_selected).map((t) => t.id);
  return defaults.length > 0 ? defaults : tools.map((t) => t.id);
}

/** Machines, tools and the current picks for a plate CAM job. */
export function useCamSetup(teamId: string, materialName: string | null) {
  const { machines: allMachines, error: machinesError } = useMachines(teamId);
  const [tools, setTools] = useState<ToolItem[] | null>(null);
  const [materialId, setMaterialId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [machineChoice, setMachineChoice] = useState<number | null>(null);
  const [toolChoice, setToolChoice] = useState<{ machineId: number | null; ids: string[] } | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadToolItems(teamId),
      demoFetch(`/api/teams/${teamId}/materials`).then((r) => (r.ok ? (r.json() as Promise<Array<{ id: number; name: string }>>) : [])),
    ])
      .then(([items, materials]) => {
        if (!active) return;
        setTools(items);
        const match = materialName ? materials.find((m) => m.name.toLowerCase() === materialName.toLowerCase()) : null;
        setMaterialId(match?.id ?? null);
      })
      .catch((err: Error) => {
        if (!active) return;
        setTools([]);
        setLoadError(err.message);
      });
    return () => {
      active = false;
    };
  }, [teamId, materialName]);

  const machines: MachineInfo[] | null = useMemo(
    () => allMachines?.filter((m) => m.can_run_plates !== false) ?? null,
    [allMachines]
  );
  const machineId = machines?.some((m) => m.id === machineChoice) ? machineChoice : (machines?.[0]?.id ?? null);

  const eligible = useMemo(
    () =>
      (tools ?? []).filter((tool) => {
        const machineOk = machineId == null || !tool.machine_ids?.length || tool.machine_ids.includes(machineId);
        const materialOk = materialId == null || !tool.material_ids?.length || tool.material_ids.includes(materialId);
        return machineOk && materialOk;
      }),
    [tools, machineId, materialId]
  );

  // Picks reset to the library defaults whenever the machine (and so the eligible tools) changes.
  const selected =
    toolChoice && toolChoice.machineId === machineId
      ? toolChoice.ids.filter((id) => eligible.some((t) => t.id === id))
      : defaultSelection(eligible);

  function setSelected(ids: string[]) {
    setToolChoice({ machineId, ids });
  }

  return {
    loading: machines === null || tools === null,
    error: loadError ?? machinesError,
    machines: machines ?? [],
    machineId,
    selectMachine: setMachineChoice,
    tools: eligible,
    groups: groupTools(eligible),
    selected,
    toggleTool: (id: string) => setSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]),
    toggleGroup: (ids: string[]) => {
      const all = ids.every((id) => selected.includes(id));
      setSelected(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])]);
    },
  };
}
