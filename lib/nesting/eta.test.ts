import { describe, expect, it } from "vitest";
import { DEFAULT_PACE, estimateSeconds, etaText, fitPace } from "./eta";

describe("fitPace", () => {
  it("fits production's recent CAM jobs", () => {
    // Successful plate:cam jobs, December 2026: parts placed, seconds from Send to done.
    const pace = fitPace([
      { parts: 6, seconds: 24 },
      { parts: 4, seconds: 26 },
      { parts: 2, seconds: 25 },
      { parts: 16, seconds: 56 },
    ]);
    expect(estimateSeconds(pace, 16)).toBeGreaterThan(45);
    expect(estimateSeconds(pace, 16)).toBeLessThan(65);
    expect(estimateSeconds(pace, 3)).toBeLessThan(30);
  });
  it("keeps the default with too little history", () => {
    expect(fitPace([{ parts: 3, seconds: 40 }])).toEqual(DEFAULT_PACE);
  });
  it("skips broken samples and keeps the line sensible", () => {
    const pace = fitPace([
      { parts: 5, seconds: -3 },
      { parts: 0, seconds: 20 },
      { parts: 10, seconds: 9000 },
      { parts: 4, seconds: 30 },
      { parts: 4, seconds: 32 },
      { parts: 4, seconds: 31 },
    ]);
    expect(pace.perPart).toBe(DEFAULT_PACE.perPart);
    expect(estimateSeconds(pace, 4)).toBe(31);
  });
  it("never goes below a few seconds a job", () => {
    const pace = fitPace([
      { parts: 1, seconds: 1 },
      { parts: 10, seconds: 200 },
      { parts: 20, seconds: 400 },
    ]);
    expect(pace.base).toBeGreaterThanOrEqual(5);
  });
});

describe("etaText", () => {
  it("reads naturally", () => {
    expect(etaText(240)).toBe("About 4 min left");
    expect(etaText(42)).toBe("About 45 s left");
    expect(etaText(3)).toBe("Almost done…");
    expect(etaText(-20)).toBe("Almost done…");
    expect(etaText(-90)).toBe("Taking longer than usual; still working");
  });
});
