import styles from "./pageSkeleton.module.css";

const CARD_COUNT = 6;

/** Placeholder that holds the dashboard layout while a tab's data arrives. */
export default function PageSkeleton() {
  return (
    <div className={styles.wrap} role="status" aria-label="Loading">
      <div className={`skeleton ${styles.title}`} />
      <div className={styles.grid}>
        {Array.from({ length: CARD_COUNT }, (_, i) => (
          <div key={i} className={`skeleton ${styles.card}`} />
        ))}
      </div>
    </div>
  );
}
