import { describe, expect, test } from "vitest";
import { AUTHENTIK_PROVIDER_ID, authentikConfig, authentikDefaultTeamId } from "./authentik";

const ENV = {
  AUTHENTIK_ISSUER: "https://login.valor6800.com/application/o/autocam/",
  AUTHENTIK_CLIENT_ID: "client",
  AUTHENTIK_CLIENT_SECRET: "secret",
};

describe("authentikConfig", () => {
  test("returns null when any setting is missing", () => {
    expect(authentikConfig({})).toBeNull();
    expect(authentikConfig({ ...ENV, AUTHENTIK_CLIENT_SECRET: " " })).toBeNull();
  });

  test("builds the discovery URL from the issuer", () => {
    const config = authentikConfig(ENV);
    expect(config?.providerId).toBe(AUTHENTIK_PROVIDER_ID);
    expect(config?.discoveryUrl).toBe(
      "https://login.valor6800.com/application/o/autocam/.well-known/openid-configuration",
    );
  });

  test("accepts an issuer without a trailing slash", () => {
    const config = authentikConfig({ ...ENV, AUTHENTIK_ISSUER: "https://sso.test/application/o/autocam" });
    expect(config?.discoveryUrl).toBe("https://sso.test/application/o/autocam/.well-known/openid-configuration");
  });

  test("marks SSO users verified and falls back to their username", async () => {
    const user = await authentikConfig(ENV)!.mapProfileToUser!({ preferred_username: "zach", email: "z@x.test" });
    expect(user).toEqual({ name: "zach", emailVerified: true });
  });
});

describe("authentikDefaultTeamId", () => {
  test("parses a positive team id", () => {
    expect(authentikDefaultTeamId({ AUTHENTIK_DEFAULT_TEAM_ID: "3" })).toBe(3);
  });

  test("ignores missing or invalid ids", () => {
    expect(authentikDefaultTeamId({})).toBeNull();
    expect(authentikDefaultTeamId({ AUTHENTIK_DEFAULT_TEAM_ID: "0" })).toBeNull();
    expect(authentikDefaultTeamId({ AUTHENTIK_DEFAULT_TEAM_ID: "3a" })).toBeNull();
  });
});
