import { describe, expect, test } from "vitest";
import type { Point } from "./dxf";
import { SHAPE_SAFETY, TrueShapeSheet, checkLayout, placeOutline, rotatePoint } from "./trueShape";

const rect = (w: number, h: number): Point[] => [[0, 0], [w, 0], [w, h], [0, h]];
/** An L: a w×h block with the top-right (w−t)×(h−t) corner cut away. */
const ell = (w: number, h: number, t: number): Point[] => [[0, 0], [w, 0], [w, t], [t, t], [t, h], [0, h]];
/** A wobbly round part with many short edges, like a flattened arc. */
const blob = (r: number, n = 96): Point[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    const k = r * (1 + 0.15 * Math.sin(5 * a));
    return [r * 1.2 + k * Math.cos(a), r * 1.2 + k * Math.sin(a)];
  });

function fill(sheet: TrueShapeSheet, shapes: Point[][], copies: number) {
  const rings: Point[][] = [];
  for (const shape of shapes) {
    for (let c = 0; c < copies; c++) {
      const p = sheet.place(shape);
      if (!p) break;
      rings.push(placeOutline(shape, p));
    }
  }
  return rings;
}

describe("TrueShapeSheet", () => {
  test("rotation is counter-clockwise about the origin", () => {
    expect(rotatePoint([1, 0], 90)).toEqual([-0, 1]);
    expect(rotatePoint([1, 2], 180)).toEqual([-1, -2]);
  });

  test("placements keep spacing and edge, by exact outline distance", () => {
    const spacing = 0.246;
    const edge = 0.5;
    const sheet = new TrueShapeSheet(24, 12, edge, spacing);
    const rings = fill(sheet, [ell(5, 4, 1), blob(1.4), rect(3, 1.2)], 12);
    expect(rings.length).toBeGreaterThan(20);
    // The Runner's own rules, with the safety margin the nester promises on top.
    expect(checkLayout(rings, 24, 12, edge, spacing, SHAPE_SAFETY - 1e-6)).toEqual([]);
  });

  test("the bounding box placement matches the outline's real position", () => {
    const sheet = new TrueShapeSheet(24, 12, 0.5, 0.26);
    const shape = ell(5, 3, 1);
    for (let i = 0; i < 6; i++) {
      const p = sheet.place(shape)!;
      const ring = placeOutline(shape, p);
      const xs = ring.map(([x]) => x);
      const ys = ring.map(([, y]) => y);
      expect(Math.min(...xs)).toBeCloseTo(p.left, 9);
      expect(Math.min(...ys)).toBeCloseTo(p.bottom, 9);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(p.length, 9);
    }
  });

  test("L shapes interlock, beating their bounding boxes", () => {
    // Two 6×6 Ls with 1 in legs: their boxes need 12.25 in of length, but
    // turned 180° into each other they need 7.25 in. The sheet has 7.7.
    const sheet = new TrueShapeSheet(8.2, 6.9, 0.25, 0.25);
    const rings = fill(sheet, [ell(6, 6, 1)], 2);
    expect(rings.length).toBe(2);
    expect(checkLayout(rings, 8.2, 6.9, 0.25, 0.25)).toEqual([]);
  });

  test("nothing goes into a hole", () => {
    // A ring-shaped frame (outer square) leaves its middle empty to the nester.
    const frame = rect(10, 10);
    const sheet = new TrueShapeSheet(11, 11, 0.25, 0.25);
    expect(sheet.place(frame)).not.toBeNull();
    expect(sheet.place(rect(1, 1))).toBeNull();
  });

  test("a part bigger than the sheet doesn't fit", () => {
    const sheet = new TrueShapeSheet(12, 12, 0.5, 0.25);
    expect(sheet.couldFit(rect(11.2, 3))).toBe(false);
    expect(sheet.place(rect(11.2, 3))).toBeNull();
    expect(sheet.couldFit(rect(10.9, 3))).toBe(true);
  });

  test("checkLayout catches overlaps, near misses, frame and nesting", () => {
    const a = placeOutline(rect(2, 2), { angle: 0, x: 1, y: 1 });
    const near = placeOutline(rect(2, 2), { angle: 0, x: 3.1, y: 1 });
    const inside = placeOutline(rect(0.5, 0.5), { angle: 0, x: 1.5, y: 1.5 });
    const out = placeOutline(rect(2, 2), { angle: 0, x: 0.2, y: 5 });
    const kinds = checkLayout([a, near, inside, out], 12, 12, 0.5, 0.25).map((p) => p.kind).sort();
    expect(kinds).toEqual(["frame", "gap", "inside"]);
  });

  test("a full 48 × 24 sheet nests quickly", () => {
    const shapes = [ell(8, 6, 1.5), blob(2), rect(5.7, 3), blob(1.2, 200), ell(4, 4, 0.75), rect(2, 1)];
    const t0 = performance.now();
    const sheet = new TrueShapeSheet(48, 24, 0.5, 0.246);
    const rings = fill(sheet, shapes, 25);
    const ms = performance.now() - t0;
    expect(rings.length).toBeGreaterThan(60);
    expect(checkLayout(rings, 48, 24, 0.5, 0.246, SHAPE_SAFETY - 1e-6)).toEqual([]);
    console.log(`48×24: ${rings.length} parts in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(3000);
  });
});
