import { describe, expect, test, vi } from "vitest";
import { decodeJwtClaims, normalizeSsoPicture, readAuthentikPicture } from "./sso";

const ISSUER = "https://login.valor6800.com/application/o/autocam/";
const env = { AUTHENTIK_ISSUER: ISSUER };
const jwt = (claims: object) =>
  `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("normalizeSsoPicture", () => {
  test("keeps absolute https URLs", () => {
    expect(normalizeSsoPicture("https://secure.gravatar.com/avatar/abc?s=158", ISSUER)).toBe("https://secure.gravatar.com/avatar/abc?s=158");
  });

  test("resolves Authentik's relative media paths against the issuer", () => {
    expect(normalizeSsoPicture("/media/avatars/ada.png", ISSUER)).toBe("https://login.valor6800.com/media/avatars/ada.png");
  });

  test("keeps raster data URIs and drops SVG ones (Authentik's own initials)", () => {
    expect(normalizeSsoPicture("data:image/png;base64,iVBORw0KGgo=", ISSUER)).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(normalizeSsoPicture("data:image/svg+xml;base64,PHN2Zz4=", ISSUER)).toBeNull();
  });

  test("drops unsafe or unusable values", () => {
    expect(normalizeSsoPicture("javascript:alert(1)", ISSUER)).toBeNull();
    expect(normalizeSsoPicture("https://user:pw@evil.test/a.png", ISSUER)).toBeNull();
    expect(normalizeSsoPicture("", ISSUER)).toBeNull();
    expect(normalizeSsoPicture(42, ISSUER)).toBeNull();
    expect(normalizeSsoPicture(`https://x.test/${"a".repeat(3000)}`, ISSUER)).toBeNull();
  });
});

describe("decodeJwtClaims", () => {
  test("reads the payload of a JWT", () => {
    expect(decodeJwtClaims(jwt({ picture: "https://x.test/a.png" }))).toEqual({ picture: "https://x.test/a.png" });
  });

  test("returns null for malformed tokens", () => {
    expect(decodeJwtClaims("nope")).toBeNull();
    expect(decodeJwtClaims("a.%%%.c")).toBeNull();
    expect(decodeJwtClaims(undefined)).toBeNull();
  });
});

describe("readAuthentikPicture", () => {
  test("uses the id_token picture claim without a network call", async () => {
    const fetchImpl = vi.fn();
    const result = await readAuthentikPicture({ idToken: jwt({ picture: "/media/a.png" }) }, { env, fetchImpl });
    expect(result).toEqual({ ok: true, picture: "https://login.valor6800.com/media/a.png" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("falls back to the userinfo endpoint when the id_token has no picture", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => String(url).endsWith("openid-configuration")
      ? json({ userinfo_endpoint: "https://login.valor6800.com/application/o/userinfo/" })
      : json({ picture: "https://login.valor6800.com/media/b.png" }));
    const result = await readAuthentikPicture({ idToken: jwt({ sub: "1" }), accessToken: "token" }, { env, fetchImpl });
    expect(result).toEqual({ ok: true, picture: "https://login.valor6800.com/media/b.png" });
    expect(fetchImpl).toHaveBeenLastCalledWith("https://login.valor6800.com/application/o/userinfo/", expect.objectContaining({
      headers: { authorization: "Bearer token" },
    }));
  });

  test("reports no picture when userinfo has none, so the stored one is cleared", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => String(url).endsWith("openid-configuration")
      ? json({ userinfo_endpoint: "https://login.valor6800.com/application/o/userinfo/" })
      : json({ sub: "1" }));
    expect(await readAuthentikPicture({ accessToken: "token" }, { env, fetchImpl })).toEqual({ ok: true, picture: null });
  });

  test("reports failure on network or HTTP errors, so the stored picture is kept", async () => {
    const offline = vi.fn(async () => { throw new TypeError("fetch failed"); });
    expect(await readAuthentikPicture({ accessToken: "token" }, { env, fetchImpl: offline })).toEqual({ ok: false });
    const denied = vi.fn(async (url: string | URL | Request) => String(url).endsWith("openid-configuration")
      ? json({ userinfo_endpoint: "https://login.valor6800.com/application/o/userinfo/" })
      : json({}, 401));
    expect(await readAuthentikPicture({ accessToken: "token" }, { env, fetchImpl: denied })).toEqual({ ok: false });
  });

  test("reports failure when there is nothing to read", async () => {
    expect(await readAuthentikPicture({}, { env, fetchImpl: vi.fn() })).toEqual({ ok: false });
    expect(await readAuthentikPicture({ accessToken: "t" }, { env: {}, fetchImpl: vi.fn() })).toEqual({ ok: false });
  });
});
