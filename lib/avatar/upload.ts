/** Validation for uploaded profile pictures. */

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** Raster types only: SVG can carry script, so it is never accepted. */
export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

/** Value for an <input type="file"> accept attribute. */
export const AVATAR_ACCEPT = AVATAR_TYPES.join(",");

export class AvatarValidationError extends Error {
  constructor(message: string, readonly status: 413 | 415 | 422) {
    super(message);
    this.name = "AvatarValidationError";
  }
}

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, i) => bytes[offset + i] === byte);

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** Detects the image type from its first bytes, ignoring the declared type. */
export function sniffImageType(bytes: Uint8Array): AvatarType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, ascii("GIF87a")) || startsWith(bytes, ascii("GIF89a"))) return "image/gif";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  return null;
}

/**
 * Checks a picture the browser is about to send. The server repeats the size
 * check and also sniffs the content (validateAvatarFile).
 */
export function checkAvatarFileMeta(file: { size: number; type: string }): void {
  if (file.size === 0) throw new AvatarValidationError("That file is empty. Choose a PNG, JPEG, WebP or GIF image.", 422);
  if (file.size > AVATAR_MAX_BYTES) throw new AvatarValidationError("Pictures must be 2 MB or smaller.", 413);
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type))
    throw new AvatarValidationError("Use a PNG, JPEG, WebP or GIF image.", 415);
}

/** Validates an uploaded picture and returns its bytes and sniffed type. */
export async function validateAvatarFile(file: unknown): Promise<{ bytes: Uint8Array; type: AvatarType }> {
  if (!(file instanceof File)) throw new AvatarValidationError("Choose an image to upload.", 422);
  checkAvatarFileMeta(file);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImageType(bytes);
  if (!type) throw new AvatarValidationError("That file is not a valid PNG, JPEG, WebP or GIF image.", 415);
  return { bytes, type };
}
