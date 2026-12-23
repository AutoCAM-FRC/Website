/**
 * Stacks of parts by Jira epic, and their priority order. Plain functions, so
 * the server's nest (lib/api/prenest.ts) builds the same order as the page.
 */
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
