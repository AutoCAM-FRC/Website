import { describe, expect, test } from "vitest";
import { applies, camChoices, choiceTools, cornerKey, findProblems, holeKey, openProblems, type SheetTool, type SheetTools } from "./choices";

const tool = (name: string, diameter: number, guid = name): SheetTool => ({ tool_id: 22, tool_guid: guid, name, diameter });
const F = tool("#F", 0.257);
const N9 = tool("#9", 0.196);
const MILL = tool("Wood End Mill (0.25\")", 0.25);
const tools: SheetTools = { drills: [N9, F], endMills: [MILL], drillOptions: [N9, F] };

describe("findProblems", () => {
  test("a 0.266 in hole no drill takes and too small to spiral into needs a decision", () => {
    const problems = findProblems({ "242": { holes: [0.266, 0.266, 0.196, 0.5], corners: [] } }, tools);
    // 0.196 is drilled by #9; 0.5 is big enough for the 0.25 in end mill to spiral into (≥ 0.375).
    expect(problems).toEqual([{ key: holeKey(0.266), part_id: 242, kind: "hole", size: 0.266, count: 2, nearest: F }]);
  });

  test("corners tighter than the cutter's radius need a decision, nearly-fitting ones don't", () => {
    const problems = findProblems(
      { "7": { holes: [], corners: [{ r: 0.1, where: "inside" }, { r: 0.1244, where: "inside" }, { r: 0, where: "outline" }, { r: 0.5, where: "outline" }] } },
      tools,
    );
    expect(problems.map((p) => p.key)).toEqual([cornerKey("inside", 0.1), cornerKey("outline", 0)]);
  });

  test("the outline is judged by the contour's (largest) end mill", () => {
    const big = { ...tools, endMills: [MILL, tool("Half inch", 0.5)] };
    const problems = findProblems({ "7": { holes: [], corners: [{ r: 0.2, where: "outline" }, { r: 0.2, where: "inside" }] } }, big);
    expect(problems.map((p) => p.key)).toEqual([cornerKey("outline", 0.2)]);
  });

  test("no end mill selected: nothing to judge", () => {
    expect(findProblems({ "1": { holes: [0.1], corners: [] } }, { ...tools, endMills: [] })).toEqual([]);
  });
});

describe("choices", () => {
  const problems = findProblems({ "242": { holes: [0.266], corners: [{ r: 0.1, where: "inside" }] } }, tools);

  test("CAM waits until every problem has a choice", () => {
    expect(openProblems(problems, {}, tools)).toHaveLength(2);
    const saved = { 242: { [holeKey(0.266)]: { do: "drill" as const, tool: F } } };
    expect(openProblems(problems, saved, tools).map((p) => p.kind)).toEqual(["corner"]);
  });

  test("a chosen drill outside the sheet's libraries no longer answers", () => {
    const elsewhere = { ...F, tool_id: 99 };
    expect(applies(problems[1], { do: "drill", tool: elsewhere }, tools)).toBe(false);
    expect(applies(problems[1], { do: "skip" }, tools)).toBe(true);
  });

  test("CAM gets each answered problem with its size, and the drills it needs", () => {
    const relief = tool("#32", 0.116);
    const withRelief = { ...tools, drillOptions: [...tools.drillOptions, relief] };
    const saved = {
      242: {
        [holeKey(0.266)]: { do: "drill" as const, tool: F },
        [cornerKey("inside", 0.1)]: { do: "relief" as const, tool: relief },
      },
    };
    expect(camChoices(problems, saved, withRelief)).toEqual({
      "242": [
        { kind: "corner", where: "inside", size: 0.1, cutter: 0.25, choice: { do: "relief", tool: relief } },
        { kind: "hole", size: 0.266, choice: { do: "drill", tool: F } },
      ],
    });
    expect(choiceTools(problems, saved, withRelief)).toEqual([relief, F]);
  });
});
