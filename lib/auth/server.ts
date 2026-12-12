import { betterAuth } from "better-auth";
import db, { Transaction } from "@/lib/db";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as schema from '../db/schema/auth';
import { recordDelivery } from "../email/delivery";
import transporter from "../mailer";
import { eq } from "drizzle-orm";
import { TeamKeys, TeamMembers } from "../db/schema/entities";
import { genericOAuth, openAPI } from "better-auth/plugins";
import { routeResponse } from "../api/common";
import { PgliteDatabase } from "drizzle-orm/pglite";
import { TutorialProgress } from "../db/schema/tutorial";
import { createKeyDigest } from "./keyDigest";
import { withVerifiedLanding } from "./verificationUrl";
import { AUTHENTIK_PROVIDER_ID, authentikConfig, authentikDefaultTeamId } from "./authentik";
import { syncSsoAvatar } from "../avatar/ssoSync";
import { deleteUserAvatars } from "../avatar/storage";

const authentik = authentikConfig();

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: db instanceof PgliteDatabase ? "sqlite" : "pg",
    schema
  }),
  emailAndPassword: {
    enabled: true, requireEmailVerification: true, minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({user,url}) => {
      if(user.email.endsWith("@demo.invalid"))return;
      await transporter.sendMail({from:`"AutoCAM" <${process.env.SMTP_SENDER}>`,to:user.email,subject:'Reset your AutoCAM password',text:`Reset your password: ${url}\n\nIf you did not request this, ignore this email.`});
    },
  },
  databaseHooks: {
    user: { create: { after: async (created) => {
      await db.insert(TutorialProgress).values({ user_id: created.id }).onConflictDoNothing();
    } } },
    // Valor SSO pictures are refreshed whenever the account's tokens are stored or
    // renewed, and SSO users join the configured team when they first link Authentik.
    account: {
      create: { after: async (account) => {
        await syncSsoAvatar(account);
        const teamId = authentikDefaultTeamId();
        if (account.providerId !== AUTHENTIK_PROVIDER_ID || teamId === null) return;
        await db.insert(TeamMembers).values({ team_id: teamId, user_id: account.userId }).onConflictDoNothing();
      } },
      update: { after: async (account) => { await syncSsoAvatar(account); } },
    },
  },
  account: {
    // Lets an existing email/password user sign in with Valor SSO using the same email.
    accountLinking: { enabled: true, trustedProviders: authentik ? [AUTHENTIK_PROVIDER_ID] : [] },
  },
  emailVerification: {
    async sendVerificationEmail({ user, url: rawUrl }) {
      if(user.email.endsWith("@demo.invalid"))return;
      const url = withVerifiedLanding(rawUrl);
      // Skip if the user is used by test cases
      if (process.env.NODE_ENV === "test" && user.email === "test@test.test") return;
      try {
      await transporter.sendMail({
        from: `"AutoCAM" <${process.env.SMTP_SENDER}>`,
        to: user.email,
        subject: "Verify your AutoCAM email!",
        text: `Verify your AutoCAM email: ${url}\n\nThis link expires in one hour. If you did not create this account, you can ignore this email.`
      });
      recordDelivery(user.email, true);
      } catch(error) { recordDelivery(user.email, false); throw error; }
    },
    sendOnSignUp: true,
    sendOnSignIn: true,
    expiresIn: 3600,
    autoSignInAfterVerification: true,
  },
  user: {
    deleteUser: { enabled: true, afterDelete: async (deleted) => { await deleteUserAvatars(deleted.id); } },
    changeEmail: { enabled: true }
  },
  baseURL: process.env.BASE_URL,
  plugins: [openAPI(), ...(authentik ? [genericOAuth({ config: [authentik] })] : [])],
})

export async function getKeyDigest(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return;
  const match = /^Bearer ([^\s]+)$/i.exec(authHeader);
  if (!match) throw routeResponse(401, { message: "Invalid bearer authorization" });
  return createKeyDigest(match[1]);
}

export async function teamIdFromDigest(tx: Transaction, authType: AuthType) {
  if (!authType.keyDigest) throw routeResponse(401, { message: "API key not found" });
  const teamId = (await tx.query.TeamKeys.findFirst({
    where: eq(TeamKeys.digest, authType.keyDigest)
  }))?.team_id;
  if (!teamId) throw routeResponse(401, { message: "API key is not valid" });
  return teamId;
}

export interface AuthType {
  keyDigest?: string;
  userId?: string;
  guest?: boolean;
  readClaim?: { id: number; token: string };
};
