import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, paginateListObjectsV2 } from "@aws-sdk/client-s3";
import { randomUUID } from "crypto";
import { client } from "@/lib/aws";
import type { AvatarType } from "./upload";

const prefix = (userId: string) => `users/${userId}/avatar/`;

/** A fresh key per upload, so a replaced picture never comes back from a cache. */
export function newAvatarKey(userId: string): string {
  return `${prefix(userId)}${randomUUID()}`;
}

export function isAvatarKeyOf(userId: string, key: string): boolean {
  return key.startsWith(prefix(userId));
}

export async function putAvatar(key: string, bytes: Uint8Array, type: AvatarType): Promise<void> {
  await client.send(new PutObjectCommand({
    Bucket: process.env.AUTOCAM_BUCKET,
    Key: key,
    ACL: "private",
    Body: bytes,
    ContentType: type,
  }));
}

export async function getAvatar(key: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  let object;
  try {
    object = await client.send(new GetObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: key }));
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchKey") return null;
    throw error;
  }
  if (!object.Body) return null;
  return { bytes: await object.Body.transformToByteArray(), type: object.ContentType ?? "application/octet-stream" };
}

/** Best effort: a leftover object is harmless, a failed request must not undo the change. */
export async function deleteAvatar(key: string): Promise<void> {
  try {
    await client.send(new DeleteObjectCommand({ Bucket: process.env.AUTOCAM_BUCKET, Key: key }));
  } catch (error) {
    console.error("Could not delete a replaced profile picture", { key, error });
  }
}

export async function deleteUserAvatars(userId: string): Promise<void> {
  try {
    const pages = paginateListObjectsV2({ client }, { Bucket: process.env.AUTOCAM_BUCKET, Prefix: prefix(userId) });
    for await (const page of pages) {
      await Promise.all((page.Contents ?? []).map((object) => object.Key ? deleteAvatar(object.Key) : undefined));
    }
  } catch (error) {
    console.error("Could not delete profile pictures of a deleted user", { userId, error });
  }
}
