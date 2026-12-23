/**
 * Holes and inside corners the sheet's tools can't cut as drawn, and what the
 * team chose to do about each. The Runner's layout check reports every part's
 * round holes and inside corners (`arrangement.features`); these rules check
 * them against the sheet's drills and end mills the way the Runner's CAM will:
 *
 * - A drill takes a hole within ±0.003 in of its own size.
 * - The pocket reaches a hole by spiralling in, which needs the hole to be at
 *   least 1.5 × the end mill (Fusion's smallest helix is half the cutter).
 *   A smaller hole no drill takes is left uncut and CAM fails.
 * - A cutter cuts an inside corner no tighter than its own radius: the
 *   pocket's (smallest) end mill inside the part, the contour's (largest) on
 *   its outline. A tighter corner comes out rounded to the cutter.
 *
 * Choices are saved on the part by size, so a part answered once is answered
 * on every sheet it goes on.
 */

export const DRILL_MATCH = 0.003;
/** A hole the pocket can spiral into is at least this many end mill diameters. */
export const HELIX_HOLE = 1.5;
/** A corner this much tighter than the cutter's radius still counts as fitting. */
export const CORNER_SLACK = 0.002;

export type CornerWhere = "inside" | "outline";

/** One part's report from the layout check (inches). */
export interface PartFeatures {
  holes: number[];
  corners: { r: number; where: CornerWhere }[];
}

/** A tool from the sheet's libraries. */
export interface SheetTool {
  /** Library (Tools row) id and the tool's guid in it: what CAM's tool_items carry. */
  tool_id: number;
  tool_guid: string;
  name: string;
  /** Inches. */
  diameter: number;
}

export interface SheetTools {
  /** Drills and end mills selected for this sheet's CAM. */
  drills: SheetTool[];
  endMills: SheetTool[];
  /** Every drill in the sheet's libraries: what a hole or a corner relief may be given. */
  drillOptions: SheetTool[];
}

export type HoleChoice = { do: "drill"; tool: SheetTool } | { do: "skip" };
export type CornerChoice = { do: "keep" } | { do: "relief"; tool: SheetTool } | { do: "dogbone" };
export type Choice = HoleChoice | CornerChoice;
/** A part's saved choices (parts.machining), by problem key. */
export type PartChoices = Record<string, Choice>;

export type Problem =
  | { key: string; part_id: number; kind: "hole"; size: number; count: number; nearest: SheetTool | null }
  | { key: string; part_id: number; kind: "corner"; where: CornerWhere; size: number; count: number; cutter: number };

const sizeKey = (n: number) => n.toFixed(3);
export const holeKey = (d: number) => `hole:${sizeKey(d)}`;
export const cornerKey = (where: CornerWhere, r: number) => `corner:${where}:${sizeKey(r)}`;

/** The drill closest in size to `d`, for a hint. */
function nearestDrill(d: number, drills: SheetTool[]): SheetTool | null {
  return drills.reduce<SheetTool | null>((best, t) => (!best || Math.abs(t.diameter - d) < Math.abs(best.diameter - d) ? t : best), null);
}

/** What on these parts the sheet's tools can't cut as drawn, one entry per part and size. */
export function findProblems(features: Record<string, PartFeatures>, tools: SheetTools): Problem[] {
  const mills = tools.endMills.map((t) => t.diameter);
  if (!mills.length) return [];
  const smallest = Math.min(...mills);
  const largest = Math.max(...mills);
  const problems: Problem[] = [];
  for (const [id, part] of Object.entries(features)) {
    const part_id = Number(id);
    const holes = new Map<string, { size: number; count: number }>();
    for (const d of part.holes ?? []) {
      if (tools.drills.some((t) => Math.abs(t.diameter - d) <= DRILL_MATCH + 1e-6)) continue;
      if (d >= HELIX_HOLE * smallest - 1e-6) continue;
      const key = holeKey(d);
      holes.set(key, { size: Number(sizeKey(d)), count: (holes.get(key)?.count ?? 0) + 1 });
    }
    for (const [key, h] of holes)
      problems.push({ key, part_id, kind: "hole", size: h.size, count: h.count, nearest: nearestDrill(h.size, tools.drillOptions) });
    const corners = new Map<string, { where: CornerWhere; size: number; count: number; cutter: number }>();
    for (const c of part.corners ?? []) {
      const cutter = c.where === "outline" ? largest : smallest;
      if (c.r >= cutter / 2 - CORNER_SLACK) continue;
      const key = cornerKey(c.where, c.r);
      corners.set(key, { where: c.where, size: Number(sizeKey(c.r)), count: (corners.get(key)?.count ?? 0) + 1, cutter });
    }
    for (const [key, c] of corners) problems.push({ key, part_id, kind: "corner", ...c });
  }
  return problems.sort((a, b) => a.part_id - b.part_id || a.key.localeCompare(b.key));
}

/** Whether a saved choice still answers `problem` with these tools: a chosen drill must be in the sheet's libraries. */
export function applies(problem: Problem, choice: Choice | undefined, tools: SheetTools): boolean {
  if (!choice) return false;
  const inLibraries = (tool: SheetTool) =>
    tools.drillOptions.some((t) => t.tool_id === tool.tool_id && t.tool_guid === tool.tool_guid);
  if (problem.kind === "hole") {
    if (choice.do === "skip") return true;
    return choice.do === "drill" && inLibraries(choice.tool);
  }
  if (choice.do === "keep" || choice.do === "dogbone") return true;
  return choice.do === "relief" && inLibraries(choice.tool);
}

/** The problems no saved choice answers yet: CAM waits for these. */
export function openProblems(problems: Problem[], choices: Record<number, PartChoices | null | undefined>, tools: SheetTools): Problem[] {
  return problems.filter((p) => !applies(p, choices[p.part_id]?.[p.key], tools));
}

/**
 * What CAM is told, per part: the choice for each of its problems, with the
 * size it applies to. Only answered problems are sent; CAM waits for the rest.
 */
export function camChoices(problems: Problem[], choices: Record<number, PartChoices | null | undefined>, tools: SheetTools) {
  const out: Record<string, { kind: "hole" | "corner"; where?: CornerWhere; size: number; cutter?: number; choice: Choice }[]> = {};
  for (const p of problems) {
    const choice = choices[p.part_id]?.[p.key];
    if (!choice || !applies(p, choice, tools)) continue;
    (out[String(p.part_id)] ??= []).push(
      p.kind === "hole"
        ? { kind: "hole", size: p.size, choice }
        : { kind: "corner", where: p.where, size: p.size, cutter: p.cutter, choice },
    );
  }
  return out;
}

/** Drills a choice adds to CAM's tool list. */
export function choiceTools(problems: Problem[], choices: Record<number, PartChoices | null | undefined>, tools: SheetTools): SheetTool[] {
  const found = new Map<string, SheetTool>();
  for (const p of problems) {
    const choice = choices[p.part_id]?.[p.key];
    if (!choice || !applies(p, choice, tools)) continue;
    if (choice.do === "drill" || choice.do === "relief") found.set(`${choice.tool.tool_id}:${choice.tool.tool_guid}`, choice.tool);
  }
  return [...found.values()];
}
