import type { GenericOAuthConfig } from "better-auth/plugins";

/** better-auth provider id; also the last segment of the OAuth callback URL. */
export const AUTHENTIK_PROVIDER_ID = "authentik";

type Env = Record<string, string | undefined>;

/**
 * Authentik (Valor SSO) settings from the environment, or null when SSO is
 * not configured. Issuer is the provider's issuer URL, for example
 * https://login.valor6800.com/application/o/autocam/
 */
export function authentikConfig(env: Env = process.env): GenericOAuthConfig | null {
  const issuer = env.AUTHENTIK_ISSUER?.trim();
  const clientId = env.AUTHENTIK_CLIENT_ID?.trim();
  const clientSecret = env.AUTHENTIK_CLIENT_SECRET?.trim();
  if (!issuer || !clientId || !clientSecret) return null;
  const base = issuer.endsWith("/") ? issuer : `${issuer}/`;
  return {
    providerId: AUTHENTIK_PROVIDER_ID,
    discoveryUrl: `${base}.well-known/openid-configuration`,
    clientId,
    clientSecret,
    scopes: ["openid", "email", "profile"],
    pkce: true,
    // Valor SSO accounts are managed by the team, so their email is trusted
    // and the user skips AutoCAM's own verification email.
    mapProfileToUser: (profile) => ({
      name: profile.name || profile.preferred_username || profile.email,
      emailVerified: true,
    }),
  };
}

/** Team every Valor SSO user joins, or null when none is configured. */
export function authentikDefaultTeamId(env: Env = process.env): number | null {
  const raw = env.AUTHENTIK_DEFAULT_TEAM_ID?.trim();
  if (!raw || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return id > 0 ? id : null;
}
