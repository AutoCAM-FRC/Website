import type { StageTone } from "./model";
import styles from "./statusPill.module.css";

/** Dot plus words, so state never rides on colour alone. */
export function StatusPill({ tone, label, className }: { tone: StageTone; label: string; className?: string }) {
  return (
    <span className={`${styles.pill} ${styles[`pill_${tone}`]} ${className ?? ""}`}>
      <span className={styles.pillDot} aria-hidden="true" />
      {label}
    </span>
  );
}
