/**
 * True-shape nesting on a fine grid.
 *
 * Each part's outer outline is grown by half the part spacing and drawn onto a
 * grid of small square cells, generously: a cell is marked if the grown
 * outline could touch any part of it. Two parts whose marked cells never
 * share a cell are therefore at least `spacing` apart, whatever the cell size.
 * Placing a part is then a matter of finding the first spot, scanning from the
 * left edge, where none of its cells are taken.
 *
 * Positions follow the Runner's layout convention: take the outline with its
 * lower-left corner at the origin, rotate it `angle` degrees counter-clockwise
 * about the origin, then move it by (x, y) from the sheet's lower-left corner.
 *
 * Parts are never placed inside another part's holes: the Runner refuses that,
 * because the pocket that clears a hole would cut the part inside it.
 */
import type { Point } from "./dxf";

/**
 * Extra room on every side, inches, on top of half the spacing. Outlines here
 * are arcs flattened to 0.004 in chords, and the Runner traces the real bodies
 * at 0.0002 in, so a real edge can sit up to ~0.0042 in from the drawn one.
 */
export const SHAPE_SAFETY = 0.005;
export const DEFAULT_ANGLES = [0, 90, 180, 270];
/** Finest grid cell, inches. Bigger sheets use coarser cells to bound the work. */
const FINEST_CELL = 1 / 32;
const MAX_CELLS = 1_500_000;

export interface Placement {
  /** Rotation, degrees counter-clockwise. */
  angle: number;
  /** Translation after rotation, inches. */
  x: number;
  y: number;
  /** Footprint on the sheet: the placed outline's bounding box. */
  left: number;
  bottom: number;
  length: number;
  width: number;
}

/**
 * How a part picks its spot. The search always finds the leftmost spot first;
 * within `slack` inches to its right, a lower spot wins if it scores better
 * by right edge + `lift` × top edge. Some slack and lift keeps parts down on
 * the bottom edge instead of floating mid-sheet and splitting the stock.
 */
export interface PlacePolicy {
  slack: number;
  lift: number;
}
export const DEFAULT_POLICY: PlacePolicy = { slack: 0.75, lift: 0.08 };

export interface Mask {
  angle: number;
  /** Rotated outline's bounding box before it is moved into the mask. */
  minX: number;
  minY: number;
  boxW: number;
  boxH: number;
  /** Cells between the mask origin and the outline's lower-left corner. */
  pad: number;
  /** Rows of [start, end] cell runs, inclusive, bottom row first. */
  rows: Array<Array<[number, number]>>;
  /** Every run, longest first: long runs fail fastest on a crowded sheet. */
  checks: Array<[row: number, start: number, length: number]>;
  minCol: number;
  maxCol: number;
  /** Highest row with marked cells. */
  topRow: number;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Rotate about the origin, with exact results at quarter turns. */
export function rotatePoint([x, y]: Point, angle: number): Point {
  const a = ((angle % 360) + 360) % 360;
  if (a === 0) return [x, y];
  if (a === 90) return [-y, x];
  if (a === 180) return [-x, -y];
  if (a === 270) return [y, -x];
  const c = Math.cos(rad(a));
  const s = Math.sin(rad(a));
  return [x * c - y * s, x * s + y * c];
}

function bounds(points: Point[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function segmentDistanceSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let t = len > 0 ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + t * dx - px;
  const ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/**
 * The cells an outline, grown by `grow`, could touch. A cell is marked when its
 * centre is inside the outline or within grow + half the cell's diagonal of it.
 */
function buildMask(outer: Point[], angle: number, grow: number, cell: number): Mask {
  const turned = outer.map((p) => rotatePoint(p, angle));
  const { minX, minY, maxX, maxY } = bounds(turned);
  const reach = grow + (cell * Math.SQRT2) / 2;
  const pad = Math.ceil(reach / cell) + 1;
  const pts = turned.map(([x, y]): Point => [x - minX + pad * cell, y - minY + pad * cell]);
  const cols = Math.ceil((maxX - minX) / cell) + 2 * pad + 1;
  const rowsN = Math.ceil((maxY - minY) / cell) + 2 * pad + 1;
  const grid = new Uint8Array(cols * rowsN);

  // Inside: even-odd crossings along each row of cell centres.
  const xs: number[] = [];
  for (let j = 0; j < rowsN; j++) {
    const cy = (j + 0.5) * cell;
    xs.length = 0;
    for (let k = 0, n = pts.length; k < n; k++) {
      const [ax, ay] = pts[k];
      const [bx, by] = pts[(k + 1) % n];
      if (ay <= cy !== by <= cy) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil(xs[k] / cell - 0.5));
      const to = Math.min(cols - 1, Math.floor(xs[k + 1] / cell - 0.5));
      for (let i = from; i <= to; i++) grid[j * cols + i] = 1;
    }
  }

  // Near the edge: every cell centre within `reach` of a segment.
  const reachSq = reach * reach;
  for (let k = 0, n = pts.length; k < n; k++) {
    const [ax, ay] = pts[k];
    const [bx, by] = pts[(k + 1) % n];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach) / cell));
    const i1 = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + reach) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - reach) / cell));
    const j1 = Math.min(rowsN - 1, Math.ceil((Math.max(ay, by) + reach) / cell));
    for (let j = j0; j <= j1; j++) {
      const cy = (j + 0.5) * cell;
      for (let i = i0; i <= i1; i++) {
        const at = j * cols + i;
        if (grid[at]) continue;
        if (segmentDistanceSq((i + 0.5) * cell, cy, ax, ay, bx, by) <= reachSq) grid[at] = 1;
      }
    }
  }

  const rows: Mask["rows"] = [];
  const checks: Mask["checks"] = [];
  let minCol = Infinity;
  let maxCol = -Infinity;
  let topRow = 0;
  for (let j = 0; j < rowsN; j++) {
    const runs: Array<[number, number]> = [];
    let start = -1;
    for (let i = 0; i <= cols; i++) {
      const on = i < cols && grid[j * cols + i] === 1;
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        runs.push([start, i - 1]);
        topRow = j;
        checks.push([j, start, i - start]);
        minCol = Math.min(minCol, start);
        maxCol = Math.max(maxCol, i - 1);
        start = -1;
      }
    }
    rows.push(runs);
  }
  checks.sort((a, b) => b[2] - a[2]);
  return { angle, minX, minY, boxW: maxX - minX, boxH: maxY - minY, pad, rows, checks, minCol, maxCol, topRow };
}

// Masks depend only on the outline, angle, growth and cell size.
const maskCache = new WeakMap<Point[], Map<string, Mask>>();
export function maskFor(outer: Point[], angle: number, grow: number, cell: number): Mask {
  let byKey = maskCache.get(outer);
  if (!byKey) maskCache.set(outer, (byKey = new Map()));
  const key = `${angle}|${grow}|${cell}`;
  let mask = byKey.get(key);
  if (!mask) byKey.set(key, (mask = buildMask(outer, angle, grow, cell)));
  return mask;
}

// An empty sheet's grid is the same every time; copying it beats rebuilding it.
const emptySheets = new Map<string, { taken: Uint8Array; freeRun: Uint16Array }>();

/** How far each outline grows on the grid: half the spacing plus the safety margin. */
export const growFor = (spacing: number) => spacing / 2 + SHAPE_SAFETY;

/** Cells a grown outline may not use: the edge margin around the sheet. */
export function frameCells(length: number, width: number, edge: number, spacing: number, cell: number): Uint8Array {
  const cols = Math.ceil(length / cell);
  const rows = Math.ceil(width / cell);
  const blocked = new Uint8Array(cols * rows);
  // A grown outline may reach `grow` past the frame (edge + safety), no further.
  const lo = edge + SHAPE_SAFETY - growFor(spacing);
  const hiX = length - lo;
  const hiY = width - lo;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const inside = i * cell >= lo - 1e-9 && (i + 1) * cell <= hiX + 1e-9 && j * cell >= lo - 1e-9 && (j + 1) * cell <= hiY + 1e-9;
      if (!inside) blocked[j * cols + i] = 1;
    }
  }
  return blocked;
}

export function cellSizeFor(length: number, width: number): number {
  let cell = FINEST_CELL;
  while ((length / cell) * (width / cell) > MAX_CELLS) cell *= 2;
  return cell;
}

/** One sheet being filled, part by part. Taken cells are never freed. */
export class TrueShapeSheet {
  readonly cell: number;
  private readonly cols: number;
  private readonly rowsN: number;
  private taken: Uint8Array;
  /** Free cells from each cell rightwards, so a run fits in one lookup. */
  private freeRun: Uint16Array;
  /** Rightmost cell column any part reaches, −1 when empty. */
  private usedCols = -1;
  private readonly grow: number;
  /** Where each outline's last search stopped, per angle: earlier spots stay full. */
  private readonly resume = new Map<Point[], Map<number, { col: number; row: number } | null>>();

  constructor(
    readonly length: number,
    readonly width: number,
    readonly edge: number,
    readonly spacing: number,
    readonly angles: number[] = DEFAULT_ANGLES
  ) {
    this.cell = cellSizeFor(length, width);
    this.cols = Math.ceil(length / this.cell);
    this.rowsN = Math.ceil(width / this.cell);
    this.grow = growFor(spacing);
    const key = `${length}|${width}|${edge}|${spacing}`;
    const empty = emptySheets.get(key);
    if (empty) {
      this.taken = empty.taken.slice();
      this.freeRun = empty.freeRun.slice();
      return;
    }
    this.taken = frameCells(length, width, edge, spacing, this.cell);
    this.freeRun = new Uint16Array(this.cols * this.rowsN);
    for (let j = 0; j < this.rowsN; j++) this.refreshRow(j);
    if (emptySheets.size >= 8) emptySheets.delete(emptySheets.keys().next().value!);
    emptySheets.set(key, { taken: this.taken.slice(), freeRun: this.freeRun.slice() });
  }

  private refreshRow(j: number) {
    const base = j * this.cols;
    let run = 0;
    for (let i = this.cols - 1; i >= 0; i--) {
      run = this.taken[base + i] ? 0 : Math.min(run + 1, 65535);
      this.freeRun[base + i] = run;
    }
  }

  private fits(mask: Mask, col: number, row: number): boolean {
    const { freeRun, cols } = this;
    for (const [j, start, len] of mask.checks) {
      if (freeRun[(row + j) * cols + col + start] < len) return false;
    }
    return true;
  }

  /** First free spot scanning columns left to right, rows bottom to top. */
  private search(outer: Point[], mask: Mask): { col: number; row: number } | null {
    let byAngle = this.resume.get(outer);
    if (!byAngle) this.resume.set(outer, (byAngle = new Map()));
    const from = byAngle.get(mask.angle);
    if (from === null) return null;
    const lastRow = mask.rows.length - 1;
    const colLo = -mask.minCol;
    const colHi = this.cols - 1 - mask.maxCol;
    const rowLo = 0;
    const rowHi = this.rowsN - 1 - lastRow;
    let found: { col: number; row: number } | null = null;
    outer: for (let col = Math.max(colLo, from?.col ?? colLo); col <= colHi; col++) {
      const startRow = from && col === from.col ? from.row : rowLo;
      for (let row = startRow; row <= rowHi; row++) {
        if (this.fits(mask, col, row)) {
          found = { col, row };
          break outer;
        }
      }
    }
    byAngle.set(mask.angle, found);
    return found;
  }

  /** Can this outline go anywhere on the sheet if it were empty? */
  couldFit(outer: Point[]): boolean {
    const usable = (n: number) => n - 2 * (this.edge + SHAPE_SAFETY) + 1e-9;
    return this.angles.some((angle) => {
      const turned = outer.map((p) => rotatePoint(p, angle));
      const { minX, minY, maxX, maxY } = bounds(turned);
      return maxX - minX <= usable(this.length) && maxY - minY <= usable(this.width);
    });
  }

  /**
   * Put one copy of an outline in the leftmost spot any allowed angle gives,
   * or return null if it fits nowhere.
   */
  place(outer: Point[], policy: PlacePolicy = DEFAULT_POLICY): Placement | null {
    let best: { mask: Mask; col: number; row: number; score: number } | null = null;
    const slackCols = Math.round(policy.slack / this.cell);
    // Ties on that score go to the lower spot.
    const score = (mask: Mask, col: number, row: number) =>
      col + mask.maxCol + policy.lift * (row + mask.topRow) + (row + mask.topRow) * 1e-6;
    for (const angle of this.angles) {
      const mask = maskFor(outer, angle, this.grow, this.cell);
      const spot = this.search(outer, mask);
      if (!spot) continue;
      let pick = { mask, ...spot, score: score(mask, spot.col, spot.row) };
      // Look a little further right for a lower spot.
      const colHi = Math.min(this.cols - 1 - mask.maxCol, spot.col + slackCols);
      const rowHi = this.rowsN - 1 - (mask.rows.length - 1);
      for (let col = spot.col + 1; col <= colHi; col++) {
        for (let row = 0; row <= rowHi; row++) {
          if (score(mask, col, row) >= pick.score) break;
          if (this.fits(mask, col, row)) {
            pick = { mask, col, row, score: score(mask, col, row) };
            break;
          }
        }
      }
      if (!best || pick.score < best.score) best = pick;
    }
    if (!best) return null;

    const { mask, col, row } = best;
    for (let j = 0; j < mask.rows.length; j++) {
      const runs = mask.rows[j];
      if (!runs.length) continue;
      const base = (row + j) * this.cols + col;
      for (const [a, b] of runs) this.taken.fill(1, base + a, base + b + 1);
      this.refreshRow(row + j);
    }
    this.usedCols = Math.max(this.usedCols, col + mask.maxCol);
    // The outline's lower-left corner sits `pad` cells into the mask.
    const left = (col + mask.pad) * this.cell;
    const bottom = (row + mask.pad) * this.cell;
    return {
      angle: mask.angle,
      x: left - mask.minX,
      y: bottom - mask.minY,
      left,
      bottom,
      length: mask.boxW,
      width: mask.boxH,
    };
  }

  /** Largest empty rectangle (largest rectangle under a histogram, row by row) and length used. */
  space(): SheetSpace {
    const { cols, rowsN, taken, cell } = this;
    const heights = new Uint16Array(cols);
    const stack = new Int32Array(cols + 1);
    let best = 0;
    for (let j = 0; j < rowsN; j++) {
      const base = j * cols;
      for (let i = 0; i < cols; i++) heights[i] = taken[base + i] ? 0 : heights[i] + 1;
      let top = 0;
      for (let i = 0; i <= cols; i++) {
        const h = i < cols ? heights[i] : 0;
        while (top > 0 && heights[stack[top - 1]] >= h) {
          const height = heights[stack[--top]];
          const left = top > 0 ? stack[top - 1] + 1 : 0;
          const area = height * (i - left);
          if (area > best) best = area;
        }
        stack[top++] = i;
      }
    }
    return { freeRect: best * cell * cell, usedLength: (this.usedCols + 1) * cell };
  }
}

export interface SheetSpace {
  /** Largest empty rectangle left on the sheet, in². */
  freeRect: number;
  /** Length of sheet the parts take up from the left edge, inches. */
  usedLength: number;
}

/** How usable the stock left over on a sheet is. */
export function sheetSpace(sheet: TrueShapeSheet): SheetSpace {
  return sheet.space();
}

// ── Checking a finished layout the way the Runner does ──────────────────────

/** An outline moved to its place on the sheet. */
export function placeOutline(outer: Point[], p: { angle: number; x: number; y: number }): Point[] {
  return outer.map((pt) => {
    const [x, y] = rotatePoint(pt, p.angle);
    return [x + p.x, y + p.y];
  });
}

function pointInRing([x, y]: Point, ring: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const o = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

function segmentGap(a: Point, b: Point, c: Point, d: Point): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.sqrt(
    Math.min(
      segmentDistanceSq(a[0], a[1], c[0], c[1], d[0], d[1]),
      segmentDistanceSq(b[0], b[1], c[0], c[1], d[0], d[1]),
      segmentDistanceSq(c[0], c[1], a[0], a[1], b[0], b[1]),
      segmentDistanceSq(d[0], d[1], a[0], a[1], b[0], b[1])
    )
  );
}

export interface LayoutProblem {
  kind: "frame" | "gap" | "inside";
  parts: number[];
}

/**
 * The Runner's rules on placed outlines: every outline inside the frame, every
 * pair at least `spacing` apart, none inside another. `margin` is added to both
 * so outlines flattened more coarsely than the Runner's still pass there.
 */
export function checkLayout(rings: Point[][], length: number, width: number, edge: number, spacing: number, margin = 0): LayoutProblem[] {
  const problems: LayoutProblem[] = [];
  const boxes = rings.map(bounds);
  const lo = edge + margin - 1e-9;
  boxes.forEach((b, i) => {
    if (b.minX < lo || b.minY < lo || b.maxX > length - lo || b.maxY > width - lo) problems.push({ kind: "frame", parts: [i] });
  });
  const need = spacing + 2 * margin - 1e-9;
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (b.minX > a.maxX + need || a.minX > b.maxX + need || b.minY > a.maxY + need || a.minY > b.maxY + need) continue;
      let close = false;
      const ri = rings[i];
      const rj = rings[j];
      for (let p = 0; p < ri.length && !close; p++) {
        const p1 = ri[p];
        const p2 = ri[(p + 1) % ri.length];
        // Skip segments nowhere near the other part's box.
        if (Math.max(p1[0], p2[0]) < b.minX - need || Math.min(p1[0], p2[0]) > b.maxX + need) continue;
        if (Math.max(p1[1], p2[1]) < b.minY - need || Math.min(p1[1], p2[1]) > b.maxY + need) continue;
        for (let q = 0; q < rj.length; q++) {
          if (segmentGap(p1, p2, rj[q], rj[(q + 1) % rj.length]) < need) {
            close = true;
            break;
          }
        }
      }
      if (close) problems.push({ kind: "gap", parts: [i, j] });
      else if (pointInRing(ri[0], rj) || pointInRing(rj[0], ri)) problems.push({ kind: "inside", parts: [i, j] });
    }
  }
  return problems;
}
