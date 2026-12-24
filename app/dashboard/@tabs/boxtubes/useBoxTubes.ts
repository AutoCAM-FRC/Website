"use client";

import { useEffect, useState } from "react";
import { fetchTeamTubes, pollTubeStatus, type BoxTubeWithStatus } from "./boxTubeApi";

const POLL_MS = 5000;

type ListState = { teamId: number | null; tubes: BoxTubeWithStatus[] | null; error: string | null };

/** The team's box tubes with their latest CAM state, refreshed every few seconds. */
export function useBoxTubes(teamId: number | null) {
  const [state, setState] = useState<ListState>({ teamId: null, tubes: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (teamId == null) return;
    let active = true;
    fetchTeamTubes(teamId)
      .then((tubes) => active && setState({ teamId, tubes, error: null }))
      .catch((err: Error) => active && setState({ teamId, tubes: null, error: err.message }));
    return () => {
      active = false;
    };
  }, [teamId, attempt]);

  const ids = state.teamId === teamId ? (state.tubes ?? []).map((t) => t.id).join(",") : "";
  useEffect(() => {
    if (!ids) return;
    let active = true;
    const timer = setInterval(async () => {
      const list = ids.split(",").map(Number);
      const updates = await Promise.all(list.map(async (id) => [id, await pollTubeStatus(id)] as const));
      if (!active) return;
      // A tube whose check failed keeps the status it had.
      const byId = new Map(updates.filter(([, status]) => status !== null));
      setState((prev) => ({
        ...prev,
        tubes: prev.tubes?.map((tube) => (byId.has(tube.id) ? { ...tube, error: undefined, eta: undefined, ...byId.get(tube.id) } : tube)) ?? null,
      }));
    }, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [ids]);

  const current = state.teamId === teamId ? state : { tubes: null, error: null };
  return { tubes: current.tubes, error: current.error, retry: () => setAttempt((n) => n + 1) };
}
