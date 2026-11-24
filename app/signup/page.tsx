"use client";
import {Alert,RobotPic} from "@/components/Auth/AuthVisuals";
import styles from "./signup.module.css";
import form from "@/components/Auth/authForm.module.css";
import Link from "next/link";
import { motion, useAnimate } from "framer-motion";
import { PrimaryButton } from "@/components/Buttons/Buttons";
import { Header } from "@/components/Auth/Header";
import { FormEvent, useEffect } from "react";
import { authClient } from "@/lib/auth/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorModal } from "../dashboard/@tabs/settings/@settingstabs/teams/[teamid]/ApiKeys/ApiKeys";

function parseNameFromEmail(email: string): string {
  const localPart = email.split("@")[0] || email;
  const cleaned = localPart
    .replace(/[._\-+]/g, " ")
    .replace(/\d+/g, " ")
    .trim();
  const name = cleaned
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
  return name || localPart;
}

function getPasswordStrength(password: string): number {
  let strengthCount = 0;
  if (password.length >= 8) strengthCount++;
  if (/[A-Z]/.test(password)) strengthCount++;
  if (/[0-9]/.test(password)) strengthCount++;
  if (/[^A-Za-z0-9]/.test(password)) strengthCount++;
  return strengthCount;
}

function SignupContainer({
  setErrorModalOpen,
}: {
  setErrorModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [scope1, animate1] = useAnimate();
  const [scope2, animate2] = useAnimate();
  const [scope3, animate3] = useAnimate();
  const [scope4, animate4] = useAnimate();
  const [userExists, setUserExists] = useState(false);
  const [invalidEmail, setInvalidEmail] = useState(false);
  const [insecure, setInsecurePassword] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  useEffect(() => {
    const strengthCount = getPasswordStrength(password);
    animate1(
      scope1.current,
      { backgroundColor: strengthCount >= 1 ? "#4ade80" : "rgba(0,0,0,0)" },
      { duration: 0.5 }
    );
    animate2(
      scope2.current,
      { backgroundColor: strengthCount >= 2 ? "#4ade80" : "rgba(0,0,0,0)" },
      { duration: 0.5 }
    );
    animate3(
      scope3.current,
      { backgroundColor: strengthCount >= 3 ? "#4ade80" : "rgba(0,0,0,0)" },
      { duration: 0.5 }
    );
    animate4(
      scope4.current,
      { backgroundColor: strengthCount >= 4 ? "#4ade80" : "rgba(0,0,0,0)" },
      { duration: 0.5 }
    );
  }, [
    password,
    animate1,
    animate2,
    animate3,
    animate4,
    scope1,
    scope2,
    scope3,
    scope4,
  ]);
  async function signup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get("email") ?? "");
    const passwordValue = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");
    let failure = false;
    if (passwordValue !== confirmPassword) {
      setMismatch(true);
      failure = true;
    } else {
      setMismatch(false);
    }
    if (getPasswordStrength(passwordValue) < 4) {
      setInsecurePassword(true);
      failure = true;
    } else {
      setInsecurePassword(false);
    }
    if (failure) return;
    const parsedName = parseNameFromEmail(email);
    const { error } = await authClient.signUp.email(
      {
        email,
        password: passwordValue,
        name: parsedName,
        callbackURL: `/verify-email?verified=1&next=${new URLSearchParams(window.location.search).get("keepDemo") === "1" ? "keep-demo" : new URLSearchParams(window.location.search).get("demo") === "1" ? "demo" : "dashboard"}`,
      },
      {
        onSuccess: () => router.push(`/verify-email?email=${encodeURIComponent(email)}&next=${new URLSearchParams(window.location.search).get("keepDemo") === "1" ? "keep-demo" : new URLSearchParams(window.location.search).get("demo") === "1" ? "demo" : "dashboard"}`),
      }
    );
    if (error?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
      setUserExists(true);
      setInvalidEmail(false);
    } else if (error?.message === "Invalid email") {
      setInvalidEmail(true);
      setUserExists(false);
      setTimeout(() => {
        setInvalidEmail(false);
      }, 3000);
    } else {
      setUserExists(false);
      setInvalidEmail(false);
      if (error) {
        setErrorModalOpen(true);
        console.error(error);
        return;
      }
    }
  }

  return (
    <>
      <motion.div
        layout
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        id={styles.signupcontainer}
      >
        <h1 className={form.heading}>Sign up</h1>
        <hr className={form.rule} />
        <form onSubmit={signup}>
          <div className={form.field}>
            <label className={form.label} htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              type="email"
              placeholder="you@team.org"
              name="email"
              autoComplete="email"
              required
              className={form.input}
            />
          </div>
          <Alert open={userExists}>
            An account with this email already exists. <Link href="/login">Log in</Link> instead.
          </Alert>
          <Alert message="Enter a valid email address." open={invalidEmail} />
          <div className={form.field}>
            <label className={form.label} htmlFor="signup-password">Password</label>
            <input
              id="signup-password"
              type="password"
              placeholder="At least 8 characters"
              name="password"
              autoComplete="new-password"
              minLength={8}
              required
              aria-describedby="signup-password-rules"
              className={form.input}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Alert
            message="Use a stronger password: meet all four rules below."
            open={insecure}
          />
          <div id={styles.passwordMeter}>
            <div className={styles.meters}>
              <div className={styles.meterFill} ref={scope1} />
            </div>
            <div className={styles.meters}>
              <div className={styles.meterFill} ref={scope2} />
            </div>
            <div className={styles.meters}>
              <div className={styles.meterFill} ref={scope3} />
            </div>
            <div className={styles.meters}>
              <div className={styles.meterFill} ref={scope4} />
            </div>
          </div>
          <div id="signup-password-rules">
            <div className={styles.passwordCriteria}>
              <span>8 characters</span>
              <span>1 uppercase</span>
            </div>
            <div className={styles.passwordCriteria}>
              <span>1 number</span>
              <span>1 special character</span>
            </div>
          </div>
          <div className={form.field} style={{ marginTop: "var(--space-4)" }}>
            <label className={form.label} htmlFor="signup-confirm">Confirm password</label>
            <input
              id="signup-confirm"
              type="password"
              placeholder="Repeat your password"
              name="confirmPassword"
              autoComplete="new-password"
              required
              className={form.input}
            />
          </div>
          <Alert message="The passwords don't match." open={mismatch} />
          <PrimaryButton className={form.submit} type="submit" size="lg" block>
            Sign up
          </PrimaryButton>
        </form>
        <p className={form.switchPrompt}>
          Already have an account? <Link href="/login">Log in</Link>
        </p>
      </motion.div>
    </>
  );
}

export default function SignupPage() {
  const [errorModalOpen, setErrorModalOpen] = useState(false);
  return (
    <div>
      <Header delay={0} duration={0.25} />
      <RobotPic />
      <SignupContainer setErrorModalOpen={setErrorModalOpen} />
      <ErrorModal open={errorModalOpen} setOpen={setErrorModalOpen} />
    </div>
  );
}
