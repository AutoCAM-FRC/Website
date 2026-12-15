"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Box, FileClock, LogOut, Plus, Settings, Upload, UserRound, Users } from "lucide-react";
import { authClient } from "@/lib/auth/client";
import { Avatar } from "@/components/Avatar/Avatar";
import { useMyAvatar } from "@/components/Avatar/useMyAvatar";
import { buttonClass } from "@/components/Buttons/Buttons";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import styles from "./shell.module.css";

/** Open state, outside-click and Escape/arrow-key handling shared by the top bar menus. */
function useMenu() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    items()[0]?.focus();
    function onPointer(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const list = items();
      const index = list.indexOf(document.activeElement as HTMLElement);
      list[e.key === "ArrowDown" ? (index + 1) % list.length : (index - 1 + list.length) % list.length]?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return { open, setOpen, containerRef, triggerRef, menuRef };
}

function MenuPanel({ menuRef, label, children }: { menuRef: React.RefObject<HTMLDivElement | null>; label: string; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      className={styles.menu}
      role="menu"
      aria-label={label}
      ref={menuRef}
    >
      {children}
    </motion.div>
  );
}

function MenuLink({ href, icon, children, onSelect }: { href: string; icon: ReactNode; children: ReactNode; onSelect: () => void }) {
  return (
    <Link href={href} role="menuitem" tabIndex={-1} className={styles.menuItem} onClick={onSelect}>
      <span className={styles.menuIcon} aria-hidden>{icon}</span>
      <span className={styles.menuText}>{children}</span>
    </Link>
  );
}

/** GitHub's "+" menu: everything that creates something lives here instead of in the nav. */
export function NewMenu() {
  const { open, setOpen, containerRef, triggerRef, menuRef } = useMenu();
  const close = () => setOpen(false);

  return (
    <div className={styles.menuAnchor} ref={containerRef}>
      <button
        type="button"
        ref={triggerRef}
        className={buttonClass({ variant: "primary", size: "sm", iconOnly: true }, styles.newTrigger)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Create new"
        title="Create new"
        onClick={() => setOpen((v) => !v)}
      >
        <Plus aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <MenuPanel menuRef={menuRef} label="Create">
            <MenuLink href="/dashboard/upload" icon={<Upload />} onSelect={close}>Upload plate part</MenuLink>
            <MenuLink href="/dashboard/upload?type=box_tube" icon={<Box />} onSelect={close}>Upload box tube</MenuLink>
          </MenuPanel>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Drafts icon in the top bar, with a count bubble on its top-right corner when there are any. */
export function DraftsButton() {
  const { draftCount } = useDashboardEvents();
  const pathname = usePathname();
  const current = pathname.startsWith("/dashboard/drafts");
  const label = draftCount > 0 ? `Drafts, ${draftCount} unfinished` : "Drafts";

  return (
    <Link
      href="/dashboard/drafts"
      className={`${styles.iconButton} ${current ? styles.iconButtonCurrent : ""}`}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      title={label}
    >
      <FileClock aria-hidden />
      {draftCount > 0 ? (
        <span className={styles.countBubble} aria-hidden>
          {draftCount > 99 ? "99+" : draftCount}
        </span>
      ) : null}
    </Link>
  );
}

/** Avatar button on the right of the top bar; Settings moved here out of the main nav. */
export function AccountMenu() {
  const { open, setOpen, containerRef, triggerRef, menuRef } = useMenu();
  const { avatar } = useMyAvatar();
  const { team } = useDashboardEvents();
  const [who, setWho] = useState<{ name: string; email: string }>({ name: "", email: "" });
  const router = useRouter();
  const close = () => setOpen(false);

  useEffect(() => {
    let cancelled = false;
    authClient
      .getSession()
      .then(({ data }) => {
        if (cancelled || !data?.user) return;
        const email = data.user.email ?? "";
        setWho({ name: data.user.name ?? "", email: email.endsWith("@demo.invalid") ? "Guest session" : email });
      })
      .catch((err) => console.error("Failed to fetch session:", err));
    return () => {
      cancelled = true;
    };
  }, []);

  async function logOut() {
    close();
    await authClient.signOut();
    router.push("/login");
  }

  return (
    <div className={styles.menuAnchor} ref={containerRef}>
      <button
        type="button"
        ref={triggerRef}
        className={styles.avatarTrigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${who.name || who.email || "you"}`}
        onClick={() => setOpen((v) => !v)}
      >
        {avatar ? (
          <Avatar name={avatar.name || who.name} email={avatar.email || who.email} seed={avatar.userId} src={avatar.src} size={28} decorative />
        ) : (
          <span className={styles.avatarFallback}><UserRound aria-hidden /></span>
        )}
      </button>
      <AnimatePresence>
        {open && (
          <MenuPanel menuRef={menuRef} label="Account">
            <div className={styles.menuHeader}>
              <span className={styles.menuHeaderName}>{who.name || "Signed in"}</span>
              <span className={styles.menuHeaderEmail} title={who.email}>{who.email}</span>
            </div>
            <div className={styles.menuDivider} role="separator" />
            <MenuLink href="/dashboard/settings/personal" icon={<UserRound />} onSelect={close}>Your account</MenuLink>
            {team ? (
              <MenuLink href={`/dashboard/settings/teams/${team.id}`} icon={<Settings />} onSelect={close}>
                Team settings
              </MenuLink>
            ) : null}
            <MenuLink href="/dashboard/settings/jointeam" icon={<Users />} onSelect={close}>Join a team</MenuLink>
            <div className={styles.menuDivider} role="separator" />
            <button type="button" role="menuitem" tabIndex={-1} className={styles.menuItem} onClick={() => void logOut()}>
              <span className={styles.menuIcon} aria-hidden><LogOut /></span>
              <span className={styles.menuText}>Log out</span>
            </button>
          </MenuPanel>
        )}
      </AnimatePresence>
    </div>
  );
}
