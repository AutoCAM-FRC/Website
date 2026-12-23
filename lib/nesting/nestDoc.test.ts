import { describe, expect, it } from "vitest";
import { withLayout, type NestLayout } from "./nestDoc";

const L = (signature: string, settled: unknown = signature): NestLayout => ({ signature, settled });

describe("withLayout", () => {
  it("saves a first layout", () => {
    expect(withLayout({ layout: null }, L("a"))).toEqual({ layout: L("a"), layouts: [] });
  });

  it("leaves the sheet alone when the signature is already current", () => {
    const nest = { layout: L("a", "first"), layouts: [L("b")] };
    expect(withLayout(nest, L("a", "second"))).toBe(nest);
  });

  it("keeps the layout it replaces, newest first", () => {
    const nest = { layout: L("b"), layouts: [L("a")] };
    expect(withLayout(nest, L("c"))).toEqual({ layout: L("c"), layouts: [L("b"), L("a")] });
  });

  it("brings back an earlier layout for its signature instead of the new one", () => {
    // Locked and unlocked again with nothing changed: the old layout wins, so the sheet doesn't move.
    const nest = { layout: L("while-locked"), layouts: [L("before", "kept layout")] };
    expect(withLayout(nest, L("before", "fresh nest"))).toEqual({
      layout: L("before", "kept layout"),
      layouts: [L("while-locked")],
    });
  });

  it("keeps only a few earlier layouts", () => {
    let nest: { layout?: NestLayout | null; layouts?: NestLayout[] | null } = {};
    for (const s of ["a", "b", "c", "d", "e", "f", "g"]) nest = withLayout(nest, L(s));
    expect(nest.layout).toEqual(L("g"));
    expect(nest.layouts!.map((l) => l.signature)).toEqual(["f", "e", "d", "c"]);
  });

  it("reads sheets saved before earlier layouts were kept", () => {
    expect(withLayout({ layout: L("a") }, L("b"))).toEqual({ layout: L("b"), layouts: [L("a")] });
  });
});
