/**
 * Conservative single-sheet nesting: a TypeScript port of the Runner's
 * `pack_rectangles` (lib/job_safety.py), so a layout previewed here is one the
 * Runner's CAM checks accept.
 *
 * Parts are packed by bounding box, largest first, with 90 degree rotation.
 * `spacing` is the gap between parts (it must clear the largest end mill);
 * `frame` is the margin kept clear around the sheet edge. All values are inches;
 * `length` runs along X, `width` along Y.
 */

export interface PackItem {
  index: number;
  length: number;
  width: number;
}

export interface Placement {
  index: number;
  /** Lower-left corner of the part's box on the sheet. */
  x: number;
  y: number;
  rotated: boolean;
  /** Footprint after rotation. */
  length: number;
  width: number;
}

export interface PackResult {
  placed: Placement[];
  /** Fit the sheet on their own, but not with everything else. */
  excess: number[];
  /** Bigger than the sheet inside its margins, in either orientation. */
  oversized: number[];
}

export class PackError extends Error {}

const EPS = 1e-8;

/** [leftover, y, x, freeIndex, rotated, w, h]; the smallest tuple wins, as in Python's min(). */
type Candidate = [number, number, number, number, number, number, number];

function positive(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new PackError(`${label} must be greater than zero.`);
  return value;
}

export function packRectangles(items: PackItem[], length: number, width: number, spacing = 0.26, frame = 0.5): PackResult {
  positive(length, "Plate length");
  positive(width, "Plate width");
  positive(spacing, "Part spacing");
  positive(frame, "Edge distance");
  if (length <= 2 * frame || width <= 2 * frame) throw new PackError("The plate must be bigger than its two edge margins.");

  // Free areas carry one trailing gap so a part may sit flush with the far margin.
  const free: Array<[number, number, number, number]> = [[frame, frame, length - 2 * frame + spacing, width - 2 * frame + spacing]];
  const placed: Placement[] = [];
  const excess: number[] = [];
  const oversized: number[] = [];

  const ordered = [...items].sort(
    (p, q) =>
      -Math.max(p.length, p.width) + Math.max(q.length, q.width) ||
      -p.length * p.width + q.length * q.width ||
      p.index - q.index
  );

  for (const item of ordered) {
    const a = positive(item.length, "Part length");
    const b = positive(item.width, "Part width");
    const fitsAlone = ([x, y]: [number, number]) => x <= length - 2 * frame + EPS && y <= width - 2 * frame + EPS;
    if (!fitsAlone([a, b]) && !fitsAlone([b, a])) {
      oversized.push(item.index);
      continue;
    }

    let best: Candidate | null = null;
    for (let i = 0; i < free.length; i++) {
      const [x, y, w, h] = free[i];
      const orientations: Array<[number, number]> = [[a, b], [b, a]];
      for (let rotated = 0; rotated < 2; rotated++) {
        const [rw, rh] = orientations[rotated];
        if (rw + spacing <= w + EPS && rh + spacing <= h + EPS) {
          const candidate: Candidate = [Math.min(w - rw - spacing, h - rh - spacing), y, x, i, rotated, rw, rh];
          if (!best || lessThan(candidate, best)) best = candidate;
        }
      }
    }
    if (!best) {
      excess.push(item.index);
      continue;
    }

    const [, , , i, rotated, rw, rh] = best;
    const [x, y, w, h] = free.splice(i, 1)[0];
    const occupiedW = rw + spacing;
    const occupiedH = rh + spacing;
    if (w > occupiedW + EPS) free.push([x + occupiedW, y, w - occupiedW, h]);
    if (h > occupiedH + EPS) free.push([x, y + occupiedH, occupiedW, h - occupiedH]);
    placed.push({ index: item.index, x, y, rotated: rotated === 1, length: rw, width: rh });
  }

  return { placed: placed.sort((p, q) => p.index - q.index), excess, oversized };
}

function lessThan(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}
