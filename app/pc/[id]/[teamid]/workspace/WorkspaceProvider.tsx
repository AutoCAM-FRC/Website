"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Part } from "@/app/types";
import * as api from "./api";

type LoadStatus = "loading" | "ready" | "missing" | "error";

/** A material (part category) and its parts, loaded once for its page. */
export interface Workspace {
  teamId: string;
  status: LoadStatus;
  error: string | null;
  category: api.CategoryInfo | null;
  parts: Part[];
}

const Ctx = createContext<Workspace | null>(null);

export function WorkspaceProvider({ categoryId, teamId, children }: { categoryId: string; teamId: string; children: ReactNode }) {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<api.CategoryInfo | null>(null);
  const [parts, setParts] = useState<Part[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      const info = await api.fetchCategory(teamId, categoryId);
      if (!info) return { info: null, parts: [] };
      return { info, parts: await api.fetchParts(info.id) };
    })()
      .then(({ info, parts }) => {
        if (!active) return;
        setCategory(info);
        setParts(parts);
        setStatus(info ? "ready" : "missing");
      })
      .catch((err: unknown) => {
        if (!active) return;
        console.error("Failed to load material:", err);
        setError(err instanceof Error ? err.message : "Couldn’t load this material.");
        setStatus("error");
      });
    return () => {
      active = false;
    };
  }, [categoryId, teamId]);

  const value = useMemo<Workspace>(() => ({ teamId, status, error, category, parts }), [teamId, status, error, category, parts]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): Workspace {
  const ws = useContext(Ctx);
  if (!ws) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return ws;
}
