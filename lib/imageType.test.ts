import { describe, expect, it } from "vitest";
import { imageType } from "./imageType";

const bytes = (...b: number[]) => new Uint8Array(b);

describe("imageType", () => {
  it("knows PNG, JPEG and WebP by their first bytes", () => {
    expect(imageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(imageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(imageType(new Uint8Array([...new TextEncoder().encode("RIFF"), 0, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")]))).toBe("image/webp");
  });

  it("refuses anything else, whatever it is called", () => {
    expect(imageType(new TextEncoder().encode("not an image"))).toBeNull();
    expect(imageType(new TextEncoder().encode("RIFF\0\0\0\0WAVEfmt "))).toBeNull();
    expect(imageType(new TextEncoder().encode("<svg xmlns="))).toBeNull();
    expect(imageType(bytes())).toBeNull();
  });
});
