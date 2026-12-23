/**
 * Where a decision's holes or corners are on a part, from the outline the nest
 * page draws (DXF parts; arcs come as short chords). Only for pointing at them:
 * the Runner reads the real geometry, and anything not found here still
 * highlights the whole part.
 */

import type { Problem } from "./choices";

type Point = [number, number];

export interface PartShape {
  outer: Point[];
  holes: Point[][];
}

/** A spot to ring on the part, in its own frame (inches). */
export interface Mark {
  x: number;
  y: number;
  /** The feature's own radius: a hole's, or a corner's (0 when sharp). */
  r: number;
}

// A hole is round when every point is this close to one circle.
const ROUND_SLACK = 0.003;
const HOLE_MATCH = 0.002;
// Below this a turn is a chord of a long arc or noise, not part of a corner.
const MIN_TURN = (1 * Math.PI) / 180;
// The Runner's sharp-corner rule (lib/job_safety.py SHARP_TURN_RAD).
const SHARP_TURN = (5 * Math.PI) / 180;
// A turn this big is a corner of its own, even between arc chords.
const CORNER_TURN = (45 * Math.PI) / 180;
// No chord of a corner arc a cutter can't reach is longer than this.
const ARC_CHORD_MAX = 0.2;

function ring(points: Point[]): Point[] {
  const last = points[points.length - 1];
  const first = points[0];
  return points.length > 1 && last[0] === first[0] && last[1] === first[1] ? points.slice(0, -1) : points;
}

function area(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - x1 * y0;
  }
  return sum / 2;
}

/** A round hole's centre and diameter, or null. */
export function roundHole(points: Point[]): { x: number; y: number; d: number } | null {
  const p = ring(points);
  if (p.length < 8) return null;
  const x = p.reduce((s, q) => s + q[0], 0) / p.length;
  const y = p.reduce((s, q) => s + q[1], 0) / p.length;
  const radii = p.map(([px, py]) => Math.hypot(px - x, py - y));
  const max = Math.max(...radii);
  const min = Math.min(...radii);
  return max - min <= Math.max(ROUND_SLACK, 0.02 * max) ? { x, y, d: 2 * max } : null;
}

/**
 * Inside corners of one loop, as the Runner finds them: where the material
 * wraps around the cutter. A run of inward chord turns is an arc (radius from
 * its length and total turn); one sharp inward turn is a corner of radius 0.
 * Each is placed at its deepest point.
 */
export function insideCorners(points: Point[], materialInside: boolean): Mark[] {
  let p = ring(points);
  if (p.length < 3) return [];
  // Walk with the material on the left.
  if (area(p) > 0 !== materialInside) p = [...p].reverse();
  const n = p.length;
  const turn = p.map((b, i) => {
    const a = p[(i - 1 + n) % n];
    const c = p[(i + 1) % n];
    const u = [b[0] - a[0], b[1] - a[1]];
    const v = [c[0] - b[0], c[1] - b[1]];
    return Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
  });
  const inward = (i: number) => turn[i] < -MIN_TURN;
  const sharp = (i: number) => -turn[i] > CORNER_TURN;
  const edge = (i: number) => {
    const a = p[(i - 1 + n) % n];
    return Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
  };
  // Start the walk where a run can't be under way, so none wraps past the end:
  // at a vertex that doesn't turn inward, a corner of its own, or else after
  // the longest edge (a straight between arcs).
  let start = turn.findIndex((_, i) => !inward(i) || sharp(i));
  if (start < 0) start = p.reduce((best, _, i) => (edge(i) > edge(best) ? i : best), 0);
  const corners: Mark[] = [];
  const close = (run: number[]) => {
    if (run.length === 0) return;
    const total = run.reduce((s, i) => s + -turn[i], 0);
    if (run.length === 1) {
      if (total >= SHARP_TURN) corners.push({ x: p[run[0]][0], y: p[run[0]][1], r: 0 });
      return;
    }
    // The chords between the run's points make up the arc.
    const chords = run.slice(1).map((i, k) => {
      const a = p[run[k]];
      return Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    });
    const length = chords.reduce((s, c) => s + c, 0);
    let along = length / 2;
    let at: Point = p[run[0]];
    for (let k = 0; k < chords.length; k++) {
      const a = p[run[k]];
      const b = p[run[k + 1]];
      if (along <= chords[k] || k === chords.length - 1) {
        const t = chords[k] > 0 ? Math.min(1, along / chords[k]) : 0;
        at = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        break;
      }
      along -= chords[k];
    }
    corners.push({ x: at[0], y: at[1], r: length / total });
  };
  // An arc comes as equal chords; an edge that isn't one is a straight between corners.
  const straightBefore = (run: number[], i: number) => {
    const length = edge(i);
    if (run.length < 2) return length > ARC_CHORD_MAX;
    const chord = edge(run[run.length - 1]);
    return Math.abs(length - chord) > 0.35 * chord;
  };
  let run: number[] = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!inward(i)) {
      close(run);
      run = [];
    } else if (sharp(i)) {
      // A real corner: on its own, never part of an arc.
      close(run);
      close([i]);
      run = [];
    } else if (run.length > 0 && straightBefore(run, i)) {
      // A straight edge ends one arc; this point starts the next.
      close(run);
      run = [i];
    } else {
      run.push(i);
    }
  }
  close(run);
  return corners;
}

/** The marks for one problem on this part's outline: empty when none are found. */
export function locate(shape: PartShape, problem: Problem): Mark[] {
  if (problem.kind === "hole") {
    return shape.holes
      .map(roundHole)
      .filter((h): h is NonNullable<typeof h> => h !== null && Math.abs(h.d - problem.size) <= HOLE_MATCH)
      .map((h) => ({ x: h.x, y: h.y, r: h.d / 2 }));
  }
  const loops =
    problem.where === "outline"
      ? [{ points: shape.outer, inside: true }]
      : shape.holes.filter((h) => roundHole(h) === null).map((points) => ({ points, inside: false }));
  const slack = Math.max(0.008, 0.15 * problem.size);
  return loops
    .flatMap((l) => insideCorners(l.points, l.inside))
    .filter((c) => Math.abs(c.r - problem.size) <= slack);
}
