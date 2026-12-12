"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  ReactNode,
} from "react";

interface SidebarContextType {
  /** Below the compact breakpoint the sidebar is an off-canvas drawer. */
  isMobile: boolean;
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  isCollapsed: boolean;
  setIsCollapsed: (value: boolean) => void;
  toggleSidebar: () => void;
}

const COMPACT_BREAKPOINT_PX = 768;
const SIDEBAR_EXPANDED_PX = 256;
const SIDEBAR_COLLAPSED_PX = 60;
const COMPACT_QUERY = `(max-width: ${COMPACT_BREAKPOINT_PX}px)`;

const SidebarContext = createContext<SidebarContextType | undefined>(undefined);

function subscribeToCompact(onChange: () => void) {
  const query = window.matchMedia(COMPACT_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const getCompactSnapshot = () => window.matchMedia(COMPACT_QUERY).matches;
const getCompactServerSnapshot = () => false;

export function SidebarProvider({ children }: { children: ReactNode }) {
  // Phones get a drawer over the page; wider screens choose between the full
  // sidebar and the 60px rail.
  const isMobile = useSyncExternalStore(
    subscribeToCompact,
    getCompactSnapshot,
    getCompactServerSnapshot
  );
  const [railChoice, setRailChoice] = useState(false);
  const [drawer, setDrawer] = useState<{ open: boolean; mobile: boolean }>({ open: false, mobile: false });
  const isCollapsed = !isMobile && railChoice;
  // The drawer closes itself whenever the window leaves the phone layout.
  const isDrawerOpen = isMobile && drawer.open && drawer.mobile;

  useEffect(() => {
    const width = isMobile ? 0 : isCollapsed ? SIDEBAR_COLLAPSED_PX : SIDEBAR_EXPANDED_PX;
    document.documentElement.style.setProperty("--sidebar-width", `${width}px`);
  }, [isCollapsed, isMobile]);

  const setIsCollapsed = useCallback((collapsed: boolean) => setRailChoice(collapsed), []);
  const toggleSidebar = useCallback(() => {
    if (isMobile) setDrawer({ open: false, mobile: true });
    else setRailChoice((value) => !value);
  }, [isMobile]);
  const setDrawerOpen = useCallback((open: boolean) => setDrawer({ open, mobile: true }), []);

  return (
    <SidebarContext.Provider
      value={{ isMobile, isDrawerOpen, setDrawerOpen, isCollapsed, setIsCollapsed, toggleSidebar }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  const context = useContext(SidebarContext);
  if (context === undefined) {
    throw new Error("useSidebar must be used within a SidebarProvider");
  }
  return context;
}
