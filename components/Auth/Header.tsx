"use client";
import styles from "@/app/page.module.css";
import {motion} from "framer-motion";
import {PrimaryButton,SecondaryButton} from "@/components/Buttons/Buttons";
import {useRouter} from "next/navigation";
import {useState,useEffect} from "react";
import {authClient} from "@/lib/auth/client";
import Image from "next/image";
export function Header({
  delay = 1,
  duration = 0.5,
}: {
  delay?: number;
  duration?: number;
}) {
  const router = useRouter();
  const [session, setSession] = useState<boolean | null>(null);
  useEffect(() => {
    authClient.getSession().then((s) => setSession(s.data != null));
  }, []);
  if (session === null) return;

  return (
    <div id={styles.header}>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: delay, duration: duration }}
      >
        <button id={styles.headerlogoButton} onClick={() => router.push("/")}>
          <Image
            src="/index/Document.svg"
            width={2000}
            height={2000}
            alt="logo"
            id={styles.headerlogo}
          />
        </button>
        <div>
          {session ? (
            <PrimaryButton
              id={styles.loginbutton}
              onClick={() => router.push("/dashboard")}
              style={{ right: "10px" }}
            >
              <span className={styles.textGradient}>DASHBOARD</span>
            </PrimaryButton>
          ) : (
            <>
              <SecondaryButton
                id={styles.loginbutton}
                onClick={() => router.push("/login")}
              >
                <span className={styles.textGradient}>LOGIN</span>
              </SecondaryButton>
              <PrimaryButton
                id={styles.signupbutton}
                onClick={() => router.push("/signup")}
              >
                <span className={styles.textGradient}>SIGNUP</span>
              </PrimaryButton>
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}

