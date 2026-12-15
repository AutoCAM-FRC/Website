"use client";

import { useCallback, useEffect, useMemo } from "react";
import { orderBySize, type NestPart } from "./engine";

/** The parts of one Jira epic (a subsystem). The order of the stacks is priority. */
export interface PartGroup {
  id: string;
  name: string;
  partIds: number[];
}

/** Shown when a part has no epic. */
export const UNASSIGNED = "Unassigned";
export const epicGroupId = (epic: string) => `epic:${epic}`;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** "VR25A-2200A Roller Mech" → code "VR25A-2200A", label "Roller Mech". */
export function splitEpic(name: string): { code: string | null; label: string } {
  const m = name.trim().match(/^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)\s+(.+)$/);
  return m ? { code: m[1], label: m[2] } : { code: null, label: name.trim() || UNASSIGNED };
}

/** One group per epic, by epic name with Unassigned last; biggest part first inside each. */
export function epicGroups(parts: NestPart[], epicOf: (id: number) => string): PartGroup[] {
  const byEpic = new Map<string, number[]>();
  for (const id of orderBySize(parts)) {
    const epic = epicOf(id);
    byEpic.set(epic, [...(byEpic.get(epic) ?? []), id]);
  }
  const names = [...byEpic.keys()].sort((a, b) => (a === UNASSIGNED ? 1 : b === UNASSIGNED ? -1 : collator.compare(a, b)));
  return names.map((name) => ({ id: epicGroupId(name), name, partIds: byEpic.get(name)! }));
}

/** Groups in a saved order: the listed ids first, then the rest as they were. Unknown ids are skipped. */
export function sortGroups(groups: PartGroup[], order: string[]): PartGroup[] {
  const rank = new Map(order.map((id, i) => [id, i]));
  return groups
    .map((g, i) => ({ g, key: rank.get(g.id) ?? order.length + i }))
    .sort((a, b) => a.key - b.key)
    .map(({ g }) => g);
}

/** Priority order: each group's parts in turn. */
export const groupOrder = (groups: PartGroup[]) => groups.flatMap((g) => g.partIds);

/** Move an id before another, or to the end. */
export function moveId(ids: string[], id: string, beforeId: string | null): string[] {
  if (id === beforeId) return ids;
  const rest = ids.filter((x) => x !== id);
  const at = beforeId === null ? -1 : rest.indexOf(beforeId);
  rest.splice(at < 0 ? rest.length : at, 0, id);
  return rest;
}

// ── Stack order, shared with everyone through the saved nest ────────────────

/** Hand-made groups and stack orders were kept in this browser before the nest was shared. */
const OLD_KEYS = ["autocam:nest-groups:", "autocam:nest-stack-order:"];
function dropOldKeys() {
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i);
    if (key && OLD_KEYS.some((prefix) => key.startsWith(prefix))) window.localStorage.removeItem(key);
  }
}

/** The category's stacks, one per epic, in the saved order. */
export function useGroups(parts: NestPart[], epics: Map<number, string>, order: string[], setOrder: (next: string[]) => void) {
  useEffect(dropOldKeys, []);
  const groups = useMemo(() => {
    const epicOf = (id: number) => epics.get(id)?.trim() || UNASSIGNED;
    return sortGroups(epicGroups(parts, epicOf), order);
  }, [order, parts, epics]);
  const moveGroup = useCallback(
    (id: string, beforeId: string | null) => setOrder(moveId(groups.map((g) => g.id), id, beforeId)),
    [groups, setOrder]
  );
  return { groups, moveGroup };
}
