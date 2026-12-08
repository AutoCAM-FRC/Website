"use client";
import styles from "./login.module.css";
import form from "@/components/Auth/authForm.module.css";
import { motion } from "framer-motion";
import { PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import Link from "next/link";
import { Header } from "@/components/Auth/Header";
import { authClient } from "@/lib/auth/client";
import { useRouter } from "next/navigation";
import { FormEvent, useState, Dispatch, SetStateAction } from "react";
import { RobotPic } from "@/components/Auth/AuthVisuals";
import { Alert } from "@/components/Auth/AuthVisuals";
import { ErrorModal } from "../dashboard/@tabs/settings/@settingstabs/teams/[teamid]/ApiKeys/ApiKeys";

function nextPath(): string {
  const params = new URLSearchParams(window.location.search);
  if (params.get("keepDemo") === "1") return "/demo/keep";
  if (params.get("demo") === "1") return "/demo";
  return "/dashboard";
}

interface LoginContainerProps {
  setErrorModalOpen: Dispatch<SetStateAction<boolean>>;
  ssoEnabled: boolean;
}

function LoginContainer({ setErrorModalOpen, ssoEnabled }: LoginContainerProps) {
  const router = useRouter();
  const [passwordAlertOpen, setPasswordAlertOpen] = useState(false);
  const [invalidEmailOpen, setInvalidEmailOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [ssoPending, setSsoPending] = useState(false);
  const loginWithSso = async () => {
    setSsoPending(true);
    const result = await authClient.signIn.oauth2({
      providerId: "authentik",
      callbackURL: nextPath(),
      errorCallbackURL: "/login",
    });
    if (result.error) {
      console.error(result.error);
      setErrorModalOpen(true);
      setSsoPending(false);
    }
  };
  const login = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setPasswordAlertOpen(false);
    setInvalidEmailOpen(false);
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get("email") ?? "");
    const password = String(formData.get("password") ?? "");
    const result = await authClient.signIn.email(
      // No callbackURL: better-auth redirects every successful sign-in to it,
      // which sent verified users through /verify-email. Verification links
      // sent on sign-in get their landing page in lib/auth/server.ts.
      { email, password },
      {
        onSuccess: () => router.push(nextPath()),
      },
    );
    if (result.error?.code === "EMAIL_NOT_VERIFIED") {
      router.push(
        `/verify-email?email=${encodeURIComponent(email)}&next=${new URLSearchParams(window.location.search).get("keepDemo") === "1" ? "keep-demo" : new URLSearchParams(window.location.search).get("demo") === "1" ? "demo" : "dashboard"}`,
      );
    } else if (
      result.error &&
      result.error.message === "Invalid email or password"
    ) {
      setPasswordAlertOpen(true);
    } else if (result.error && result.error.message === "Invalid email") {
      setInvalidEmailOpen(true);
    } else if (result.error) {
      console.error(result.error);
      setErrorModalOpen(true);
    }
    if (result.error) setPending(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      id={styles.logincontainer}
    >
      <h1 className={form.heading}>Log in</h1>
      <hr className={form.rule} />
      <form onSubmit={login}>
        <div className={form.field}>
          <label className={form.label} htmlFor="login-email">
            Email
          </label>
          <input
            id="login-email"
            type="email"
            placeholder="you@team.org"
            autoComplete="email"
            className={form.input}
            name="email"
            required
          />
        </div>
        <Alert message="Enter a valid email address." open={invalidEmailOpen} />
        <div className={form.field}>
          <div className={form.labelRow}>
            <label className={form.label} htmlFor="login-password">
              Password
            </label>
            <Link href="/forgot-password" className={form.inlineLink}>
              Forgot password?
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            placeholder="Your password"
            autoComplete="current-password"
            className={form.input}
            name="password"
            required
          />
        </div>
        <Alert open={passwordAlertOpen}>
          Wrong email or password. Try again or{" "}
          <Link href="/forgot-password">reset your password</Link>.
        </Alert>
        <PrimaryButton
          className={form.submit}
          type="submit"
          size="lg"
          block
          loading={pending}
        >
          Log in
        </PrimaryButton>
      </form>
      {ssoEnabled && (
        <>
          <p className={form.orRule}>or</p>
          <SecondaryButton
            type="button"
            size="lg"
            block
            loading={ssoPending}
            onClick={loginWithSso}
          >
            Log in with Valor SSO
          </SecondaryButton>
        </>
      )}
      <p className={form.switchPrompt}>
        Don&apos;t have an account yet? <Link href="/signup">Sign up</Link>
      </p>
    </motion.div>
  );
}

export default function LoginPage({ ssoEnabled }: { ssoEnabled: boolean }) {
  const [errorModalOpen, setErrorModalOpen] = useState(false);
  return (
    <div>
      <Header delay={0} duration={0.25} />
      <RobotPic />
      <LoginContainer setErrorModalOpen={setErrorModalOpen} ssoEnabled={ssoEnabled} />
      <ErrorModal open={errorModalOpen} setOpen={setErrorModalOpen} />
    </div>
  );
}
