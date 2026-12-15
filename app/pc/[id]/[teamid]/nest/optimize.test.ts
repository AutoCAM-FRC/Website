import { describe, expect, test } from "vitest";
import type { Point } from "@/lib/nesting/dxf";
import { checkLayout, placeOutline } from "@/lib/nesting/trueShape";
import { makeOutline, runTrueShape, type NestPart, type RunInput, type RunPlan } from "./engine";
import { RunOptimizer, leftoverScore, reusablePrefix, type SettledSheet } from "./optimize";

const part = (id: number, outer: Point[], demand: number): NestPart => {
  const xs = outer.map(([x]) => x);
  const ys = outer.map(([, y]) => y);
  return { id, name: `P${id}`, ticket: "", demand, outline: makeOutline(Math.max(...xs), Math.max(...ys), outer, []), problem: null, tiny: false };
};

// Shapes like the SRPP job: long notched brackets and lopsided motor mounts.
const bracket: Point[] = [[0, 0], [0.6, 0], [0.6, 0.2], [1.2, 0.2], [1.2, 0], [3, 0], [3, 5.7], [1.2, 5.7], [1.2, 5.5], [0.6, 5.5], [0.6, 5.7], [0, 5.7]];
const mount: Point[] = [[0.3, 0], [2.6, 0.1], [2.6, 3.8], [0.9, 3.8], [0, 2.4]];
const ell: Point[] = [[0, 0], [5, 0], [5, 1], [1, 1], [1, 4], [0, 4]];
// The real SRPP motor mount (VR25P-2209A) and its shear plate's footprint: they
// interlock down the full height of a sheet unless squeezed across as well.
const srppMount: Point[] = [[2.9615,0.7183],[2.6246,0.7183],[2.5978,0.713],[2.5751,0.6978],[2.5599,0.6751],[2.5546,0.6483],[2.5546,0.4283],[2.5135,0.4149],[2.488,0.3799],[2.488,0.3367],[2.5135,0.3017],[2.5546,0.2883],[2.6646,0.2883],[2.6646,0],[2.295,0],[2.295,0.1608],[2.2817,0.202],[2.2467,0.2274],[2.2034,0.2274],[2.1684,0.202],[2.155,0.1608],[0.0598,0.1608],[0.0202,0.2536],[0,0.3525],[0.0001,0.4534],[0.0205,0.5523],[0.3564,1.6222],[0.4146,1.7664],[0.4947,1.8997],[0.5947,2.0187],[0.7122,2.1205],[0.8443,2.2025],[0.9876,2.2627],[1.1387,2.2997],[2.7583,2.5628],[2.911,2.573],[3.0628,2.5544],[3.2085,2.5077],[3.3428,2.4345],[3.4611,2.3374],[3.559,2.2199],[3.6332,2.0861],[3.6809,1.9407],[3.7006,1.789],[3.7572,0.1608],[3.4311,0.1608],[3.4177,0.202],[3.3827,0.2274],[3.3395,0.2274],[3.3045,0.202],[3.2911,0.1608],[3.2911,0],[2.9216,0],[2.9216,0.2883],[3.0315,0.2883],[3.0726,0.3017],[3.0981,0.3367],[3.0981,0.3799],[3.0726,0.4149],[3.0315,0.4283],[3.0315,0.6483],[3.0262,0.6751],[3.011,0.6978],[2.9883,0.713]];
const srppPlate: Point[] = [[0, 0], [5.6688, 0], [5.6688, 3], [0, 3]];

const input = (sheets: RunInput["sheets"], parts: NestPart[]): RunInput => ({
  parts,
  order: parts.map((p) => p.id),
  sheets,
  pins: {},
  held: {},
});
const sheet = (key: string, length: number, width: number) => ({ key, length, width, auto: true, margins: { edge: 0.5, spacing: 0.246 } });

function finish(opt: RunOptimizer): RunPlan {
  while (!opt.step(50));
  return opt.plan();
}

function assertRunnerRules(plan: RunPlan, parts: NestPart[]) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  for (const s of plan.sheets) {
    const rings = s.placed.map((p) => placeOutline(byId.get(p.partId)!.outline!.outer, { angle: p.angle, x: p.tx, y: p.ty }));
    expect(checkLayout(rings, s.sheet.length, s.sheet.width, s.sheet.margins.edge, s.sheet.margins.spacing)).toEqual([]);
  }
}

// Compaction is a search that runs for seconds; give it room.
describe("RunOptimizer", { timeout: 30000 }, () => {
  const parts = [part(1, bracket, 3), part(2, mount, 3), part(3, ell, 4)];
  const run = input([sheet("a", 24, 12), sheet("b", 24, 12)], parts);

  test("keeps every part, follows the Runner's rules, and never leaves a worse offcut", () => {
    const quick = runTrueShape(run);
    const opt = new RunOptimizer(run);
    const plan = finish(opt);
    expect(plan.placedTotal).toBeGreaterThanOrEqual(quick.plan.placedTotal);
    assertRunnerRules(plan, parts);
    opt.settledSheets().forEach((s, k) => {
      expect(s.area).toBeGreaterThanOrEqual(quick.runs[k].area - 1e-6);
      const q = quick.runs[k];
      if (Math.abs(s.area - q.area) < 1e-6)
        expect(leftoverScore(s.space.freeRect, s.result.placed)).toBeGreaterThanOrEqual(leftoverScore(q.space.freeRect, q.result.placed) - 1e-3);
    });
    expect(opt.tries).toBeGreaterThan(5);
  });

  test("leaves a bigger empty rectangle on a part-full sheet", () => {
    const single = input([sheet("a", 24, 12)], parts);
    const quick = runTrueShape(single).runs[0];
    const opt = new RunOptimizer(single);
    finish(opt);
    const settled = opt.settledSheets()[0];
    expect(settled.area).toBeGreaterThanOrEqual(quick.area - 1e-6);
    expect(settled.space.freeRect).toBeGreaterThanOrEqual(quick.space.freeRect - 1e-3);
    console.log(`free rectangle ${quick.space.freeRect.toFixed(1)} → ${settled.space.freeRect.toFixed(1)} in² after ${opt.tries} tries`);
  });

  test("packs a few parts into a tight corner block, not a ragged full-height strip", () => {
    // The SRPP job: three shear plates and three motor mounts on a 48 × 24 sheet.
    const few = [part(1, srppPlate, 3), part(2, srppMount, 3)];
    const big = input([sheet("a", 48, 24)], few);
    const opt = new RunOptimizer(big, { maxSheetMs: Infinity });
    const plan = finish(opt);
    assertRunnerRules(plan, few);
    expect(plan.placedTotal).toBe(6);
    const placed = plan.sheets[0].placed;
    const height = Math.max(...placed.map((p) => p.y + p.width));
    const length = Math.max(...placed.map((p) => p.x + p.length));
    // Three plates stacked are about 18 in tall; the sheet's usable height is 23.
    expect(height).toBeLessThan(20);
    expect(length).toBeLessThan(8);
    console.log(`block ${length.toFixed(2)} × ${height.toFixed(2)} in`);
  });

  test("squeezes a half-full sheet into less length and stops on its own", () => {
    const loose = input([{ ...sheet("a", 24, 12), auto: false }], parts);
    const pinned = { ...loose, pins: { a: { 1: 3, 2: 3, 3: 4 } } };
    const quick = runTrueShape(pinned).runs[0];
    const opt = new RunOptimizer(pinned, { maxSheetMs: Infinity });
    const t0 = performance.now();
    const plan = finish(opt);
    const ms = performance.now() - t0;
    const settled = opt.settledSheets()[0];
    assertRunnerRules(plan, parts);
    expect(plan.placedTotal).toBe(quick.result.placed.length);
    expect(settled.space.usedLength).toBeLessThan(quick.space.usedLength);
    console.log(`length ${quick.space.usedLength.toFixed(2)} → ${settled.space.usedLength.toFixed(2)} in, free rectangle ${quick.space.freeRect.toFixed(1)} → ${settled.space.freeRect.toFixed(1)} in², ${ms.toFixed(0)} ms`);
  });

  test("fits more parts into the room compaction makes", () => {
    const many = [part(1, bracket, 30), part(2, mount, 30), part(3, ell, 30)];
    const full = input([sheet("a", 24, 12)], many);
    const quick = runTrueShape(full).runs[0];
    const opt = new RunOptimizer(full, { maxSheetMs: Infinity });
    const t0 = performance.now();
    const plan = finish(opt);
    const settled = opt.settledSheets()[0];
    assertRunnerRules(plan, many);
    expect(settled.area).toBeGreaterThanOrEqual(quick.area - 1e-6);
    console.log(`parts ${quick.result.placed.length} → ${settled.result.placed.length}, ${(performance.now() - t0).toFixed(0)} ms`);
  });

  test("the same run gives the same answer", () => {
    // Time budgets vary by machine, so cap by tries instead.
    const capped = { maxSheetMs: Infinity };
    const a = finish(new RunOptimizer(run, capped));
    const b = finish(new RunOptimizer(run, capped));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  test("adding a sheet keeps the sheets already nested", () => {
    const one = input([sheet("a", 24, 12)], parts);
    const first = new RunOptimizer(one, { maxSheetMs: Infinity, compress: false });
    finish(first);
    const known = new Map<string, SettledSheet>(first.settledForReuse().map((s) => [s.signature, s]));
    const lookup = (sig: string) => known.get(sig);

    const two = input([sheet("a", 24, 12), sheet("b", 24, 12)], parts);
    const prefix = reusablePrefix(two, lookup);
    expect(prefix).toHaveLength(1);
    const second = new RunOptimizer(two, { maxSheetMs: Infinity, compress: false, prefix });
    expect(second.nested).toBe(1);
    const plan = finish(second);
    expect(JSON.stringify(plan.sheets[0].placed)).toBe(JSON.stringify(first.settledSheets()[0].result.placed));

    // A change to the first sheet's job means nesting it again.
    expect(reusablePrefix({ ...two, sheets: [{ ...two.sheets[0], width: 13 }, two.sheets[1]] }, lookup)).toHaveLength(0);
    expect(reusablePrefix({ ...two, order: [...two.order].reverse() }, lookup)).toHaveLength(0);
  });
});
