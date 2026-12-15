import { describe, expect, test } from "vitest";
import { DxfError, parseDxf } from "./dxf";
import { packRectangles } from "./pack";

// ── DXF builders (mirror the Runner's tests/test_dxf.py helpers) ─────────────

type Header = Record<string, number>;
const INCH: Header = { $INSUNITS: 1 };

function doc(entities: string[], header: Header = INCH): string {
  const head = Object.entries(header).flatMap(([k, v]) => ["9", k, "70", String(v)]);
  return ["0", "SECTION", "2", "HEADER", ...head, "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", ...entities.flat(), "0", "ENDSEC", "0", "EOF"].join("\n");
}
const line = (x1: number, y1: number, x2: number, y2: number, layer = "0") =>
  ["0", "LINE", "8", layer, "10", x1, "20", y1, "11", x2, "21", y2].join("\n");
const circle = (x: number, y: number, r: number, layer = "0") => ["0", "CIRCLE", "8", layer, "10", x, "20", y, "40", r].join("\n");
const rect = (x: number, y: number, x2: number, y2: number) => [line(x, y, x2, y), line(x2, y, x2, y2), line(x2, y2, x, y2), line(x, y2, x, y)].join("\n");

describe("parseDxf", () => {
  test("reads an inch outline with holes, shifted to the origin", () => {
    const p = parseDxf(doc([rect(0, 0, 4, 2), circle(1, 1, 0.25), circle(3, 1, 0.1)]));
    expect(p.width).toBeCloseTo(4);
    expect(p.height).toBeCloseTo(2);
    expect(p.holes).toHaveLength(2);
    expect(p.units).toBe("in");
  });

  test("$MEASUREMENT 1 means millimetres", () => {
    const p = parseDxf(doc([rect(0, 0, 101.6, 50.8)], { $MEASUREMENT: 1 }));
    expect(p.width).toBeCloseTo(4);
    expect(p.height).toBeCloseTo(2);
    expect(p.units).toBe("mm");
  });

  test("$INSUNITS wins over $MEASUREMENT", () => {
    const p = parseDxf(doc([rect(0, 0, 4, 2)], { $INSUNITS: 1, $MEASUREMENT: 1 }));
    expect(p.width).toBeCloseTo(4);
  });

  test("moves a part drawn away from the origin to (0, 0)", () => {
    const p = parseDxf(doc([rect(-10, 5, -6, 7), circle(-8, 6, 0.25)]));
    const xs = p.outer.points.map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(p.holes[0].circle?.[0]).toBeCloseTo(2);
  });

  test("rejects an open outline, two parts, and an island in a hole", () => {
    expect(() => parseDxf(doc([line(0, 0, 4, 0), line(4, 0, 4, 2), line(4, 2, 0, 2), line(0, 2, 0, 0.1)]))).toThrow(DxfError);
    expect(() => parseDxf(doc([rect(0, 0, 2, 2), rect(5, 0, 7, 2)]))).toThrow(/more than one separate part/);
    expect(() => parseDxf(doc([rect(0, 0, 10, 10), rect(2, 2, 8, 8), rect(4, 4, 6, 6)]))).toThrow(/island/);
  });

  test("puts POCKET_<depth> layers in pockets, not holes", () => {
    const p = parseDxf(doc([rect(0, 0, 4, 2), circle(1, 1, 0.5, "POCKET_0.1")]));
    expect(p.holes).toHaveLength(0);
    expect(p.pockets["0.1"]).toHaveLength(1);
  });
});

describe("packRectangles (matches the Runner's pack_rectangles)", () => {
  test("reports parts that do not fit, and parts too big for the sheet", () => {
    const result = packRectangles([0, 1, 2].map((index) => ({ index, length: 1, width: 1 })), 2.1, 2.1);
    expect(result.placed).toHaveLength(1);
    expect(result.excess).toHaveLength(2);
    expect(packRectangles([{ index: 0, length: 8, width: 8 }], 5, 5).oversized).toEqual([0]);
  });

  test("never overlaps parts or crosses the edge margin", () => {
    // Deterministic pseudo-random sheets, like the Runner's 500-case property test.
    let seed = 361;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const between = (lo: number, hi: number) => lo + (hi - lo) * rand();
    for (let run = 0; run < 500; run++) {
      const length = between(2, 30);
      const width = between(2, 30);
      const spacing = between(0.1, 0.5);
      const frame = between(0.1, 0.75);
      if (length <= 2 * frame || width <= 2 * frame) continue;
      const rows = Array.from({ length: 1 + Math.floor(rand() * 20) }, (_, index) => ({ index, length: between(0.2, 12), width: between(0.2, 12) }));
      const result = packRectangles(rows, length, width, spacing, frame);
      expect(result.placed.length + result.excess.length + result.oversized.length).toBe(rows.length);
      for (const [i, a] of result.placed.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(frame - 1e-8);
        expect(a.y).toBeGreaterThanOrEqual(frame - 1e-8);
        expect(a.x + a.length).toBeLessThanOrEqual(length - frame + 1e-8);
        expect(a.y + a.width).toBeLessThanOrEqual(width - frame + 1e-8);
        for (const b of result.placed.slice(i + 1)) {
          const apart =
            a.x + a.length + spacing <= b.x + 1e-6 ||
            b.x + b.length + spacing <= a.x + 1e-6 ||
            a.y + a.width + spacing <= b.y + 1e-6 ||
            b.y + b.width + spacing <= a.y + 1e-6;
          expect(apart).toBe(true);
        }
      }
    }
  });
});
