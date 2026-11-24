import ui from "@/components/ui/ui.module.css";
import styles from "./pageSkeleton.module.css";

const CARD_COUNT = 6;

/** Placeholder that holds the dashboard layout while a tab's data arrives. */
export default function PageSkeleton() {
  return (
    <div className={ui.page} role="status" aria-label="Loading">
      <div className={`skeleton ${styles.title}`} />
      <div className={ui.grid}>
        {Array.from({ length: CARD_COUNT }, (_, i) => (
          <div key={i} className={`skeleton ${styles.card}`} />
        ))}
      </div>
    </div>
  );
}
