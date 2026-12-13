/** Which picture a user shows: uploaded first, then Valor SSO, then initials. */

export type AvatarSource = "upload" | "sso" | "initials";

/** What GET/POST/DELETE /api/user/avatar return for the signed-in user. */
export interface MyAvatar {
  userId: string;
  name: string;
  email: string;
  src: string | null;
  source: AvatarSource;
  /** Whether a Valor SSO picture exists to fall back to when the upload is removed. */
  hasSsoImage: boolean;
}

export interface AvatarFields {
  id: string;
  avatarKey: string | null;
  ssoImage: string | null;
}

export interface ResolvedAvatar {
  src: string | null;
  source: AvatarSource;
}

/** Version token of an uploaded picture: the last segment of its S3 key. */
export function avatarVersion(avatarKey: string): string {
  return avatarKey.slice(avatarKey.lastIndexOf("/") + 1);
}

/** App URL that serves a user's uploaded picture; the version busts caches on replace. */
export function uploadedAvatarUrl(userId: string, avatarKey: string): string {
  return `/api/user/avatar/${encodeURIComponent(userId)}?v=${encodeURIComponent(avatarVersion(avatarKey))}`;
}

export function resolveAvatar(fields: AvatarFields): ResolvedAvatar {
  if (fields.avatarKey) return { src: uploadedAvatarUrl(fields.id, fields.avatarKey), source: "upload" };
  if (fields.ssoImage) return { src: fields.ssoImage, source: "sso" };
  return { src: null, source: "initials" };
}
