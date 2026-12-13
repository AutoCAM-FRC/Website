import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import zod from "zod";
import { user } from "@/lib/db/schema/auth";
import { TeamMembers } from "@/lib/db/schema/entities";
import type { Transaction } from "@/lib/db";
import { IDPolicy, routeFactory, routeResponse } from "../common";
import { resolveAvatar, avatarVersion, type MyAvatar } from "@/lib/avatar/resolve";
import { AvatarValidationError, validateAvatarFile } from "@/lib/avatar/upload";
import { deleteAvatar, getAvatar, isAvatarKeyOf, newAvatarKey, putAvatar } from "@/lib/avatar/storage";

async function loadMe(tx: Transaction, userId: string) {
  const me = await tx.query.user.findFirst({
    where: eq(user.id, userId),
    columns: { id: true, name: true, email: true, avatarKey: true, ssoImage: true },
  });
  if (!me) throw routeResponse(404, { message: "Account not found" });
  return me;
}

function toMyAvatar(me: Awaited<ReturnType<typeof loadMe>>): MyAvatar {
  const { src, source } = resolveAvatar(me);
  return {
    userId: me.id,
    name: me.name,
    email: me.email.endsWith("@demo.invalid") ? "" : me.email,
    src,
    source,
    hasSsoImage: !!me.ssoImage,
  };
}

function requireUser(userId: string | undefined): string {
  if (!userId) throw routeResponse(401, { message: "Sign in to manage your picture" });
  return userId;
}

/** The signed-in user's avatar. */
export const GET = routeFactory(async (_req, authType, tx) => {
  const me = await loadMe(tx, requireUser(authType.userId));
  return routeResponse(200, toMyAvatar(me));
}, { user: { idPolicy: IDPolicy.Forbidden } });

/** Uploads or replaces the signed-in user's picture (multipart field `file`). */
export const POST = routeFactory(async (req, authType, tx) => {
  const userId = requireUser(authType.userId);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return routeResponse(422, { message: "Send the picture as multipart form data" });
  }
  let file: Awaited<ReturnType<typeof validateAvatarFile>>;
  try {
    file = await validateAvatarFile(form.get("file"));
  } catch (error) {
    if (error instanceof AvatarValidationError) return routeResponse(error.status, { message: error.message });
    throw error;
  }
  const previous = (await loadMe(tx, userId)).avatarKey;
  const key = newAvatarKey(userId);
  await putAvatar(key, file.bytes, file.type);
  await tx.update(user).set({ avatarKey: key }).where(eq(user.id, userId));
  if (previous) await deleteAvatar(previous);
  return routeResponse(200, toMyAvatar(await loadMe(tx, userId)));
}, { user: { idPolicy: IDPolicy.Forbidden } });

/** Removes the uploaded picture; the SSO picture or initials show again. */
export const DELETE = routeFactory(async (_req, authType, tx) => {
  const userId = requireUser(authType.userId);
  const previous = (await loadMe(tx, userId)).avatarKey;
  if (previous) {
    await tx.update(user).set({ avatarKey: null }).where(eq(user.id, userId));
    await deleteAvatar(previous);
  }
  return routeResponse(200, toMyAvatar(await loadMe(tx, userId)));
}, { user: { idPolicy: IDPolicy.Forbidden } });

/** Whether `viewer` may see `subject`'s picture: themselves or someone on a shared team. */
async function canView(tx: Transaction, viewer: string, subject: string): Promise<boolean> {
  if (viewer === subject) return true;
  const theirs = alias(TeamMembers, "their_membership");
  const [shared] = await tx
    .select({ team: TeamMembers.team_id })
    .from(TeamMembers)
    .innerJoin(theirs, eq(theirs.team_id, TeamMembers.team_id))
    .where(and(eq(TeamMembers.user_id, viewer), eq(theirs.user_id, subject)))
    .limit(1);
  return !!shared;
}

/** Serves a user's uploaded picture to themselves and their teammates. */
export const GET_IMAGE = routeFactory<string>(async (req, authType, tx, subjectId) => {
  const viewer = requireUser(authType.userId);
  const notFound = routeResponse(404, { message: "Picture not found" });
  if (!subjectId || !(await canView(tx, viewer, subjectId))) return notFound;
  const subject = await tx.query.user.findFirst({ where: eq(user.id, subjectId), columns: { avatarKey: true } });
  const key = subject?.avatarKey;
  if (!key || !isAvatarKeyOf(subjectId, key)) return notFound;
  const object = await getAvatar(key);
  if (!object) return notFound;
  const current = req.nextUrl.searchParams.get("v") === avatarVersion(key);
  return new NextResponse(Buffer.from(object.bytes), {
    status: 200,
    headers: {
      "content-type": object.type,
      "cache-control": current ? "private, max-age=31536000, immutable" : "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}, { user: { idPolicy: IDPolicy.Required }, idSchema: zod.string().min(1).max(128) });
