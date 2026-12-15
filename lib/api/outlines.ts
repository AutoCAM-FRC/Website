import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import { client, isMissingObject } from "../aws";
import { PartCategories, Parts } from "@/lib/db/schema/cam";
import { DxfError, parseDxf, type Point } from "@/lib/nesting/dxf";
import { scopeNames as scopes } from "../scopes";
import { checkUserTeam, routeFactory, routeResponse } from "./common";

/** One part's 2D shape for previews and in-browser nesting, in inches from (0, 0). */
export type PartOutline =
  | {
      part_id: number;
      kind: "dxf";
      width: number;
      height: number;
      outer: Point[];
      holes: Point[][];
      units: string;
    }
  | { part_id: number; kind: "step" | "dxf" | "unknown"; error: string };

// Previews do not need the Runner's 0.0005 in arc facets; this keeps payloads small.
const PREVIEW_CHORD = 0.004;
const CACHE_LIMIT = 500;
const cache = new Map<string, PartOutline>();

const round = (points: Point[]): Point[] => points.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);

export async function outlineFor(part: { id: number; category_id: number }, teamId: number): Promise<PartOutline> {
  const location = { Bucket: process.env.AUTOCAM_BUCKET, Key: `teams/${teamId}/pc/${part.category_id}/parts/${part.id}` };
  // A re-upload changes the ETag, so only new files are downloaded and parsed.
  const head = await client.send(new HeadObjectCommand(location));
  const cacheKey = `${part.id}:${head.ETag ?? ""}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const object = await client.send(new GetObjectCommand(location));
  const bytes = (await object.Body?.transformToByteArray()) ?? new Uint8Array();
  const text = new TextDecoder("latin1").decode(bytes);
  let outline: PartOutline;
  if (text.slice(0, 64).includes("ISO-10303")) {
    outline = { part_id: part.id, kind: "step", error: "STEP parts don’t have a preview yet." };
  } else {
    try {
      const profile = parseDxf(text, { chordTolerance: PREVIEW_CHORD });
      outline = {
        part_id: part.id,
        kind: "dxf",
        width: Math.round(profile.width * 1e4) / 1e4,
        height: Math.round(profile.height * 1e4) / 1e4,
        outer: round(profile.outer.points),
        holes: profile.holes.map((hole) => round(hole.points)),
        units: profile.units,
      };
    } catch (error) {
      if (!(error instanceof DxfError)) throw error;
      outline = { part_id: part.id, kind: text.includes("SECTION") ? "dxf" : "unknown", error: error.message };
    }
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(cacheKey, outline);
  return outline;
}

/** GET /api/pc/{id}/outlines: the 2D outline of every part in a material category. Read-only. */
export const GET = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const pc = await tx.query.PartCategories.findFirst({ where: eq(PartCategories.id, id) });
  await checkUserTeam(tx, authType, pc?.team_id);
  const parts = await tx.query.Parts.findMany({ where: eq(Parts.category_id, id) });
  const outlines = await Promise.all(
    parts.map((part) =>
      outlineFor(part, pc!.team_id).catch(
        (error): PartOutline => ({
          part_id: part.id,
          kind: "unknown",
          error: isMissingObject(error)
            ? "No part file: upload its DXF again."
            : error instanceof Error && error.message && error.message !== "UnknownError"
              ? error.message
              : "Couldn’t read the part file.",
        })
      )
    )
  );
  return routeResponse(200, outlines);
}, { user: {}, apiKey: { scopes: [scopes.parts.read] } });
