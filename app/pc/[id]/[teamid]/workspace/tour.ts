"use client";

/** Bridges between the workspace and the guided tour (components/Tutorial/Tutorial.tsx). */

export interface TourStatus {
  required?: boolean;
  step?: number;
  interactive?: boolean;
  placed?: boolean;
  practice?: { team_id: number; category_id: number; part_id: number; plate_id: number } | null;
}

export const TOUR_UPDATE = "autocam:tutorial-update";
export const TOUR_ERROR = "autocam:tutorial-error";
/** Fired by the tour while it waits on the CAM step; detail is the practice plate id. */
export const TOUR_OPEN_CAM = "autocam:tutorial-open-arrangement";

export const TOUR_STEP = { placeParts: 4, download: 8 } as const;
/** Sample parts the server adds next to the user's uploaded part in the interactive tour. */
export const TOUR_EXTRA_TICKET = "TUTORIAL-EXTRA";

export async function fetchTour(): Promise<TourStatus | null> {
  const response = await fetch("/api/tutorial", { cache: "no-store" }).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as TourStatus | null;
}

export function notifyTour() {
  window.dispatchEvent(new Event(TOUR_UPDATE));
}

/** On the download step, record the download so the tour can move to its last step. */
export async function reportTourDownload(plateId: number) {
  const tour = await fetchTour();
  if (!tour?.required || tour.step !== TOUR_STEP.download || tour.practice?.plate_id !== plateId) return;
  const saved = await fetch("/api/tutorial", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "step", step: TOUR_STEP.download + 1, download: true }),
  });
  if (!saved.ok) throw new Error("Downloaded, but the tour couldn’t record it. Download again to continue.");
  notifyTour();
}

interface PlacementInput {
  tour: TourStatus | null;
  categoryId: number;
  parts: Array<{ id: number; ticket?: string | null }>;
  onPlate: Record<number, number>;
  saved: Record<number, number>;
}

/**
 * Interactive tour, step 4: once the visitor has added their uploaded part to the practice
 * plate, the plate's parts plus one of each sample part, to save so the tour can continue.
 * Returns null while there is nothing to save.
 */
export function tourPlacement({ tour, categoryId, parts, onPlate, saved }: PlacementInput): Record<number, number> | null {
  const practice = tour?.practice;
  if (!tour?.required || !tour.interactive || tour.step !== TOUR_STEP.placeParts || tour.placed) return null;
  if (!practice || practice.category_id !== categoryId) return null;
  const uploaded = parts.find((p) => p.id !== practice.part_id && p.ticket !== TOUR_EXTRA_TICKET && (onPlate[p.id] ?? 0) > 0);
  if (!uploaded) return null;
  const extras = parts.filter((p) => p.ticket === TOUR_EXTRA_TICKET);
  const desired: Record<number, number> = { ...onPlate, ...Object.fromEntries(extras.map((p) => [p.id, 1])) };
  const same = Object.keys({ ...desired, ...saved }).every((id) => (desired[Number(id)] ?? 0) === (saved[Number(id)] ?? 0));
  return same ? null : desired;
}
