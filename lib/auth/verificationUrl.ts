/** Where a verification link lands when the request didn't choose a page. */
export const VERIFIED_LANDING = "/verify-email?verified=1&next=dashboard";

/**
 * Point a verification link at the verified landing page.
 *
 * Sign-in no longer sends a callbackURL (better-auth redirects every
 * successful sign-in to it), so links sent on sign-in arrive with the
 * default "/" callback. Links whose request chose a page keep it.
 */
export function withVerifiedLanding(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  const callback = parsed.searchParams.get("callbackURL");
  if (callback && callback !== "/") return url;
  parsed.searchParams.set("callbackURL", VERIFIED_LANDING);
  return parsed.toString();
}
