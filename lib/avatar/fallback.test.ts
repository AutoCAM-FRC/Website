import { describe, expect, test } from "vitest";
import { AVATAR_PALETTE, AVATAR_TEXT_COLOR, avatarColor, avatarInitials, contrastRatio, hashString } from "./fallback";

describe("avatarInitials", () => {
  test("uses the first and last word of the name", () => {
    expect(avatarInitials("Ada Lovelace")).toBe("AL");
    expect(avatarInitials("Mary Jane van Dyke")).toBe("MD");
  });

  test("uses one letter for a single-word name", () => {
    expect(avatarInitials("cher")).toBe("C");
  });

  test("treats dots, dashes and underscores as word breaks", () => {
    expect(avatarInitials("jean-luc_picard")).toBe("JP");
  });

  test("skips leading punctuation and keeps non-Latin letters", () => {
    expect(avatarInitials("  (Zoë) Ångström ")).toBe("ZÅ");
    expect(avatarInitials("李 小龙")).toBe("李小");
  });

  test("falls back to the email when the name has no letters", () => {
    expect(avatarInitials("", "pat@example.com")).toBe("P");
    expect(avatarInitials("!!!", "_robin@example.com")).toBe("R");
  });

  test("returns ? when there is nothing to use", () => {
    expect(avatarInitials(null, null)).toBe("?");
    expect(avatarInitials("", "@example.com")).toBe("?");
  });
});

describe("avatarColor", () => {
  test("is stable for the same user id", () => {
    const id = "x8Kq2pZr0aLm";
    expect(avatarColor(id)).toBe(avatarColor(id));
    expect(hashString(id)).toBe(hashString(id));
  });

  test("always returns a palette color", () => {
    for (let i = 0; i < 200; i++) expect(AVATAR_PALETTE).toContain(avatarColor(`user-${i}`));
    expect(AVATAR_PALETTE).toContain(avatarColor(""));
    expect(AVATAR_PALETTE).toContain(avatarColor(null));
  });

  test("spreads users across the palette", () => {
    const used = new Set(Array.from({ length: 200 }, (_, i) => avatarColor(`user-${i}`)));
    expect(used.size).toBe(AVATAR_PALETTE.length);
  });

  test("every palette color keeps WCAG AA contrast with the initials", () => {
    for (const color of AVATAR_PALETTE) expect(contrastRatio(color, AVATAR_TEXT_COLOR)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("contrastRatio", () => {
  test("matches the WCAG reference values", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });
});
