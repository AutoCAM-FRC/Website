"use client";

import {
  DashboardEventsProvider,
  useDashboardEvents,
} from "@/app/dashboard/dashboardTeam";
import { SidebarProvider, useSidebar } from "@/app/dashboard/sidebarContext";
import styles from "./layout.module.css";
import { Avatar } from "@/components/Avatar/Avatar";
import { useMyAvatar } from "@/components/Avatar/useMyAvatar";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth/client";
import trpcClient from '@/lib/trpc/client';
import Image from "next/image";
import { Suspense, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { Check, ChevronsUpDown, LogOut, Menu, PanelLeft, Plus, Search, TriangleAlert, UserPlus, UserRound, X } from "lucide-react";
import { SidebarNav, type NavItem } from "./sidebar/SidebarNav";
import { GhostButton, PrimaryButton, SecondaryButton } from "@/components/Buttons/Buttons";
import { useSelectedLayoutSegment, usePathname } from "next/navigation";
import { inferRouterOutputs } from "@trpc/server";
import { AppRouter } from "@/lib/api";
import { TopNavFrame } from "./shell/TopNavShell";
import shell from "./shell/shell.module.css";

/** Where a shared control is drawn: in the phone drawer, or in the desktop top bar. */
type Placement = "sidebar" | "top";

type TeamList = inferRouterOutputs<AppRouter>["teams"]["get"];

// Patch performance.measure to suppress parallel route timing errors
if (typeof window !== "undefined" && window.performance?.measure) {
  const origMeasure = window.performance.measure.bind(window.performance);
  window.performance.measure = (...args: Parameters<Performance["measure"]>) => {
    try {
      return origMeasure(...args);
    } catch (err) {
      if (err instanceof Error && err.message.includes("cannot have a negative time stamp")) {
        return undefined as unknown as PerformanceMeasure;
      }
      throw err;
    }
  };
}

function useCurrentTab() {
  const segment = useSelectedLayoutSegment("tabs");
  const path = usePathname();
  if (!segment && path.includes("/dashboard/settings"))
    return "settings";
  if (path.startsWith("/pc/")) return "plates";
  // Nested tab routes (e.g. /dashboard/boxtubes/15/cam) still belong to their tab.
  return segment ?? path.match(/^\/dashboard\/([^/?]+)/)?.[1] ?? "default";
}

function TeamDropdown({ placement = "sidebar" }: { placement?: Placement }) {
  const [open, setOpen] = useState(false);
  const { team, teamsLoaded, markTeamsLoaded, setTeam, teamsRefreshCount, unreachable, markUnreachable, retryConnection } = useDashboardEvents();
  const [teams, setTeams] = useState<TeamList>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { isCollapsed } = useSidebar();

  useEffect(() => {
    let mounted = true;
    async function loadTeams() {
      try {
        // Give up after a while so a stalled server shows a retry, not "Loading…" forever.
        const data = await trpcClient.teams.get.query(undefined, { signal: AbortSignal.timeout(20_000) });
        if (mounted) {
          setTeams(data);
          if (!team) {
            const requested = Number(new URLSearchParams(window.location.search).get("team"));
            setTeam(data.find(t => t.id === requested) ?? data[0]);
          }
        }
      } catch (err) {
        console.error("Failed to load teams:", err);
        if (mounted && !team) markUnreachable();
      } finally {
        if (mounted) markTeamsLoaded();
      }
    }
    loadTeams();
    return () => {
      mounted = false;
    };
  }, [setTeam, markTeamsLoaded, markUnreachable, teamsRefreshCount, team]);

  useEffect(() => {
    if (!open) return;
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"],[role="menuitem"]') ?? []);
    const initial = items().find(item => item.getAttribute("aria-checked") === "true") ?? items()[0];
    initial?.focus();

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
      const nextIndex = e.key === "ArrowDown" ? (index + 1) % list.length : (index - 1 + list.length) % list.length;
      list[nextIndex]?.focus();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (isCollapsed && placement === "sidebar") return null;

  const offline = unreachable && !team;
  const label = team?.name || (offline ? "Can't reach AutoCAM" : teamsLoaded ? "No team" : "Loading…");
  const top = placement === "top";

  return (
    <div className={styles.teamDropdownContainer} ref={containerRef}>
      <button
        type="button"
        ref={triggerRef}
        className={top ? shell.teamTrigger : styles.teamTrigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={offline ? "Can't reach AutoCAM. Try again" : `Team: ${label}. Switch team`}
        title={offline ? "AutoCAM didn't answer. Click to try again." : team?.name}
        onClick={() => (offline ? retryConnection() : setOpen(value => !value))}
      >
        <span className={styles.teamTriggerText}>{label}</span>
        <ChevronsUpDown aria-hidden className={styles.teamTriggerIcon} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={top ? `${styles.teamMenu} ${shell.teamMenu}` : styles.teamMenu}
            role="menu"
            aria-label="Teams"
            ref={menuRef}
          >
            {teams.length > 0 && <div className={styles.menuLabel}>Teams</div>}
            {teams.map(t => {
              const current = t.id === team?.id;
              return (
                <button
                  type="button"
                  key={t.id}
                  role="menuitemradio"
                  aria-checked={current}
                  tabIndex={-1}
                  className={styles.menuItem}
                  title={t.name}
                  onClick={() => {
                    setTeam(t);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                >
                  <span className={styles.menuItemText}>{t.name}</span>
                  {current ? <Check aria-hidden className={styles.menuCheck} /> : null}
                </button>
              );
            })}
            {teams.length > 0 && <div className={styles.menuDivider} role="separator" />}
            <Link
              href="/dashboard/settings/newteam"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => setOpen(false)}
            >
              <Plus aria-hidden className={styles.menuIcon} />
              <span className={styles.menuItemText}>New team…</span>
            </Link>
            <Link
              href="/dashboard/settings/jointeam"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => setOpen(false)}
            >
              <UserPlus aria-hidden className={styles.menuIcon} />
              <span className={styles.menuItemText}>Join a team…</span>
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

type SidebarSearchResults = {
  parts: Array<{
    id: number;
    name: string;
    epic: string;
    ticket: string;
    quantity: number;
    category: { id: number; material: string; thickness: number };
  }>;
  partCategories: Array<{ id: number; material: string; thickness: number }>;
  boxTubes: Array<{
    id: number;
    name: string;
    epic: string;
    ticket: string;
    quantity: number;
  }>;
};

const SEARCH_MIN_CHARS = 2;
const SEARCH_DEBOUNCE_MS = 250;

function SidebarSearch({ placement = "sidebar" }: { placement?: Placement }) {
  const { team } = useDashboardEvents();
  const { isCollapsed } = useSidebar();
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  // The answer for one query; loading and staleness are derived from the current query.
  const [response, setResponse] = useState<{ q: string; results: SidebarSearchResults | null; error: string | null } | null>(null);
  const q = query.trim();
  const isSearching = Boolean(team) && q.length >= SEARCH_MIN_CHARS;
  const answer = isSearching && response?.q === q ? response : null;
  const isLoading = isSearching && !answer;
  const error = answer?.error ?? null;
  const results = answer?.results ?? null;

  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!team || q.length < SEARCH_MIN_CHARS) return;
    const controller = new AbortController();
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch(`/api/teams/${team.id}/search?q=${encodeURIComponent(q)}&limit=6`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Search failed (${res.status})`);
        const data: SidebarSearchResults = await res.json();
        setResponse({ q, results: data, error: null });
      } catch (err) {
        if ((err instanceof DOMException || err instanceof Error) && err.name === "AbortError") return;
        console.error("Sidebar search error:", err);
        setResponse({ q, results: null, error: "Search failed" });
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [q, team]);

  // "/" jumps to the top bar search from anywhere that isn't already taking text, as on GitHub.
  useEffect(() => {
    if (placement !== "top") return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], [role='dialog']")) return;
      const input = inputRef.current;
      if (!input || input.disabled) return;
      e.preventDefault();
      input.focus();
      input.select();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [placement]);

  if (isCollapsed && placement === "sidebar") return null;
  const top = placement === "top";

  const parts = results?.parts ?? [];
  const partCategories = results?.partCategories ?? [];
  const boxTubes = results?.boxTubes ?? [];
  const hasAnyResults =
    parts.length > 0 || partCategories.length > 0 || boxTubes.length > 0;

  function closeAndClear() {
    setIsOpen(false);
    setQuery("");
  }

  function openCategory(categoryId: number) {
    if (!team) return;
    router.push(`/pc/${categoryId}/${team.id}`);
    closeAndClear();
  }

  function openBoxTubes() {
    router.push("/dashboard/boxtubes");
    closeAndClear();
  }

  return (
    <div className={styles.sidebarSearchContainer} ref={containerRef}>
      <div className={top ? `${styles.sidebarSearchInput} ${shell.searchInput}` : styles.sidebarSearchInput}>
        <Search aria-hidden className={styles.sidebarSearchIcon} />
        <input
          ref={inputRef}
          type="search"
          aria-label="Search parts, box tubes and categories"
          aria-keyshortcuts={top ? "/" : undefined}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={team ? (top ? "Search parts, plates, box tubes" : "Search") : "Select a team first"}
          disabled={!team}
        />
        {top && team && query.length === 0 ? (
          <kbd className={shell.searchKbd} aria-hidden>/</kbd>
        ) : null}
        {query.length > 0 && (
          <button
            type="button"
            className={styles.sidebarSearchClear}
            onClick={closeAndClear}
            aria-label="Clear search"
          >
            <X aria-hidden />
          </button>
        )}
      </div>

      <AnimatePresence>
        {isOpen && q.length >= 2 && (isLoading || error || results) && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}
            className={top ? `${styles.sidebarSearchResults} ${shell.searchResults}` : styles.sidebarSearchResults}
          >
            {isLoading ? (
              <div className={styles.sidebarSearchEmpty}>Searching…</div>
            ) : error ? (
              <div className={styles.sidebarSearchEmpty}>{error}</div>
            ) : !hasAnyResults ? (
              <div className={styles.sidebarSearchEmpty}>No results</div>
            ) : (
              <>
                {parts.length > 0 && (
                  <div>
                    <div className={styles.sidebarSearchSectionHeader}>
                      Parts
                    </div>
                    {parts.map((p) => (
                      <div
                        key={`part-${p.id}`}
                        className={styles.sidebarSearchResultRow}
                        role="button"
                        tabIndex={0}
                        onClick={() => openCategory(p.category.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") openCategory(p.category.id);
                        }}
                      >
                        <div className={styles.sidebarSearchResultMain}>
                          <div className={styles.sidebarSearchResultTitle}>
                            {p.name}
                          </div>
                          <div className={styles.sidebarSearchResultMeta}>
                            Epic {p.epic} · Ticket {p.ticket} · Qty {p.quantity}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={styles.sidebarSearchCategoryPill}
                          onClick={(e) => {
                            e.stopPropagation();
                            openCategory(p.category.id);
                          }}
                          title="Open part category"
                        >
                          {p.category.material} · {p.category.thickness} in
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {partCategories.length > 0 && (
                  <div>
                    <div className={styles.sidebarSearchSectionHeader}>
                      Plates
                    </div>
                    {partCategories.map((c) => (
                      <div
                        key={`cat-${c.id}`}
                        className={styles.sidebarSearchResultRow}
                        role="button"
                        tabIndex={0}
                        onClick={() => openCategory(c.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") openCategory(c.id);
                        }}
                      >
                        <div className={styles.sidebarSearchResultMain}>
                          <div className={styles.sidebarSearchResultTitle}>
                            {c.material}
                          </div>
                          <div className={styles.sidebarSearchResultMeta}>
                            {c.thickness} in
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {boxTubes.length > 0 && (
                  <div>
                    <div className={styles.sidebarSearchSectionHeader}>
                      Box Tubes
                    </div>
                    {boxTubes.map((bt) => (
                      <div
                        key={`bt-${bt.id}`}
                        className={styles.sidebarSearchResultRow}
                        role="button"
                        tabIndex={0}
                        onClick={openBoxTubes}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") openBoxTubes();
                        }}
                      >
                        <div className={styles.sidebarSearchResultMain}>
                          <div className={styles.sidebarSearchResultTitle}>
                            {bt.name}
                          </div>
                          <div className={styles.sidebarSearchResultMeta}>
                            Epic {bt.epic} · Ticket {bt.ticket} · Qty {bt.quantity}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const PRIMARY_NAV: NavItem[] = [
  { key: "plates", href: "/dashboard/plates", label: "Plates", icon: "/dashboard/Sidebar/Plates.svg" },
  { key: "boxtubes", href: "/dashboard/boxtubes", label: "Box tubes", icon: "/dashboard/Sidebar/boxtubes.svg" },
  // Drafts now hang off Upload (badge here, link on the Upload page); quantities are edited per plate.
  { key: "upload", href: "/dashboard/upload", label: "Upload", icon: "/dashboard/Sidebar/Upload.svg" },
];

const SECONDARY_NAV: NavItem[] = [
  { key: "deleted", href: "/dashboard/deleted", label: "Recently deleted", icon: "/dashboard/Sidebar/Deleted.svg" },
  { key: "settings", href: "/dashboard/settings/personal", label: "Settings", icon: "/dashboard/Sidebar/settings.svg" },
];

function ProfileMenu({ collapsed }: { collapsed: boolean }) {
  const { avatar } = useMyAvatar();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    async function fetchSession() {
      try {
        const { data, error } = await authClient.getSession();
        if (cancelled) return;
        if (error || !data?.user) {
          setUsername("");
          setEmail("");
          return;
        }
        setUsername(data.user.name ?? "");
        setEmail(data.user.email?.endsWith("@demo.invalid") ? "Guest session" : data.user.email ?? "");
      } catch (err) {
        if (!cancelled) console.error("Failed to fetch session:", err);
      }
    }
    fetchSession();
    return () => {
      cancelled = true;
    };
  }, []);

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

  async function logOut() {
    setOpen(false);
    await authClient.signOut();
    router.push("/login");
  }

  return (
    <div className={styles.profile} ref={containerRef}>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className={`${styles.profileMenu} ${collapsed ? styles.profileMenuCollapsed : ""}`}
            role="menu"
            aria-label="Account"
            ref={menuRef}
          >
            <Link
              href="/dashboard/settings/personal"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => setOpen(false)}
            >
              <UserRound aria-hidden className={styles.menuIcon} />
              <span className={styles.menuItemText}>Account settings</span>
            </Link>
            <button type="button" role="menuitem" tabIndex={-1} className={styles.menuItem} onClick={() => void logOut()}>
              <LogOut aria-hidden className={styles.menuIcon} />
              <span className={styles.menuItemText}>Log out</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <button
        type="button"
        ref={triggerRef}
        id={styles.profileContainer}
        className={collapsed ? styles.profileCollapsed : ""}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${username || email || "you"}`}
        onClick={() => setOpen(value => !value)}
      >
        {avatar ? (
          <Avatar name={avatar.name || username} email={avatar.email || email} seed={avatar.userId} src={avatar.src} size={28} decorative className={styles.profileAvatar} />
        ) : (
          <Image loading="eager" src="/dashboard/UserIcon.svg" width={32} height={32} alt="" aria-hidden id={styles.profileicon} />
        )}
        {!collapsed && (
          <span id={styles.profileinfo}>
            <span id={styles.username}>{username}</span>
            <span id={styles.email} title={email}>{email}</span>
          </span>
        )}
        {!collapsed && <ChevronsUpDown aria-hidden className={styles.profileChevron} />}
      </button>
    </div>
  );
}

function Sidebar() {
  const tab = useCurrentTab();
  const { isCollapsed, toggleSidebar, isMobile, isDrawerOpen, setDrawerOpen } = useSidebar();
  const { team } = useDashboardEvents();
  const asideRef = useRef<HTMLElement>(null);

  // The phone drawer behaves like a dialog: focus moves in, Escape closes it.
  useEffect(() => {
    if (!isDrawerOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    asideRef.current?.querySelector<HTMLElement>("a[aria-current='page'], a, button")?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawerOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [isDrawerOpen, setDrawerOpen]);

  const hiddenDrawer = isMobile && !isDrawerOpen;

  return (
    <>
      {isMobile ? (
        <div
          className={`${styles.drawerScrim} ${isDrawerOpen ? styles.drawerScrimOpen : ""}`}
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
      ) : null}
      <aside
        ref={asideRef}
        id="app-sidebar"
        className={`${styles.sidebar} ${isCollapsed ? `${styles.sidebarCollapsed} sidebar-rail` : ""} ${isMobile ? styles.sidebarDrawer : ""} ${isDrawerOpen ? styles.sidebarDrawerOpen : ""}`}
        aria-label="Sidebar"
        inert={hiddenDrawer || undefined}
        role={isDrawerOpen ? "dialog" : undefined}
        aria-modal={isDrawerOpen || undefined}
      >
        <div className={styles.topSidebar}>
          <button
            type="button"
            className={styles.menuToggle}
            onClick={toggleSidebar}
            aria-label={isMobile ? "Close menu" : isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={isMobile ? undefined : !isCollapsed}
          >
            {isMobile ? <X aria-hidden /> : <PanelLeft aria-hidden />}
          </button>
          {!isCollapsed && (
            <Link href="/" className={styles.brand} aria-label="AutoCAM home">
              <Image loading="eager" src="/index/Document.svg" width={28} height={28} alt="" aria-hidden className={styles.logoicon} />
              <span className={styles.logoText + " secondarytextGradient"}>AutoCAM</span>
            </Link>
          )}
        </div>
        <div className={styles.teamDropdownWrapper}>
          <TeamDropdown />
        </div>
        {!isCollapsed && (
          <div className={styles.sidebarSearchWrapper}>
            <SidebarSearch key={team?.id ?? "none"} />
          </div>
        )}
        <Suspense fallback={<div className={styles.navFallback} />}>
          <SidebarNav tab={tab} primary={PRIMARY_NAV} secondary={SECONDARY_NAV} />
        </Suspense>
        <ProfileMenu collapsed={isCollapsed} />
      </aside>
    </>
  );
}

/** Phone-only bar: menu button and wordmark. */
function MobileTopBar() {
  const { isMobile, isDrawerOpen, setDrawerOpen } = useSidebar();
  if (!isMobile) return null;
  return (
    <header className={styles.mobileBar}>
      <button
        type="button"
        className={styles.menuToggle}
        aria-label="Open menu"
        aria-controls="app-sidebar"
        aria-expanded={isDrawerOpen}
        onClick={() => setDrawerOpen(true)}
      >
        <Menu aria-hidden />
      </button>
      <Link href="/dashboard/plates" className={styles.brand} aria-label="AutoCAM home">
        <Image loading="eager" src="/index/Document.svg" width={22} height={22} alt="" aria-hidden className={styles.logoicon} />
      </Link>
    </header>
  );
}

/** Sidebar, team context and verification prompts around any signed-in page. */
export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className={styles.container}>
      <SidebarProvider>
        <DashboardEventsProvider>
          <ShellFrame>{children}</ShellFrame>
          <EmailVerificationModal />
          <EmailVerificationWarning />
        </DashboardEventsProvider>
      </SidebarProvider>
    </div>
  );
}

function ShellFrame({ children }: { children: React.ReactNode }) {
  const { isDrawerOpen, isMobile } = useSidebar();
  const tab = useCurrentTab();
  const { team } = useDashboardEvents();

  // Phones keep the off-canvas drawer; wider screens get the top bar and side nav.
  if (isMobile) {
    return (
      <div className={styles.mainContent}>
        <Sidebar />
        <main className={styles.main} data-tour="main" inert={isDrawerOpen || undefined}>
          <MobileTopBar />
          {children}
        </main>
      </div>
    );
  }

  return (
    <TopNavFrame
      tab={tab}
      teamSwitcher={<TeamDropdown placement="top" />}
      search={<SidebarSearch key={team?.id ?? "none"} placement="top" />}
    >
      {children}
    </TopNavFrame>
  );
}

function EmailVerificationModal() {
  const { emailVerified, guest, isLoadingAuth, userId, userEmail, sessionExpiresAt } =
    useDashboardEvents();
  const [dismissed, setDismissed] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  const storageKey =
    userId && !isLoadingAuth
      ? `autocam:emailVerificationModalDismissed:${userId}:${
          sessionExpiresAt ?? "unknown"
        }`
      : null;
  const isStorageDismissed =
    storageKey && typeof window !== "undefined"
      ? sessionStorage.getItem(storageKey) === "1"
      : false;
  const open =
    !isLoadingAuth &&
    !emailVerified &&
    !guest &&
    !!userId &&
    !pathname.includes("/dashboard/settings/personal") &&
    !dismissed &&
    !isStorageDismissed;

  const close = () => {
    if (storageKey) {
      sessionStorage.setItem(storageKey, "1");
    }
    setDismissed(true);
  };

  if (!open) return null;

  return (
    <div className={styles.verificationModalOverlay} role="presentation">
      <div
        className={styles.verificationModal}
        role="dialog"
        aria-modal="true"
        aria-label="Verify your email"
      >
        <div className={styles.verificationModalHeader}>
          <div className={styles.verificationModalTitle}>
            Verify your email
          </div>
          <GhostButton size="sm" iconOnly onClick={close} aria-label="Close">
            <X aria-hidden />
          </GhostButton>
        </div>
        <div className={styles.verificationModalBody}>
          <p className={styles.verificationModalText}>
            We sent a verification link to{" "}
            <span className={styles.verificationModalEmail}>
              {userEmail ?? "your email"}
            </span>
            . Open it to verify your account, or check your spam folder if it hasn’t arrived.
          </p>
        </div>
        <div className={styles.verificationModalActions}>
          <SecondaryButton onClick={close}>Not now</SecondaryButton>
          <PrimaryButton
            onClick={() => {
              close();
              router.push("/dashboard/settings/personal");
            }}
          >
            Verify email
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function EmailVerificationWarning() {
  const { emailVerified, guest, isLoadingAuth } = useDashboardEvents();

  if (isLoadingAuth || emailVerified || guest) {
    return null;
  }

  return (
    <div className={styles.verificationWarning} role="status">
      <TriangleAlert aria-hidden className={styles.warningIcon} />
      <div className={styles.warningContent}>
        <span className={styles.warningText}>
          Email not verified. Some features are disabled.
        </span>
        <Link className={styles.warningLink} href="/dashboard/settings/personal">
          Verify now
        </Link>
      </div>
    </div>
  );
}
