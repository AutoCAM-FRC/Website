/**
 * The nest run the page makes (NestStudio's sheets and order, useNestPlan's
 * narrowing), built from the saved nest. The server's pre-nest uses it, so its
 * sheet signatures match the page's and the page can reuse its layouts.
 */
import type { NestDoc } from "./nestDoc";
import { DEFAULT_MARGINS, planRun, type Counts, type NestPart, type RunInput, type RunSheet } from "@/app/pc/[id]/[teamid]/nest/engine";
import { epicGroups, groupOrder, sortGroups, UNASSIGNED } from "@/app/pc/[id]/[teamid]/nest/groupsCore";
import { spacingFor, suggestedMill, type EndMill } from "@/app/pc/[id]/[teamid]/nest/endMills";

/** The run the page would make from this nest (NestStudio's runSheets, useNestPlan's narrow). */
export function pageRun({ doc, parts, epics, mills }: { doc: NestDoc; parts: NestPart[]; epics: Map<number, string>; mills: EndMill[] }): RunInput {
  const defaults = doc.defaults;
  const millsById = new Map(mills.map((m) => [m.id, m]));
  const defaultMill = (defaults.mill_id ? millsById.get(defaults.mill_id) : null) ?? suggestedMill(mills);
  const defaultSpacing = defaults.spacing ?? (defaultMill ? spacingFor(defaultMill) : DEFAULT_MARGINS.spacing);
  const open = doc.sheets.filter((s) => !s.locked);
  const sheets: RunSheet[] = open.map((s) => {
    const mill = s.mill_id ? millsById.get(s.mill_id) : null;
    return {
      key: s.key,
      length: s.length,
      width: s.width,
      auto: s.auto,
      margins: { edge: s.edge ?? defaults.edge, spacing: s.spacing ?? (mill ? spacingFor(mill) : defaultSpacing) },
    };
  });
  const nestable = parts.filter((p) => p.demand > 0);
  const epicOf = (id: number) => epics.get(id)?.trim() || UNASSIGNED;
  const order = groupOrder(sortGroups(epicGroups(nestable, epicOf), doc.group_order));
  const pins = Object.fromEntries(open.map((s) => [s.key, s.pins as unknown as Counts]));
  const input: RunInput = { parts, order, sheets, pins, held: doc.held as unknown as Counts };
  // Sheets the quick nest leaves empty, with nothing pinned, aren't nested at all.
  const quick = planRun(input);
  const keep = input.sheets.filter((sheet, k) => quick.sheets[k].placed.length > 0 || Object.values(input.pins[sheet.key] ?? {}).some((n) => n > 0));
  return keep.length === input.sheets.length ? input : { ...input, sheets: keep };
}
