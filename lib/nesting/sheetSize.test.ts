import { describe, expect, it } from "vitest";
import { defaultSheetFor, fitsMachine, sheetLimit, tooBigFor } from "./sheetSize";

const IQ = { name: "Laguna IQ", max_sheet_width: 24, max_sheet_length: 36 };
const SWIFT = { name: "Laguna Swift", max_sheet_width: 24, max_sheet_length: 48 };
const OPEN = { name: "Tormach" };

describe("sheet sizes", () => {
  it("reads a limit either way round", () => {
    expect(sheetLimit({ max_sheet_width: 36, max_sheet_length: 24 })).toEqual({ length: 36, width: 24 });
    expect(sheetLimit({ max_sheet_width: 24, max_sheet_length: null })).toBeNull();
  });

  it("fits a sheet turned either way", () => {
    expect(fitsMachine({ length: 36, width: 24 }, IQ)).toBe(true);
    expect(fitsMachine({ length: 24, width: 36 }, IQ)).toBe(true);
    expect(fitsMachine({ length: 48, width: 24 }, IQ)).toBe(false);
    expect(fitsMachine({ length: 48, width: 24 }, SWIFT)).toBe(true);
    expect(fitsMachine({ length: 96, width: 48 }, OPEN)).toBe(true);
  });

  it("defaults to what every machine for the material takes", () => {
    expect(defaultSheetFor([IQ, SWIFT])).toEqual({ length: 36, width: 24 });
    expect(defaultSheetFor([SWIFT])).toEqual({ length: 48, width: 24 });
    expect(defaultSheetFor([IQ])).toEqual({ length: 36, width: 24 });
    expect(defaultSheetFor([OPEN])).toEqual({ length: 48, width: 24 });
    expect(defaultSheetFor([])).toEqual({ length: 48, width: 24 });
  });

  it("says why a sheet is too big", () => {
    expect(tooBigFor({ length: 48, width: 24 }, IQ)).toBe("Laguna IQ takes sheets up to 24 × 36 in; this sheet is 24 × 48 in.");
    expect(tooBigFor({ length: 36, width: 24 }, IQ)).toBeNull();
  });
});
