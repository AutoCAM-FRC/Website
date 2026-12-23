/**
 * The CAM setup preview's face of a box tube, worked out on the server so the
 * page doesn't have to download the STEP file and a 7 MB engine to show it.
 * Saved beside the STEP file (…/boxTubes/{id}.face) with the STEP's ETag, so a
 * new upload is worked out again. New tubes are done ahead of time; older
 * ones the first time someone opens them.
 */
import path from "node:path";
import { createRequire } from "node:module";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { client } from "@/lib/aws";
import { BoxTubes } from "@/lib/db/schema/cam";
import { tubeFace, type TubeFace } from "@/lib/tubes/tubeFace";
import { scopeNames as scopes } from "../../scopes";
import { checkUserTeam, routeFactory, routeResponse } from "../common";

type Engine = {
  ReadStepFile(file: Uint8Array, params: null): {
    success: boolean;
    meshes: { attributes: { position: { array: number[] } }; index: { array: number[] } }[];
  };
};

const stepKey = (teamId: number, id: number) => `teams/${teamId}/boxTubes/${id}`;
const faceKey = (teamId: number, id: number) => `${stepKey(teamId, id)}.face`;

let engine: Promise<Engine> | null = null;
function loadEngine(): Promise<Engine> {
  engine ??= (async () => {
    // The same engine files the browser preview uses: public/ ships in every build,
    // where a standalone build might leave an untraced node_modules package out.
    const dir = path.join(process.cwd(), "public", "step-engine");
    const occt = createRequire(path.join(dir, "loader.js"))(path.join(dir, "occt-import-js.js")) as (options: object) => Promise<Engine>;
    return occt({ locateFile: (name: string) => path.join(dir, name) });
  })();
  engine.catch(() => (engine = null));
  return engine;
}

interface Saved {
  etag: string;
  face: TubeFace | null;
}

// One at a time: parsing a STEP file is heavy, and concurrent opens share the work.
let queue: Promise<unknown> = Promise.resolve();
const pending = new Map<string, Promise<Saved>>();

async function work(teamId: number, id: number, etag: string): Promise<Saved> {
  const object = await client.send(new GetObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: stepKey(teamId, id) }));
  const bytes = await object.Body!.transformToByteArray();
  const result = (await loadEngine()).ReadStepFile(bytes, null);
  const meshes = result.success
    ? result.meshes
        .filter((mesh) => mesh.index.array.length > 0)
        .map((mesh) => ({ positions: mesh.attributes.position.array, indices: mesh.index.array }))
    : [];
  const saved: Saved = { etag, face: meshes.length ? tubeFace(meshes) : null };
  await client.send(new PutObjectCommand({
    Bucket: process.env.AUTOCAM_BUCKET,
    Key: faceKey(teamId, id),
    ACL: "private",
    Body: JSON.stringify(saved),
    ContentType: "application/json",
  }));
  return saved;
}

/** The tube's face: the saved one if its STEP file hasn't changed, else worked out now. */
export async function faceFor(teamId: number, id: number): Promise<Saved> {
  const head = await client.send(new HeadObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: stepKey(teamId, id) }));
  const etag = head.ETag ?? "";
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: faceKey(teamId, id) }));
    const saved = JSON.parse((await object.Body?.transformToString()) ?? "null") as Saved | null;
    if (saved && saved.etag === etag) return saved;
  } catch {
    // Not worked out yet.
  }
  const key = `${id}:${etag}`;
  let job = pending.get(key);
  if (!job) {
    job = queue.then(() => work(teamId, id, etag));
    queue = job.catch(() => undefined);
    pending.set(key, job);
    job.finally(() => pending.delete(key)).catch(() => undefined);
  }
  return job;
}

/** Work a new tube's face out ahead of time, so its setup page opens straight away. */
export function prerenderFace(teamId: number, id: number) {
  if (process.env.AUTOCAM_PRERENDER_FACES === "off") return;
  setTimeout(() => {
    faceFor(teamId, id).catch((error) => console.error(`Preview face for box tube ${id} failed:`, error));
  }, 1000).unref?.();
}

/** GET /api/boxTubes/{id}/face: the flat face the CAM setup preview draws. */
export const FaceGET = routeFactory(async (_req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const tube = await tx.query.BoxTubes.findFirst({ where: eq(BoxTubes.id, id) });
  if (!tube) return routeResponse(404);
  await checkUserTeam(tx, authType, tube.team_id);
  let saved: Saved;
  try {
    saved = await faceFor(tube.team_id, id);
  } catch (error) {
    if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404)
      return routeResponse(404, { message: "The STEP file is unavailable." });
    throw error;
  }
  if (!saved.face) return routeResponse(422, { message: "The STEP file has no flat face to show." });
  return new NextResponse(JSON.stringify(saved.face), {
    headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=60" },
  });
}, { user: {}, apiKey: { scopes: [scopes.boxTubes.read] } });
