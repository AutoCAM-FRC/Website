"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import crumbs from "./breadcrumbs.module.css";
import styles from "./stepLayout.module.css";

export interface Crumb {
  label: string;
  href: string;
}

/** Parent pages, each a link; the page's own h1 follows it. */
export function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={crumbs.trail}>
        {trail.map((crumb, i) => (
          <li key={`${crumb.href}-${i}`}>
            {i > 0 ? <ChevronRight aria-hidden className={crumbs.sep} /> : null}
            <Link href={crumb.href}>{crumb.label}</Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Breadcrumb and title, a large preview on the left, settings on the right, actions pinned below. */
export function StepLayout({
  trail,
  title,
  preview,
  aside,
  footer,
  footerStatus,
  tourId,
  scrollSettings = false,
}: {
  trail: Crumb[];
  title: string;
  preview: ReactNode;
  aside: ReactNode;
  footer: ReactNode;
  footerStatus?: ReactNode;
  tourId?: string;
  scrollSettings?: boolean;
}) {
  return (
    <div className={scrollSettings ? `${styles.page} ${styles.scrollingSettings}` : styles.page} id={tourId}>
      <div className={styles.body}>
        <header className={styles.header}>
          <Breadcrumbs trail={trail} />
          <h1 className={styles.title}>{title}</h1>
        </header>
        <div className={styles.grid}>
          <div className={styles.previewCol}>{preview}</div>
          <div className={styles.aside}>{aside}</div>
        </div>
      </div>
      <div className={styles.footer}>
        <div className={styles.footerStatus} aria-live="polite">
          {footerStatus}
        </div>
        <div className={styles.footerActions}>{footer}</div>
      </div>
    </div>
  );
}
