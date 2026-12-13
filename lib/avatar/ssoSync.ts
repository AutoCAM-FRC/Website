import db from "@/lib/db";
import { user } from "@/lib/db/schema/auth";
import { eq } from "drizzle-orm";
import { AUTHENTIK_PROVIDER_ID } from "@/lib/auth/authentik";
import { readAuthentikPicture } from "./sso";

interface AccountRecord {
  providerId?: string | null;
  userId?: string | null;
  idToken?: string | null;
  accessToken?: string | null;
}

/**
 * Stores the user's current Valor SSO picture. Runs after every Authentik
 * sign-in; failures are logged and never block the sign-in.
 */
export async function syncSsoAvatar(account: AccountRecord): Promise<void> {
  if (account.providerId !== AUTHENTIK_PROVIDER_ID || !account.userId) return;
  try {
    const lookup = await readAuthentikPicture(account);
    if (!lookup.ok) return;
    await db.update(user).set({ ssoImage: lookup.picture }).where(eq(user.id, account.userId));
  } catch (error) {
    console.error("Could not refresh the Valor SSO picture", { userId: account.userId, error });
  }
}
