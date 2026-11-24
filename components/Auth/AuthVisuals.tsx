"use client";
import styles from "@/app/signup/signup.module.css";
import {motion,AnimatePresence} from "framer-motion";
import Image from "next/image";
import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
interface AlertProps {
  /** Plain-text message; use children for a message with a link. */
  message?: string;
  children?: ReactNode;
  open: boolean;
  className?: string;
}

/** Inline form error: one leading icon, left-aligned text, announced politely. */
export function Alert({ message, children, open, className }: AlertProps) {
  return (
    <motion.div
      layout
      style={{ overflow: "hidden" }}
      initial={false}
      animate={{ height: open ? "auto" : 0 }}
      transition={{ type: "spring", stiffness: 200, damping: 24 }}
      className={className}
    >
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="alert-content"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ type: "spring", stiffness: 200, damping: 20 }}
            className={styles.alert}
            role="alert"
          >
            <CircleAlert className={styles.warningimage} aria-hidden />
            <span>{children ?? message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export function RobotPic() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      id={styles.robotpic}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      <Image
        src="/auth/Robot2025.png"
        alt="Team Valor 6800's 2025 robot, Flatline"
        width={2000}
        height={2000}
        priority
        id={styles.robotimage}
      />
      <p id={styles.label}>Flatline &apos;25</p>
    </motion.div>
  );
}

