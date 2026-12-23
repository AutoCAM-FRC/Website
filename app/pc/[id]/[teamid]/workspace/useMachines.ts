"use client";

import { useEffect, useState } from "react";
import { demoFetch } from "@/lib/demo/client";

export interface MachineInfo {
  id: number;
  name: string;
  can_run_plates?: boolean;
  can_run_box_tubes?: boolean;
  box_tube_default_orientation?: string;
  max_sheet_width?: number | null;
  max_sheet_length?: number | null;
}

const cache = new Map<string, Promise<MachineInfo[]>>();

function loadMachines(teamId: string): Promise<MachineInfo[]> {
  let pending = cache.get(teamId);
  if (!pending) {
    pending = demoFetch(`/api/teams/${teamId}/machines`).then(async (res) => {
      if (!res.ok) throw new Error((await res.text()) || "Couldn’t load machines.");
      return (await res.json()) as MachineInfo[];
    });
    pending.catch(() => cache.delete(teamId));
    cache.set(teamId, pending);
  }
  return pending;
}

/** Team machines; `null` while loading, and an error message if the request failed. */
export function useMachines(teamId: string): { machines: MachineInfo[] | null; error: string | null } {
  const [state, setState] = useState<{ teamId: string; machines: MachineInfo[] | null; error: string | null }>({
    teamId,
    machines: null,
    error: null,
  });
  useEffect(() => {
    let active = true;
    loadMachines(teamId)
      .then((machines) => active && setState({ teamId, machines, error: null }))
      .catch((err: Error) => active && setState({ teamId, machines: [], error: err.message }));
    return () => {
      active = false;
    };
  }, [teamId]);
  return state.teamId === teamId ? state : { machines: null, error: null };
}

export function machineName(machines: MachineInfo[] | null, id: number | null): string | null {
  if (id == null) return null;
  return machines?.find((m) => m.id === id)?.name ?? `Machine ${id}`;
}
