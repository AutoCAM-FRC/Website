import { describe, expect, test } from "vitest";
import { makeOutline, orderByNumber, orderBySize, planRun as plan, type Nester, type NestPart, type RunInput, type RunSheet } from "./engine";

const rect = (w: number, h: number) => makeOutline(w, h, [[0, 0], [w, 0], [w, h], [0, h]], []);
const part = (id: number, name: string, w: number, h: number, demand: number): NestPart => ({
  id, name, ticket: "", demand, outline: rect(w, h), problem: null, tiny: false,
});
const sheet = (key: string, length = 12, width = 12, auto = true): RunSheet => ({
  key, length, width, auto, margins: { edge: 0.5, spacing: 0.26 },
});

// Each 12×12 sheet holds one 8×8 and a few 2×2s beside it.
const big = part(1, "VR-200 big", 8, 8, 2);
const small = part(2, "VR-100 small", 2, 2, 4);
const parts = [big, small];

describe.each<Nester>(["true-shape", "boxes"])("planRun (%s)", (nester) => {
  const planRun = (input: RunInput) => plan({ ...input, nester });

  test("earlier sheets take higher-priority parts", () => {
    const smallFirst = planRun({ parts, order: [2, 1], sheets: [sheet("a"), sheet("b")], pins: {}, held: {} });
    expect(smallFirst.sheets[0].counts[2]).toBe(4);
    const bigFirst = planRun({ parts, order: [1, 2], sheets: [sheet("a"), sheet("b")], pins: {}, held: {} });
    expect(bigFirst.sheets[0].counts[1]).toBe(1);
  });

  test("a pin reserves a copy for its sheet before earlier sheets fill", () => {
    const plan = planRun({ parts, order: [1, 2], sheets: [sheet("a"), sheet("b")], pins: { b: { 2: 1 } }, held: {} });
    expect(plan.sheets[1].counts[2]).toBeGreaterThanOrEqual(1);
    expect(plan.sheets[0].counts[2] ?? 0).toBeLessThanOrEqual(3);
    expect(plan.placedTotal).toBe(plan.demandTotal);
  });

  test("a cleared sheet keeps only its pins", () => {
    const plan = planRun({ parts, order: [1, 2], sheets: [sheet("a", 12, 12, false)], pins: { a: { 2: 2 } }, held: {} });
    expect(plan.sheets[0].counts).toEqual({ 2: 2 });
    expect(plan.leftover).toEqual({ 1: 2, 2: 2 });
  });

  test("held copies are left out of the run", () => {
    const plan = planRun({ parts, order: [1, 2], sheets: [sheet("a"), sheet("b")], pins: {}, held: { 2: 3 } });
    expect(plan.demandTotal).toBe(3);
    expect(plan.sheets.reduce((n, s) => n + (s.counts[2] ?? 0), 0)).toBe(1);
  });

  test("pins that don't fit are reported and go on later sheets", () => {
    const plan = planRun({ parts, order: [1, 2], sheets: [sheet("a"), sheet("b")], pins: { a: { 1: 2 } }, held: {} });
    expect(plan.sheets[0].pinnedOverflow).toEqual({ 1: 1 });
    expect(plan.sheets[1].counts[1]).toBe(1);
  });

  test("every sheet keeps the spacing and edge it was given", () => {
    const plan = planRun({ parts, order: [1, 2], sheets: [sheet("a")], pins: {}, held: {} });
    const placed = plan.sheets[0].placed;
    expect(placed.length).toBeGreaterThan(0);
    for (const p of placed) {
      expect(p.x).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(p.x + p.length).toBeLessThanOrEqual(11.5 + 1e-9);
    }
  });
});

describe("true-shape placements", () => {
  test("box and transform agree", () => {
    const run = plan({ parts, order: [1, 2], sheets: [sheet("a", 24, 12)], pins: {}, held: {}, nester: "true-shape" });
    for (const p of run.sheets[0].placed) {
      const outline = parts.find((x) => x.id === p.partId)!.outline!;
      const c = Math.round(Math.cos((p.angle * Math.PI) / 180));
      const s = Math.round(Math.sin((p.angle * Math.PI) / 180));
      const xs = outline.outer.map(([x, y]) => x * c - y * s + p.tx);
      const ys = outline.outer.map(([x, y]) => x * s + y * c + p.ty);
      expect(Math.min(...xs)).toBeCloseTo(p.x, 9);
      expect(Math.min(...ys)).toBeCloseTo(p.y, 9);
    }
  });

  test("the same input returns the same plan object", () => {
    const input = { parts, order: [1, 2], sheets: [sheet("a")], pins: {}, held: {} };
    expect(plan(input)).toBe(plan({ ...input, sheets: [sheet("a")] }));
  });
});

describe("priority presets", () => {
  test("biggest first and by part number", () => {
    expect(orderBySize(parts)).toEqual([1, 2]);
    expect(orderByNumber([part(3, "VR-10", 1, 1, 1), part(4, "VR-9", 1, 1, 1)])).toEqual([4, 3]);
  });
});
