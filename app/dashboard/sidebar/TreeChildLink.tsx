import Link from "next/link";
import styles from "./sidebarNav.module.css";

export interface NavItem {
  key: string;
  href: string;
  label: string;
  icon: string;
}

export interface TreeChild {
  key: string;
  href: string;
  label: string;
  /** Mono qualifier shown after the label, e.g. "0.125 in". */
  detail?: string;
  count?: number | null;
  countLabel?: string;
  current: boolean;
}

/** One nested row: name, optional mono qualifier, right-aligned mono count. */
export function TreeChildLink({ child }: { child: TreeChild }) {
  return (
    <Link
      href={child.href}
      className={`${styles.child} ${child.current ? styles.current : ""}`}
      aria-current={child.current ? "page" : undefined}
      title={child.detail ? `${child.label} · ${child.detail}` : child.label}
    >
      <span className={styles.childLabel}>
        <span className={styles.childName}>{child.label}</span>
        {child.detail ? <span className={styles.childDetail}>{child.detail}</span> : null}
      </span>
      {child.count != null ? (
        <span className={styles.childCount} aria-label={`${child.count} ${child.countLabel ?? ""}`.trim()}>
          {child.count}
        </span>
      ) : null}
    </Link>
  );
}
