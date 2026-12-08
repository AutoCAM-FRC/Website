import { describe, expect, test } from "vitest";
import { VERIFIED_LANDING, withVerifiedLanding } from "./verificationUrl";

const BASE = "https://autocam.example/api/auth/verify-email?token=abc";

describe("withVerifiedLanding", () => {
  test("sends links without a callback to the verified landing page", () => {
    const result = new URL(withVerifiedLanding(BASE));
    expect(result.searchParams.get("callbackURL")).toBe(VERIFIED_LANDING);
    expect(result.searchParams.get("token")).toBe("abc");
  });

  test("replaces the root callback that sign-in uses by default", () => {
    const result = new URL(withVerifiedLanding(`${BASE}&callbackURL=%2F`));
    expect(result.searchParams.get("callbackURL")).toBe(VERIFIED_LANDING);
  });

  test("keeps a callback that was chosen explicitly", () => {
    const chosen = "/verify-email?verified=1&next=demo";
    const result = new URL(withVerifiedLanding(`${BASE}&callbackURL=${encodeURIComponent(chosen)}`));
    expect(result.searchParams.get("callbackURL")).toBe(chosen);
  });

  test("returns unparseable input unchanged", () => {
    expect(withVerifiedLanding("not a url")).toBe("not a url");
  });
});
