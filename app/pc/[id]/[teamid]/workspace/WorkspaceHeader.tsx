"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useWorkspace } from "./WorkspaceProvider";
import { formatInches } from "./model";
import styles from "./workspace.module.css";

export interface Crumb {
  label: string;
  href?: string;
}

/** Plates / Material · thickness / … — the last crumb is the page title. */
export function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className={styles.breadcrumbs}>
      <ol>
        {trail.map((crumb, i) => (
          <li key={`${crumb.label}-${i}`}>
            {i > 0 ? <ChevronRight aria-hidden className={styles.crumbSep} /> : null}
            {crumb.href && i < trail.length - 1 ? (
              <Link href={crumb.href}>{crumb.label}</Link>
            ) : (
              <span aria-current={i === trail.length - 1 ? "page" : undefined}>{crumb.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function categoryLabel(material: string, thickness: number): string {
  return `${material} · ${formatInches(thickness)} in`;
}

export function WorkspaceHeader() {
  const { category, parts, plates, unplaced } = useWorkspace();
  if (!category) return null;
  const left = parts.reduce((sum, part) => sum + unplaced(part.id), 0);
  return (
    <header className={styles.header}>
      <Breadcrumbs trail={[{ label: "Plates", href: "/dashboard/plates" }, { label: categoryLabel(category.material, category.thickness) }]} />
      <div className={styles.titleRow}>
        <h1 className={styles.title}>
          {category.material} <span className={styles.titleMono}>{formatInches(category.thickness)} in</span>
        </h1>
        <p className={styles.summary}>
          <span className="num">{parts.length}</span> unique parts · <span className="num">{left}</span> to place ·{" "}
          <span className="num">{plates.length}</span> {plates.length === 1 ? "plate" : "plates"}
        </p>
      </div>
    </header>
  );
}
