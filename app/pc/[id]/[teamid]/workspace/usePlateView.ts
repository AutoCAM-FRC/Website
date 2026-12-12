"use client";

import { useMemo } from "react";
import type { Plate } from "@/app/types";
import { useWorkspace, type Workspace } from "./WorkspaceProvider";
import { hasActiveJob, isDraftPlate, plateLabel, plateStatus, sameParts, totalOnPlate, type PlateStatus } from "./model";

export interface PlateView {
  plate: Plate;
  label: string;
  isDraft: boolean;
  /** Parts on the plate differ from what the last Arrange used. */
  partsChanged: boolean;
  /** A queued or running job holds the plate's parts. */
  locked: boolean;
  partTotal: number;
  status: PlateStatus;
}

export function describePlate(ws: Workspace, plate: Plate, index: number): PlateView {
  const jobs = ws.jobs[plate.id] ?? [];
  const draft = isDraftPlate(plate.id);
  const partsChanged = draft || !sameParts(ws.local[plate.id], ws.saved[plate.id]);
  const partTotal = totalOnPlate(ws.local[plate.id]);
  return {
    plate,
    label: plateLabel(plate, index),
    isDraft: draft,
    partsChanged,
    locked: hasActiveJob(jobs),
    partTotal,
    status: plateStatus(jobs, partTotal, partsChanged),
  };
}

export function usePlateViews(): PlateView[] {
  const ws = useWorkspace();
  return useMemo(() => ws.plates.map((plate, index) => describePlate(ws, plate, index)), [ws]);
}

export function usePlateView(plateId: number | null): PlateView | null {
  const views = usePlateViews();
  return views.find((v) => v.plate.id === plateId) ?? null;
}
