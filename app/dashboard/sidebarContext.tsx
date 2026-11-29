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
  isCollapsed: boolean;
  setIsCollapsed: (value: boolean) => void;
  toggleSidebar: () => void;
}

const COMPACT_BREAKPOINT_PX = 768;
const SIDEBAR_EXPANDED_PX = 220;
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
  // Narrow screens start collapsed so content is never pushed off screen;
  // an explicit user choice wins until the window crosses the breakpoint.
  const isCompact = useSyncExternalStore(
    subscribeToCompact,
    getCompactSnapshot,
    getCompactServerSnapshot
  );
  const [choice, setChoice] = useState<{ compact: boolean; collapsed: boolean } | null>(null);
  const isCollapsed = choice && choice.compact === isCompact ? choice.collapsed : isCompact;

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--sidebar-width",
      `${isCollapsed ? SIDEBAR_COLLAPSED_PX : SIDEBAR_EXPANDED_PX}px`
    );
  }, [isCollapsed]);

  const setIsCollapsed = useCallback(
    (collapsed: boolean) => setChoice({ compact: isCompact, collapsed }),
    [isCompact]
  );
  const toggleSidebar = useCallback(
    () => setChoice({ compact: isCompact, collapsed: !isCollapsed }),
    [isCompact, isCollapsed]
  );

  return (
    <SidebarContext.Provider value={{ isCollapsed, setIsCollapsed, toggleSidebar }}>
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
