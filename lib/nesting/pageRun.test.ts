import { describe, expect, it } from "vitest";
import { makeOutline, type NestPart } from "@/app/pc/[id]/[teamid]/nest/engine";
import type { EndMill } from "@/app/pc/[id]/[teamid]/nest/endMills";
import type { NestDoc, NestSheetDoc } from "./nestDoc";
import { pageRun } from "./pageRun";
import { epicGroupId } from "@/app/pc/[id]/[teamid]/nest/groupsCore";

const square = (id: number, size: number, demand: number): NestPart => ({
  id,
  name: `Part ${id}`,
  ticket: "",
  demand,
  outline: makeOutline(size, size, [[0, 0], [size, 0], [size, size], [0, size]], []),
  problem: null,
  tiny: false,
});

const sheet = (key: string, extra: Partial<NestSheetDoc> = {}) =>
  ({ key, length: 48, width: 24, auto: true, mill_id: null, edge: null, spacing: null, pins: {}, locked: null, layout: null, ...extra }) as NestSheetDoc;

const doc = (sheets: NestSheetDoc[], extra: Partial<NestDoc> = {}) =>
  ({ version: 1, rev: "1", defaults: { edge: 0.5, spacing: null, mill_id: null }, held: {}, group_order: [], sheets, available: {}, ...extra }) as NestDoc;

const mill = (id: string, diameter: number): EndMill => ({ id, name: id, diameter, libraries: [], preselected: false });

describe("pageRun", () => {
  it("drops open sheets the quick nest leaves empty, unless something is pinned there", () => {
    const parts = [square(1, 4, 3)];
    const epics = new Map([[1, "Drive"]]);
    const run = pageRun({ doc: doc([sheet("a"), sheet("b"), sheet("c", { pins: { 1: 1 } })]), parts, epics, mills: [] });
    expect(run.sheets.map((s) => s.key)).toEqual(["a", "c"]);
  });

  it("leaves locked sheets out and spaces by each sheet's own end mill", () => {
    const parts = [square(1, 20, 1), square(2, 20, 1)];
    const run = pageRun({
      doc: doc([sheet("locked", { locked: {} as NestSheetDoc["locked"] }), sheet("a", { mill_id: "big" }), sheet("b", { pins: { 2: 1 } })], {
        defaults: { edge: 0.5, spacing: 0.3, mill_id: null } as NestDoc["defaults"],
      }),
      parts,
      epics: new Map(),
      mills: [mill("small", 0.125), mill("big", 0.5)],
    });
    expect(run.sheets.map((s) => s.key)).toEqual(["a", "b"]);
    expect(run.sheets[0].margins.spacing).toBe(0.51); // its own 1/2" end mill
    expect(run.sheets[1].margins.spacing).toBe(0.3); // the material's default
    expect(run.sheets[1].margins.edge).toBe(0.5);
  });

  it("orders parts by epic, following the saved stack order", () => {
    const parts = [square(1, 2, 1), square(2, 2, 1)];
    const epics = new Map([[1, "Arm"], [2, "Drive"]]);
    const first = (group_order: string[]) => pageRun({ doc: doc([sheet("a")], { group_order }), parts, epics, mills: [] }).order[0];
    expect(first([epicGroupId("Drive"), epicGroupId("Arm")])).toBe(2);
    expect(first([epicGroupId("Arm"), epicGroupId("Drive")])).toBe(1);
  });
});
