"use client";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useEffect, type ReactNode } from "react";
import { useSidebar } from "@/app/dashboard/sidebarContext";
import { SidebarNav, type NavItem } from "@/app/dashboard/sidebar/SidebarNav";
import { AccountMenu, DraftsButton, NewMenu } from "./menus";
import styles from "./shell.module.css";

/** The only top-level sections: creating things lives in "New", settings in the account menu. */
/** At the foot of the sidebar, apart from the sections. */
const FOOTER: NavItem[] = [
  { key: "deleted", href: "/dashboard/deleted", label: "Recently deleted", icon: "/dashboard/Sidebar/Deleted.svg" },
];

export const SECTIONS: NavItem[] = [
  { key: "plates", href: "/dashboard/plates", label: "Plates", icon: "/dashboard/Sidebar/Plates.svg" },
  { key: "boxtubes", href: "/dashboard/boxtubes", label: "Box tubes", icon: "/dashboard/Sidebar/boxtubes.svg" },
];

const PAGE_LABELS: Record<string, string> = {
  plates: "Plates",
  boxtubes: "Box tubes",
  deleted: "Recently deleted",
  upload: "Upload",
  drafts: "Drafts",
  settings: "Settings",
};

function TopBar({ teamSwitcher, search, crumb }: { teamSwitcher: ReactNode; search: ReactNode; crumb?: string }) {
  return (
    <div className={styles.topRow}>
      <div className={styles.topLeft}>
        <Link href="/dashboard/plates" className={styles.brand} aria-label="AutoCAM home">
          <Image loading="eager" src="/index/Document.svg" width={24} height={24} alt="" aria-hidden />
        </Link>
        {teamSwitcher}
        {crumb ? (
          <>
            <span className={styles.crumbSlash} aria-hidden>/</span>
            <span className={styles.crumb}>{crumb}</span>
          </>
        ) : null}
      </div>
      <div className={styles.topRight}>
        <div className={styles.searchSlot}>{search}</div>
        <NewMenu />
        <DraftsButton />
        <AccountMenu />
      </div>
    </div>
  );
}

/**
 * Desktop shell, GitHub style: a global bar on top (team, search, New, drafts,
 * account) and the plate / box tube tree nav on the left. The team switcher and
 * search come from DashboardShell, which also keeps the phone drawer.
 */
export function TopNavFrame({
  tab,
  teamSwitcher,
  search,
  children,
}: {
  tab: string;
  teamSwitcher: ReactNode;
  search: ReactNode;
  children: ReactNode;
}) {
  const { setIsCollapsed } = useSidebar();
  // A rail collapsed earlier would turn the tree into icon flyouts.
  useEffect(() => setIsCollapsed(false), [setIsCollapsed]);

  return (
    <div className={styles.frame}>
      <header className={styles.header}>
        <TopBar teamSwitcher={teamSwitcher} search={search} crumb={PAGE_LABELS[tab]} />
      </header>
      <div className={styles.body}>
        {/* Settings has its own section list; the plate and box tube tree would only crowd it. */}
        {tab === "settings" ? null : (
          <aside className={styles.sideNav} aria-label="Sidebar">
            <Suspense fallback={null}>
              <SidebarNav tab={tab} primary={SECTIONS} secondary={FOOTER} />
            </Suspense>
          </aside>
        )}
        <main className={styles.main} data-tour="main">
          {children}
        </main>
      </div>
    </div>
  );
}
