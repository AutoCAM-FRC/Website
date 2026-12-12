"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWorkspace } from "./WorkspaceProvider";
import { usePlateViews } from "./usePlateView";
import { plateStepHref } from "./links";
import { TOUR_ERROR, TOUR_OPEN_CAM, TOUR_UPDATE, fetchTour, notifyTour, tourPlacement, type TourStatus } from "./tour";

const POLL_MS = 2000;

/** Tour status while a tour runs; one fetch otherwise, refreshed on tour events. */
function useTourStatus(): TourStatus | null {
  const [tour, setTour] = useState<TourStatus | null>(null);
  const running = Boolean(tour?.required);
  useEffect(() => {
    let active = true;
    const refresh = () => void fetchTour().then((next) => active && setTour(next));
    refresh();
    const timer = running ? setInterval(refresh, POLL_MS) : null;
    window.addEventListener(TOUR_UPDATE, refresh);
    return () => {
      active = false;
      if (timer) clearInterval(timer);
      window.removeEventListener(TOUR_UPDATE, refresh);
    };
  }, [running]);
  return tour;
}

/** Connects the guided tour to the workspace: saves the practice placement and opens CAM. */
export function useTourBridge() {
  const ws = useWorkspace();
  const views = usePlateViews();
  const router = useRouter();
  const tour = useTourStatus();
  const savedKey = useRef<string | null>(null);
  const openedFor = useRef<number | null>(null);

  const plateId = tour?.practice?.plate_id ?? null;
  const desired =
    plateId != null && ws.category
      ? tourPlacement({ tour, categoryId: ws.category.id, parts: ws.parts, onPlate: ws.local[plateId] ?? {}, saved: ws.saved[plateId] ?? {} })
      : null;

  const desiredKey = desired && plateId != null ? JSON.stringify([plateId, desired]) : null;
  const { savePlateParts } = ws;
  useEffect(() => {
    if (!desiredKey || savedKey.current === desiredKey) return;
    savedKey.current = desiredKey;
    const [id, parts] = JSON.parse(desiredKey) as [number, Record<number, number>];
    savePlateParts(id, parts)
      .then(notifyTour)
      .catch((err: Error) => {
        savedKey.current = null;
        window.dispatchEvent(new CustomEvent(TOUR_ERROR, { detail: err.message || "Couldn’t add the sample parts." }));
      });
  }, [desiredKey, savePlateParts]);

  // The tour asks for the CAM page once the practice arrangement is ready.
  useEffect(() => {
    function open(event: Event) {
      const id = (event as CustomEvent<number>).detail;
      const view = views.find((v) => v.plate.id === id);
      const arrangeId = view?.status.run?.arrange.id;
      if (!view || view.status.stage !== "arranged" || arrangeId == null || openedFor.current === arrangeId) return;
      openedFor.current = arrangeId;
      router.push(plateStepHref(ws, id, "cam", arrangeId));
    }
    window.addEventListener(TOUR_OPEN_CAM, open);
    return () => window.removeEventListener(TOUR_OPEN_CAM, open);
  }, [views, router, ws]);
}
