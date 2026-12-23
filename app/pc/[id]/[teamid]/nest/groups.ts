"use client";

import { useCallback, useEffect, useMemo } from "react";
import type { NestPart } from "./engine";
import { epicGroups, moveId, sortGroups, UNASSIGNED } from "./groupsCore";

export * from "./groupsCore";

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
