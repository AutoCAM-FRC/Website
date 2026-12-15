import {
  runKey,
  runTrueShapeSheet,
  trueShapeSetup,
  type Counts,
  type PlacedPart,
  type RunInput,
  type RunPlan,
  type RunSheetResult,
  type SheetRecipe,
  type TrueShapeSheetRun,
} from "./engine";
import { Compressor } from "@/lib/nesting/compress";
import { DEFAULT_POLICY, type PlacePolicy } from "@/lib/nesting/trueShape";

/**
 * Improves a true-shape run after the quick nest, one sheet at a time:
 *   1. A short search over placement orders and rules for a good start (it
 *      can fit more parts than the quick nest).
 *   2. Compaction after sparrow (see `lib/nesting/compress.ts`): squeeze the
 *      parts left a step at a time, letting them overlap and sliding them
 *      apart, until several tries at the smallest step all fail. That leaves
 *      the rest of the sheet as one full-width strip. Then the same squeeze
 *      runs across the sheet with the length held (give or take a quarter
 *      inch), so the parts settle into a tight corner block.
 *   3. On a sheet that fills itself, try to fit more parts from the pool into
 *      the room that made, and squeeze again; stop when none goes in.
 * A layout replaces the current one only if it holds every part the sheet
 * had and fits more cut area, or leaves a better offcut (`leftoverScore`:
 * the biggest empty rectangle, less a little for a loose block of parts),
 * or uses less length.
 * Earlier sheets settle before later ones, so priority still
 * decides which parts go first. `maxSheetMs` caps each sheet whatever happens.
 */

const SLACKS = [0, 0.25, 0.75, 1.5, 3];
const LIFTS = [0, 0.05, 0.15, 0.4, 1, 3];
export interface OptimizerOptions {
  /** Order-and-rule tries per sheet before compaction. */
  reorderTries?: number;
  /** Skip compaction (tests of the reorder search use it). */
  compress?: boolean;
  /** Hard cap per sheet. Infinity makes runs repeatable across machines. */
  maxSheetMs?: number;
  /** Several searches from different seeds find different layouts; the best wins. */
  seed?: number;
  /** Leading sheets already nested in an earlier run (see `reusablePrefix`); they are kept as they are. */
  prefix?: SettledSheet[];
}
const DEFAULTS: Required<OptimizerOptions> = { reorderTries: 40, compress: true, maxSheetMs: 20000, seed: 0, prefix: [] };

/** Small, seedable random numbers, so the same run tries the same things. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * In² of free rectangle worth giving up per in² the box around the parts
 * shrinks: a tidy block beats a ragged strip that saves a sliver of length,
 * but not a block that cuts into the main offcut.
 */
const BLOCK_WEIGHT = 0.25;

type Box = { x: number; y: number; length: number; width: number };

/** Area of the box around every placed part, from the sheet's corner, in². */
function blockArea(placed: readonly Box[]): number {
  let length = 0;
  let width = 0;
  for (const p of placed) {
    length = Math.max(length, p.x + p.length);
    width = Math.max(width, p.y + p.width);
  }
  return length * width;
}

/** How good a sheet's offcut is, in²: its largest free rectangle, less a little for a loose block of parts. */
export function leftoverScore(freeRect: number, placed: readonly Box[]): number {
  return freeRect - BLOCK_WEIGHT * blockArea(placed);
}

export function better(a: TrueShapeSheetRun, b: TrueShapeSheetRun): boolean {
  if (a.area > b.area + 1e-6) return true;
  if (a.area < b.area - 1e-6) return false;
  const la = leftoverScore(a.space.freeRect, a.result.placed);
  const lb = leftoverScore(b.space.freeRect, b.result.placed);
  if (la > lb + 1e-3) return true;
  if (la < lb - 1e-3) return false;
  return a.space.usedLength < b.space.usedLength - 1e-6;
}

interface Best {
  run: TrueShapeSheetRun;
  recipe: SheetRecipe;
  poolAfter: Counts;
}

/** A finished sheet, and the fingerprint of everything its layout depended on. */
export interface SettledSheet {
  signature: string;
  run: TrueShapeSheetRun;
  poolAfter: Counts;
}

type Setup = ReturnType<typeof trueShapeSetup>;
const fingerprints = new WeakMap<RunInput, string>();

/**
 * What one sheet's layout depends on: the parts, the priority, the sheet
 * itself, what's pinned to it, and the parts still to place when it's reached.
 * Same signature, same job: an earlier sheet's result can be reused.
 */
/**
 * Bump when the optimizer lays sheets out differently, so layouts shared by
 * older code aren't reused. 2: the squeeze across the sheet.
 */
const LAYOUT_VERSION = 2;

export function sheetSignature(input: RunInput, setup: Setup, index: number, poolIn: Counts): string {
  let parts = fingerprints.get(input);
  if (parts === undefined) {
    parts = JSON.stringify(
      input.parts.map((p) => [p.id, p.demand, p.outline ? [p.outline.width, p.outline.height, p.outline.area, p.outline.outer.length] : null])
    );
    fingerprints.set(input, parts);
  }
  const sheet = input.sheets[index];
  const pool = Object.entries(poolIn)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => Number(a) - Number(b));
  return hashText(
    JSON.stringify([
      input.nester ?? "true-shape",
      LAYOUT_VERSION,
      parts,
      setup.priority,
      [sheet.key, sheet.length, sheet.width, sheet.auto, sheet.margins.edge, sheet.margins.spacing],
      Object.entries(setup.pinned[sheet.key] ?? {}).sort(([a], [b]) => Number(a) - Number(b)),
      pool,
    ])
  );
}

/** A 104-bit hash of some text as 26 hex digits; the same in every browser. */
export function hashText(text: string): string {
  const half = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, "0").slice(-5) + (h1 >>> 0).toString(16).padStart(8, "0");
  };
  return half(1) + half(2);
}

/** The leading sheets of a run that an earlier run already nested, in order. */
export function reusablePrefix(input: RunInput, known: (signature: string) => SettledSheet | undefined): SettledSheet[] {
  const setup = trueShapeSetup(input);
  const prefix: SettledSheet[] = [];
  let pool = setup.pool;
  for (let k = 0; k < input.sheets.length; k++) {
    const hit = known(sheetSignature(input, setup, k, pool));
    if (!hit) break;
    prefix.push(hit);
    pool = hit.poolAfter;
  }
  return prefix;
}

/** A run's plan with its known leading sheets and quick nests for the rest. */
export function planWithPrefix(input: RunInput, prefix: SettledSheet[]): RunPlan {
  return new RunOptimizer(input, { prefix, reorderTries: 0, compress: false }).plan();
}

/**
 * How good a whole plan is, for picking between searches: more parts placed
 * first, then sheet by sheet, more cut area and then a better offcut (see
 * `leftoverScore`; length used where the offcut isn't known).
 * Compare with `comparePlanScores`.
 */
export type PlanScore = number[];

export function planScore(plan: RunPlan, areaOf: (partId: number) => number, freeRects: readonly (number | undefined)[] = []): PlanScore {
  const score = [plan.placedTotal];
  plan.sheets.forEach((sheet, k) => {
    let area = 0;
    let used = 0;
    for (const p of sheet.placed) {
      area += areaOf(p.partId);
      used = Math.max(used, p.x + p.length);
    }
    const free = freeRects[k];
    score.push(Math.round(area * 1e3), Math.round((free === undefined ? -used : leftoverScore(free, sheet.placed)) * 1e3));
  });
  return score;
}

/** Positive when `a` is better. */
export function comparePlanScores(a: PlanScore, b: PlanScore): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? -Infinity) - (b[i] ?? -Infinity);
    if (d !== 0) return d;
  }
  return 0;
}

export class RunOptimizer {
  readonly key: string;
  private readonly setup: ReturnType<typeof trueShapeSetup>;
  private readonly settled: SettledSheet[] = [];
  private pool: Counts;
  private sheet = 0;
  private best: Best | null = null;
  private work: Generator<void, void> | null = null;
  private spent = 0;
  private readonly options: Required<OptimizerOptions>;
  private readonly random: () => number;
  /** Set when a better layout was kept since the last `plan()`. */
  changed = false;
  private lastPlan: RunPlan | null = null;
  private lastFreeRects: number[] = [];
  tries = 0;

  constructor(
    private readonly input: RunInput,
    options: OptimizerOptions = {}
  ) {
    this.options = { ...DEFAULTS, ...options };
    this.key = runKey(input);
    this.setup = trueShapeSetup(input);
    this.pool = { ...this.setup.pool };
    for (const done of this.options.prefix) {
      this.settled.push(done);
      this.pool = { ...done.poolAfter };
    }
    this.sheet = this.settled.length;
    this.random = mulberry32(hash(this.key) ^ Math.imul(this.options.seed, 0x9e3779b1));
  }

  get done(): boolean {
    return this.sheet >= this.input.sheets.length;
  }

  private start() {
    const sheet = this.input.sheets[this.sheet];
    const pool = { ...this.pool };
    const run = runTrueShapeSheet(sheet, this.setup.pinned[sheet.key], pool, this.setup.priority, this.setup.byId)!;
    this.best = { run, recipe: { sequence: run.sequence, policy: DEFAULT_POLICY }, poolAfter: pool };
    this.spent = 0;
    this.work = this.improve();
  }

  private settle() {
    const best = this.best!;
    const signature = sheetSignature(this.input, this.setup, this.sheet, this.pool);
    this.settled.push({ signature, run: best.run, poolAfter: best.poolAfter });
    this.pool = best.poolAfter;
    this.best = null;
    this.work = null;
    this.sheet += 1;
  }

  private offer(run: TrueShapeSheetRun, recipe: SheetRecipe, poolAfter: Counts) {
    if (!better(run, this.best!.run)) return;
    this.best = { run, recipe, poolAfter };
    this.changed = true;
  }

  private *improve(): Generator<void, void> {
    const sheet = this.input.sheets[this.sheet];
    const nothingLeft = !Object.values(this.pool).some((n) => n > 0);
    if (this.best!.run.result.error || (this.best!.run.sequence.length === 0 && (!sheet.auto || nothingLeft))) return;

    // 1. A good start: other orders and placement rules.
    for (let n = 0; n < this.options.reorderTries; n++) {
      this.tries += 1;
      const best = this.best!;
      const recipe: SheetRecipe = { sequence: this.reorder(best.recipe.sequence), policy: this.pickPolicy(best.recipe.policy) };
      const pool = { ...this.pool };
      const run = runTrueShapeSheet(sheet, this.setup.pinned[sheet.key], pool, this.setup.priority, this.setup.byId, recipe);
      if (run) this.offer(run, { sequence: run.sequence, policy: recipe.policy }, pool);
      yield;
    }
    if (!this.options.compress || this.best!.run.sequence.length === 0) return;

    // 2–3. Squeeze, then try to fit more, until nothing more goes in.
    const start = this.best!;
    const squeeze = new Compressor({ length: sheet.length, width: sheet.width, ...sheet.margins }, this.random);
    for (const p of start.run.result.placed) {
      const outer = this.setup.byId.get(p.partId)!.outline!.outer;
      const mask = squeeze.maskOf(outer, p.angle);
      squeeze.add({ id: p.partId, outer, angle: p.angle, ...Compressor.gridSpot(squeeze.cell, mask, p.x, p.y) });
    }
    const pool = { ...start.poolAfter };
    const publish = () => {
      this.tries += 1;
      this.offer(this.fromCompressor(squeeze, start.run.result), start.recipe, { ...pool });
    };
    const fillable = (id: number) => (pool[id] ?? 0) > 0 && !!this.setup.byId.get(id)?.outline;
    for (;;) {
      yield* squeeze.compress(publish);
      if (!sheet.auto) return;
      let added = false;
      for (const id of this.setup.priority) {
        if (!fillable(id)) continue;
        const outer = this.setup.byId.get(id)!.outline!.outer;
        if (yield* squeeze.insert({ id, outer })) {
          pool[id] -= 1;
          publish();
          added = true;
          break;
        }
      }
      if (!added) return;
    }
  }

  /** The compressor's layout as a sheet run, in the quick nest's terms. */
  private fromCompressor(squeeze: Compressor, base: RunSheetResult): TrueShapeSheetRun {
    const counts: Counts = {};
    const placed: PlacedPart[] = [];
    let area = 0;
    for (const item of squeeze.items) {
      const copy = counts[item.id] ?? 0;
      counts[item.id] = copy + 1;
      area += this.setup.byId.get(item.id)!.outline!.area;
      const p = squeeze.placement(item);
      placed.push({
        key: `${item.id}:${copy}`,
        partId: item.id,
        x: p.left,
        y: p.bottom,
        rotated: p.angle % 180 !== 0,
        length: p.length,
        width: p.width,
        angle: p.angle,
        tx: p.x,
        ty: p.y,
      });
    }
    const sheet = base.sheet;
    return {
      result: { ...base, placed, counts, utilisation: area / (sheet.length * sheet.width) },
      sequence: squeeze.items.map((item) => item.id),
      space: { freeRect: squeeze.freeRect(), usedLength: squeeze.usedCols() * squeeze.cell },
      area,
    };
  }

  private pickPolicy(current: PlacePolicy): PlacePolicy {
    if (this.random() < 0.25) return current;
    return {
      slack: SLACKS[Math.floor(this.random() * SLACKS.length)],
      lift: LIFTS[Math.floor(this.random() * LIFTS.length)],
    };
  }

  private reorder(sequence: number[]): number[] {
    const area = (id: number) => this.setup.byId.get(id)?.outline?.area ?? 0;
    const next = [...sequence];
    const r = this.random();
    if (r < 0.35) {
      next.sort((a, b) => area(b) - area(a));
      for (let n = Math.floor(this.random() * 4); n > 0; n--) {
        const i = Math.floor(this.random() * (next.length - 1));
        [next[i], next[i + 1]] = [next[i + 1], next[i]];
      }
    } else if (r < 0.75) {
      for (let n = 1 + Math.floor(this.random() * 3); n > 0; n--) {
        const i = Math.floor(this.random() * next.length);
        const j = Math.floor(this.random() * next.length);
        [next[i], next[j]] = [next[j], next[i]];
      }
    } else {
      const weight = new Map(next.map((id, i) => [i, area(id) * Math.sqrt(this.random())]));
      const order = next.map((_, i) => i).sort((a, b) => weight.get(b)! - weight.get(a)!);
      return order.map((i) => next[i]);
    }
    return next;
  }

  /** Work for about `ms` milliseconds. Returns true when finished. */
  step(ms: number): boolean {
    const until = performance.now() + ms;
    while (!this.done && performance.now() < until) {
      if (!this.best) this.start();
      const t0 = performance.now();
      const finished = this.work!.next().done;
      this.spent += performance.now() - t0;
      if (finished || this.spent >= this.options.maxSheetMs) this.settle();
    }
    return this.done;
  }

  /** Settled sheets so far, with their leftover space. */
  settledSheets(): readonly TrueShapeSheetRun[] {
    return this.settled.map((s) => s.run);
  }

  /** Settled sheets with their signatures, for reuse by later runs. */
  settledForReuse(): readonly SettledSheet[] {
    return this.settled;
  }

  /** How many sheets from the start are final. */
  get nested(): number {
    return this.settled.length;
  }

  /** Score of a plan from this run (offcuts are known for the plan `plan()` last made). */
  score(plan: RunPlan): PlanScore {
    const frees = plan === this.lastPlan ? this.lastFreeRects : [];
    return planScore(plan, (id) => this.setup.byId.get(id)?.outline?.area ?? 0, frees);
  }

  /** The run as it stands: settled sheets, the sheet being improved, quick nests after it. */
  plan(): RunPlan {
    this.changed = false;
    const runs: TrueShapeSheetRun[] = this.settled.map((s) => s.run);
    let pool = { ...this.pool };
    if (this.best) {
      runs.push(this.best.run);
      pool = { ...this.best.poolAfter };
    }
    for (const sheet of this.input.sheets.slice(runs.length)) {
      runs.push(runTrueShapeSheet(sheet, this.setup.pinned[sheet.key], pool, this.setup.priority, this.setup.byId)!);
    }
    const sheets: RunSheetResult[] = runs.map((run) => run.result);
    const leftover = Object.fromEntries(Object.entries(pool).filter(([, n]) => n > 0));
    const placedTotal = this.setup.demandTotal - Object.values(leftover).reduce((sum, n) => sum + n, 0);
    const plan = { sheets, leftover, placedTotal, demandTotal: this.setup.demandTotal };
    this.lastPlan = plan;
    this.lastFreeRects = runs.map((run) => run.space.freeRect);
    return plan;
  }
}
