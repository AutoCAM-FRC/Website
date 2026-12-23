import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { NextRequest } from "next/server";
import type { Transaction } from "@/lib/db";
import { DeletedPlates, Jobs, Machines, PartCategories, PartCategoryAssignments, Parts, PlateJobs, Plates, ToolMachines, ToolMaterials, Tools } from "@/lib/db/schema/cam";
import { Materials } from "@/lib/db/schema/core";
import { defaultSheetFor, tooBigFor } from "@/lib/nesting/sheetSize";
import {
  DEFAULT_NEST_DEFAULTS,
  NestCamPost,
  NestDefaults,
  NestEdit,
  NestLayoutPost,
  NestUnlockPost,
  NestDecidePost,
  type NestCounts,
  type NestDoc,
  type NestJobState,
  type NestLayout,
  type NestLocked,
  withLayout,
  type NestSheetDoc,
} from "@/lib/nesting/nestDoc";
import { scopeNames as scopes } from "@/lib/scopes";
import { client } from "../aws";
import { checkUserTeam, parseSchema, routeFactory, routeResponse } from "./common";
import { finishedTickets, type DeletedPlatePart } from "./deletedPlates";
import { outlineFor } from "./outlines";
import { ToolSelection, validateToolSelection } from "./jobValidation";
import { reserveAssignments } from "./pc/assignments";
import { createPlateJob } from "./plates/jobs";
import { tutorialResultReady } from "@/lib/tutorial/cachedDemo";
import { sheetMachining, sheetTools } from "./machining";
import { camChoices, choiceTools, type Choice, type PartChoices } from "@/lib/machining/choices";
import { estimateSeconds, fitPace, type CamPace } from "@/lib/nesting/eta";
import { LEASE_MS } from "./jobClaims";

/**
 * The shared nest page (app/pc/[id]/[teamid]/nest): every viewer sees the same
 * sheets, settings and finished layouts. See lib/nesting/nestDoc.ts for the
 * formats. Sheets are plates with `plates.nest` set; empty sheets aren't saved.
 */

export interface CategoryNest {
  /** Bumped by every edit; an edit based on an older version is refused. */
  version: number;
  /** Bumped by every saved change, edits and shared layouts alike. */
  rev: number;
  defaults: NestDefaults;
  held: NestCounts;
  group_order: string[];
}

export interface PlateNest {
  key: string;
  position: number;
  origin: "nest" | "api";
  auto: boolean;
  mill_id: string | null;
  edge: number | null;
  spacing: number | null;
  pins: NestCounts;
  layout?: NestLayout | null;
  /** Earlier layouts, newest first (see NestSheetDoc.layouts). */
  layouts?: NestLayout[] | null;
  locked?: NestLocked | null;
  cam?: { machine_id: number; tool_ids: number[]; tool_items: { tool_id: number; tool_guid: string }[]; requested_at: string } | null;
}

type Plate = typeof Plates.$inferSelect;
type Category = typeof PartCategories.$inferSelect;

export const MAX_LAYOUT_BYTES = 400_000;

export function categoryNest(raw: unknown): CategoryNest {
  const value = (raw ?? {}) as Partial<CategoryNest>;
  const defaults = NestDefaults.safeParse(value.defaults);
  return {
    version: Number.isInteger(value.version) ? value.version! : 0,
    rev: Number.isInteger(value.rev) ? value.rev! : 0,
    defaults: defaults.success ? defaults.data : DEFAULT_NEST_DEFAULTS,
    held: value.held && typeof value.held === "object" ? value.held : {},
    group_order: Array.isArray(value.group_order) ? value.group_order.filter((g) => typeof g === "string") : [],
  };
}

export const plateNest = (plate: Plate) => plate.nest as PlateNest;

async function lockCategory(tx: Transaction, authType: Parameters<typeof checkUserTeam>[1], id: number | null) {
  if (!id) throw routeResponse(422);
  await tx.select().from(PartCategories).where(eq(PartCategories.id, id)).for("update");
  const category = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, id) });
  if (!category) throw routeResponse(404);
  await checkUserTeam(tx, authType, category.team_id);
  return category;
}

export async function saveCategory(tx: Transaction, category: Category, state: CategoryNest, edited: boolean) {
  const next = { ...state, version: state.version + (edited ? 1 : 0), rev: state.rev + 1 };
  await tx.update(PartCategories).set({ nest: next }).where(eq(PartCategories.id, category.id));
  return next;
}

export const nestPlates = (tx: Transaction, categoryId: number, forUpdate = false) => {
  const query = tx.select().from(Plates).where(and(eq(Plates.category_id, categoryId), isNotNull(Plates.nest)));
  return forUpdate ? query.for("update") : query;
};

function jobState(job: typeof Jobs.$inferSelect | undefined): NestJobState | null {
  if (!job) return null;
  const error = (job.response as { error?: unknown } | null)?.error;
  return {
    id: job.id,
    // The tour's saved results count as running for a moment, like a real job.
    status: job.response === null || !tutorialResultReady(job.payload) ? (job.claimed_by || job.response !== null ? "running" : "queued") : typeof error === "string" ? "failed" : "done",
    message: typeof error === "string" ? error : null,
  };
}

// The Runner renews a job's lease every 20 s while it works, so the last
// expiry, less one lease, is about when it finished.
const camSeconds = sql<number>`((${Jobs.payload}->'_claim'->>'expires_at')::bigint / 1000.0 - ${LEASE_MS / 1000} - extract(epoch from ${Jobs.created_at}::timestamptz))::float8`;
const camParts = sql<number>`coalesce(jsonb_array_length(${Jobs.payload}->'arrangement'->'placements'), 0)::int`;

/** How fast CAM has been for this team lately (everyone's, until it has a few jobs of its own). */
async function camPace(tx: Transaction, teamId: number): Promise<CamPace> {
  const recent = (team: boolean) =>
    tx
      .select({ parts: camParts, seconds: camSeconds })
      .from(Jobs)
      .where(
        and(
          eq(Jobs.kind, "plate:cam"),
          isNotNull(Jobs.response),
          sql`not (${Jobs.response} ? 'error')`,
          sql`${Jobs.payload} ? '_claim'`,
          team ? eq(Jobs.team_id, teamId) : undefined,
        ),
      )
      .orderBy(desc(Jobs.id))
      .limit(20);
  const own = await recent(true);
  return fitPace(own.length >= 3 ? own : await recent(false));
}

/** Give each running CAM job how long it should take and how long it has been going. */
async function addEtas(tx: Transaction, teamId: number, sheets: NestSheetDoc[]) {
  const going = sheets.map((s) => s.camJob).filter((j): j is NestJobState => !!j && (j.status === "queued" || j.status === "running"));
  if (!going.length) return;
  const pace = await camPace(tx, teamId);
  const rows = await tx
    .select({ id: Jobs.id, parts: camParts, elapsed: sql<number>`extract(epoch from (localtimestamp - ${Jobs.created_at}))::float8` })
    .from(Jobs)
    .where(inArray(Jobs.id, going.map((j) => j.id)));
  for (const row of rows) {
    const job = going.find((j) => j.id === row.id)!;
    job.eta = { expected: estimateSeconds(pace, row.parts), elapsed: Math.max(0, Math.round(row.elapsed)) };
  }
}

/** Each plate's latest arrange and CAM job. */
async function latestJobs(tx: Transaction, plateIds: number[]) {
  const rows = plateIds.length
    ? await tx
        .select({ plate_id: PlateJobs.plate_id, job: Jobs })
        .from(PlateJobs)
        .innerJoin(Jobs, eq(PlateJobs.job_id, Jobs.id))
        .where(inArray(PlateJobs.plate_id, plateIds))
        .orderBy(desc(Jobs.id))
    : [];
  const latest = new Map<number, { arrange?: typeof Jobs.$inferSelect; cam?: typeof Jobs.$inferSelect }>();
  for (const { plate_id, job } of rows) {
    const entry = latest.get(plate_id) ?? {};
    if (job.kind === "plate:arrange" && !entry.arrange) entry.arrange = job;
    if (job.kind === "plate:cam" && !entry.cam) entry.cam = job;
    latest.set(plate_id, entry);
  }
  return latest;
}

/**
 * Queue CAM for a sent sheet once the Runner has approved its layout. Safe to
 * call any time: it does nothing unless CAM was asked for, the latest arrange
 * job succeeded, and no CAM job has been queued since. Returns the queueing
 * response when it tried, else null.
 */
export async function advanceNestCam(tx: Transaction, plateId: number) {
  const plate = await tx.query.Plates.findFirst({ where: eq(Plates.id, plateId), with: { category: true } });
  const nest = plate?.nest as PlateNest | null | undefined;
  if (!plate || !nest?.locked || !nest.cam) return null;
  const { arrange, cam } = (await latestJobs(tx, [plateId])).get(plateId) ?? {};
  // The response itself, not how it shows: a saved tour result counts as soon as it exists.
  if (!arrange || arrange.response === null || typeof (arrange.response as { error?: unknown }).error === "string") return null;
  if (cam && cam.id > arrange.id) return null;
  const { machine_id, tool_ids, tool_items } = nest.cam;
  // Holes and corners the tools can't cut as drawn wait for a choice; answered ones go to CAM.
  const machining = await sheetMachining(tx, plate.category.team_id, nest.cam, (arrange.response as { arrangement?: unknown }).arrangement);
  if (machining?.open.length) return null;
  const extra = machining ? choiceTools(machining.problems, machining.choices, machining.tools) : [];
  const items = [...tool_items];
  for (const t of extra) if (!items.some((i) => i.tool_id === t.tool_id && i.tool_guid === t.tool_guid)) items.push({ tool_id: t.tool_id, tool_guid: t.tool_guid });
  const choices = machining ? camChoices(machining.problems, machining.choices, machining.tools) : undefined;
  return createPlateJob(tx, {}, plate, { type: "cam", arrange_job_id: arrange.id, machine_id, tool_ids, tool_items: items }, choices);
}

/**
 * The machines that cut this category's material: plate machines whose tool
 * libraries carry it, or every plate machine when none is linked.
 */
export async function materialMachines(tx: Transaction, category: Pick<Category, "team_id" | "material">) {
  const plateMachines = await tx
    .select()
    .from(Machines)
    .where(and(eq(Machines.team_id, category.team_id), eq(Machines.can_run_plates, true)));
  const linked = await tx
    .selectDistinct({ id: ToolMachines.machine_id })
    .from(ToolMachines)
    .innerJoin(ToolMaterials, eq(ToolMaterials.tool_id, ToolMachines.tool_id))
    .innerJoin(Materials, eq(Materials.id, ToolMaterials.material_id))
    .where(and(eq(Materials.team_id, category.team_id), eq(Materials.name, category.material)));
  const ids = new Set(linked.map((r) => r.id));
  const forMaterial = plateMachines.filter((m) => ids.has(m.id));
  return forMaterial.length ? forMaterial : plateMachines;
}

export async function loadDoc(tx: Transaction, category: Category): Promise<NestDoc> {
  const state = categoryNest(category.nest);
  const plates = (await nestPlates(tx, category.id)).sort((a, b) => plateNest(a).position - plateNest(b).position || a.id - b.id);
  const jobs = await latestJobs(tx, plates.map((p) => p.id));
  const sheets = plates.map((plate): NestSheetDoc => {
    const nest = plateNest(plate);
    const latest = jobs.get(plate.id);
    return {
      plate_id: plate.id,
      key: nest.key,
      name: plate.name,
      origin: nest.origin ?? "nest",
      length: plate.length,
      width: plate.width,
      auto: nest.auto,
      mill_id: nest.mill_id ?? null,
      edge: nest.edge ?? null,
      spacing: nest.spacing ?? null,
      pins: nest.pins ?? {},
      layout: nest.layout ?? null,
      layouts: nest.layouts ?? [],
      locked: nest.locked ?? null,
      camRequested: !!nest.cam,
      arrange: nest.locked ? jobState(latest?.arrange) : null,
      // Only CAM of the current layout: one from before an unlock doesn't count.
      camJob: nest.locked && latest?.cam && (!latest.arrange || latest.cam.id > latest.arrange.id) ? jobState(latest.cam) : null,
    };
  });
  // A sent sheet whose layout passed but whose CAM waits: the holes and corners it waits on.
  for (const [i, sheet] of sheets.entries()) {
    const nest = plateNest(plates[i]);
    const arrange = jobs.get(plates[i].id)?.arrange;
    if (!nest.locked || !nest.cam || sheet.camJob || sheet.arrange?.status !== "done" || !arrange) continue;
    const machining = await sheetMachining(tx, category.team_id, nest.cam, (arrange.response as { arrangement?: unknown } | null)?.arrangement);
    if (machining?.open.length) sheet.decisions = { open: machining.open, drills: machining.tools.drillOptions };
  }
  await addEtas(tx, category.team_id, sheets);
  const decisionsKey = sheets.map((s) => s.decisions?.open.map((p) => `${p.part_id}${p.key}`).join("+") ?? "").join(",");
  const jobsKey = sheets.map((s) => `${s.arrange?.id}${s.arrange?.status}${s.camJob?.id}${s.camJob?.status}`).join(",") + (decisionsKey.replace(/,/g, "") ? `:${decisionsKey}` : "");
  const parts = await tx.select({ id: Parts.id, quantity: Parts.quantity }).from(Parts).where(eq(Parts.category_id, category.id));
  const available = Object.fromEntries(parts.map((p) => [String(p.id), p.quantity]));
  const partsKey = parts.map((p) => `${p.id}=${p.quantity}`).join(",");
  return {
    version: state.version,
    rev: `${state.rev}:${jobsKey}:${partsKey}`,
    available,
    defaults: state.defaults,
    held: state.held,
    group_order: state.group_order,
    sheets,
    default_sheet: defaultSheetFor(await materialMachines(tx, category)),
  };
}

/** Return a plate's parts to unplaced, then remove it and its jobs (and their files). */
async function dropSheet(tx: Transaction, plate: Plate) {
  await reserveAssignments(tx, plate.id, plate.category_id, [], true);
  const links = await tx.select({ job: Jobs }).from(PlateJobs).innerJoin(Jobs, eq(PlateJobs.job_id, Jobs.id)).where(eq(PlateJobs.plate_id, plate.id));
  if (links.length) {
    await tx.delete(PlateJobs).where(eq(PlateJobs.plate_id, plate.id));
    await tx.delete(Jobs).where(inArray(Jobs.id, links.map((l) => l.job.id)));
  }
  await tx.delete(Plates).where(eq(Plates.id, plate.id));
  for (const { job } of links)
    await client.send(new DeleteObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: `teams/${job.team_id}/jobs/${job.id}` })).catch(() => {});
}

async function activeJob(tx: Transaction, plateId: number) {
  const [row] = await tx.select({ id: Jobs.id }).from(PlateJobs).innerJoin(Jobs, eq(PlateJobs.job_id, Jobs.id)).where(and(eq(PlateJobs.plate_id, plateId), isNull(Jobs.response))).limit(1);
  return !!row;
}

/** GET /api/pc/{id}/nest[?rev=…]: the shared nest; 204 when nothing changed since `rev`. */
export const GET = routeFactory(async (req: NextRequest, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const category = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, id) });
  if (!category) return routeResponse(404);
  await checkUserTeam(tx, authType, category.team_id);
  // A sent sheet whose layout the Runner approved gets its CAM job, even if no runner-side hook did it.
  for (const plate of await nestPlates(tx, id)) {
    const nest = plateNest(plate);
    if (nest.locked && nest.cam) await advanceNestCam(tx, plate.id);
  }
  const doc = await loadDoc(tx, category);
  if (req.nextUrl.searchParams.get("rev") === doc.rev) return routeResponse(204);
  return routeResponse(200, doc);
}, { user: {}, apiKey: { scopes: [scopes.pc.read] } });

/**
 * PUT /api/pc/{id}/nest: save the nest as edited. Sheets without a plate_id
 * become plates; saved sheets left out are removed and their parts go back to
 * unplaced. Refused (409, with the saved nest) if someone saved first.
 */
export const PUT = routeFactory(async (req, authType, tx, id) => {
  const category = await lockCategory(tx, authType, id);
  const body = await parseSchema(await req.json(), NestEdit);
  const state = categoryNest(category.nest);
  if (body.version !== state.version)
    return routeResponse(409, { message: "Someone else changed this nest at the same time; showing their version.", nest: await loadDoc(tx, category) });

  const existing = new Map((await nestPlates(tx, category.id, true)).map((p) => [p.id, p]));
  const kept = new Set<number>();
  for (const [position, sheet] of body.sheets.entries()) {
    const own = { key: sheet.key, auto: sheet.auto, mill_id: sheet.mill_id, edge: sheet.edge, spacing: sheet.spacing, pins: sheet.pins };
    if (sheet.plate_id) {
      const plate = existing.get(sheet.plate_id);
      if (!plate) throw routeResponse(409, { message: "A sheet was removed by someone else.", nest: await loadDoc(tx, category) });
      kept.add(plate.id);
      const nest = plateNest(plate);
      // A sent sheet keeps its size and settings; only its place in the order changes.
      const next = nest.locked ? { ...nest, position } : { ...nest, ...own, position };
      await tx
        .update(Plates)
        .set(nest.locked ? { nest: next } : { nest: next, length: sheet.length, width: sheet.width })
        .where(eq(Plates.id, plate.id));
    } else {
      const nest: PlateNest = { ...own, position, origin: "nest", layout: null, locked: null, cam: null };
      await tx.insert(Plates).values({
        name: `Nest sheet ${sheet.key}`,
        length: sheet.length,
        width: sheet.width,
        true_depth: category.thickness,
        category_id: category.id,
        nest,
      });
    }
  }
  for (const plate of existing.values()) {
    if (kept.has(plate.id)) continue;
    if (await activeJob(tx, plate.id))
      throw routeResponse(409, { message: "That sheet is with the Runner right now; delete it once its job finishes.", nest: await loadDoc(tx, category) });
    await dropSheet(tx, plate);
  }
  await saveCategory(tx, category, { ...state, defaults: body.defaults, held: body.held, group_order: body.group_order }, true);
  const saved = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, category.id) });
  return routeResponse(200, await loadDoc(tx, saved!));
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.plates.write] } });

/**
 * POST /api/pc/{id}/nest/layouts: share finished sheet layouts. The first
 * layout saved for a signature stays, so every browser ends up showing it.
 */
export const PostLayouts = routeFactory(async (req, authType, tx, id) => {
  const category = await lockCategory(tx, authType, id);
  const body = await parseSchema(await req.json(), NestLayoutPost);
  const plates = new Map((await nestPlates(tx, category.id, true)).map((p) => [p.id, p]));
  let changed = false;
  for (const entry of body.entries) {
    const plate = plates.get(entry.plate_id);
    if (!plate) continue;
    const nest = plateNest(plate);
    if (nest.locked || nest.layout?.signature === entry.signature) continue;
    if (JSON.stringify(entry.settled ?? null).length > MAX_LAYOUT_BYTES) return routeResponse(413, { message: "Layout too large" });
    const next = withLayout(nest, { signature: entry.signature, settled: entry.settled });
    await tx.update(Plates).set({ nest: next }).where(eq(Plates.id, plate.id));
    plate.nest = next;
    changed = true;
  }
  if (changed) await saveCategory(tx, category, categoryNest(category.nest), false);
  return routeResponse(204);
}, { user: {}, apiKey: { scopes: [scopes.plates.write] } });

/**
 * POST /api/pc/{id}/nest/cam: send a saved sheet to CAM as laid out. Its parts
 * are assigned to its plate, its layout is locked, and an arrange job carries
 * the layout to the Runner; CAM is queued once the Runner approves it.
 */
export const PostCam = routeFactory(async (req, authType, tx, id) => {
  const category = await lockCategory(tx, authType, id);
  const raw = await req.json();
  const body = await parseSchema(raw, NestCamPost);
  const selection = await parseSchema(raw, ToolSelection);
  const [plate] = await tx.select().from(Plates).where(and(eq(Plates.id, body.plate_id), eq(Plates.category_id, category.id), isNotNull(Plates.nest))).for("update");
  if (!plate) return routeResponse(404, { message: "Save this sheet before sending it to CAM." });
  const nest = plateNest(plate);
  if (nest.locked) return routeResponse(409, { message: "This sheet is already sent to CAM." });
  if (await activeJob(tx, plate.id)) return routeResponse(409, { message: "This sheet already has a job running." });
  await validateToolSelection(tx, category.team_id, selection, category.material);
  const [machine] = await tx.select().from(Machines).where(and(eq(Machines.id, selection.machine_id), eq(Machines.team_id, category.team_id)));
  const tooBig = machine ? tooBigFor({ length: plate.length, width: plate.width }, machine) : null;
  if (tooBig) return routeResponse(409, { message: tooBig });

  // Instances are numbered as the Runner numbers them: by part id, each repeated by its count.
  const counts = new Map<number, number>();
  for (const p of body.placed) counts.set(p.partId, (counts.get(p.partId) ?? 0) + 1);
  const assignments = [...counts].sort(([a], [b]) => a - b).map(([part_id, quantity]) => ({ part_id, quantity }));
  const next = new Map<number, number>();
  let start = 0;
  for (const { part_id, quantity } of assignments) {
    next.set(part_id, start);
    start += quantity;
  }
  const placements = body.placed.map((p) => {
    const index = next.get(p.partId)!;
    next.set(p.partId, index + 1);
    return { index, x: p.tx, y: p.ty, angle: p.angle };
  });

  await reserveAssignments(tx, plate.id, category.id, assignments, true);
  const locked: NestLocked = {
    at: new Date().toISOString(),
    margins: body.margins,
    counts: Object.fromEntries(assignments.map((a) => [String(a.part_id), a.quantity])),
    placed: body.placed,
  };
  await tx
    .update(Plates)
    .set({ nest: { ...nest, locked, cam: { ...selection, requested_at: locked.at } } })
    .where(eq(Plates.id, plate.id));
  const withCategory = await tx.query.Plates.findFirst({ where: eq(Plates.id, plate.id), with: { category: true } });
  const queued = await createPlateJob(tx, authType, withCategory!, {
    type: "arrange",
    layout: { frame: body.margins.edge, spacing: body.margins.spacing, placements },
  });
  // Any refusal undoes the lock and the assignments with the transaction.
  if (queued.status !== 201) throw queued;
  // A layout check that is already answered (the tour's saved result) goes straight on to CAM.
  const camQueued = await advanceNestCam(tx, plate.id);
  if (camQueued && camQueued.status !== 201) throw camQueued;
  await saveCategory(tx, category, categoryNest(category.nest), true);
  const saved = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, category.id) });
  return routeResponse(201, await loadDoc(tx, saved!));
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.jobs.create] } });

/**
 * POST /api/pc/{id}/nest/decide: what to do with a hole or corner size on a
 * part, saved on the part for every sheet it goes on: one answer, or several
 * together, all saved or none. A drill is looked up in its library, so its
 * name and size are the library's. Sheets waiting on nothing else then go to CAM.
 */
export const PostDecide = routeFactory(async (req, authType, tx, id) => {
  const category = await lockCategory(tx, authType, id);
  const body = await parseSchema(await req.json(), NestDecidePost);
  const answers = "answers" in body ? body.answers : [body];
  // Any refusal throws, which rolls back the answers already written.
  const machiningOf = new Map<number, PartChoices>();
  for (const answer of answers) {
    if (!machiningOf.has(answer.part_id)) {
      const [part] = await tx.select().from(Parts).where(and(eq(Parts.id, answer.part_id), eq(Parts.category_id, category.id))).for("update");
      if (!part) throw routeResponse(404, { message: "That part isn't in this material." });
      machiningOf.set(part.id, { ...((part.machining as PartChoices | null) ?? {}) });
    }
    const hole = answer.key.startsWith("hole:");
    const choice = answer.choice;
    if (choice && (hole ? !["drill", "skip"].includes(choice.do) : !["keep", "relief", "dogbone"].includes(choice.do)))
      throw routeResponse(422, { message: hole ? "A hole is drilled or skipped." : "A corner is kept, relief-drilled or dogboned." });
    let saved: Choice | null = null;
    if (choice && "tool" in choice) {
      const [library] = await tx.select({ id: Tools.id }).from(Tools).where(and(eq(Tools.id, choice.tool.tool_id), eq(Tools.team_id, category.team_id)));
      const drill = library ? (await sheetTools(category.team_id, { machine_id: 0, tool_ids: [library.id], tool_items: [] })).drillOptions.find((t) => t.tool_guid === choice.tool.tool_guid) : undefined;
      if (!drill) throw routeResponse(422, { message: "Pick a drill from this sheet's tool libraries." });
      saved = { do: choice.do, tool: drill } as Choice;
    } else if (choice) saved = { do: choice.do } as Choice;
    const machining = machiningOf.get(answer.part_id)!;
    if (saved) machining[answer.key] = saved;
    else delete machining[answer.key];
  }
  for (const [partId, machining] of machiningOf)
    await tx.update(Parts).set({ machining: Object.keys(machining).length ? machining : null }).where(eq(Parts.id, partId));
  for (const plate of await nestPlates(tx, category.id)) {
    const nest = plateNest(plate);
    if (nest.locked && nest.cam) await advanceNestCam(tx, plate.id);
  }
  await saveCategory(tx, category, categoryNest(category.nest), true);
  const reloaded = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, category.id) });
  return routeResponse(200, await loadDoc(tx, reloaded!));
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.plates.write] } });

/** POST /api/pc/{id}/nest/unlock: a sent sheet nests again; its parts go back to unplaced. Its jobs stay as history. */
export const PostUnlock = routeFactory(async (req, authType, tx, id) => {
  const category = await lockCategory(tx, authType, id);
  const body = await parseSchema(await req.json(), NestUnlockPost);
  const [plate] = await tx.select().from(Plates).where(and(eq(Plates.id, body.plate_id), eq(Plates.category_id, category.id), isNotNull(Plates.nest))).for("update");
  if (!plate) return routeResponse(404);
  if (await activeJob(tx, plate.id)) return routeResponse(409, { message: "Wait for this sheet's job to finish." });
  await reserveAssignments(tx, plate.id, category.id, [], true);
  // The sheet keeps its layouts: if nothing changed while it was locked, the
  // nest finds the same job for it, and every sheet keeps its layout.
  await tx.update(Plates).set({ nest: { ...plateNest(plate), locked: null, cam: null } }).where(eq(Plates.id, plate.id));
  await saveCategory(tx, category, categoryNest(category.nest), true);
  const saved = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, category.id) });
  return routeResponse(200, await loadDoc(tx, saved!));
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.plates.write] } });

/**
 * POST /api/pc/{id}/nest/finish: a sent sheet was cut, so delete it. Its
 * copies count as made (they don't go back to unplaced). A part with nothing
 * left to make, unplaced or on another plate, is deleted too; others keep
 * their count left. The sheet is kept in deleted_plates for the Jira connector.
 */
export const PostFinish = routeFactory(async (req, authType, tx, id) => {
  const category = await lockCategory(tx, authType, id);
  const body = await parseSchema(await req.json(), NestUnlockPost);
  const [plate] = await tx.select().from(Plates).where(and(eq(Plates.id, body.plate_id), eq(Plates.category_id, category.id), isNotNull(Plates.nest))).for("update");
  if (!plate) return routeResponse(404);
  if (!plateNest(plate).locked) return routeResponse(409, { message: "Send this sheet to CAM before deleting it as cut." });
  if (await activeJob(tx, plate.id)) return routeResponse(409, { message: "Wait for this sheet's job to finish." });
  const { arrange, cam } = (await latestJobs(tx, [plate.id])).get(plate.id) ?? {};
  const camJob = cam && (!arrange || cam.id > arrange.id) ? cam : undefined;
  if (jobState(camJob)?.status !== "done") return routeResponse(409, { message: "This sheet's CAM isn't done yet." });

  const onSheet = await tx
    .select({ part: Parts, made: PartCategoryAssignments.quantity })
    .from(PartCategoryAssignments)
    .innerJoin(Parts, eq(PartCategoryAssignments.part_id, Parts.id))
    .where(eq(PartCategoryAssignments.plate_id, plate.id))
    .orderBy(Parts.id)
    .for("update", { of: Parts });
  // Made: off this plate without going back to unplaced.
  await tx.delete(PartCategoryAssignments).where(eq(PartCategoryAssignments.plate_id, plate.id));

  const parts: DeletedPlatePart[] = [];
  for (const { part, made } of onSheet) {
    const [{ elsewhere }] = await tx
      .select({ elsewhere: sql<number>`coalesce(sum(${PartCategoryAssignments.quantity}), 0)::int` })
      .from(PartCategoryAssignments)
      .where(and(eq(PartCategoryAssignments.part_id, part.id), ne(PartCategoryAssignments.plate_id, plate.id)));
    const left = part.quantity + elsewhere;
    parts.push({
      part_id: part.id,
      name: part.name,
      epic: part.epic,
      ticket: part.ticket,
      made,
      original_quantity: part.original_quantity,
      left,
      done: left === 0,
    });
  }
  const done = parts.filter((p) => p.done).map((p) => p.part_id);
  if (done.length) await tx.delete(Parts).where(inArray(Parts.id, done));

  const tickets = [...new Set(parts.map((p) => p.ticket).filter(Boolean))].sort();
  const finished = await finishedTickets(tx, category.team_id, tickets);
  // Kept for a restore: the plate's jobs (unlinked below, not deleted) and the part shapes to draw it.
  const jobIds = (await tx.select({ id: PlateJobs.job_id }).from(PlateJobs).where(eq(PlateJobs.plate_id, plate.id))).map((r) => r.id);
  const outlines = (
    await Promise.all(onSheet.map(({ part }) => outlineFor(part, category.team_id).catch(() => null)))
  ).filter((o) => o && "outer" in o);
  await tx.insert(DeletedPlates).values({
    team_id: category.team_id,
    deleted_by: authType.userId ?? null,
    plate_id: plate.id,
    name: plate.name,
    width: plate.width,
    length: plate.length,
    true_depth: plate.true_depth,
    category_id: category.id,
    material: category.material,
    thickness: category.thickness,
    cam_job_id: camJob!.id,
    parts,
    tickets: tickets.map((ticket) => ({ ticket, done: finished.has(ticket) })),
    nest: plate.nest,
    job_ids: jobIds,
    outlines,
  });

  // The plate goes; its jobs, CAM bundle and the deleted parts' files stay, so it can be restored.
  await tx.delete(PlateJobs).where(eq(PlateJobs.plate_id, plate.id));
  await tx.delete(Plates).where(eq(Plates.id, plate.id));
  const state = categoryNest(category.nest);
  const held = Object.fromEntries(Object.entries(state.held).filter(([partId]) => !done.includes(Number(partId))));
  await saveCategory(tx, category, { ...state, held }, true);
  const saved = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, category.id) });
  return routeResponse(200, await loadDoc(tx, saved!));
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.plates.write] } });

/**
 * POST /api/deleted-plates/{id}/restore: undo a deletion. The sheet comes back
 * as it was, its parts on it (deleted ones are made again, same ids); if its
 * CAM job is gone, it comes back unlocked with its parts unplaced instead.
 */
export const PostRestore = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const [row] = await tx.select().from(DeletedPlates).where(eq(DeletedPlates.id, id)).for("update");
  if (!row) return routeResponse(404);
  await checkUserTeam(tx, authType, row.team_id);
  if (row.restored_at) return routeResponse(409, { message: "This sheet is already restored." });
  if (!row.nest) return routeResponse(409, { message: "This sheet was deleted before restoring was possible." });
  const category = await lockCategory(tx, authType, row.category_id);

  // Its copies go back to unplaced first; the lock below puts them on the sheet.
  const parts = row.parts as DeletedPlatePart[];
  const existing = new Set(
    parts.length
      ? (await tx.select({ id: Parts.id }).from(Parts).where(inArray(Parts.id, parts.map((p) => p.part_id))).for("update")).map((r) => r.id)
      : [],
  );
  for (const p of parts) {
    if (existing.has(p.part_id))
      await tx.update(Parts).set({ quantity: sql`${Parts.quantity} + ${p.made}` }).where(eq(Parts.id, p.part_id));
    else
      await tx
        .insert(Parts)
        .overridingSystemValue()
        .values({ id: p.part_id, name: p.name, epic: p.epic, ticket: p.ticket, quantity: p.made, original_quantity: p.original_quantity, category_id: category.id });
  }

  const jobIds = (row.job_ids as number[] | null) ?? [];
  const jobs = jobIds.length ? await tx.select({ id: Jobs.id }).from(Jobs).where(inArray(Jobs.id, jobIds)) : [];
  const nest = row.nest as PlateNest;
  const keepsCam = !!nest.locked && row.cam_job_id !== null && jobs.some((j) => j.id === row.cam_job_id);
  await tx
    .insert(Plates)
    .overridingSystemValue()
    .values({
      id: row.plate_id,
      name: row.name,
      width: row.width,
      length: row.length,
      true_depth: row.true_depth,
      category_id: category.id,
      nest: keepsCam ? nest : { ...nest, locked: null, cam: null, layout: null },
    });
  if (keepsCam) {
    for (const job of jobs) await tx.insert(PlateJobs).values({ job_id: job.id, plate_id: row.plate_id });
    await reserveAssignments(
      tx,
      row.plate_id,
      category.id,
      parts.filter((p) => p.made > 0).map((p) => ({ part_id: p.part_id, quantity: p.made })),
      true,
    );
  }
  await tx.update(DeletedPlates).set({ restored_at: new Date(), restored_by: authType.userId ?? null }).where(eq(DeletedPlates.id, row.id));
  await saveCategory(tx, category, categoryNest(category.nest), true);
  return routeResponse(200, { category_id: category.id, plate_id: row.plate_id, cam: keepsCam });
}, { user: { emailVerified: true } });
