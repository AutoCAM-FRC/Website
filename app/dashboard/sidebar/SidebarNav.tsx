"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useId } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { useSidebar } from "@/app/dashboard/sidebarContext";
import { useSidebarTree, type SidebarCategory, type SidebarEpic } from "./useSidebarTree";
import { useSectionOpen } from "./sectionStore";
import { RailFlyout } from "./RailFlyout";
import { TreeChildLink, type NavItem, type TreeChild } from "./TreeChildLink";

export type { NavItem, TreeChild };
import styles from "./sidebarNav.module.css";

const EASE = [0.22, 1, 0.36, 1] as const;

function useLocation() {
  const pathname = usePathname();
  const params = useSearchParams();
  const categoryMatch = pathname.match(/^\/pc\/(\d+)\//);
  return {
    pathname,
    categoryId: categoryMatch ? Number(categoryMatch[1]) : null,
    epic: pathname.startsWith("/dashboard/boxtubes") ? params.get("epic") : null,
  };
}

function formatThickness(value: number) {
  return `${Number(value.toFixed(4))} in`;
}

function categoryChildren(categories: SidebarCategory[], teamId: number, currentId: number | null): TreeChild[] {
  return categories.map((cat) => ({
    key: `pc-${cat.id}`,
    href: `/pc/${cat.id}/${teamId}`,
    label: cat.material,
    detail: formatThickness(cat.thickness),
    count: cat.plateCount,
    countLabel: cat.plateCount === 1 ? "plate" : "plates",
    current: cat.id === currentId,
  }));
}

function epicChildren(epics: SidebarEpic[], currentEpic: string | null): TreeChild[] {
  return epics.map(({ epic, count }) => ({
    key: `epic-${epic}`,
    href: `/dashboard/boxtubes?epic=${encodeURIComponent(epic)}`,
    label: epic,
    count,
    countLabel: count === 1 ? "box tube" : "box tubes",
    current: epic === currentEpic,
  }));
}

function NavIcon({ src }: { src: string }) {
  return <Image loading="eager" src={src} width={16} height={16} alt="" aria-hidden className={styles.icon} />;
}

function PlainItem({ item, active, collapsed, badge }: { item: NavItem; active: boolean; collapsed: boolean; badge?: number }) {
  const badgeLabel = badge ? `${badge} ${badge === 1 ? "draft" : "drafts"}` : "";
  return (
    <Link
      href={item.href}
      className={`${styles.row} ${active ? styles.current : ""}`}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? (badge ? `${item.label}, ${badgeLabel}` : item.label) : undefined}
      title={collapsed ? item.label : undefined}
    >
      <NavIcon src={item.icon} />
      {!collapsed && <span className={styles.label}>{item.label}</span>}
      {badge ? (
        <span className={collapsed ? styles.badgeDot : styles.count} aria-label={collapsed ? undefined : badgeLabel}>
          <span aria-hidden={collapsed || undefined}>{badge}</span>
        </span>
      ) : null}
    </Link>
  );
}

function ChildList({ id, items, emptyText }: { id?: string; items: TreeChild[] | null; emptyText: string }) {
  if (items === null) {
    return (
      <ul id={id} className={styles.children} aria-busy="true">
        {[0, 1].map((i) => (
          <li key={i} className={styles.childSkeleton} aria-hidden="true" />
        ))}
      </ul>
    );
  }
  return (
    <ul id={id} className={styles.children}>
      {items.length === 0 ? <li className={styles.childEmpty}>{emptyText}</li> : null}
      {items.map((child) => (
        <li key={child.key}>
          <TreeChildLink child={child} />
        </li>
      ))}
    </ul>
  );
}

function TreeSection({
  item,
  active,
  inSection,
  items,
  emptyText,
}: {
  item: NavItem;
  /** Exactly on the section's own page. */
  active: boolean;
  inSection: boolean;
  items: TreeChild[] | null;
  emptyText: string;
}) {
  const { isCollapsed } = useSidebar();
  const [open, setOpen] = useSectionOpen(item.key, inSection);
  const listId = useId();
  const reduceMotion = useReducedMotion();

  if (isCollapsed) {
    return <RailFlyout item={item} active={active || inSection} items={items} emptyText={emptyText} />;
  }

  return (
    <>
      <div className={`${styles.sectionRow} ${active ? styles.current : ""} ${inSection && !active ? styles.within : ""}`}>
        <Link href={item.href} className={styles.sectionLink} aria-current={active ? "page" : undefined}>
          <NavIcon src={item.icon} />
          <span className={styles.label}>{item.label}</span>
        </Link>
        <button
          type="button"
          className={styles.disclosure}
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${open ? "Hide" : "Show"} ${item.label.toLowerCase()} list`}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight aria-hidden className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} />
        </button>
      </div>
      <div id={listId}>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="children"
            className={styles.childrenClip}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: EASE }}
          >
            <ChildList items={items} emptyText={emptyText} />
          </motion.div>
        ) : null}
      </AnimatePresence>
      </div>
    </>
  );
}

export function SidebarNav({
  tab,
  primary,
  secondary,
}: {
  tab: string;
  primary: NavItem[];
  secondary: NavItem[];
}) {
  const { team, draftCount } = useDashboardEvents();
  const { isCollapsed, isMobile, setDrawerOpen } = useSidebar();
  const tree = useSidebarTree();
  const { pathname, categoryId, epic } = useLocation();

  const plateItems = team && tree.categories ? categoryChildren(tree.categories, team.id, categoryId) : null;
  const epicItems = tree.epics ? epicChildren(tree.epics, epic) : null;

  return (
    <nav
      className={styles.nav}
      aria-label="Main"
      onClick={(e) => {
        // Following any link closes the phone drawer.
        if (isMobile && (e.target as HTMLElement).closest("a")) setDrawerOpen(false);
      }}
    >
      <ul className={styles.list}>
        {primary.map((item) => (
          <li key={item.key}>
            {item.key === "plates" ? (
              <TreeSection
                item={item}
                active={pathname === "/dashboard/plates"}
                inSection={tab === "plates"}
                items={tree.error && !plateItems ? [] : plateItems}
                emptyText={tree.error ? "Couldn’t load materials" : "No materials yet"}
              />
            ) : item.key === "boxtubes" ? (
              <TreeSection
                item={item}
                active={tab === "boxtubes" && !epic}
                inSection={tab === "boxtubes"}
                items={tree.error && !epicItems ? [] : epicItems}
                emptyText={tree.error ? "Couldn’t load subsystems" : "No box tubes yet"}
              />
            ) : (
              <PlainItem
                item={item}
                active={tab === item.key}
                collapsed={isCollapsed}
                badge={item.key === "drafts" && draftCount > 0 ? draftCount : undefined}
              />
            )}
          </li>
        ))}
      </ul>
      <ul className={styles.list}>
        {secondary.map((item) => (
          <li key={item.key}>
            <PlainItem item={item} active={tab === item.key} collapsed={isCollapsed} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
