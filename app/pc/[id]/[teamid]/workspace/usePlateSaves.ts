"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Plate } from "@/app/types";
import { patchPlate } from "./api";
import { isDraftPlate } from "./model";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

const SAVE_DELAY_MS = 400;
const STATUS_CLEAR_MS = 2000;

/** Debounced PATCH of plate size and measured thickness, with a per-plate save status. */
export function usePlateSaves() {
  const pending = useRef<Record<number, Partial<Plate>>>({});
  const timers = useRef<Record<number, number>>({});
  const clearTimers = useRef<Record<number, number>>({});
  const [status, setStatus] = useState<Record<number, SaveStatus>>({});

  const mark = useCallback((plateId: number, next: SaveStatus) => {
    const set = (value: SaveStatus) => setStatus((prev) => (prev[plateId] === value ? prev : { ...prev, [plateId]: value }));
    set(next);
    window.clearTimeout(clearTimers.current[plateId]);
    if (next === "saved") {
      clearTimers.current[plateId] = window.setTimeout(() => set("idle"), STATUS_CLEAR_MS);
    }
  }, []);

  const queue = useCallback(
    (plateId: number, update: Partial<Plate>) => {
      // Unsaved plates are created with their size on the first Arrange.
      if (isDraftPlate(plateId)) return;
      pending.current[plateId] = { ...pending.current[plateId], ...update };
      mark(plateId, "saving");
      window.clearTimeout(timers.current[plateId]);
      timers.current[plateId] = window.setTimeout(async () => {
        const payload = pending.current[plateId];
        delete pending.current[plateId];
        if (!payload) return;
        try {
          await patchPlate(plateId, payload);
          mark(plateId, "saved");
        } catch (err) {
          console.error("Failed to update plate:", err);
          mark(plateId, "error");
        }
      }, SAVE_DELAY_MS);
    },
    [mark]
  );

  useEffect(() => {
    const saveTimers = timers.current;
    const statusTimers = clearTimers.current;
    return () => {
      Object.values(saveTimers).forEach((t) => window.clearTimeout(t));
      Object.values(statusTimers).forEach((t) => window.clearTimeout(t));
    };
  }, []);

  return { saveStatus: status, queueSave: queue };
}
