import { packRectangles, PackError } from "@/lib/nesting/pack";
import type { Point } from "@/lib/nesting/dxf";
import { DEFAULT_POLICY, TrueShapeSheet, type PlacePolicy, type SheetSpace } from "@/lib/nesting/trueShape";

/** A part's flat shape in inches, lower-left corner at (0, 0). */
export interface Outline {
  width: number;
  height: number;
  outer: Point[];
  holes: Point[][];
  /** Cut area (outline minus holes), for utilisation. */
  area: number;
}

export interface NestPart {
  id: number;
  name: string;
  ticket: string;
  /** How many need cutting in total. */
  demand: number;
  outline: Outline | null;
  /** Why there is no outline (STEP file, broken DXF). */
  problem: string | null;
  /** Smaller than this on its long side usually means the DXF was exported in the wrong units. */
  tiny: boolean;
}

export interface Margins {
  /** Clear border around the sheet edge, inches. */
  edge: number;
  /** Gap between parts, inches; must clear the largest end mill. */
  spacing: number;
}

export interface SheetSize {
  /** Along X, the long way on screen. */
  length: number;
  width: number;
}

export type Counts = Record<number, number>;

export interface SheetSpec extends SheetSize {
  key: string;
  /** Parts the user asked for on this sheet; null fills it with whatever is still needed. */
  request: Counts | null;
}

export interface PlacedPart {
  /** Stable across re-nests so shapes can slide to their new spot. */
  key: string;
  partId: number;
  /** Lower-left corner of the placed part's bounding box. */
  x: number;
  y: number;
  rotated: boolean;
  /** Bounding box size on the sheet. */
  length: number;
  width: number;
  /**
   * The Runner's layout transform: rotate the outline `angle` degrees
   * counter-clockwise about its lower-left corner, then move it by (tx, ty).
   */
  angle: number;
  tx: number;
  ty: number;
}

/** How a sheet is packed: by real outlines, or by bounding boxes as the Runner does today. */
export type Nester = "true-shape" | "boxes";

export interface SheetResult {
  spec: SheetSpec;
  placed: PlacedPart[];
  counts: Counts;
  /** Asked for on this sheet but no room left. */
  overflow: Counts;
  /** Part ids too big for this sheet in either direction. */
  oversized: number[];
  /** Cut area over sheet area, 0–1. */
  utilisation: number;
  error: string | null;
}

export interface Plan {
  sheets: SheetResult[];
  /** Still needed after every sheet. */
  leftover: Counts;
  placedTotal: number;
  demandTotal: number;
}

export const DEFAULT_MARGINS: Margins = { edge: 0.5, spacing: 0.26 };
export const DEFAULT_SHEET: SheetSize = { length: 48, width: 24 };
export const SHEET_PRESETS: Array<SheetSize & { label: string }> = [
  { label: "12 × 12", length: 12, width: 12 },
  { label: "12 × 24", length: 24, width: 12 },
  { label: "24 × 24", length: 24, width: 24 },
  { label: "24 × 48", length: 48, width: 24 },
];
/** The Runner rejects an end mill unless diameter + this fits in the part spacing. */
export const CUTTER_CLEARANCE = 0.01;
const TINY_PART_IN = 0.5;
const MAX_AUTO_SHEETS = 40;

export function polygonArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function makeOutline(width: number, height: number, outer: Point[], holes: Point[][]): Outline {
  const area = Math.max(0, polygonArea(outer) - holes.reduce((sum, hole) => sum + polygonArea(hole), 0));
  return { width, height, outer, holes, area };
}

export function isTiny(outline: Outline): boolean {
  return Math.max(outline.width, outline.height) < TINY_PART_IN;
}

export function largestCutter(spacing: number): number {
  return Math.max(0, Number((spacing - CUTTER_CLEARANCE).toFixed(3)));
}

export const sumCounts = (counts: Counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);

/** Pack `counts` of each part onto one sheet. Parts without an outline are skipped. */
export function nestSheet(spec: SheetSpec, counts: Counts, parts: Map<number, NestPart>, margins: Margins): SheetResult {
  const instances: Array<{ partId: number; copy: number }> = [];
  for (const [id, count] of Object.entries(counts)) {
    const part = parts.get(Number(id));
    if (!part?.outline) continue;
    for (let copy = 0; copy < count; copy++) instances.push({ partId: part.id, copy });
  }
  const empty: SheetResult = { spec, placed: [], counts: {}, overflow: {}, oversized: [], utilisation: 0, error: null };
  if (instances.length === 0) return empty;

  let result;
  try {
    result = packRectangles(
      instances.map(({ partId }, index) => {
        const outline = parts.get(partId)!.outline!;
        return { index, length: outline.width, width: outline.height };
      }),
      spec.length,
      spec.width,
      margins.spacing,
      margins.edge
    );
  } catch (error) {
    return { ...empty, error: error instanceof PackError ? error.message : "Couldn’t nest this sheet." };
  }

  const placed: PlacedPart[] = result.placed.map((p) => {
    const { partId, copy } = instances[p.index];
    // A quarter turn counter-clockwise puts the box at x − height, so move it back.
    const height = parts.get(partId)!.outline!.height;
    return {
      key: `${partId}:${copy}`,
      partId,
      x: p.x,
      y: p.y,
      rotated: p.rotated,
      length: p.length,
      width: p.width,
      angle: p.rotated ? 90 : 0,
      tx: p.rotated ? p.x + height : p.x,
      ty: p.y,
    };
  });
  const tally = (indices: number[]) =>
    indices.reduce<Counts>((acc, i) => {
      const id = instances[i].partId;
      acc[id] = (acc[id] ?? 0) + 1;
      return acc;
    }, {});
  const counted = tally(result.placed.map((p) => p.index));
  const cutArea = placed.reduce((sum, p) => sum + (parts.get(p.partId)?.outline?.area ?? 0), 0);
  return {
    spec,
    placed,
    counts: counted,
    overflow: tally(result.excess),
    oversized: [...new Set(result.oversized.map((i) => instances[i].partId))],
    utilisation: cutArea / (spec.length * spec.width),
    error: null,
  };
}

/**
 * Nest sheets in order. Each sheet takes what it asked for (capped at what is
 * still needed), or, with no request, as much of the remainder as fits.
 * With `addSheets`, more sheets of `next` size are added until everything that
 * can fit has a place.
 */
export function planSheets(
  parts: NestPart[],
  specs: SheetSpec[],
  margins: Margins,
  options: { addSheets?: SheetSize | null } = {}
): Plan {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const remaining: Counts = {};
  for (const part of parts) if (part.outline && part.demand > 0) remaining[part.id] = part.demand;
  const demandTotal = sumCounts(remaining);

  const sheets: SheetResult[] = [];
  const run = (spec: SheetSpec) => {
    const want: Counts = {};
    for (const [id, left] of Object.entries(remaining)) {
      const asked = spec.request ? (spec.request[Number(id)] ?? 0) : left;
      const n = Math.min(asked, left);
      if (n > 0) want[Number(id)] = n;
    }
    const sheet = nestSheet(spec, want, byId, margins);
    for (const [id, n] of Object.entries(sheet.counts)) remaining[Number(id)] -= n;
    sheets.push(sheet);
    return sheet;
  };

  specs.forEach(run);

  if (options.addSheets) {
    let added = 0;
    while (sumCounts(remaining) > 0 && added < MAX_AUTO_SHEETS) {
      const sheet = run({ key: `auto-${added}`, ...options.addSheets, request: null });
      added += 1;
      if (sheet.placed.length === 0) {
        sheets.pop();
        break;
      }
    }
  }

  const leftover = Object.fromEntries(Object.entries(remaining).filter(([, n]) => n > 0));
  return { sheets, leftover, placedTotal: demandTotal - sumCounts(leftover), demandTotal };
}

let nextKey = 1;
export const newSheetKey = () => `sheet-${nextKey++}`;

// ── A whole run: priority order, pinned parts, held-back parts ──────────────

/** One sheet of stock in the run, in the order it will be cut. */
export interface RunSheet extends SheetSize {
  key: string;
  /** Fill leftover room with the next parts by priority; off keeps only pinned parts. */
  auto: boolean;
  margins: Margins;
}

export interface RunInput {
  parts: NestPart[];
  /** Part ids, highest priority first. Earlier sheets take higher-priority parts. */
  order: number[];
  sheets: RunSheet[];
  /** Parts someone put on a particular sheet, by sheet key. */
  pins: Record<string, Counts>;
  /** Copies held back from this run. */
  held: Counts;
  /** Defaults to true-shape. */
  nester?: Nester;
}

export interface RunSheetResult extends SheetResult {
  sheet: RunSheet;
  /** Pinned here but no room; they go back to the pool for later sheets. */
  pinnedOverflow: Counts;
}

export interface RunPlan {
  sheets: RunSheetResult[];
  /** Still needed after every sheet (not counting held-back copies). */
  leftover: Counts;
  placedTotal: number;
  /** Everything to cut this run: demand minus held. */
  demandTotal: number;
}

const add = (counts: Counts, id: number, n: number): Counts => ({ ...counts, [id]: (counts[id] ?? 0) + n });

function fitsAll(result: SheetResult): boolean {
  return !result.error && sumCounts(result.overflow) === 0 && result.oversized.length === 0;
}

/**
 * Nest a run. Pinned parts are reserved first, so they never get used up by an
 * earlier sheet. Then each sheet in turn takes its pins and, if it fills
 * automatically, as many more as fit, walking the priority order. A copy only
 * goes on if every part already on the sheet still fits.
 */
export function planRun(input: RunInput): RunPlan {
  // Re-renders (a drag moving, a hover) ask again with the same input; answer from the last run.
  const key = runKey(input);
  const last = lastRun.get(input.parts);
  if (last?.key === key) return last.plan;
  const plan = (input.nester ?? "true-shape") === "true-shape" ? planTrueShapeRun(input) : planBoxRun(input);
  lastRun.set(input.parts, { key, plan });
  return plan;
}

/** Everything about a run except the parts list, which callers keep as one array. */
/** Same key, same plan. Quantities are in it: they change as others send sheets to CAM. */
export const runKey = (input: RunInput) =>
  JSON.stringify([
    input.parts.map((p) => [p.id, p.demand, p.outline ? 1 : 0]),
    input.order,
    input.sheets,
    input.pins,
    input.held,
    input.nester ?? "true-shape",
  ]);

const lastRun = new WeakMap<NestPart[], { key: string; plan: RunPlan }>();

/** Pins come out of the pool first, sheet by sheet, capped at what's needed. */
function reservePins(parts: NestPart[], sheets: RunSheet[], pins: Record<string, Counts>, held: Counts) {
  const need: Counts = {};
  for (const part of parts) {
    const n = Math.max(0, part.demand - (held[part.id] ?? 0));
    if (part.outline && n > 0) need[part.id] = n;
  }
  const pool: Counts = { ...need };
  const pinned: Record<string, Counts> = {};
  for (const sheet of sheets) {
    pinned[sheet.key] = {};
    for (const [key, n] of Object.entries(pins[sheet.key] ?? {})) {
      const id = Number(key);
      const take = Math.min(n, pool[id] ?? 0);
      if (take > 0) {
        pinned[sheet.key][id] = take;
        pool[id] -= take;
      }
    }
  }
  return { demandTotal: sumCounts(need), pool, pinned };
}

const priorityOf = (parts: NestPart[], order: number[], byId: Map<number, NestPart>) => [
  ...order.filter((id) => byId.has(id)),
  ...parts.map((p) => p.id).filter((id) => !order.includes(id)),
];

/**
 * How one sheet is laid out: these part ids placed first, in this order, with
 * this placement rule; then any pins still waiting, then (if the sheet fills
 * itself) more parts in priority order. An empty sequence is the quick nest.
 */
export interface SheetRecipe {
  sequence: number[];
  policy: PlacePolicy;
}

export interface TrueShapeSheetRun {
  result: RunSheetResult;
  /** Every part placed, in placement order: replaying it gives the same layout. */
  sequence: number[];
  space: SheetSpace;
  /** Cut area placed, in². */
  area: number;
}

/**
 * Lay out one sheet from a recipe, taking parts out of `pool` (which it
 * updates). Returns null if a part in the recipe's sequence doesn't fit.
 */
export function runTrueShapeSheet(
  sheet: RunSheet,
  pinnedHere: Counts,
  pool: Counts,
  priority: number[],
  byId: Map<number, NestPart>,
  recipe: SheetRecipe = { sequence: [], policy: DEFAULT_POLICY }
): TrueShapeSheetRun | null {
  const spec: SheetSpec = { key: sheet.key, length: sheet.length, width: sheet.width, request: null };
  const { edge, spacing } = sheet.margins;
  const empty = { spec, sheet, placed: [] as PlacedPart[], counts: {} as Counts, overflow: {} as Counts, oversized: [] as number[], utilisation: 0 };
  let error: string | null = null;
  if (!(spacing > 0) || !(edge > 0)) error = "Edge distance and part spacing must be greater than zero.";
  else if (sheet.length <= 2 * edge || sheet.width <= 2 * edge) error = "The sheet must be bigger than its two edge margins.";
  if (error) {
    for (const [id, n] of Object.entries(pinnedHere)) pool[Number(id)] = (pool[Number(id)] ?? 0) + n;
    return { result: { ...empty, error, pinnedOverflow: { ...pinnedHere } }, sequence: [], space: { freeRect: 0, usedLength: 0 }, area: 0 };
  }

  const nest = new TrueShapeSheet(sheet.length, sheet.width, edge, spacing);
  const placed: PlacedPart[] = [];
  const counts: Counts = {};
  const sequence: number[] = [];
  let area = 0;
  const put = (id: number): boolean => {
    const outline = byId.get(id)?.outline;
    if (!outline) return false;
    const p = nest.place(outline.outer, recipe.policy);
    if (!p) return false;
    const copy = counts[id] ?? 0;
    counts[id] = copy + 1;
    sequence.push(id);
    area += outline.area;
    placed.push({
      key: `${id}:${copy}`,
      partId: id,
      x: p.left,
      y: p.bottom,
      rotated: p.angle % 180 !== 0,
      length: p.length,
      width: p.width,
      angle: p.angle,
      tx: p.x,
      ty: p.y,
    });
    return true;
  };

  const pinsLeft: Counts = { ...pinnedHere };
  for (const id of recipe.sequence) {
    if ((pinsLeft[id] ?? 0) > 0) {
      if (!put(id)) return null;
      pinsLeft[id] -= 1;
    } else if ((pool[id] ?? 0) > 0) {
      if (!put(id)) return null;
      pool[id] -= 1;
    }
  }

  const pinnedOverflow: Counts = {};
  const oversized: number[] = [];
  for (const id of priority) {
    const want = pinsLeft[id] ?? 0;
    if (!want) continue;
    let done = 0;
    while (done < want && put(id)) done++;
    if (done < want) {
      pinnedOverflow[id] = want - done;
      pool[id] = (pool[id] ?? 0) + want - done;
      if (!counts[id] && !nest.couldFit(byId.get(id)!.outline!.outer)) oversized.push(id);
    }
  }
  if (sheet.auto) {
    for (const id of priority) {
      while ((pool[id] ?? 0) > 0 && put(id)) pool[id] -= 1;
    }
  }

  return {
    result: {
      ...empty,
      placed,
      counts,
      oversized,
      overflow: { ...pinnedOverflow },
      utilisation: area / (sheet.length * sheet.width),
      error: null,
      pinnedOverflow,
    },
    sequence,
    space: nest.space(),
    area,
  };
}

/** The shared starting point of a true-shape run: what each sheet starts with. */
export function trueShapeSetup({ parts, order, sheets, pins, held }: RunInput) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const { demandTotal, pool, pinned } = reservePins(parts, sheets, pins, held);
  return { byId, demandTotal, pool, pinned, priority: priorityOf(parts, order, byId) };
}

/**
 * Lay out a whole true-shape run, sheet by sheet, each from its recipe (the
 * quick nest where none is given). Also returns each sheet's details.
 */
export function runTrueShape(input: RunInput, recipes: Array<SheetRecipe | null> = []) {
  const { byId, demandTotal, pool, pinned, priority } = trueShapeSetup(input);
  const runs: TrueShapeSheetRun[] = input.sheets.map((sheet, k) => {
    const recipe = recipes[k] ?? undefined;
    const before = { ...pool };
    const run = runTrueShapeSheet(sheet, pinned[sheet.key], pool, priority, byId, recipe);
    if (run) return run;
    // A recipe that no longer fits (it shouldn't) falls back to the quick nest.
    Object.assign(pool, before);
    return runTrueShapeSheet(sheet, pinned[sheet.key], pool, priority, byId)!;
  });
  const leftover = Object.fromEntries(Object.entries(pool).filter(([, n]) => n > 0));
  const plan: RunPlan = { sheets: runs.map((r) => r.result), leftover, placedTotal: demandTotal - sumCounts(leftover), demandTotal };
  return { plan, runs };
}

/**
 * True-shape run: each sheet places its pinned parts, then (if it fills
 * itself) as many more as fit, one at a time in priority order. A part that
 * no longer fits is skipped; smaller parts after it may still go on.
 */
function planTrueShapeRun(input: RunInput): RunPlan {
  return runTrueShape(input).plan;
}

function planBoxRun({ parts, order, sheets, pins, held }: RunInput): RunPlan {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const { demandTotal, pool, pinned } = reservePins(parts, sheets, pins, held);
  const priority = priorityOf(parts, order, byId);
  const results: RunSheetResult[] = [];
  for (const sheet of sheets) {
    const spec: SheetSpec = { key: sheet.key, length: sheet.length, width: sheet.width, request: null };
    let counts = pinned[sheet.key];
    let result = nestSheet(spec, counts, byId, sheet.margins);
    const pinnedOverflow = { ...result.overflow };
    for (const id of result.oversized) pinnedOverflow[id] = (pinnedOverflow[id] ?? 0) + (counts[id] ?? 0);
    // What didn't fit goes back for later sheets.
    for (const [key, n] of Object.entries(pinnedOverflow)) pool[Number(key)] = (pool[Number(key)] ?? 0) + n;
    counts = { ...result.counts };

    if (sheet.auto && !result.error) {
      for (const id of priority) {
        let left = pool[id] ?? 0;
        if (left <= 0 || !byId.get(id)?.outline) continue;
        // Try every remaining copy at once, then one at a time.
        const all = nestSheet(spec, add(counts, id, left), byId, sheet.margins);
        if (fitsAll(all)) {
          counts = add(counts, id, left);
          result = all;
          pool[id] = 0;
          continue;
        }
        while (left > 0) {
          const trial = nestSheet(spec, add(counts, id, 1), byId, sheet.margins);
          if (!fitsAll(trial)) break;
          counts = add(counts, id, 1);
          result = trial;
          left -= 1;
          pool[id] -= 1;
        }
      }
    }
    results.push({ ...result, sheet, pinnedOverflow });
  }

  const leftover = Object.fromEntries(Object.entries(pool).filter(([, n]) => n > 0));
  return { sheets: results, leftover, placedTotal: demandTotal - sumCounts(leftover), demandTotal };
}

/** Priority presets. */
export function orderBySize(parts: NestPart[]): number[] {
  const size = (p: NestPart) => (p.outline ? Math.max(p.outline.width, p.outline.height) * 1e4 + p.outline.width * p.outline.height : -1);
  return [...parts].sort((a, b) => size(b) - size(a) || a.id - b.id).map((p) => p.id);
}

export function orderByNumber(parts: NestPart[]): number[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return [...parts].sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id).map((p) => p.id);
}
