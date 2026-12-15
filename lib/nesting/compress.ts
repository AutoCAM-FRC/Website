/**
 * Compaction after a first nest, after sparrow (Gardeyn, Vanden Berghe &
 * Wauters, "An open-source heuristic to reboot 2D nesting research", 2025)
 * and guided local search for overlap minimisation (Egeblad et al.;
 * Umetani et al.), on the same conservative grid as `trueShape.ts`.
 *
 * The idea: cap how far right the parts may reach, a little tighter than
 * they reach now. Parts past the cap overlap it; parts are then allowed to
 * overlap each other while they are moved, one at a time, to the spot that
 * overlaps least. Parts that keep colliding get heavier, so others learn to
 * keep out of their way. If every overlap clears, the tighter cap is kept
 * and the next one is tried; if not, the cap is relaxed toward the last good
 * one. It stops once several tries at the smallest step all fail.
 *
 * Then the same squeeze runs across the sheet, with the length held to
 * within a quarter inch: the parts settle into a tight block in the corner
 * instead of a ragged strip with gaps trapped between them.
 *
 * A layout is only ever kept when no two grown outlines share a grid cell
 * and none touch the frame, so it carries the same spacing guarantee as the
 * first nest.
 */
import type { Point } from "./dxf";
import { DEFAULT_ANGLES, cellSizeFor, frameCells, growFor, maskFor, type Mask } from "./trueShape";

/** Cost of a cell in the edge margin or past the cap, per cell. Parts cost their weight (≥ 1). */
const WALL = 40;
const SAMPLES_WIDE = 24;
const SAMPLES_NEAR = 16;
const PASSES_PER_STRIKE = 16;
const STRIKES = 3;
/** Fitting one more part in gives up sooner: most sheets are already full. */
const INSERT_STRIKES = 1;
/** However much it keeps nearly clearing, one attempt stops after this many passes. */
const MAX_PASSES = 64;
const FIRST_SHRINK = 0.02;
const MAX_FAILS_AT_SMALLEST = 2;
/** Smaller squeezes than this share of the used length aren't worth the wait. */
const SMALLEST_SHRINK = 0.005;
/**
 * Length the squeeze across may add, inches: the tightest length often comes
 * from parts interlocking down the whole sheet, and a little room lets them
 * settle into a block. The optimizer decides whether the block is worth it.
 */
const ACROSS_SLACK = 0.25;

/**
 * Per-row cell values with fast range sums and cheap updates: sums within
 * 32-cell blocks plus running totals of the blocks, so changing a run touches
 * its blocks and one row of block totals instead of the whole row.
 */
const BLOCK = 32;
class RowSums {
  private readonly cells: Float64Array;
  private readonly inBlock: Float64Array;
  private readonly blockCum: Float64Array;
  private readonly blocks: number;
  constructor(
    private readonly cols: number,
    rows: number
  ) {
    this.blocks = Math.ceil(cols / BLOCK);
    this.cells = new Float64Array(cols * rows);
    this.inBlock = new Float64Array(cols * rows);
    this.blockCum = new Float64Array((this.blocks + 1) * rows);
  }
  get(k: number) {
    return this.cells[k];
  }
  /** Add `delta` to cells c0..c1 (inclusive) of a row. */
  add(row: number, c0: number, c1: number, delta: number) {
    const base = row * this.cols;
    for (let k = base + c0; k <= base + c1; k++) this.cells[k] += delta;
    const b0 = Math.floor(c0 / BLOCK);
    const b1 = Math.floor(c1 / BLOCK);
    for (let b = b0; b <= b1; b++) {
      const start = base + b * BLOCK;
      const end = Math.min(base + this.cols, start + BLOCK);
      let run = 0;
      for (let k = start; k < end; k++) this.inBlock[k] = run += this.cells[k];
    }
    const cb = row * (this.blocks + 1);
    for (let b = b0; b < this.blocks; b++) {
      const last = Math.min(this.cols, (b + 1) * BLOCK) - 1;
      this.blockCum[cb + b + 1] = this.blockCum[cb + b] + this.inBlock[base + last];
    }
  }
  /** Sum of cells [0, x) of a row. */
  private before(row: number, x: number) {
    const b = Math.floor(x / BLOCK);
    const r = x - b * BLOCK;
    return this.blockCum[row * (this.blocks + 1) + b] + (r ? this.inBlock[row * this.cols + b * BLOCK + r - 1] : 0);
  }
  /** Sum of cells x0..x1 (inclusive) of a row. */
  sum(row: number, x0: number, x1: number) {
    return this.before(row, x1 + 1) - this.before(row, x0);
  }
}

export interface CompressItem {
  /** Caller's id for the part kind; items with the same outline share masks. */
  id: number;
  outer: Point[];
  angle: number;
  /** Where the mask's origin cell sits. */
  col: number;
  row: number;
}

interface Live extends CompressItem {
  mask: Mask;
  weight: number;
}

export interface CompressSheet {
  length: number;
  width: number;
  edge: number;
  spacing: number;
}

export class Compressor {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  private readonly grow: number;
  private readonly frame: Uint8Array;
  /** How many items (or the frame) cover each cell. */
  private readonly cover: RowSums;
  /** Summed weight of what covers each cell. */
  private readonly weight: RowSums;
  items: Live[] = [];
  /** Cells at or past this column cost WALL: the cap being tried. */
  private limit: number;
  /** Cells at or past this row cost WALL too: the cap across the sheet. */
  private rowLimit: number;

  constructor(
    readonly sheet: CompressSheet,
    private readonly random: () => number,
    readonly angles: number[] = DEFAULT_ANGLES
  ) {
    this.cell = cellSizeFor(sheet.length, sheet.width);
    this.cols = Math.ceil(sheet.length / this.cell);
    this.rows = Math.ceil(sheet.width / this.cell);
    this.grow = growFor(sheet.spacing);
    this.frame = frameCells(sheet.length, sheet.width, sheet.edge, sheet.spacing, this.cell);
    this.cover = new RowSums(this.cols, this.rows);
    this.weight = new RowSums(this.cols, this.rows);
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        if (!this.frame[j * this.cols + i]) continue;
        let end = i;
        while (end + 1 < this.cols && this.frame[j * this.cols + end + 1]) end++;
        this.cover.add(j, i, end, 1);
        this.weight.add(j, i, end, WALL);
        i = end;
      }
    }
    this.limit = this.cols;
    this.rowLimit = this.rows;
  }

  maskOf(outer: Point[], angle: number): Mask {
    return maskFor(outer, angle, this.grow, this.cell);
  }

  // ── Grid upkeep ──

  private stamp(item: Live, sign: 1 | -1, weight = item.weight) {
    const { mask, col, row } = item;
    for (let j = 0; j < mask.rows.length; j++) {
      for (const [a, b] of mask.rows[j]) {
        this.cover.add(row + j, col + a, col + b, sign);
        this.weight.add(row + j, col + a, col + b, sign * weight);
      }
    }
  }

  private setWeight(item: Live, w: number) {
    if (Math.abs(w - item.weight) < 1e-9) return;
    const { mask, col, row } = item;
    const delta = w - item.weight;
    for (let j = 0; j < mask.rows.length; j++) {
      for (const [a, b] of mask.rows[j]) this.weight.add(row + j, col + a, col + b, delta);
    }
    item.weight = w;
  }

  // ── Costs ──

  private bounds(mask: Mask) {
    let bottom = 0;
    while (bottom < mask.rows.length && !mask.rows[bottom].length) bottom++;
    return {
      colLo: -mask.minCol,
      colHi: this.cols - 1 - mask.maxCol,
      rowLo: -bottom,
      rowHi: this.rows - 1 - mask.topRow,
    };
  }

  /** Weighted overlap of a mask at a spot, with the item itself lifted off the grid. */
  private cost(mask: Mask, col: number, row: number): number {
    let total = 0;
    for (let j = 0; j < mask.rows.length; j++) {
      for (const [a, b] of mask.rows[j]) {
        const x0 = col + a;
        const x1 = col + b;
        total += this.weight.sum(row + j, x0, x1);
        if (x1 >= this.limit) total += WALL * (x1 - Math.max(x0, this.limit) + 1);
        if (row + j >= this.rowLimit) total += WALL * (x1 - x0 + 1);
      }
    }
    return total;
  }

  /** Cells of an item (on the grid) shared with anything else, plus cells past the cap. */
  overlap(item: Live): number {
    let total = 0;
    const { mask, col, row } = item;
    for (let j = 0; j < mask.rows.length; j++) {
      for (const [a, b] of mask.rows[j]) {
        const x0 = col + a;
        const x1 = col + b;
        total += this.cover.sum(row + j, x0, x1) - (x1 - x0 + 1);
        if (x1 >= this.limit) total += x1 - Math.max(x0, this.limit) + 1;
        if (row + j >= this.rowLimit) total += x1 - x0 + 1;
      }
    }
    return total;
  }

  totalOverlap(): number {
    return this.items.reduce((sum, item) => sum + this.overlap(item), 0);
  }

  /** One past the rightmost column any item reaches. */
  usedCols(): number {
    return this.items.reduce((most, item) => Math.max(most, item.col + item.mask.maxCol + 1), 0);
  }

  /** One past the highest row any item reaches. */
  usedRows(): number {
    return this.items.reduce((most, item) => Math.max(most, item.row + item.mask.topRow + 1), 0);
  }

  // ── Moves ──

  add(item: CompressItem): Live {
    const live: Live = { ...item, mask: this.maskOf(item.outer, item.angle), weight: 1 };
    this.items.push(live);
    this.stamp(live, 1);
    return live;
  }

  removeLast() {
    const item = this.items.pop();
    if (item) this.stamp(item, -1);
  }

  private refine(mask: Mask, col: number, row: number, start: number) {
    const { colLo, colHi, rowLo, rowHi } = this.bounds(mask);
    let best = start;
    let step = 16;
    let evals = 0;
    while (step >= 1 && evals < 240 && best > 0) {
      let moved = false;
      for (const [dc, dr] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const c = col + dc;
        const r = row + dr;
        if (c < colLo || c > colHi || r < rowLo || r > rowHi) continue;
        evals++;
        const v = this.cost(mask, c, r);
        if (v < best) {
          best = v;
          col = c;
          row = r;
          moved = true;
          if (best === 0) break;
        }
      }
      if (!moved) step >>= 1;
    }
    return { col, row, cost: best };
  }

  /** Move one item to the least-overlapping spot found by sampling and refinement. */
  relocate(item: Live) {
    this.stamp(item, -1);
    const rand = (lo: number, hi: number) => lo + Math.floor(this.random() * (hi - lo + 1));
    type Spot = { angle: number; mask: Mask; col: number; row: number; cost: number };
    const here: Spot = { angle: item.angle, mask: item.mask, col: item.col, row: item.row, cost: this.cost(item.mask, item.col, item.row) };
    const found: Spot[] = [here];
    for (let s = 0; s < SAMPLES_WIDE + SAMPLES_NEAR && here.cost > 0; s++) {
      const near = s >= SAMPLES_WIDE;
      const angle = near && this.random() < 0.7 ? item.angle : this.angles[rand(0, this.angles.length - 1)];
      const mask = this.maskOf(item.outer, angle);
      const { colLo, colHi, rowLo, rowHi } = this.bounds(mask);
      // Wide samples stay inside the cap; near ones jitter around where the item is.
      const capHi = Math.max(colLo, Math.min(colHi, this.limit - 1 - mask.maxCol));
      const rowCapHi = Math.max(rowLo, Math.min(rowHi, this.rowLimit - 1 - mask.topRow));
      const reach = Math.max(4, Math.round(this.cols * 0.08));
      const col = near ? Math.min(colHi, Math.max(colLo, item.col + rand(-reach, reach))) : rand(colLo, capHi);
      const row = near ? Math.min(rowHi, Math.max(rowLo, item.row + rand(-reach, reach))) : rand(rowLo, rowCapHi);
      const cost = this.cost(mask, col, row);
      found.push({ angle, mask, col, row, cost });
      if (cost === 0) break;
    }
    found.sort((a, b) => a.cost - b.cost);
    let best = found[0];
    for (const spot of found.slice(0, 3)) {
      if (best.cost === 0) break;
      const r = this.refine(spot.mask, spot.col, spot.row, spot.cost);
      if (r.cost < best.cost) best = { ...spot, ...r };
    }
    item.angle = best.angle;
    item.mask = best.mask;
    item.col = best.col;
    item.row = best.row;
    this.stamp(item, 1);
  }

  /** Slide every item left, then down, as far as it goes without touching anything. */
  *tidy(): Generator<void, void> {
    for (let round = 0, moved = true; moved && round < 12; round++) {
      moved = false;
      for (const item of [...this.items].sort((a, b) => a.col - b.col || a.row - b.row)) {
        this.stamp(item, -1);
        const { colLo, rowLo } = this.bounds(item.mask);
        if (this.cost(item.mask, item.col, item.row) === 0) {
          for (let go = true; go; ) {
            go = false;
            while (item.col > colLo && this.cost(item.mask, item.col - 1, item.row) === 0) {
              item.col--;
              go = moved = true;
            }
            while (item.row > rowLo && this.cost(item.mask, item.col, item.row - 1) === 0) {
              item.row--;
              go = moved = true;
            }
          }
        }
        this.stamp(item, 1);
        yield;
      }
    }
  }

  private snapshot() {
    return this.items.map(({ angle, col, row, mask }) => ({ angle, col, row, mask }));
  }

  private restore(snap: ReturnType<Compressor["snapshot"]>) {
    for (const item of this.items) this.stamp(item, -1);
    this.items.forEach((item, k) => {
      Object.assign(item, snap[k]);
      item.weight = 1;
      this.stamp(item, 1);
    });
  }

  private shuffle<T>(list: T[]): T[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  /**
   * Try to clear every overlap with the cap at `limit` columns (and
   * `rowLimit` rows). Yields after each move so the caller can pause; returns
   * whether it cleared.
   */
  *separate(limit: number, strikes = STRIKES, rowLimit = this.rows): Generator<void, boolean> {
    this.limit = limit;
    this.rowLimit = rowLimit;
    for (const item of this.items) this.setWeight(item, 1);
    let best = this.totalOverlap();
    let bestSnap = this.snapshot();
    let passes = 0;
    for (let strike = 0; strike < strikes && passes < MAX_PASSES; ) {
      let improved = false;
      for (let pass = 0; pass < PASSES_PER_STRIKE && passes++ < MAX_PASSES; pass++) {
        const colliding = this.items.filter((item) => this.overlap(item) > 0);
        if (!colliding.length) return true;
        for (const item of this.shuffle(colliding)) {
          this.relocate(item);
          yield;
        }
        const total = this.totalOverlap();
        if (total < best) {
          best = total;
          bestSnap = this.snapshot();
          improved = true;
          if (total === 0) return true;
        }
        // Guided local search: weigh down what keeps colliding, ease off the rest.
        const overlaps = this.items.map((item) => this.overlap(item));
        const worst = Math.max(1, ...overlaps);
        this.items.forEach((item, k) => {
          const o = overlaps[k];
          this.setWeight(item, o > 0 ? item.weight * (1.2 + 0.8 * (o / worst)) : Math.max(1, item.weight * 0.95));
        });
      }
      if (improved) strike = 0;
      else strike++;
      this.restore(bestSnap);
    }
    return this.totalOverlap() === 0;
  }

  /**
   * Squeeze the items left as far as it will go, then down with the length
   * held (give or take `ACROSS_SLACK`). Calls `onBetter` each time a tighter clean layout is found. Leaves
   * the best clean layout on the grid.
   */
  *compress(onBetter: () => void): Generator<void, void> {
    yield* this.squeeze("cols", onBetter);
    yield* this.squeeze("rows", onBetter);
  }

  /** One direction of `compress`: shrink the cap on that axis until it stops clearing. */
  private *squeeze(axis: "cols" | "rows", onBetter: () => void): Generator<void, void> {
    const across = axis === "rows";
    const used = () => (across ? this.usedRows() : this.usedCols());
    // How many cells an item takes up along the axis (rowLo is minus its empty bottom rows).
    const span = (mask: Mask) => (across ? mask.topRow + 1 + this.bounds(mask).rowLo : mask.maxCol - mask.minCol + 1);
    // Across the sheet, the length found so far is held, give or take the slack.
    const colCap = across ? Math.min(this.cols, this.usedCols() + Math.ceil(ACROSS_SLACK / this.cell)) : this.cols;
    let best = used();
    let good = this.snapshot();
    const widest = Math.max(1, ...this.items.map((i) => span(i.mask)));
    let shrink = FIRST_SHRINK;
    let failsAtSmallest = 0;
    while (this.items.length > 0) {
      const smallest = Math.max(1 / best, SMALLEST_SHRINK);
      const target = Math.min(best - 1, Math.floor(best * (1 - shrink)));
      if (target < widest) break;
      const ok = across ? yield* this.separate(colCap, STRIKES, target) : yield* this.separate(target);
      if (ok) {
        this.limit = this.cols;
        this.rowLimit = this.rows;
        yield* this.tidy();
        best = used();
        good = this.snapshot();
        failsAtSmallest = 0;
        onBetter();
      } else {
        this.restore(good);
        if (shrink <= smallest * 1.0001) {
          if (++failsAtSmallest >= MAX_FAILS_AT_SMALLEST) break;
        }
        shrink = Math.max(smallest, shrink / 2);
      }
    }
    this.restore(good);
    this.limit = this.cols;
    this.rowLimit = this.rows;
  }

  /**
   * Try to add one more item somewhere on the whole sheet, moving others aside
   * if needed. Keeps it and returns true if every overlap clears.
   */
  *insert(item: Omit<CompressItem, "col" | "row" | "angle">): Generator<void, boolean> {
    const good = this.snapshot();
    const angle = this.angles.find((a) => {
      const { colLo, colHi, rowLo, rowHi } = this.bounds(this.maskOf(item.outer, a));
      return colHi >= colLo && rowHi >= rowLo;
    });
    if (angle === undefined) return false;
    const { colLo, rowLo } = this.bounds(this.maskOf(item.outer, angle));
    const live = this.add({ ...item, angle, col: colLo, row: rowLo });
    this.limit = this.cols;
    this.rowLimit = this.rows;
    this.relocate(live);
    const ok = this.overlap(live) === 0 && this.totalOverlap() === 0 ? true : yield* this.separate(this.cols, INSERT_STRIKES);
    if (ok) {
      yield* this.tidy();
      return true;
    }
    this.removeLast();
    this.restore(good);
    return false;
  }

  /** Largest empty rectangle left on the sheet, in², from the cover grid. */
  freeRect(): number {
    const heights = new Uint16Array(this.cols);
    const stack = new Int32Array(this.cols + 1);
    let best = 0;
    for (let j = 0; j < this.rows; j++) {
      const base = j * this.cols;
      for (let i = 0; i < this.cols; i++) heights[i] = this.cover.get(base + i) > 0.5 ? 0 : heights[i] + 1;
      let top = 0;
      for (let i = 0; i <= this.cols; i++) {
        const h = i < this.cols ? heights[i] : 0;
        while (top > 0 && heights[stack[top - 1]] >= h) {
          const height = heights[stack[--top]];
          const left = top > 0 ? stack[top - 1] + 1 : 0;
          best = Math.max(best, height * (i - left));
        }
        stack[top++] = i;
      }
    }
    return best * this.cell * this.cell;
  }

  /** Where an item's outline sits, in the Runner's layout terms. */
  placement(item: Live) {
    const { mask } = item;
    const left = (item.col + mask.pad) * this.cell;
    const bottom = (item.row + mask.pad) * this.cell;
    return { angle: mask.angle, x: left - mask.minX, y: bottom - mask.minY, left, bottom, length: mask.boxW, width: mask.boxH };
  }

  /** Grid position of an item placed by the first nest, from its bounding box corner. */
  static gridSpot(cell: number, mask: Mask, left: number, bottom: number) {
    return { col: Math.round(left / cell) - mask.pad, row: Math.round(bottom / cell) - mask.pad };
  }
}
