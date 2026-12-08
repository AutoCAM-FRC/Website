import { connection } from "next/server";
import { authentikConfig } from "@/lib/auth/authentik";
import LoginPage from "./LoginPage";

export default async function Login() {
  // Read SSO settings per request so one image works with or without Authentik.
  await connection();
  return <LoginPage ssoEnabled={authentikConfig() !== null} />;
}
