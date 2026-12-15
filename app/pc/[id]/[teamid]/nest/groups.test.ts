import { describe, expect, it } from "vitest";
import { makeOutline, type NestPart } from "./engine";
import { epicGroups, groupOrder, moveId, sortGroups, splitEpic, UNASSIGNED } from "./groups";

const part = (id: number, name: string, size = 1): NestPart => ({
  id,
  name,
  ticket: "",
  demand: 1,
  outline: makeOutline(size, size, [[0, 0], [size, 0], [size, size], [0, size]], []),
  problem: null,
  tiny: false,
});

const epics: Record<number, string> = { 1: "VR25A-2200A Roller Mech", 2: "VR25A-2200A Roller Mech", 3: "VR25A-1100A Drive", 4: UNASSIGNED };
const epicOf = (id: number) => epics[id] ?? UNASSIGNED;
const parts = [part(1, "A", 2), part(2, "B", 5), part(3, "C", 3), part(4, "D", 1)];

describe("epic groups", () => {
  it("makes one group per epic, by epic name, Unassigned last, biggest part first", () => {
    const groups = epicGroups(parts, epicOf);
    expect(groups.map((g) => g.name)).toEqual(["VR25A-1100A Drive", "VR25A-2200A Roller Mech", UNASSIGNED]);
    expect(groups[1].partIds).toEqual([2, 1]);
    expect(groupOrder(groups)).toEqual([3, 2, 1, 4]);
  });

  it("splits the epic code from its name", () => {
    expect(splitEpic("VR25A-2200A Roller Mech")).toEqual({ code: "VR25A-2200A", label: "Roller Mech" });
    expect(splitEpic("Bellypan")).toEqual({ code: null, label: "Bellypan" });
    expect(splitEpic("  ")).toEqual({ code: null, label: UNASSIGNED });
  });
});

describe("stack order", () => {
  const groups = epicGroups(parts, epicOf);
  const ids = groups.map((g) => g.id);

  it("puts saved stacks first, skips unknown ones, and keeps new ones after", () => {
    const sorted = sortGroups(groups, ["epic:VR25A-2200A Roller Mech", "epic:Gone"]);
    expect(sorted.map((g) => g.name)).toEqual(["VR25A-2200A Roller Mech", "VR25A-1100A Drive", UNASSIGNED]);
    expect(sortGroups(groups, []).map((g) => g.id)).toEqual(ids);
  });

  it("moves a stack before another or to the end", () => {
    expect(moveId(ids, ids[2], ids[0])).toEqual([ids[2], ids[0], ids[1]]);
    expect(moveId(ids, ids[0], null)).toEqual([ids[1], ids[2], ids[0]]);
    expect(moveId(ids, ids[1], ids[1])).toEqual(ids);
  });
});
