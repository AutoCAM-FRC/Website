/**
 * Reads a Valor SSO (Authentik) user's picture from the OIDC `picture` claim,
 * first from the stored id_token and otherwise from the userinfo endpoint.
 */

const MAX_URL_LENGTH = 2048;
const MAX_DATA_URI_LENGTH = 150_000;
const FETCH_TIMEOUT_MS = 3000;
// Raster data URIs only. Authentik's generated "initials" avatar is an SVG
// data URI; skipping it lets AutoCAM draw its own initials instead.
const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i;

type Env = Record<string, string | undefined>;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** A safe picture URL to store, or null. Relative paths resolve against the issuer. */
export function normalizeSsoPicture(raw: unknown, issuer?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("data:")) return value.length <= MAX_DATA_URI_LENGTH && DATA_IMAGE.test(value) ? value : null;
  let url: URL;
  try {
    url = issuer ? new URL(value, issuer) : new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const href = url.toString();
  return href.length <= MAX_URL_LENGTH ? href : null;
}

/** Decoded claims of a JWT, without verifying it (the token came from our own token exchange). */
export function decodeJwtClaims(token: string | null | undefined): Record<string, unknown> | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const json = Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const claims: unknown = JSON.parse(json);
    return claims && typeof claims === "object" && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Authentik issuer with a trailing slash, or null when SSO is not configured. */
export function authentikIssuer(env: Env = process.env): string | null {
  const issuer = env.AUTHENTIK_ISSUER?.trim();
  if (!issuer) return null;
  return issuer.endsWith("/") ? issuer : `${issuer}/`;
}

async function userinfoEndpoint(issuer: string, fetchImpl: Fetch): Promise<string | null> {
  const response = await fetchImpl(`${issuer}.well-known/openid-configuration`, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) return null;
  const doc = (await response.json()) as { userinfo_endpoint?: unknown };
  return typeof doc.userinfo_endpoint === "string" ? doc.userinfo_endpoint : null;
}

export type PictureLookup = { ok: true; picture: string | null } | { ok: false };

/**
 * The user's current Authentik picture. `ok: false` means it could not be
 * read (no token, network error), so the caller keeps what it had.
 */
export async function readAuthentikPicture(
  tokens: { idToken?: string | null; accessToken?: string | null },
  { env = process.env, fetchImpl = fetch }: { env?: Env; fetchImpl?: Fetch } = {},
): Promise<PictureLookup> {
  const issuer = authentikIssuer(env);
  const claims = decodeJwtClaims(tokens.idToken);
  if (claims && "picture" in claims) return { ok: true, picture: normalizeSsoPicture(claims.picture, issuer) };
  if (!issuer || !tokens.accessToken) return { ok: false };
  try {
    const endpoint = await userinfoEndpoint(issuer, fetchImpl);
    if (!endpoint) return { ok: false };
    const response = await fetchImpl(endpoint, {
      headers: { authorization: `Bearer ${tokens.accessToken}` },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false };
    const info = (await response.json()) as { picture?: unknown };
    return { ok: true, picture: normalizeSsoPicture(info.picture, issuer) };
  } catch {
    return { ok: false };
  }
}
