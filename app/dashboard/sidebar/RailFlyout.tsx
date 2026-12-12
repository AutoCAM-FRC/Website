"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { TreeChildLink, type NavItem, type TreeChild } from "./TreeChildLink";
import styles from "./sidebarNav.module.css";

const FLYOUT_GAP_PX = 8;

/** Collapsed-rail section: the icon opens a small panel listing the section's children. */
export function RailFlyout({
  item,
  active,
  items,
  emptyText,
}: {
  item: NavItem;
  active: boolean;
  items: TreeChild[] | null;
  emptyText: string;
}) {
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = anchor !== null;

  function toggle() {
    if (open) {
      setAnchor(null);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) setAnchor({ top: rect.top, left: rect.right + FLYOUT_GAP_PX });
  }

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>("a")?.focus();
    function onPointer(e: MouseEvent) {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setAnchor(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setAnchor(null);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${styles.row} ${active ? styles.current : ""}`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={item.label}
        title={item.label}
        onClick={toggle}
      >
        <Image loading="eager" src={item.icon} width={16} height={16} alt="" aria-hidden className={styles.icon} />
      </button>
      {typeof document !== "undefined"
        ? createPortal(
            <AnimatePresence>
              {anchor ? (
                <motion.div
                  ref={panelRef}
                  id={panelId}
                  className={styles.flyout}
                  style={{ top: anchor.top, left: anchor.left }}
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -4 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("a")) setAnchor(null);
                  }}
                >
                  <Link href={item.href} className={styles.flyoutHead}>
                    {item.label}
                  </Link>
                  {items === null ? (
                    <p className={styles.childEmpty}>Loading…</p>
                  ) : items.length === 0 ? (
                    <p className={styles.childEmpty}>{emptyText}</p>
                  ) : (
                    <ul className={styles.flyoutList}>
                      {items.map((child) => (
                        <li key={child.key}>
                          <TreeChildLink child={child} />
                        </li>
                      ))}
                    </ul>
                  )}
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}
    </>
  );
}
