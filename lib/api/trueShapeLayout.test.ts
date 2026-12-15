import { afterEach, describe, expect, test } from "vitest";
import { Arrangement, Layout, layoutProblem, trueShapeLayoutsEnabled } from "./jobValidation";

const hash = "a".repeat(64);
const base = {
  version: 1,
  fingerprint: hash,
  inputs: {
    assignments: [{ part_id: 7, quantity: 2 }],
    stock: { length: 48, width: 24, true_depth: 0.25, thickness: 0.25, material: "SRPP" },
    files: { "7": hash },
  },
  placements: [0, 1].map(index => ({ index, transform: Array(16).fill(0) })),
  geometry: [{ thickness: 0.25, body_count: 1, supported_geometry: "single-sided-2.5d", length: 4, width: 2 }],
  spacing: 0.26,
};
const proposed = [
  { index: 0, x: 1, y: 1, angle: 0 },
  { index: 1, x: 6, y: 1, angle: 90 },
];

describe("arrangements", () => {
  test("runner bounding-box arrangements still parse unchanged", () => {
    const parsed = Arrangement.parse({ ...base, mode: "conservative-bounding-box" });
    expect(parsed.mode).toBe("conservative-bounding-box");
    expect(parsed).not.toHaveProperty("frame");
  });

  test("true-shape arrangements keep their frame and proposed layout", () => {
    const parsed = Arrangement.parse({ ...base, mode: "true-shape", spacing: 0.3, frame: 0.75, proposed });
    expect(parsed).toMatchObject({ mode: "true-shape", spacing: 0.3, frame: 0.75, proposed });
  });

  test("true-shape arrangements need their frame and layout", () => {
    expect(Arrangement.safeParse({ ...base, mode: "true-shape", proposed }).success).toBe(false);
    expect(Arrangement.safeParse({ ...base, mode: "true-shape", frame: 0.5 }).success).toBe(false);
    expect(Arrangement.safeParse({ ...base, mode: "something-else" }).success).toBe(false);
  });
});

describe("layouts", () => {
  const assignments = [{ quantity: 1 }, { quantity: 1 }];
  const stock = { length: 48, width: 24 };
  const layout = (placements = proposed, frame = 0.5) => Layout.parse({ frame, spacing: 0.26, placements });

  test("a layout placing every instance once is fine", () => {
    expect(layoutProblem(layout(), assignments, stock)).toBeNull();
  });

  test("missing, extra, repeated and out-of-range instances are refused", () => {
    expect(layoutProblem(layout(proposed.slice(0, 1)), assignments, stock)).toMatch(/exactly once/);
    expect(layoutProblem(layout([...proposed, { index: 2, x: 0, y: 0, angle: 0 }]), assignments, stock)).toMatch(/exactly once/);
    expect(layoutProblem(layout([proposed[0], { ...proposed[1], index: 0 }]), assignments, stock)).toMatch(/exactly once/);
    expect(layoutProblem(layout([proposed[0], { ...proposed[1], index: 5 }]), assignments, stock)).toMatch(/exactly once/);
  });

  test("an edge distance that leaves no plate is refused", () => {
    expect(layoutProblem(layout(proposed, 12), assignments, stock)).toMatch(/edge distance/);
  });

  test("unreadable layouts fail the schema", () => {
    expect(Layout.safeParse({ frame: 0.5, spacing: 3, placements: proposed }).success).toBe(false);
    expect(Layout.safeParse({ frame: 0, spacing: 0.26, placements: proposed }).success).toBe(false);
    expect(Layout.safeParse({ frame: 0.5, spacing: 0.26, placements: [] }).success).toBe(false);
    expect(Layout.safeParse({ frame: 0.5, spacing: 0.26, placements: [{ index: 0, x: "1", y: 0, angle: 0 }] }).success).toBe(false);
    expect(Layout.safeParse({ frame: 0.5, spacing: 0.26, placements: [{ index: 0, x: Infinity, y: 0, angle: 0 }] }).success).toBe(false);
  });
});

describe("rollout flag", () => {
  const before = process.env.AUTOCAM_TRUE_SHAPE_LAYOUTS;
  afterEach(() => {
    if (before === undefined) delete process.env.AUTOCAM_TRUE_SHAPE_LAYOUTS;
    else process.env.AUTOCAM_TRUE_SHAPE_LAYOUTS = before;
  });

  test("layouts are off unless the server opts in", () => {
    delete process.env.AUTOCAM_TRUE_SHAPE_LAYOUTS;
    expect(trueShapeLayoutsEnabled()).toBe(false);
    process.env.AUTOCAM_TRUE_SHAPE_LAYOUTS = "true";
    expect(trueShapeLayoutsEnabled()).toBe(false);
    process.env.AUTOCAM_TRUE_SHAPE_LAYOUTS = "1";
    expect(trueShapeLayoutsEnabled()).toBe(true);
  });
});
