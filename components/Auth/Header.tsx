"use client";
import styles from "./header.module.css";
import { motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import Image from "next/image";
import Link from "next/link";

interface HeaderProps {
  delay?: number;
  duration?: number;
}

/** Scroll distance after which the bar gains its frosted backing. */
const SOLID_AFTER_PX = 12;

/**
 * Public header for the landing and auth pages: the wordmark on the left, a
 * quiet "Log in" link and one gold "Sign up" pill on the right. The link to the
 * page you are already on is hidden.
 */
export function Header({ delay = 1, duration = 0.5 }: HeaderProps) {
  const pathname = usePathname();
  // Until the check confirms a session, show Log in / Sign up: they still lead a
  // signed-in visitor to the dashboard, so a slow or failed check never leaves the
  // header without a way in.
  const [session, setSession] = useState(false);
  const [isSolid, setIsSolid] = useState(false);

  useEffect(() => {
    authClient
      .getSession()
      .then((s) => setSession(s.data != null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const update = () => setIsSolid(window.scrollY > SOLID_AFTER_PX);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  const onLogin = pathname?.startsWith("/login");
  const onSignup = pathname?.startsWith("/signup");

  return (
    <motion.header
      className={`${styles.header} ${isSolid ? styles.solid : ""}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay, duration }}
    >
      <Link href="/" className={styles.brand} aria-label="AutoCAM home">
        <Image src="/index/Document.svg" width={30} height={30} alt="" className={styles.logo} priority />
        <span className={`${styles.wordmark} secondarytextGradient`}>AutoCAM</span>
      </Link>
      <nav className={styles.actions} aria-label="Account">
        {session ? (
          <Link href="/dashboard" className={styles.pill}>
            Open dashboard
          </Link>
        ) : (
          <>
            {!onLogin && (
              <Link href="/login" className={styles.textLink}>
                Log in
              </Link>
            )}
            {!onSignup && (
              <Link href="/signup" className={styles.pill}>
                Sign up
              </Link>
            )}
          </>
        )}
      </nav>
    </motion.header>
  );
}
