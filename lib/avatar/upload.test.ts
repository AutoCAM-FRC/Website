import { describe, expect, test } from "vitest";
import { AVATAR_MAX_BYTES, AvatarValidationError, checkAvatarFileMeta, sniffImageType, validateAvatarFile } from "./upload";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 16];
const GIF = [..."GIF89a"].map((c) => c.charCodeAt(0));
const WEBP = [..."RIFF"].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [..."WEBPVP8 "].map((c) => c.charCodeAt(0)));
const SVG = [...'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'].map((c) => c.charCodeAt(0));

const file = (bytes: number[], type: string, name = "me") => new File([new Uint8Array(bytes)], name, { type });

async function rejection(value: unknown) {
  try {
    await validateAvatarFile(value);
  } catch (error) {
    expect(error).toBeInstanceOf(AvatarValidationError);
    return error as AvatarValidationError;
  }
  throw new Error("expected a rejection");
}

describe("sniffImageType", () => {
  test("recognises PNG, JPEG, GIF and WebP by their bytes", () => {
    expect(sniffImageType(new Uint8Array(PNG))).toBe("image/png");
    expect(sniffImageType(new Uint8Array(JPEG))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array(GIF))).toBe("image/gif");
    expect(sniffImageType(new Uint8Array(WEBP))).toBe("image/webp");
  });

  test("rejects SVG and other content", () => {
    expect(sniffImageType(new Uint8Array(SVG))).toBeNull();
    expect(sniffImageType(new Uint8Array([]))).toBeNull();
  });
});

describe("validateAvatarFile", () => {
  test("accepts each supported image type and reports the sniffed type", async () => {
    await expect(validateAvatarFile(file(PNG, "image/png"))).resolves.toMatchObject({ type: "image/png" });
    await expect(validateAvatarFile(file(JPEG, "image/jpeg"))).resolves.toMatchObject({ type: "image/jpeg" });
    await expect(validateAvatarFile(file(GIF, "image/gif"))).resolves.toMatchObject({ type: "image/gif" });
    await expect(validateAvatarFile(file(WEBP, "image/webp"))).resolves.toMatchObject({ type: "image/webp" });
  });

  test("trusts the bytes over the declared type", async () => {
    await expect(validateAvatarFile(file(JPEG, "image/png"))).resolves.toMatchObject({ type: "image/jpeg" });
  });

  test("rejects a missing file with 422", async () => {
    expect((await rejection(null)).status).toBe(422);
    expect((await rejection("not a file")).status).toBe(422);
  });

  test("rejects an empty file with 422", async () => {
    expect((await rejection(file([], "image/png"))).status).toBe(422);
  });

  test("rejects files over 2 MB with 413", async () => {
    const big = new File([new Uint8Array(AVATAR_MAX_BYTES + 1)], "big.png", { type: "image/png" });
    const error = await rejection(big);
    expect(error.status).toBe(413);
    expect(error.message).toMatch(/2 MB/);
  });

  test("accepts a file exactly at the size limit", async () => {
    const bytes = new Uint8Array(AVATAR_MAX_BYTES);
    bytes.set(PNG);
    await expect(validateAvatarFile(new File([bytes], "max.png", { type: "image/png" }))).resolves.toBeTruthy();
  });

  test("rejects SVG even when it claims to be an image", async () => {
    expect((await rejection(file(SVG, "image/svg+xml"))).status).toBe(415);
    expect((await rejection(file(SVG, "image/png"))).status).toBe(415);
  });

  test("rejects unsupported declared types such as PDF", async () => {
    expect((await rejection(file(PNG, "application/pdf"))).status).toBe(415);
  });
});

describe("checkAvatarFileMeta", () => {
  test("lets a valid picture through before upload", () => {
    expect(() => checkAvatarFileMeta({ size: 1000, type: "image/webp" })).not.toThrow();
  });

  test("stops an oversized or unsupported picture before upload", () => {
    expect(() => checkAvatarFileMeta({ size: AVATAR_MAX_BYTES + 1, type: "image/png" })).toThrow(/2 MB/);
    expect(() => checkAvatarFileMeta({ size: 1000, type: "image/heic" })).toThrow(/PNG, JPEG, WebP or GIF/);
  });
});
