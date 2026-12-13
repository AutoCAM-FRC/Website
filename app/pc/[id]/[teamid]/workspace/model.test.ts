import { describe, expect, test } from "vitest";
import type { Part, Plate, PlatesJob } from "@/app/types";
import {
  formatDuration,
  plateStatus,
  sameParts,
  sortPlates,
  toAssignmentMap,
  unplacedQuantity,
} from "./model";

const part = (id: number, quantity: number) => ({ id, quantity, name: `P${id}`, epic: "E", ticket: "" }) as Part;
const job = (id: number, kind: "arrange" | "cam", status: PlatesJob["status"], extra: Partial<PlatesJob> = {}): PlatesJob => ({
  id,
  kind,
  status,
  queue_position: 0,
  ...extra,
});

describe("unplacedQuantity", () => {
  test("ignores saved assignments the server already subtracted", () => {
    const saved = { 10: { 1: 2 } };
    expect(unplacedQuantity(part(1, 3), saved, { 10: { 1: 2 } })).toBe(3);
  });

  test("subtracts unsaved additions and returns unsaved removals", () => {
    const saved = { 10: { 1: 2 } };
    expect(unplacedQuantity(part(1, 3), saved, { 10: { 1: 4 } })).toBe(1);
    expect(unplacedQuantity(part(1, 3), saved, { 10: {} })).toBe(5);
    expect(unplacedQuantity(part(1, 3), {}, { [-1]: { 1: 5 } })).toBe(0);
  });
});

describe("plateStatus", () => {
  test("reports empty and ready plates without jobs", () => {
    expect(plateStatus([], 0, false).stage).toBe("empty");
    expect(plateStatus([], 3, false).stage).toBe("ready");
  });

  test("follows the newest arrange and its CAM job", () => {
    expect(plateStatus([job(1, "arrange", "pending", { queue_position: 2 })], 1, false)).toMatchObject({
      stage: "arrange-queued",
      queuePosition: 2,
    });
    const arranged = job(1, "arrange", "completed", { response: { arrangement: {} } });
    expect(plateStatus([arranged], 1, false).stage).toBe("arranged");
    expect(plateStatus([arranged, job(2, "cam", "in progress")], 1, false).stage).toBe("cam-running");
    expect(plateStatus([arranged, job(2, "cam", "completed", { response: { error: "Fusion crashed" } })], 1, false).stage).toBe(
      "cam-failed"
    );
    expect(plateStatus([arranged, job(2, "cam", "completed", { response: { program_count: 1 } })], 1, false).label).toBe("Ready");
  });

  test("treats an arrange with leftover parts as failed", () => {
    const failed = job(1, "arrange", "completed", { response: { excess_parts: [{ part_id: 4, quantity: 1 }] } });
    expect(plateStatus([failed], 2, false).stage).toBe("arrange-failed");
  });

  test("asks for a new arrange once parts change", () => {
    const arranged = job(1, "arrange", "completed", { response: { arrangement: {} } });
    expect(plateStatus([arranged], 2, true).stage).toBe("ready");
  });
});

test("toAssignmentMap groups rows by plate and drops zeros", () => {
  expect(
    toAssignmentMap([
      { plate_id: 1, part_id: 5, quantity: 2 },
      { plate_id: 1, part_id: 6, quantity: 0 },
      { plate_id: 2, part_id: 5, quantity: 1 },
    ])
  ).toEqual({ 1: { 5: 2 }, 2: { 5: 1 } });
});

test("sameParts treats missing and zero quantities alike", () => {
  expect(sameParts({ 1: 2, 2: 0 }, { 1: 2 })).toBe(true);
  expect(sameParts({ 1: 2 }, { 1: 3 })).toBe(false);
});

test("sortPlates orders saved plates by name, drafts last", () => {
  const plates = [
    { id: 19, name: "Plate 10" },
    { id: -1, name: "Plate 12" },
    { id: 17, name: "Plate 2" },
  ] as Plate[];
  expect(sortPlates(plates).map((p) => p.id)).toEqual([17, 19, -1]);
});

test("formatDuration", () => {
  expect(formatDuration(2140)).toBe("35m 40s");
  expect(formatDuration(3720)).toBe("1h 2m");
});
