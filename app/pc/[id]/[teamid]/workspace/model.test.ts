import { expect, test } from "vitest";
import { formatDuration, formatInches } from "./model";

test("formatDuration", () => {
  expect(formatDuration(2140)).toBe("35m 40s");
  expect(formatDuration(3720)).toBe("1h 2m");
});

test("formatInches drops trailing zeros and shows a dash for no value", () => {
  expect(formatInches(0.125)).toBe("0.125");
  expect(formatInches(24)).toBe("24");
  expect(formatInches(null)).toBe("–");
});
