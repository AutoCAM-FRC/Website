"use client";

import { useWorkspace } from "./WorkspaceProvider";
import { formatInches } from "./model";
import styles from "./workspace.module.css";

export function categoryLabel(material: string, thickness: number): string {
  return `${material} · ${formatInches(thickness)} in`;
}

export function WorkspaceHeader() {
  const { category } = useWorkspace();
  if (!category) return null;
  return (
    <header className={styles.header}>
      <h1 className={styles.title}>
        {category.material} <span className={styles.titleMono}>{formatInches(category.thickness)} in</span>
      </h1>
    </header>
  );
}
