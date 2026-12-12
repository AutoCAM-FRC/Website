"use client";

import Link from "next/link";
import styles from "./boxtubes.module.css";

export const NO_EPIC = "Unassigned";

export function epicOf(tube: { epic?: string | null }): string {
  return tube.epic?.trim() || NO_EPIC;
}

/** Subsystem chips above the box tube grid; the selection lives in ?epic= so the sidebar can link to it. */
export function EpicFilter({ tubes, current }: { tubes: Array<{ epic?: string | null }>; current: string | null }) {
  const counts = tubes.reduce<Record<string, number>>((acc, tube) => {
    const epic = epicOf(tube);
    return { ...acc, [epic]: (acc[epic] ?? 0) + 1 };
  }, {});
  const epics = Object.keys(counts).sort((a, b) => a.localeCompare(b));
  if (epics.length < 2 && !current) return null;

  const chip = (label: string, href: string, count: number, isCurrent: boolean) => (
    <li key={label}>
      <Link href={href} className={`${styles.epicChip} ${isCurrent ? styles.epicChipOn : ""}`} aria-current={isCurrent ? "page" : undefined}>
        {label}
        <span className={`${styles.epicCount} num`}>{count}</span>
      </Link>
    </li>
  );

  return (
    <nav aria-label="Filter by subsystem" className={styles.epicFilter}>
      <ul>
        {chip("All subsystems", "/dashboard/boxtubes", tubes.length, current == null)}
        {epics.map((epic) => chip(epic, `/dashboard/boxtubes?epic=${encodeURIComponent(epic)}`, counts[epic], current === epic))}
      </ul>
    </nav>
  );
}
