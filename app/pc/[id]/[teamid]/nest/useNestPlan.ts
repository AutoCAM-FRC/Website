"use client";

import { useEffect, useSyncExternalStore } from "react";
import { planRun, runKey, type RunInput, type RunPlan } from "./engine";
import { RunOptimizer, comparePlanScores, planWithPrefix, reusablePrefix, type PlanScore, type SettledSheet } from "./optimize";
import type { FromWorker, ToWorker } from "./optimize.worker";

/**
 * The run's plan: the quick nest at once, then better layouts as the
 * optimizer finds them, so parts visibly slide tighter until squeezing stops
 * paying off (a few seconds a sheet at most).
 * One run optimizes at a time; changing the input starts over, and finished
 * runs are remembered so going back to one is instant. Several searches run
 * at once in Web Workers, each from its own seed, and the best layout wins;
 * without workers one search runs in short slices on the main thread.
 * Finished sheets are remembered by what they depended on, so a change that
 * leaves the first sheets' jobs alone (adding a sheet, say) keeps them as they
 * were and only nests from the first sheet that changed.
 */

const SLICE_MS = 14;
/** Show improvements no more often than this, so each slide can be seen. */
const SHOW_EVERY_MS = 160;
const REMEMBER = 30;

interface Snapshot {
  key: string;
  plan: RunPlan;
  /** Sheets from the start that are final. */
  nested: number;
  done: boolean;
}

let snapshot: Snapshot | null = null;
let active: { key: string; run: number; input: RunInput; stop: () => void } | null = null;
let runs = 0;
const finished = new Map<string, RunPlan>();
/** The finished sheets of each remembered run, to share with other browsers. */
const finishedSettled = new Map<string, readonly SettledSheet[]>();
/** The run the page last asked for. */
let latest: { key: string; input: RunInput } | null = null;
const listeners = new Set<() => void>();

function publish(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function remember(key: string, plan: RunPlan, settled: readonly SettledSheet[]) {
  if (finished.size >= REMEMBER) {
    const oldest = finished.keys().next().value!;
    finished.delete(oldest);
    finishedSettled.delete(oldest);
  }
  finished.set(key, plan);
  finishedSettled.set(key, settled);
}

/** Finished sheets by signature, for reuse when a later run gives them the same job. */
const sheetCache = new Map<string, SettledSheet>();
const REMEMBER_SHEETS = 200;
function rememberSheets(sheets: readonly SettledSheet[]) {
  for (const sheet of sheets) {
    sheetCache.delete(sheet.signature);
    if (sheetCache.size >= REMEMBER_SHEETS) sheetCache.delete(sheetCache.keys().next().value!);
    sheetCache.set(sheet.signature, sheet);
  }
}
const prefixFor = (input: RunInput) => reusablePrefix(input, (signature) => sheetCache.get(signature));

const sameLayout = (a: SettledSheet, b: SettledSheet) =>
  JSON.stringify(a.run.result.placed) === JSON.stringify(b.run.result.placed);

/**
 * Sheets other browsers finished (from the shared nest). They win over this
 * browser's own: when one changes what the current run would show, the run
 * restarts from them, so every viewer ends up with the same layout.
 */
export function shareSettled(sheets: readonly SettledSheet[]) {
  const before = latest ? prefixFor(latest.input) : [];
  for (const sheet of sheets) {
    const mine = sheetCache.get(sheet.signature);
    if (!mine || !sameLayout(mine, sheet)) rememberSheets([sheet]);
  }
  if (!latest) return;
  // Only a shared sheet this run would reuse changes anything.
  const after = prefixFor(latest.input);
  if (after.length === before.length && after.every((s, i) => sameLayout(s, before[i]))) return;
  const { key, input } = latest;
  finished.clear();
  finishedSettled.clear();
  starting = null;
  active?.stop();
  active = null;
  race = null;
  startOptimizing(key, input);
}

/** Loosely checks a shared sheet before trusting it. */
export function asSettled(value: unknown): SettledSheet | null {
  const v = value as SettledSheet | null;
  return v && typeof v.signature === "string" && v.run?.result && Array.isArray(v.run.result.placed) && v.poolAfter ? v : null;
}

/** What to show before the first result of a run: known sheets, quick nests after. */
let starting: { key: string; plan: RunPlan; nested: number } | null = null;
function startingPlan(key: string, input: RunInput) {
  if (starting?.key !== key) {
    const prefix = prefixFor(input);
    starting = { key, plan: prefix.length ? planWithPrefix(input, prefix) : planRun(input), nested: prefix.length };
  }
  return starting;
}

/** Searches run at once, each from its own seed; the best layout wins. */
function poolSize() {
  const cores = typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(4, cores - 1));
}

interface Entry {
  plan: RunPlan;
  score: PlanScore;
  nested: number;
  done: boolean;
  settled?: SettledSheet[];
}
/** The current run's searches: the latest from each, and which one is on screen. */
let race: { key: string; run: number; entries: Map<number, Entry>; shown: number | null } | null = null;

let workers: Worker[] | null | undefined;
function getWorkers(): Worker[] | null {
  if (workers !== undefined) return workers;
  try {
    workers = Array.from({ length: poolSize() }, () => {
      const w = new Worker(new URL("./optimize.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = ({ data }: MessageEvent<FromWorker>) => onResult(data);
      w.onerror = fallBack;
      return w;
    });
  } catch {
    workers = null;
  }
  return workers;
}

function fallBack() {
  // Something went wrong in a worker: run this and later runs on the main thread.
  for (const w of workers ?? []) w.terminate();
  workers = null;
  race = null;
  const was = active;
  active = null;
  if (was) startOptimizing(was.key, was.input);
}

function onResult(data: FromWorker) {
  if (active?.run !== data.run || race?.run !== data.run) return;
  race.entries.set(data.seed, data);
  const entries = [...race.entries];
  const [bestSeed, best] = entries.reduce((a, b) => (comparePlanScores(b[1].score, a[1].score) > 0 ? b : a));
  // Stay on the search being shown unless another is strictly ahead, so the layout doesn't flicker.
  const shown = race.shown === null ? undefined : race.entries.get(race.shown);
  if (!shown || comparePlanScores(best.score, shown.score) > 0) race.shown = bestSeed;
  const allDone = entries.length === (workers?.length ?? 1) && entries.every(([, e]) => e.done);
  if (allDone) {
    rememberSheets(best.settled ?? []);
    remember(data.key, best.plan, best.settled ?? []);
    active = null;
    race = null;
    publish({ key: data.key, plan: best.plan, nested: best.plan.sheets.length, done: true });
    return;
  }
  const shownEntry = race.entries.get(race.shown!)!;
  publish({ key: data.key, plan: shownEntry.plan, nested: shownEntry.nested, done: false });
}

function startOptimizing(key: string, input: RunInput) {
  latest = { key, input };
  if (active?.key === key || finished.has(key)) return;
  active?.stop();
  const run = ++runs;
  const prefix = prefixFor(input);
  if (prefix.length === input.sheets.length) {
    // Every sheet's job is one already done.
    const plan = planWithPrefix(input, prefix);
    remember(key, plan, prefix);
    active = null;
    race = null;
    publish({ key, plan, nested: plan.sheets.length, done: true });
    return;
  }
  const pool = getWorkers();
  if (pool) {
    race = { key, run, entries: new Map(), shown: null };
    // A newer message replaces the run in each worker.
    pool.forEach((w, seed) => w.postMessage({ key, run, input, seed, prefix } satisfies ToWorker));
    active = { key, run, input, stop: () => {} };
    return;
  }
  const optimizer = new RunOptimizer(input, { prefix });
  let stopped = false;
  let shown = performance.now();
  const tick = () => {
    if (stopped) return;
    const done = optimizer.step(SLICE_MS);
    const now = performance.now();
    if (done) {
      const plan = optimizer.changed || !snapshot || snapshot.key !== key ? optimizer.plan() : snapshot.plan;
      rememberSheets(optimizer.settledForReuse());
      remember(key, plan, optimizer.settledForReuse());
      active = null;
      publish({ key, plan, nested: plan.sheets.length, done: true });
      return;
    }
    if (optimizer.changed && now - shown >= SHOW_EVERY_MS) {
      shown = now;
      publish({ key, plan: optimizer.plan(), nested: optimizer.nested, done: false });
    }
    setTimeout(tick, 0);
  };
  active = {
    key,
    run,
    input,
    stop: () => {
      stopped = true;
    },
  };
  setTimeout(tick, 0);
}

/**
 * One sheet's state: `nesting` is the sheet being improved now, `waiting`
 * sheets come after it, `empty` sheets have nothing on them, `nested` is final.
 */
export type SheetStatus = "nested" | "nesting" | "waiting" | "empty";

export interface NestPlanState {
  plan: RunPlan;
  /** Still improving some sheet. */
  optimizing: boolean;
  /** How many sheets from the start are final: sheets before this index are nested. */
  nested: number;
  /** Each sheet's own state, by index. */
  statuses: SheetStatus[];
  /** Once the run is done: its finished sheets (the nested ones only), to share. */
  settled: readonly SettledSheet[] | null;
  /** The plan's sheet keys, run order, for matching `settled` to sheets. */
  runKeys: string[];
}

/**
 * The run without its empty sheets: a sheet the quick nest leaves empty with
 * nothing pinned stays empty, so it isn't nested at all, and adding or
 * removing one doesn't restart the sheets that are.
 */
interface Narrowed {
  key: string;
  run: RunInput;
  runKey: string;
  /** Indexes of the sheets that are nested. */
  keep: number[];
  quick: RunPlan;
  widened: WeakMap<RunPlan, RunPlan>;
}
let lastNarrowed: Narrowed | null = null;
function narrow(input: RunInput, key: string): Narrowed {
  if (lastNarrowed?.key === key) return lastNarrowed;
  const quick = planRun(input);
  const keep = input.sheets.flatMap((sheet, k) =>
    quick.sheets[k].placed.length > 0 || Object.values(input.pins[sheet.key] ?? {}).some((n) => n > 0) ? [k] : []
  );
  const run = keep.length === input.sheets.length ? input : { ...input, sheets: keep.map((k) => input.sheets[k]) };
  lastNarrowed = { key, run, runKey: runKey(run), keep, quick, widened: new WeakMap() };
  return lastNarrowed;
}

/** A plan of the nested sheets, with the empty sheets put back in their places. */
function widen(narrowed: Narrowed, plan: RunPlan): RunPlan {
  if (narrowed.keep.length === narrowed.quick.sheets.length) return plan;
  let wide = narrowed.widened.get(plan);
  if (!wide) {
    const sheets = narrowed.quick.sheets.slice();
    narrowed.keep.forEach((k, at) => (sheets[k] = plan.sheets[at]));
    wide = { ...plan, sheets };
    narrowed.widened.set(plan, wide);
  }
  return wide;
}

function withStatuses(narrowed: Narrowed, runPlan: RunPlan, optimizing: boolean, nested: number): NestPlanState {
  const plan = widen(narrowed, runPlan);
  const at = new Map(narrowed.keep.map((k, i) => [k, i]));
  const statuses = plan.sheets.map((sheet, k): SheetStatus => {
    const i = at.get(k);
    if (i === undefined || sheet.placed.length === 0) return "empty";
    if (!optimizing || i < nested) return "nested";
    return i === nested ? "nesting" : "waiting";
  });
  return { plan, optimizing, nested, statuses, settled: null, runKeys: narrowed.run.sheets.map((s) => s.key) };
}

export function useNestPlan(input: RunInput): NestPlanState {
  const trueShape = (input.nester ?? "true-shape") === "true-shape";
  const narrowed = narrow(input, runKey(input));
  const key = narrowed.runKey;
  const current = useSyncExternalStore(subscribe, () => snapshot, () => null);

  useEffect(() => {
    if (trueShape) startOptimizing(narrowed.runKey, narrowed.run);
  }, [narrowed, trueShape]);

  if (!trueShape) {
    const plan = planRun(narrowed.run);
    return withStatuses(narrowed, plan, false, plan.sheets.length);
  }
  const done = finished.get(key);
  if (done) return { ...withStatuses(narrowed, done, false, done.sheets.length), settled: finishedSettled.get(key) ?? null };
  if (current?.key === key)
    return {
      ...withStatuses(narrowed, current.plan, !current.done, current.nested),
      settled: current.done ? (finishedSettled.get(key) ?? null) : null,
    };
  const start = startingPlan(key, narrowed.run);
  return withStatuses(narrowed, start.plan, true, start.nested);
}
