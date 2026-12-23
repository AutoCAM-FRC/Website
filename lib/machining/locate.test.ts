import { describe, expect, it } from "vitest";
import { insideCorners, locate, roundHole } from "./locate";
import type { Problem } from "./choices";

type Point = [number, number];

/** An arc as the nest page gets it: chords no more than 0.004 in off the curve. */
function arc(cx: number, cy: number, r: number, from: number, to: number): Point[] {
  const sweep = ((to - from) * Math.PI) / 180;
  const step = 2 * Math.acos(Math.max(-1, 1 - 0.004 / r));
  const n = Math.max(1, Math.ceil(Math.abs(sweep) / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (from * Math.PI) / 180 + (sweep * i) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Point;
  });
}

const circle = (cx: number, cy: number, d: number) => arc(cx, cy, d / 2, 0, 360).slice(0, -1);

/** A w × h rectangle with corner radius r, counter-clockwise. */
function roundedRect(x: number, y: number, w: number, h: number, r: number): Point[] {
  return [
    ...arc(x + w - r, y + r, r, -90, 0),
    ...arc(x + w - r, y + h - r, r, 0, 90),
    ...arc(x + r, y + h - r, r, 90, 180),
    ...arc(x + r, y + r, r, 180, 270),
  ];
}

const hole = (size: number): Problem => ({ kind: "hole", key: "", part_id: 1, size, count: 1, nearest: null });
const corner = (where: "inside" | "outline", size: number): Problem => ({
  kind: "corner", key: "", part_id: 1, where, size, count: 1, cutter: 0.25,
});

describe("roundHole", () => {
  it("finds a chorded circle's centre and size", () => {
    const h = roundHole(circle(2, 1, 0.266))!;
    expect(h.x).toBeCloseTo(2, 3);
    expect(h.y).toBeCloseTo(1, 3);
    expect(h.d).toBeCloseTo(0.266, 3);
  });
  it("isn't fooled by a rounded square", () => {
    expect(roundHole(roundedRect(0, 0, 1, 1, 0.1))).toBeNull();
  });
});

describe("insideCorners", () => {
  it("finds a window's four fillets at their deepest points", () => {
    const corners = insideCorners(roundedRect(0, 0, 2, 1, 0.1), false);
    expect(corners).toHaveLength(4);
    for (const c of corners) expect(c.r).toBeCloseTo(0.1, 2);
    const low = corners.reduce((a, b) => (a.x + a.y < b.x + b.y ? a : b));
    const s = Math.SQRT1_2;
    expect(low.x).toBeCloseTo(0.1 - 0.1 * s, 2);
    expect(low.y).toBeCloseTo(0.1 - 0.1 * s, 2);
  });
  it("gives the same corners walked either way", () => {
    const shape = roundedRect(0, 0, 2, 1, 0.1);
    expect(insideCorners([...shape].reverse(), false)).toHaveLength(4);
  });
  it("finds no inside corners on a rounded outline", () => {
    expect(insideCorners(roundedRect(0, 0, 5, 3, 0.5), true)).toEqual([]);
  });
  it("finds an L outline's sharp inside corner", () => {
    const L: Point[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
    expect(insideCorners(L, true)).toEqual([{ x: 1, y: 1, r: 0 }]);
  });
  it("keeps two sharp corners apart instead of reading them as an arc", () => {
    const slot: Point[] = [[0, 0], [0.25, 0], [0.25, 1], [0, 1]];
    expect(insideCorners(slot, false).map((c) => c.r)).toEqual([0, 0, 0, 0]);
  });
});

describe("locate", () => {
  const plate = {
    outer: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 3], [0, 3]] as Point[],
    holes: [circle(0.5, 0.5, 0.266), circle(1.5, 0.5, 0.266), circle(3, 1, 0.201), roundedRect(0.5, 1.2, 1, 0.5, 0.1)],
  };
  it("points at every hole of the asked size and no other", () => {
    const marks = locate(plate, hole(0.266));
    expect(marks.map((m) => [Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10])).toEqual([[0.5, 0.5], [1.5, 0.5]]);
  });
  it("points at inside corners of the asked radius in openings", () => {
    expect(locate(plate, corner("inside", 0.1))).toHaveLength(4);
    expect(locate(plate, corner("inside", 0.05))).toHaveLength(0);
  });
  it("points at the outline's sharp corner", () => {
    expect(locate(plate, corner("outline", 0))).toEqual([{ x: 2, y: 2, r: 0 }]);
  });
});
