/**
 * The server side of lib/machining/choices.ts: a sent sheet's tools, read from
 * its tool libraries, and the holes and corners on its parts that still need a
 * decision before CAM.
 */
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { inArray } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { Parts } from "@/lib/db/schema/cam";
import { client } from "../aws";
import { diameterOf, type LibraryTool } from "@/app/pc/[id]/[teamid]/nest/endMills";
import { findProblems, openProblems, type PartChoices, type PartFeatures, type Problem, type SheetTool, type SheetTools } from "@/lib/machining/choices";

/** What a sheet sent to CAM asked for: its machine and tools (nest.cam). */
export interface CamSelection {
  machine_id: number;
  tool_ids: number[];
  tool_items: { tool_id: number; tool_guid: string }[];
}

type LibraryEntry = LibraryTool & { guid?: string };

const isDrill = (t: LibraryEntry) => /drill/i.test(t.type ?? "");
const isEndMill = (t: LibraryEntry) => /end ?mill/i.test(t.type ?? "");

// The nest polls while a sheet waits on a choice; libraries rarely change, so
// each is read at most every half minute.
const LIBRARY_TTL_MS = 30_000;
const libraryCache = new Map<string, { at: number; data: LibraryEntry[] }>();

async function libraryTools(teamId: number, libraryId: number): Promise<LibraryEntry[]> {
  const key = `${teamId}:${libraryId}`;
  const hit = libraryCache.get(key);
  if (hit && Date.now() - hit.at < LIBRARY_TTL_MS) return hit.data;
  let data: LibraryEntry[] = [];
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: `teams/${teamId}/tools/${libraryId}` }));
    data = (JSON.parse((await object.Body?.transformToString()) ?? "{}") as { data?: LibraryEntry[] }).data ?? [];
  } catch {
    // A library without a file adds nothing.
  }
  if (libraryCache.size > 200) libraryCache.clear();
  libraryCache.set(key, { at: Date.now(), data });
  return data;
}

/** The sheet's selected drills and end mills, and every drill in its libraries. */
export async function sheetTools(teamId: number, selection: CamSelection): Promise<SheetTools> {
  const selected = new Set(selection.tool_items.map((i) => `${i.tool_id}:${i.tool_guid}`));
  const tools: SheetTools = { drills: [], endMills: [], drillOptions: [] };
  for (const libraryId of selection.tool_ids) {
    for (const entry of await libraryTools(teamId, libraryId)) {
      const diameter = diameterOf(entry);
      if (!entry.guid || diameter === null) continue;
      const tool: SheetTool = { tool_id: libraryId, tool_guid: entry.guid, name: (entry.description ?? "").trim() || `${diameter.toFixed(3)} in`, diameter };
      const chosen = selected.has(`${libraryId}:${entry.guid}`);
      if (isDrill(entry)) {
        tools.drillOptions.push(tool);
        if (chosen) tools.drills.push(tool);
      } else if (isEndMill(entry) && chosen) tools.endMills.push(tool);
    }
  }
  tools.drillOptions.sort((a, b) => a.diameter - b.diameter || a.name.localeCompare(b.name));
  return tools;
}

/** The parts' saved choices, by part id. */
export async function partChoices(tx: Transaction, partIds: number[]): Promise<Record<number, PartChoices | null>> {
  if (!partIds.length) return {};
  const rows = await tx.select({ id: Parts.id, machining: Parts.machining }).from(Parts).where(inArray(Parts.id, partIds));
  return Object.fromEntries(rows.map((r) => [r.id, (r.machining as PartChoices | null) ?? null]));
}

export interface SheetMachining {
  tools: SheetTools;
  problems: Problem[];
  choices: Record<number, PartChoices | null>;
  open: Problem[];
}

/**
 * A sheet's problems from its approved layout check. An older Runner reports
 * no features: then there is nothing to decide and CAM runs as before.
 */
export async function sheetMachining(tx: Transaction, teamId: number, selection: CamSelection, arrangement: unknown): Promise<SheetMachining | null> {
  const features = (arrangement as { features?: Record<string, PartFeatures> } | null)?.features;
  if (!features || !Object.keys(features).length) return null;
  const tools = await sheetTools(teamId, selection);
  const problems = findProblems(features, tools);
  if (!problems.length) return { tools, problems, choices: {}, open: [] };
  const choices = await partChoices(tx, [...new Set(problems.map((p) => p.part_id))]);
  return { tools, problems, choices, open: openProblems(problems, choices, tools) };
}
