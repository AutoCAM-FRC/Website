"use client";

import type { ReactNode } from "react";
import { useWorkspace } from "./WorkspaceProvider";
import { formatInches } from "./model";
import styles from "./workspace.module.css";

export function categoryLabel(material: string, thickness: number): string {
  return `${material} · ${formatInches(thickness)} in`;
}

/** `actions`: links on the title's right, such as back to the nest. */
export function WorkspaceHeader({ actions }: { actions?: ReactNode } = {}) {
  const { category } = useWorkspace();
  if (!category) return null;
  const title = (
    <h1 className={styles.title}>
      {category.material} <span className={styles.titleMono}>{formatInches(category.thickness)} in</span>
    </h1>
  );
  return (
    <header className={styles.header}>
      {actions ? (
        <div className={styles.titleRow}>
          {title}
          {actions}
        </div>
      ) : (
        title
      )}
    </header>
  );
}
