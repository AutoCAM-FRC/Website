"use client";
import styles from "@/app/signup/signup.module.css";
import {motion,AnimatePresence} from "framer-motion";
import Image from "next/image";
export function Alert({
  message,
  open,
  className,
}: {
  message: string;
  open: boolean;
  className?: string;
}) {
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
          >
            <Image
              src="/auth/Warning.svg"
              alt="warning"
              width={2000}
              height={2000}
              className={styles.warningimage}
            />
            <span>{message}</span>
            <Image
              src="/auth/Warning.svg"
              alt="warning"
              width={2000}
              height={2000}
              className={styles.warningimage}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export function RobotPic() {
  return (
    <motion.div
      initial={{ x: -100, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      id={styles.robotpic}
      transition={{ type: "spring", stiffness: 50, delay: 0.2, duration: 1 }}
    >
      <Image
        src="/auth/Robot2025.png"
        alt="robot pic"
        width={2000}
        height={2000}
        id={styles.robotimage}
      />
      <span id={styles.label}>Flatline &apos;25</span>
    </motion.div>
  );
}

