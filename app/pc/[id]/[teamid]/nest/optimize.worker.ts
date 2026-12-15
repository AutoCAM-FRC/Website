/// <reference lib="webworker" />
/**
 * Runs the optimizer off the main thread, so compaction can search for
 * seconds without the page stuttering. One run at a time: a new message
 * replaces whatever was running.
 */
import { RunOptimizer, type PlanScore, type SettledSheet } from "./optimize";
import type { RunInput, RunPlan } from "./engine";

/** `run` tells apart two runs of the same inputs (one restarted with newly shared sheets). */
export type ToWorker = { key: string; run: number; input: RunInput; seed: number; prefix: SettledSheet[] };
export type FromWorker = {
  key: string;
  run: number;
  seed: number;
  plan: RunPlan;
  score: PlanScore;
  /** Sheets from the start that are final. */
  nested: number;
  done: boolean;
  /** When done: the sheets, for reuse by later runs. */
  settled?: SettledSheet[];
};

/** Send improvements no more often than this, so each slide can be seen. */
const SHOW_EVERY_MS = 160;
const SLICE_MS = 40;

const scope = self as unknown as DedicatedWorkerGlobalScope;
let running: number | null = null;

scope.onmessage = (event: MessageEvent<ToWorker>) => {
  const { key, run, input, seed, prefix } = event.data;
  running = run;
  const optimizer = new RunOptimizer(input, { seed, prefix });
  const send = (done: boolean) => {
    const plan = optimizer.plan();
    const settled = done ? [...optimizer.settledForReuse()] : undefined;
    scope.postMessage({ key, run, seed, plan, score: optimizer.score(plan), nested: optimizer.nested, done, settled } satisfies FromWorker);
  };
  let shown = 0;
  const tick = () => {
    if (running !== run) return;
    const done = optimizer.step(SLICE_MS);
    const now = performance.now();
    if (done) {
      running = null;
      send(true);
      return;
    }
    if (optimizer.changed && now - shown >= SHOW_EVERY_MS) {
      shown = now;
      send(false);
    }
    // Yield so a newer run's message can arrive and stop this one.
    setTimeout(tick, 0);
  };
  tick();
};
