"use client";
import styles from "./reset-password.module.css";
import form from "@/components/Auth/authForm.module.css";
import Link from "next/link";
import { motion } from "framer-motion";
import { PrimaryButton } from "@/components/Buttons/Buttons";
import { Header } from "@/components/Auth/Header";
import { authClient } from "@/lib/auth/client";
import { FormEvent, useState, Dispatch, SetStateAction, Suspense } from "react";
import { RobotPic } from "@/components/Auth/AuthVisuals";
import { useSearchParams } from "next/navigation";
import { ErrorModal } from "../dashboard/@tabs/settings/@settingstabs/teams/[teamid]/ApiKeys/ApiKeys";

function ResetPasswordContainer({
  setErrorModalOpen,
}: {
  setErrorModalOpen: Dispatch<SetStateAction<boolean>>;
}) {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  const resetPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const newPassword = String(formData.get("newPassword") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");
    if (!token) {
      setStatus("error");
      setMessage("Reset link is missing or expired.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatus("error");
      setMessage("Passwords do not match.");
      return;
    }

    setPending(true);
    setStatus("idle");
    setMessage(null);
    const { error } = await authClient.resetPassword({
      newPassword,
      token,
    });
    if (error) {
      setStatus("error");
      setMessage(error.message || "Unable to reset password.");
      if (!error.message) {
        setErrorModalOpen(true);
      }
      setPending(false);
      return;
    }

    setStatus("success");
    setMessage("Password updated. You can log in now.");
    setPending(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      id={styles.resetcontainer}
    >
      <h1 className={form.heading}>Reset password</h1>
      <p className={form.lede}>Choose a new password for your account.</p>
      <form onSubmit={resetPassword}>
        <div className={form.field}>
          <label className={form.label} htmlFor="reset-new">New password</label>
          <input
            id="reset-new"
            type="password"
            placeholder="At least 8 characters"
            className={form.input}
            name="newPassword"
            minLength={8}
            autoComplete="new-password"
            required
          />
        </div>
        <div className={form.field}>
          <label className={form.label} htmlFor="reset-confirm">Confirm password</label>
          <input
            id="reset-confirm"
            type="password"
            placeholder="Repeat your new password"
            className={form.input}
            name="confirmPassword"
            minLength={8}
            autoComplete="new-password"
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
          {pending ? "Updating…" : "Reset password"}
        </PrimaryButton>
      </form>
      <p className={form.switchPrompt}>
        Ready to log in? <Link href="/login">Log in</Link>
      </p>
    </motion.div>
  );
}

export default function ResetPasswordPage() {
  const [errorModalOpen, setErrorModalOpen] = useState(false);
  return (
    <div>
      <Header delay={0} duration={0.25} />
      <RobotPic />
      <Suspense fallback={null}>
        <ResetPasswordContainer setErrorModalOpen={setErrorModalOpen} />
      </Suspense>
      <ErrorModal open={errorModalOpen} setOpen={setErrorModalOpen} />
    </div>
  );
}
