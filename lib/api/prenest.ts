/**
 * Nesting on the server, ahead of anyone opening the page. When a category's
 * parts change (the Jira connector adding tickets, say), the server waits for
 * the changes to stop, builds the same run the nest page would, runs the same
 * optimizer and saves each finished sheet as a shared layout. The page finds
 * those layouts by signature and shows them at once instead of nesting.
 *
 * The run must match the page's exactly (NestStudio + useNestPlan) or its
 * signatures won't, and the page simply nests as before. The work runs in
 * short slices so the server stays responsive. AUTOCAM_PRENEST=off turns it off.
 */
import { randomUUID } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { and, eq } from "drizzle-orm";
import db from "@/lib/db";
import type { Transaction } from "@/lib/db";
import { Materials } from "@/lib/db/schema/core";
import { PartCategories, Parts, Plates, ToolMaterials, Tools } from "@/lib/db/schema/cam";
import { withLayout, type NestDoc, type NestLayout } from "@/lib/nesting/nestDoc";
import { STANDARD_SHEET } from "@/lib/nesting/sheetSize";
import { client } from "../aws";
import { outlineFor } from "./outlines";
import { categoryNest, loadDoc, MAX_LAYOUT_BYTES, nestPlates, plateNest, saveCategory, type PlateNest } from "./nest";
import { pageRun } from "@/lib/nesting/pageRun";
import { isTiny, makeOutline, type NestPart, type RunInput } from "@/app/pc/[id]/[teamid]/nest/engine";
import { comparePlanScores, reusablePrefix, RunOptimizer, type PlanScore, type SettledSheet } from "@/app/pc/[id]/[teamid]/nest/optimize";
import { addLibraryMills, sortMills, type EndMill, type LibraryTool } from "@/app/pc/[id]/[teamid]/nest/endMills";

/** Wait this long after the last change, so a batch of new parts nests once. */
const QUIET_MS = 20_000;
/** Searches, each from its own seed; the page runs about this many at once. */
const SEEDS = 3;
const SLICE_MS = 40;

const timers = new Map<number, ReturnType<typeof setTimeout>>();
let queue: Promise<unknown> = Promise.resolve();

/** Nest this category once its parts stop changing. Safe to call often. */
export function scheduleNest(categoryId: number | null | undefined) {
  if (!categoryId || process.env.AUTOCAM_PRENEST === "off") return;
  clearTimeout(timers.get(categoryId));
  const timer = setTimeout(() => {
    timers.delete(categoryId);
    // One category at a time, so a burst of changes can't swamp the server.
    queue = queue
      .then(async () => {
        const started = Date.now();
        const sheets = await prenest(categoryId);
        if (sheets) console.info(`Nested category ${categoryId} ahead: ${sheets} sheet(s) in ${Math.round((Date.now() - started) / 100) / 10} s`);
      })
      .catch((error) => console.error(`Nesting category ${categoryId} ahead failed:`, error));
  }, QUIET_MS);
  timer.unref?.();
  timers.set(categoryId, timer);
}

const yieldToServer = () => new Promise<void>((resolve) => setImmediate(resolve));

/** The material's end mills, as the page lists them (tools.ts useEndMills). */
async function endMills(tx: Transaction, teamId: number, material: string): Promise<EndMill[]> {
  const libraries = await tx
    .selectDistinct({ id: Tools.id, name: Tools.name })
    .from(Tools)
    .innerJoin(ToolMaterials, eq(ToolMaterials.tool_id, Tools.id))
    .innerJoin(Materials, eq(Materials.id, ToolMaterials.material_id))
    .where(and(eq(Tools.team_id, teamId), eq(Materials.name, material)));
  const found = new Map<string, EndMill>();
  for (const library of libraries.sort((a, b) => a.id - b.id)) {
    try {
      const object = await client.send(new GetObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: `teams/${teamId}/tools/${library.id}` }));
      const data = (JSON.parse((await object.Body?.transformToString()) ?? "{}") as { data?: LibraryTool[] }).data ?? [];
      addLibraryMills(found, library.name, data);
    } catch {
      // A library without a file adds nothing, as on the page.
    }
  }
  return sortMills(found);
}

/** A sheet key like the page makes. */
const sheetKey = () => `s${randomUUID().replace(/-/g, "").slice(0, 10)}`;

/** What the run needs, read from the database. */
interface Snapshot {
  doc: NestDoc;
  parts: NestPart[];
  epics: Map<number, string>;
  mills: EndMill[];
  /** Layouts already shared, by signature. */
  known: Map<string, SettledSheet>;
}

async function read(categoryId: number): Promise<Snapshot | null> {
  return db.transaction(async (tx) => {
    const category = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, categoryId) });
    if (!category) return null;
    const doc = await loadDoc(tx, category);
    // The same query the page's part list comes from, so the parts are in the same order.
    const rows = await tx.query.Parts.findMany({ where: eq(Parts.category_id, categoryId) });
    const parts: NestPart[] = [];
    for (const part of rows) {
      const o = await outlineFor(part, category.team_id).catch(() => null);
      const outline = o && "outer" in o ? makeOutline(o.width, o.height, o.outer, o.holes) : null;
      parts.push({
        id: part.id,
        name: part.name,
        ticket: part.ticket,
        demand: Math.max(0, doc.available[part.id] ?? 0),
        outline,
        problem: o && "error" in o ? o.error : null,
        tiny: outline ? isTiny(outline) : false,
      });
    }
    const known = new Map<string, SettledSheet>();
    for (const sheet of doc.sheets) {
      if (sheet.locked) continue;
      for (const layout of [sheet.layout, ...(sheet.layouts ?? [])]) {
        const settled = layout?.settled as SettledSheet | undefined;
        if (layout && settled?.signature === layout.signature) known.set(layout.signature, settled);
      }
    }
    return {
      doc,
      parts,
      epics: new Map(rows.map((p) => [p.id, p.epic ?? ""])),
      mills: await endMills(tx, category.team_id, category.material),
      known,
    };
  });
}

/** Give the nest an open sheet when it has none and there are parts to place. */
async function ensureOpenSheet(categoryId: number, snapshot: Snapshot): Promise<boolean> {
  const { doc, parts } = snapshot;
  const toPlace = parts.some((p) => p.outline && p.demand - ((doc.held as Record<string, number>)[p.id] ?? 0) > 0);
  if (!toPlace || doc.sheets.some((s) => !s.locked)) return false;
  return db.transaction(async (tx) => {
    const [category] = await tx.select().from(PartCategories).where(eq(PartCategories.id, categoryId)).for("update");
    if (!category) return false;
    const plates = await nestPlates(tx, categoryId, true);
    if (plates.some((p) => !plateNest(p).locked)) return false;
    const size = doc.default_sheet ?? STANDARD_SHEET;
    const position = plates.reduce((n, p) => Math.max(n, plateNest(p).position + 1), 0);
    const key = sheetKey();
    const nest: PlateNest = {
      key, position, origin: "nest", auto: true, mill_id: null, edge: null, spacing: null, pins: {}, layout: null, locked: null, cam: null,
    };
    await tx.insert(Plates).values({
      name: `Nest sheet ${key}`, length: size.length, width: size.width, true_depth: category.thickness, category_id: categoryId, nest,
    });
    await saveCategory(tx, category, categoryNest(category.nest), true);
    return true;
  });
}

/** Run the optimizer from several seeds, a slice at a time; the best plan's sheets. */
async function optimize(run: RunInput, prefix: SettledSheet[]): Promise<readonly SettledSheet[]> {
  let best: { score: PlanScore; settled: readonly SettledSheet[] } | null = null;
  for (let seed = 0; seed < SEEDS; seed++) {
    const optimizer = new RunOptimizer(run, { seed, prefix });
    while (!optimizer.step(SLICE_MS)) await yieldToServer();
    const score = optimizer.score(optimizer.plan());
    if (!best || comparePlanScores(score, best.score) > 0) best = { score, settled: optimizer.settledForReuse() };
    await yieldToServer();
  }
  return best?.settled ?? [];
}

/** Save finished sheets as shared layouts, as the page would. */
async function share(categoryId: number, keys: string[], settled: readonly SettledSheet[]) {
  await db.transaction(async (tx) => {
    const [category] = await tx.select().from(PartCategories).where(eq(PartCategories.id, categoryId)).for("update");
    if (!category) return;
    const plates = new Map((await nestPlates(tx, categoryId, true)).map((p) => [plateNest(p).key, p]));
    let changed = false;
    for (let i = 0; i < Math.min(keys.length, settled.length); i++) {
      const plate = plates.get(keys[i]);
      if (!plate) continue;
      const nest = plateNest(plate);
      const entry: NestLayout = { signature: settled[i].signature, settled: settled[i] };
      if (nest.locked || nest.layout?.signature === entry.signature) continue;
      if (JSON.stringify(entry.settled).length > MAX_LAYOUT_BYTES) continue;
      await tx.update(Plates).set({ nest: withLayout(nest, entry) }).where(eq(Plates.id, plate.id));
      changed = true;
    }
    if (changed) await saveCategory(tx, category, categoryNest(category.nest), false);
  });
}

/** Nest a category now and share what it finds. Returns how many sheets were saved. */
export async function prenest(categoryId: number): Promise<number> {
  let snapshot = await read(categoryId);
  if (!snapshot) return 0;
  if (await ensureOpenSheet(categoryId, snapshot)) snapshot = await read(categoryId);
  if (!snapshot) return 0;
  const run = pageRun(snapshot);
  if (!run.sheets.length) return 0;
  const known = snapshot.known;
  const prefix = reusablePrefix(run, (signature) => known.get(signature));
  if (prefix.length === run.sheets.length) return 0;
  const settled = await optimize(run, prefix);
  await share(categoryId, run.sheets.map((s) => s.key), settled);
  return settled.length;
}
