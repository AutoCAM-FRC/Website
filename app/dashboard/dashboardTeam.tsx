"use client";
import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Team } from "@/app/types";
import { authClient } from "@/lib/auth/client";

type TabEvents = {
  team: Team | null;
  teamsLoaded: boolean;
  markTeamsLoaded: () => void;
  setTeam: React.Dispatch<React.SetStateAction<Team | null>>;
  emailVerified: boolean;
  guest: boolean;
  isLoadingAuth: boolean;
  userId: string | null;
  userEmail: string | null;
  sessionExpiresAt: string | null;
  teamsRefreshCount: number;
  triggerTeamsRefresh: () => void;
  /** AutoCAM did not answer (sign-in check or team list); the shell offers a retry. */
  unreachable: boolean;
  markUnreachable: () => void;
  retryConnection: () => void;
  draftCount: number;
  notifyDraftCountChange: () => void;
  /** Bumps when part categories or their plates change, so the sidebar tree reloads. */
  categoriesVersion: number;
  notifyCategoriesChanged: () => void;
};

const Ctx = createContext<TabEvents | null>(null);

export function DashboardEventsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [team, setTeam] = useState<Team | null>(null);
  const [teamsLoaded, setTeamsLoaded] = useState(false);
  const [guest,setGuest]=useState(false);
  const [emailVerified, setEmailVerified] = useState(true); // Default to true to avoid flash
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [teamsRefreshCount, setTeamsRefreshCount] = useState(0);
  // Count per team, so switching teams never shows the previous team's number.
  const [draftState, setDraftState] = useState<{ teamId: number | null; count: number }>({ teamId: null, count: 0 });
  const [draftCountRefresh, setDraftCountRefresh] = useState(0);
  const [categoriesVersion, setCategoriesVersion] = useState(0);
  // AutoCAM did not answer the sign-in check (timed out or offline).
  const [unreachable, setUnreachable] = useState(false);
  const [connectionRetry, setConnectionRetry] = useState(0);

  useEffect(() => {
    let lastCheck = 0;
    async function checkEmailVerification() {
      lastCheck = Date.now();
      try {
        const { data, error } = await authClient.getSession();
        // A server error (say the database is down) is "couldn't check", not "signed out".
        setUnreachable(!data?.user && !!error && error.status !== 401);
        // The sign-in ran out (or was signed out elsewhere) while this page was
        // open: go to Log in instead of waiting on requests that will all fail.
        if (!data?.user && (!error || error.status === 401)) {
          window.location.replace("/login");
          return;
        }
        if (data?.user) {
          setGuest((data as typeof data & {guest?:boolean}).guest===true);
          setEmailVerified(data.user.emailVerified ?? false);
          setUserId(data.user.id ?? null);
          setUserEmail(data.user.email ?? null);
          const expiresAt = (data as unknown as { session?: { expiresAt?: unknown } })
            ?.session?.expiresAt;
          if (expiresAt instanceof Date) setSessionExpiresAt(expiresAt.toISOString());
          else if (typeof expiresAt === "string") setSessionExpiresAt(expiresAt);
          else if (typeof expiresAt === "number") setSessionExpiresAt(new Date(expiresAt).toISOString());
          else setSessionExpiresAt(null);
        } else {
          setUserId(null);
          setUserEmail(null);
          setSessionExpiresAt(null);
        }
      } catch (err) {
        console.error("Error checking the sign-in:", err);
        setUnreachable(true);
      } finally {
        setIsLoadingAuth(false);
      }
    }
    checkEmailVerification();
    // A tab left in the background (or restored by the browser) may have been
    // signed out meanwhile; check again when it comes back, at most once a minute.
    function onVisible() {
      if (document.visibilityState === "visible" && Date.now() - lastCheck > 60_000) checkEmailVerification();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [connectionRetry]);

  // Fetch draft count when team changes or when notified
  useEffect(() => {
    if (!team) return;

    const teamId = team.id;
    let mounted = true;

    async function fetchDraftCount() {
      try {
        const res = await fetch(`/api/teams/${teamId}/drafts/count`);
        if (res.ok && mounted) {
          const data = await res.json();
          setDraftState({ teamId, count: data.count ?? 0 });
        }
      } catch (err) {
        console.error("Failed to fetch draft count:", err);
      }
    }

    fetchDraftCount();

    // Refresh periodically
    const interval = setInterval(fetchDraftCount, 30000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [team, draftCountRefresh]);

  const draftCount = team && draftState.teamId === team.id ? draftState.count : 0;

  const value = useMemo(
    () => ({
      team,
      teamsLoaded,
      markTeamsLoaded: () => setTeamsLoaded(true),
      setTeam,
      emailVerified,
      guest,
      isLoadingAuth,
      userId,
      userEmail,
      sessionExpiresAt,
      teamsRefreshCount,
      triggerTeamsRefresh: () => setTeamsRefreshCount((c) => c + 1),
      unreachable,
      markUnreachable: () => setUnreachable(true),
      retryConnection: () => {
        setUnreachable(false);
        setTeamsLoaded(false);
        setConnectionRetry((c) => c + 1);
        setTeamsRefreshCount((c) => c + 1);
      },
      draftCount,
      notifyDraftCountChange: () => setDraftCountRefresh((c) => c + 1),
      categoriesVersion,
      notifyCategoriesChanged: () => setCategoriesVersion((c) => c + 1),
    }),
    [team, teamsLoaded, emailVerified, guest, isLoadingAuth, userId, userEmail, sessionExpiresAt, teamsRefreshCount, unreachable, draftCount, categoriesVersion]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDashboardEvents() {
  const v = useContext(Ctx);
  if (!v)
    throw new Error(
      "useDashboardEvents must be used inside DashboardEventsProvider"
    );
  return v;
}
