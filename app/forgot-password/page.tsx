"use client";
import styles from "./forgot-password.module.css";
import form from "@/components/Auth/authForm.module.css";
import Link from "next/link";
import { motion } from "framer-motion";
import { PrimaryButton } from "@/components/Buttons/Buttons";
import { Header } from "@/components/Auth/Header";
import { authClient } from "@/lib/auth/client";
import { FormEvent, useState, Dispatch, SetStateAction } from "react";
import { RobotPic } from "@/components/Auth/AuthVisuals";
import { ErrorModal } from "../dashboard/@tabs/settings/@settingstabs/teams/[teamid]/ApiKeys/ApiKeys";

function ForgotPasswordContainer({
  setErrorModalOpen,
}: {
  setErrorModalOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  const requestReset = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPending(true);
    setStatus("idle");
    setMessage(null);
    const formData = new FormData(e.currentTarget);
    const email = String(formData.get("email") ?? "");
    const { data, error } = await authClient.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });

    if (error) {
      setStatus("error");
      setMessage(error.message || "Unable to send reset email.");
      if (!error.message) {
        setErrorModalOpen(true);
      }
      setPending(false);
      return;
    }

    setStatus("success");
    setMessage(
      data?.message ||
        "If this email exists in our system, check your inbox for a reset link."
    );
    setPending(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      id={styles.forgotcontainer}
    >
      <h1 className={form.heading}>Forgot password</h1>
      <p className={form.lede}>Enter your email and we&apos;ll send a reset link.</p>
      <form onSubmit={requestReset}>
        <div className={form.field}>
          <label className={form.label} htmlFor="forgot-email">Email</label>
          <input
            id="forgot-email"
            type="email"
            placeholder="you@team.org"
            autoComplete="email"
            className={form.input}
            name="email"
            required
          />
        </div>
        {message && (
          <p
            className={status === "success" ? styles.statusSuccess : styles.statusError}
            role={status === "success" ? "status" : "alert"}
          >
            {message}
          </p>
        )}
        <PrimaryButton className={form.submit} type="submit" size="lg" block loading={pending}>
          {pending ? "Sending…" : "Send reset link"}
        </PrimaryButton>
      </form>
      <p className={form.switchPrompt}>
        Remembered your password? <Link href="/login">Log in</Link>
      </p>
    </motion.div>
  );
}

export default function ForgotPasswordPage() {
  const [errorModalOpen, setErrorModalOpen] = useState(false);
  return (
    <div>
      <Header delay={0} duration={0.25} />
      <RobotPic />
      <ForgotPasswordContainer setErrorModalOpen={setErrorModalOpen} />
      <ErrorModal open={errorModalOpen} setOpen={setErrorModalOpen} />
    </div>
  );
}
