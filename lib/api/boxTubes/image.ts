/**
 * An optional picture of a box tube, shown on its card. Stored beside the
 * tube's STEP at teams/{team}/boxTubeImages/{id}; no table column, so a tube
 * has a picture exactly when the object exists. The Jira connector fills it
 * from the ticket's image, and the upload page can attach one.
 */
import zod from "zod";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { client } from "@/lib/aws";
import { BoxTubes } from "@/lib/db/schema/cam";
import { reserveGuestUpload } from "@/lib/demo/limits";
import { registry } from "@/lib/openapi/registry";
import { apiKey, userSession } from "../auth";
import { scopeNames as scopes } from "../../scopes";
import { checkUserTeam, CommonAuthorization, routeFactory, routeResponse, ValidationError } from "../common";
import type { Transaction } from "@/lib/db";
import { imageType } from "@/lib/imageType";

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const imageKey = (teamId: number, id: number) => `teams/${teamId}/boxTubeImages/${id}`;

async function tubeFor(tx: Transaction, authType: Parameters<typeof checkUserTeam>[1], id: number) {
  const tube = await tx.query.BoxTubes.findFirst({ where: eq(BoxTubes.id, id) });
  if (!tube) throw routeResponse(404, { message: "No such box tube." });
  await checkUserTeam(tx, authType, tube.team_id);
  return tube;
}

const missing = (err: unknown) => {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "NoSuchKey" || e?.name === "NotFound" || e?.$metadata?.httpStatusCode === 404;
};

export const ImageGET = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const tube = await tubeFor(tx, authType, id);
  const etag = req.headers.get("if-none-match") ?? undefined;
  try {
    const object = await client.send(new GetObjectCommand({
      Bucket: process.env.AUTOCAM_BUCKET,
      Key: imageKey(tube.team_id, id),
      IfNoneMatch: etag,
    }));
    if (!object.Body) return routeResponse(404, { message: "This box tube has no picture." });
    return new NextResponse(Buffer.from(await object.Body.transformToByteArray()), {
      headers: {
        "Content-Type": object.ContentType ?? "application/octet-stream",
        "Cache-Control": "private, no-cache",
        ...(object.ETag ? { ETag: object.ETag } : {}),
      },
    });
  } catch (err) {
    if ((err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 304)
      return new NextResponse(null, { status: 304, headers: etag ? { ETag: etag } : {} });
    if (missing(err)) return routeResponse(404, { message: "This box tube has no picture." });
    throw err;
  }
}, { user: {}, apiKey: { scopes: [scopes.boxTubes.read] } });

export const ImagePUT = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const tube = await tubeFor(tx, authType, id);
  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  if (!(file instanceof File)) return routeResponse(422, { message: "Send the picture as an image field." });
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES)
    return routeResponse(413, { message: "Pictures must be 8 MB or smaller." });
  const bytes = await file.bytes();
  const type = imageType(bytes);
  if (!type) return routeResponse(422, { message: "Pictures must be PNG, JPEG or WebP." });
  await reserveGuestUpload(tx, authType.userId, file.size);
  await client.send(new PutObjectCommand({
    Bucket: process.env.AUTOCAM_BUCKET,
    Key: imageKey(tube.team_id, id),
    Body: bytes,
    ContentType: type,
  }));
  return routeResponse(204);
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.boxTubes.write] } });

export const ImageDELETE = routeFactory(async (req, authType, tx, id) => {
  if (!id) return routeResponse(422);
  const tube = await tubeFor(tx, authType, id);
  await client.send(new DeleteObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: imageKey(tube.team_id, id) }));
  return routeResponse(204);
}, { user: { emailVerified: true }, apiKey: { scopes: [scopes.boxTubes.write] } });

/** When a tube is deleted, its picture goes too. */
export async function deleteTubeImage(teamId: number, id: number) {
  await client.send(new DeleteObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: imageKey(teamId, id) })).catch(() => undefined);
}

const idParam = zod.object({ id: zod.number().int().openapi({ description: "Box tube ID" }) });
registry.registerPath({
  method: "put",
  path: "/api/boxTubes/{id}/image",
  tags: ["Box Tubes"],
  summary: "Set Box Tube Picture",
  description: "Sets or replaces the picture shown on the box tube's card: a PNG, JPEG or WebP of at most 8 MB, sent as the multipart field image.",
  security: [{ [userSession.name]: [] }, { [apiKey.name]: [scopes.boxTubes.write] }],
  request: {
    params: idParam,
    body: { content: { "multipart/form-data": { schema: zod.object({ image: zod.instanceof(File).openapi({ type: "string", format: "binary" }) }) } } },
  },
  responses: { 204: { description: "The picture is saved" }, ...CommonAuthorization, ...ValidationError },
});
registry.registerPath({
  method: "get",
  path: "/api/boxTubes/{id}/image",
  tags: ["Box Tubes"],
  summary: "Get Box Tube Picture",
  security: [{ [userSession.name]: [] }, { [apiKey.name]: [scopes.boxTubes.read] }],
  request: { params: idParam },
  responses: { 200: { description: "The picture" }, 404: { description: "The tube has no picture" }, ...CommonAuthorization },
});
