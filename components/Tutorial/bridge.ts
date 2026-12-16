"use client";

/** What the material's nest page tells the guided tour (components/Tutorial/Tutorial.tsx). */

export const TOUR_UPDATE = "autocam:tutorial-update";
export const TOUR_ERROR = "autocam:tutorial-error";
/** The tour step that waits for a CAM download. */
export const TOUR_DOWNLOAD_STEP = 8;

interface TourStatus {
  required?: boolean;
  step?: number;
}

async function fetchTour(): Promise<TourStatus | null> {
  const response = await fetch("/api/tutorial", { cache: "no-store" }).catch(() => null);
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as TourStatus | null;
}

/** Ask the tour to check its progress now rather than at its next poll. */
export function notifyTour() {
  window.dispatchEvent(new Event(TOUR_UPDATE));
}

/** On the download step, record the download so the tour can move to its last step. */
export async function reportTourDownload() {
  const tour = await fetchTour();
  if (!tour?.required || tour.step !== TOUR_DOWNLOAD_STEP) return;
  const saved = await fetch("/api/tutorial", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "step", step: TOUR_DOWNLOAD_STEP + 1, download: true }),
  });
  if (!saved.ok) {
    window.dispatchEvent(new CustomEvent(TOUR_ERROR, { detail: "Downloaded, but the tour couldn’t record it. Download again to continue." }));
    return;
  }
  notifyTour();
}
