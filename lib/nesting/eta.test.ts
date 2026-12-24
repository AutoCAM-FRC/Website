import { describe, expect, it } from "vitest";
import { DEFAULT_PACE, etaText, expectedSeconds, fitPace } from "./eta";

const run = (target: number, parts: number, seconds: number) => ({ target, parts, seconds });

describe("fitPace", () => {
  it("keeps the default with too little history", () => {
    expect(fitPace([{ parts: 3, seconds: 40 }])).toEqual(DEFAULT_PACE);
  });
  it("never goes below a few seconds a job", () => {
    const pace = fitPace([run(1, 1, 1), run(2, 10, 200), run(3, 20, 400)]);
    expect(pace.base).toBeGreaterThanOrEqual(5);
  });
});

describe("expectedSeconds", () => {
  // Real run times from the Runner's timing log, December 2026, newest first.
  const history = [run(86, 16, 35.9), run(86, 16, 42.7), run(84, 2, 23.7), run(73, 4, 31.2), run(69, 6, 28.1)];
  it("goes by the same sheet's own runs", () => {
    expect(expectedSeconds("plate", { target: 86, parts: 16 }, history)).toBe(39);
  });
  it("doesn't use the sheet's old runs once its parts change", () => {
    const seconds = expectedSeconds("plate", { target: 86, parts: 3 }, history)!;
    expect(seconds).toBeGreaterThan(20);
    expect(seconds).toBeLessThan(33);
  });
  it("skips broken samples", () => {
    expect(expectedSeconds("plate", { target: 1, parts: 5 }, [run(1, 5, -3), run(1, 5, 9000), run(1, 5, 30)])).toBe(30);
  });
  it("has nothing to say about a first tube, then goes by other tubes", () => {
    expect(expectedSeconds("tube", { target: 33, parts: 0 }, [])).toBeNull();
    expect(expectedSeconds("tube", { target: 33, parts: 0 }, [run(1, 0, 60), run(2, 0, 80)])).toBe(70);
  });
});

describe("etaText", () => {
  it("counts every second", () => {
    expect(etaText(240)).toBe("About 4 min left");
    expect(etaText(84)).toBe("About 1 min 24 s left");
    expect(etaText(42)).toBe("About 42 s left");
    expect(etaText(41)).toBe("About 41 s left");
    expect(etaText(0)).toBe("Finishing up…");
    expect(etaText(-90)).toBe("Taking longer than usual; still working");
  });
});
