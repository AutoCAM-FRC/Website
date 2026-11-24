"use client";
import styles from "./header.module.css";
import { motion } from "framer-motion";
import { LinkButton } from "@/components/Buttons/Buttons";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import Image from "next/image";
import Link from "next/link";

interface HeaderProps {
  delay?: number;
  duration?: number;
}

/**
 * Public header for the landing and auth pages. The hero or the form owns the
 * page's one gold action, so header actions stay secondary/ghost, and the link
 * to the page you are already on is hidden.
 */
export function Header({ delay = 1, duration = 0.5 }: HeaderProps) {
  const pathname = usePathname();
  const [session, setSession] = useState<boolean | null>(null);

  useEffect(() => {
    authClient
      .getSession()
      .then((s) => setSession(s.data != null))
      .catch(() => setSession(false));
  }, []);

  const onLogin = pathname?.startsWith("/login");
  const onSignup = pathname?.startsWith("/signup");

  return (
    <motion.header
      className={styles.header}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay, duration }}
    >
      <Link href="/" className={styles.logoLink} aria-label="AutoCAM home">
        <Image src="/index/Document.svg" width={56} height={56} alt="" className={styles.logo} priority />
      </Link>
      {session === null ? null : (
        <nav className={styles.actions} aria-label="Account">
          {session ? (
            <LinkButton href="/dashboard" variant="secondary">
              Dashboard
            </LinkButton>
          ) : (
            <>
              {!onLogin && (
                <LinkButton href="/login" variant={onSignup ? "secondary" : "ghost"}>
                  Log in
                </LinkButton>
              )}
              {!onSignup && (
                <LinkButton href="/signup" variant="secondary">
                  Sign up
                </LinkButton>
              )}
            </>
          )}
        </nav>
      )}
    </motion.header>
  );
}
