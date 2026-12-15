import { and, asc, desc, eq, getTableColumns, gt, inArray, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import zod from "zod";
import type { Transaction } from "@/lib/db";
import { user } from "@/lib/db/schema/auth";
import { BoxTubes, DeletedPlates, PartCategories, Parts } from "@/lib/db/schema/cam";
import { registry } from "@/lib/openapi/registry";
import { scopeNames as scopes } from "@/lib/scopes";
import { apiKey, userSession } from "./auth";
import { teamIdFromDigest } from "../auth/server";
import { checkUserTeam, CommonAuthorization, IDPolicy, parseSchema, routeFactory, routeResponse, ValidationError } from "./common";

/**
 * Recently deleted sheets: plates that were cut and then deleted from the nest
 * page (POST /api/pc/{id}/nest/finish). The Jira connector reads them to move
 * tickets with nothing left to make on to the next column.
 */

export const DeletedPlatePart = zod.object({
  part_id: zod.number().int(),
  name: zod.string(),
  epic: zod.string(),
  ticket: zod.string(),
  /** Copies cut on this sheet. */
  made: zod.number().int(),
  original_quantity: zod.number().int(),
  /** Copies still to make after this sheet: unplaced plus on other plates. */
  left: zod.number().int(),
  /** Nothing left to make, so the part itself was deleted. */
  done: zod.boolean(),
});
export type DeletedPlatePart = zod.infer<typeof DeletedPlatePart>;

export const DeletedPlateTicket = zod.object({
  ticket: zod.string(),
  /** The team has no part or box tube left for this ticket. */
  done: zod.boolean(),
});
export type DeletedPlateTicket = zod.infer<typeof DeletedPlateTicket>;

const DeletedPlate = zod
  .object({
    id: zod.number().int(),
    deleted_at: zod.string().openapi({ description: "When the sheet was deleted (ISO 8601)" }),
    deleted_by_name: zod
      .string()
      .nullable()
      .openapi({ description: "The name of who deleted it; null if their account is gone" }),
    plate_id: zod.number().int(),
    name: zod.string(),
    width: zod.number(),
    length: zod.number(),
    true_depth: zod.number(),
    category_id: zod.number().int(),
    material: zod.string(),
    thickness: zod.number(),
    cam_job_id: zod.number().int().nullable(),
    parts: zod.array(DeletedPlatePart),
    tickets: zod.array(DeletedPlateTicket),
    restored_at: zod
      .string()
      .nullable()
      .openapi({ description: "Set when someone restored the sheet (ISO 8601): its parts are back to make, so its tickets aren't done" }),
  })
  .openapi("Deleted Plate");

const Query = zod.object({
  after: zod.coerce.number().int().nonnegative().optional().openapi({ description: "Only deletions with a larger id, oldest first" }),
  latest: zod.enum(["1"]).optional().openapi({ description: "The newest 200 instead, newest first" }),
});

const PAGE = 200;

const listDescription =
  "Sheets that were cut and deleted, oldest first, at most 200 at a time. Pass the last id you saw as `after` to get only newer ones. A ticket is done once the team has no part or box tube left for it.";
const listResponses = {
  200: { description: "Recently deleted plates", content: { "application/json": { schema: zod.array(DeletedPlate) } } },
  ...CommonAuthorization,
  ...ValidationError,
};

registry.registerPath({
  method: "get",
  path: "/api/deleted-plates",
  tags: ["Plates"],
  summary: "Get Recently Deleted Plates",
  description: listDescription,
  security: [{ [apiKey.name]: [scopes.parts.read] }],
  request: { query: Query },
  responses: listResponses,
});

registry.registerPath({
  method: "get",
  path: "/api/teams/{id}/deleted-plates",
  tags: ["Plates"],
  summary: "Get Recently Deleted Plates (team)",
  description: listDescription,
  security: [{ [userSession.name]: [] }],
  request: { params: zod.object({ id: zod.number().openapi({ description: "ID of the team" }) }), query: Query },
  responses: listResponses,
});

registry.registerPath({
  method: "post",
  path: "/api/deleted-plates/{id}/restore",
  tags: ["Plates"],
  summary: "Restore a Deleted Plate",
  description:
    "Puts a deleted sheet back as it was, with its parts on it; parts that were deleted are made again with the same ids. If its CAM job is gone, the sheet comes back unlocked and its parts unplaced.",
  security: [{ [userSession.name]: [] }],
  request: { params: zod.object({ id: zod.number().openapi({ description: "ID of the deletion" }) }) },
  responses: {
    200: {
      description: "Restored",
      content: {
        "application/json": {
          schema: zod.object({ category_id: zod.number().int(), plate_id: zod.number().int(), cam: zod.boolean() }),
        },
      },
    },
    409: { description: "Already restored, or deleted before restoring was possible" },
    ...CommonAuthorization,
  },
});

/** Which of these tickets the team has no part or box tube left for. */
export async function finishedTickets(tx: Transaction, teamId: number, tickets: string[]) {
  if (!tickets.length) return new Set<string>();
  const parts = await tx
    .select({ ticket: Parts.ticket })
    .from(Parts)
    .innerJoin(PartCategories, eq(Parts.category_id, PartCategories.id))
    .where(and(eq(PartCategories.team_id, teamId), inArray(Parts.ticket, tickets)));
  const tubes = await tx
    .select({ ticket: BoxTubes.ticket })
    .from(BoxTubes)
    .where(and(eq(BoxTubes.team_id, teamId), inArray(BoxTubes.ticket, tickets)));
  const open = new Set([...parts, ...tubes].map((r) => r.ticket));
  return new Set(tickets.filter((t) => !open.has(t)));
}

const HIDDEN = new Set(["team_id", "deleted_by", "restored_by", "nest", "job_ids", "outlines"]);
type Hidden = "team_id" | "deleted_by" | "restored_by" | "nest" | "job_ids" | "outlines";

/**
 * The team's deletions. `forPage`: the Recently deleted tab, which draws each
 * sheet (its locked layout and part shapes) and skips restored ones.
 */
async function list(req: NextRequest, tx: Transaction, teamId: number, forPage: boolean) {
  const { after, latest } = await parseSchema(Object.fromEntries(req.nextUrl.searchParams), Query);
  // Everything but whose team, who did it, and what only a restore needs.
  const columns = Object.fromEntries(
    Object.entries(getTableColumns(DeletedPlates)).filter(([name]) => !HIDDEN.has(name)),
  ) as Omit<ReturnType<typeof getTableColumns<typeof DeletedPlates>>, Hidden>;
  const rows = await tx
    .select({ ...columns, deleted_by_name: user.name, nest: DeletedPlates.nest, outlines: DeletedPlates.outlines })
    .from(DeletedPlates)
    .leftJoin(user, eq(user.id, DeletedPlates.deleted_by))
    .where(
      and(
        eq(DeletedPlates.team_id, teamId),
        after ? gt(DeletedPlates.id, after) : undefined,
        forPage ? isNull(DeletedPlates.restored_at) : undefined,
      ),
    )
    .orderBy(latest ? desc(DeletedPlates.id) : asc(DeletedPlates.id))
    .limit(PAGE);
  return routeResponse(
    200,
    rows.map(({ nest, outlines, ...row }) => ({
      ...row,
      deleted_at: row.deleted_at.toISOString(),
      restored_at: row.restored_at?.toISOString() ?? null,
      ...(forPage
        ? {
            layout: (nest as { locked?: { margins: unknown; placed: unknown } | null } | null)?.locked ?? null,
            outlines: outlines ?? [],
          }
        : {}),
    })),
  );
}

/** GET /api/deleted-plates: for API keys, the key's team. */
export const GET = routeFactory(async (req, authType, tx) => {
  const teamId = await teamIdFromDigest(tx, authType);
  await checkUserTeam(tx, authType, teamId);
  return list(req, tx, teamId, false);
}, { apiKey: { scopes: [scopes.parts.read], idPolicy: IDPolicy.Forbidden } });

/** GET /api/teams/{id}/deleted-plates: for signed-in members. */
export const TeamGET = routeFactory(async (req, authType, tx, teamId) => {
  await checkUserTeam(tx, authType, teamId ?? undefined);
  return list(req, tx, teamId!, true);
}, { user: { idPolicy: IDPolicy.Required } });
