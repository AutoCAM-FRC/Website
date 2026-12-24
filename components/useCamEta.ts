"use client";

import { useSyncExternalStore } from "react";
import { etaText, secondsText, type CamEta } from "@/lib/nesting/eta";

// One clock for the page, ticking each second only while an estimate is shown.
const clock = { now: 0, timer: 0, listeners: new Set<() => void>() };
function subscribeClock(notify: () => void) {
  clock.now = Date.now();
  clock.listeners.add(notify);
  if (!clock.timer)
    clock.timer = window.setInterval(() => {
      clock.now = Date.now();
      for (const listener of clock.listeners) listener();
    }, 1000);
  return () => {
    clock.listeners.delete(notify);
    if (!clock.listeners.size) {
      window.clearInterval(clock.timer);
      clock.timer = 0;
    }
  };
}
const readClock = () => (clock.now ||= Date.now());
const noSubscribe = () => () => {};

// When each job started, by this browser's clock. Set the first time the job is
// heard to be running and never moved, so later refreshes can't make the
// countdown jump or go back up.
const startedAt = new Map<number, number>();
function startOf(jobId: number, elapsed: number) {
  let at = startedAt.get(jobId);
  if (at === undefined) startedAt.set(jobId, (at = Date.now() - elapsed * 1000));
  return at;
}

export interface CamCountdown {
  text: string;
  /** How far through, 0–1, never quite full until it's done; null with no estimate. */
  share: number | null;
}

/** A CAM job's time left, counting down each second once Fusion has started it. */
export function useCamEta(job: { id: number; running: boolean; eta?: CamEta } | null): CamCountdown | null {
  const eta = job?.eta ?? null;
  const running = Boolean(job?.running);
  const now = useSyncExternalStore(eta && running ? subscribeClock : noSubscribe, readClock, () => 0);
  if (!job || !eta) return null;
  if (!running) return eta.expected === null ? null : { text: `Takes about ${secondsText(eta.expected)} once it starts`, share: 0 };
  if (!now) return null;
  const elapsed = Math.max(0, (now - startOf(job.id, eta.elapsed)) / 1000);
  if (eta.expected === null) return { text: `Running for ${secondsText(elapsed)}`, share: null };
  return { text: etaText(eta.expected - elapsed), share: Math.min(0.96, elapsed / Math.max(1, eta.expected)) };
}
