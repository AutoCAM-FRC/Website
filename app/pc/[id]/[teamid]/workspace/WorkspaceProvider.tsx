"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Part, Plate, PlatesJob } from "@/app/types";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import type { PlateJobRun } from "../PartsToPlates/components/helpers";
import * as api from "./api";
import {
  DRAFT_ID_START,
  hasActiveJob,
  isDraftPlate,
  sameParts,
  sortPlates,
  toAssignmentMap,
  unplacedQuantity,
  type AssignmentMap,
  type PartCount,
  type PlateParts,
} from "./model";
import { usePlateSaves, type SaveStatus } from "./usePlateSaves";

const POLL_MS = 2500;
const DEFAULT_PLATE_IN = { width: 24, length: 48 };

type LoadStatus = "loading" | "ready" | "missing" | "error";

interface ServerSnapshot {
  parts: Part[];
  plates: Plate[];
  saved: AssignmentMap;
}

function withoutKey<T>(record: Record<number, T>, key: number): Record<number, T> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => Number(k) !== key));
}

export interface Workspace {
  teamId: string;
  status: LoadStatus;
  error: string | null;
  category: api.CategoryInfo | null;
  parts: Part[];
  plates: Plate[];
  saved: AssignmentMap;
  local: AssignmentMap;
  jobs: Record<number, PlatesJob[]>;
  saveStatus: Record<number, SaveStatus>;
  unplaced: (partId: number) => number;
  isDirty: (plateId: number) => boolean;
  reload: () => Promise<void>;
  setPartQuantity: (plateId: number, partId: number, quantity: number) => void;
  addPlate: () => number;
  updatePlate: (plateId: number, update: Partial<Pick<Plate, "width" | "length" | "true_depth">>) => void;
  deletePlate: (plateId: number) => Promise<void>;
  arrange: (plateId: number) => Promise<number>;
  deleteRun: (plateId: number, run: PlateJobRun) => Promise<void>;
  deleteJobsOf: (plateId: number, jobIds: number[]) => Promise<void>;
  returnParts: (plateId: number, counts: PartCount[]) => Promise<void>;
  /** Save a plate's parts to the server now, without arranging (used by the guided tour). */
  savePlateParts: (plateId: number, plateParts: PlateParts) => Promise<void>;
  refreshJobs: (plateId: number) => Promise<PlatesJob[]>;
}

const Ctx = createContext<Workspace | null>(null);

async function loadServer(categoryId: number): Promise<ServerSnapshot> {
  const [parts, plates, rows] = await Promise.all([
    api.fetchParts(categoryId),
    api.fetchPlates(categoryId),
    api.fetchAssignments(categoryId),
  ]);
  return { parts, plates, saved: toAssignmentMap(rows) };
}

async function loadJobs(plates: Plate[]): Promise<Record<number, PlatesJob[]>> {
  const entries = await Promise.all(
    plates.map(async (plate) => [plate.id, await api.fetchPlateJobs(plate.id).catch(() => [])] as const)
  );
  return Object.fromEntries(entries);
}

/** Unsaved edits survive a server refresh; untouched plates take the server's parts. */
function mergeLocal(prevLocal: AssignmentMap, prevSaved: AssignmentMap, next: ServerSnapshot, drafts: Plate[]): AssignmentMap {
  const local: AssignmentMap = {};
  for (const plate of next.plates) {
    const dirty = plate.id in prevLocal && !sameParts(prevLocal[plate.id], prevSaved[plate.id]);
    local[plate.id] = dirty ? prevLocal[plate.id] : { ...next.saved[plate.id] };
  }
  for (const draft of drafts) local[draft.id] = prevLocal[draft.id] ?? {};
  return local;
}

export function WorkspaceProvider({ categoryId, teamId, children }: { categoryId: string; teamId: string; children: ReactNode }) {
  const { notifyCategoriesChanged } = useDashboardEvents();
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<api.CategoryInfo | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [plates, setPlates] = useState<Plate[]>([]);
  const [saved, setSaved] = useState<AssignmentMap>({});
  const [local, setLocal] = useState<AssignmentMap>({});
  const [jobs, setJobs] = useState<Record<number, PlatesJob[]>>({});
  const { saveStatus, queueSave } = usePlateSaves();

  // Async actions read the newest state through this ref.
  const latest = useRef({ plates, saved, local, parts });
  useEffect(() => {
    latest.current = { plates, saved, local, parts };
  });

  const applyServer = useCallback((next: ServerSnapshot) => {
    const { plates: prevPlates, local: prevLocal, saved: prevSaved } = latest.current;
    const drafts = prevPlates.filter((p) => isDraftPlate(p.id));
    setParts(next.parts);
    setSaved(next.saved);
    setLocal(mergeLocal(prevLocal, prevSaved, next, drafts));
    setPlates(sortPlates([...next.plates, ...drafts]));
  }, []);

  const refreshServer = useCallback(async () => {
    if (!category) return;
    applyServer(await loadServer(category.id));
  }, [applyServer, category]);

  const reload = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const info = await api.fetchCategory(teamId, categoryId);
      if (!info) {
        setStatus("missing");
        return;
      }
      const server = await loadServer(info.id);
      setCategory(info);
      applyServer(server);
      setJobs(await loadJobs(server.plates));
      setStatus("ready");
    } catch (err) {
      console.error("Failed to load workspace:", err);
      setError(err instanceof Error ? err.message : "Couldn’t load this material.");
      setStatus("error");
    }
  }, [applyServer, categoryId, teamId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const refreshJobs = useCallback(async (plateId: number) => {
    if (isDraftPlate(plateId)) return [];
    const list = await api.fetchPlateJobs(plateId);
    setJobs((prev) => ({ ...prev, [plateId]: list }));
    return list;
  }, []);

  // Poll only plates with a queued or running job.
  const activePlateIds = useMemo(
    () => Object.entries(jobs).filter(([, list]) => hasActiveJob(list)).map(([id]) => Number(id)),
    [jobs]
  );
  const activeKey = activePlateIds.join(",");
  useEffect(() => {
    if (!activeKey) return;
    const ids = activeKey.split(",").map(Number);
    const timer = window.setInterval(() => {
      ids.forEach((id) => void refreshJobs(id).catch((err) => console.error("Error polling plate jobs:", err)));
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [activeKey, refreshJobs]);

  const unplaced = useCallback(
    (partId: number) => {
      const part = parts.find((p) => p.id === partId);
      return part ? unplacedQuantity(part, saved, local) : 0;
    },
    [parts, saved, local]
  );

  const isDirty = useCallback(
    (plateId: number) => isDraftPlate(plateId) || !sameParts(local[plateId], saved[plateId]),
    [local, saved]
  );

  const setPartQuantity = useCallback((plateId: number, partId: number, quantity: number) => {
    const { parts: currentParts, saved: currentSaved, local: currentLocal } = latest.current;
    const part = currentParts.find((p) => p.id === partId);
    if (!part) return;
    const onPlate = currentLocal[plateId]?.[partId] ?? 0;
    const max = onPlate + unplacedQuantity(part, currentSaved, currentLocal);
    const next = Math.max(0, Math.min(max, Math.floor(quantity)));
    setLocal((prev) => {
      const plateParts: PlateParts = { ...prev[plateId] };
      if (next > 0) plateParts[partId] = next;
      else delete plateParts[partId];
      return { ...prev, [plateId]: plateParts };
    });
  }, []);

  const addPlate = useCallback(() => {
    const current = latest.current.plates;
    const id = Math.min(DRAFT_ID_START + 1, ...current.map((p) => p.id)) - 1;
    const numbers = current.map((p) => Number(/(\d+)\s*$/.exec(p.name ?? "")?.[1] ?? 0));
    const plate = {
      id,
      name: `Plate ${Math.max(current.length, ...numbers) + 1}`,
      ...DEFAULT_PLATE_IN,
      true_depth: category?.thickness ?? 0.25,
      category_id: category?.id ?? 0,
    } as Plate;
    setPlates((prev) => sortPlates([...prev, plate]));
    setLocal((prev) => ({ ...prev, [id]: {} }));
    return id;
  }, [category]);

  const updatePlate = useCallback<Workspace["updatePlate"]>(
    (plateId, update) => {
      setPlates((prev) => prev.map((p) => (p.id === plateId ? { ...p, ...update } : p)));
      queueSave(plateId, update);
    },
    [queueSave]
  );

  const deletePlate = useCallback(
    async (plateId: number) => {
      if (!isDraftPlate(plateId)) {
        const onPlate = await api.fetchPlateJobs(plateId);
        // Newest first so CAM jobs go before the arrangement they used.
        await api.deleteJobs(onPlate.map((j) => j.id).sort((a, b) => b - a));
        await api.deletePlateRecord(plateId);
      }
      setPlates((prev) => prev.filter((p) => p.id !== plateId));
      setLocal((prev) => withoutKey(prev, plateId));
      setJobs((prev) => withoutKey(prev, plateId));
      if (!isDraftPlate(plateId)) {
        await refreshServer();
        notifyCategoriesChanged();
      }
    },
    [notifyCategoriesChanged, refreshServer]
  );

  const arrange = useCallback(
    async (plateId: number) => {
      if (!category) throw new Error("This material hasn’t loaded yet.");
      const { plates: currentPlates, local: currentLocal } = latest.current;
      const plate = currentPlates.find((p) => p.id === plateId);
      const plateParts = currentLocal[plateId] ?? {};
      if (!plate) throw new Error("This plate no longer exists.");
      if (Object.values(plateParts).every((q) => q <= 0)) throw new Error("Add parts before arranging.");

      let realId = plateId;
      if (isDraftPlate(plateId)) {
        realId = await api.createPlate(category.id, plate);
        // Swap the draft for the saved plate so selection and edits follow it.
        setPlates((prev) => prev.map((p) => (p.id === plateId ? { ...p, id: realId } : p)));
        setLocal(({ [plateId]: draftParts, ...rest }) => ({ ...rest, [realId]: draftParts ?? {} }));
        latest.current = {
          ...latest.current,
          plates: latest.current.plates.map((p) => (p.id === plateId ? { ...p, id: realId } : p)),
        };
        notifyCategoriesChanged();
      }
      await api.syncPlateParts(category.id, realId, plateParts);
      // The plate's parts are now saved; mark them clean before the refresh merges.
      latest.current = {
        ...latest.current,
        saved: { ...latest.current.saved, [realId]: plateParts },
        local: { ...latest.current.local, [realId]: plateParts },
      };
      await api.startPlateJob(realId, { type: "arrange" });
      await Promise.all([refreshServer(), refreshJobs(realId)]);
      return realId;
    },
    [category, notifyCategoriesChanged, refreshJobs, refreshServer]
  );

  const deleteJobsOf = useCallback(
    async (plateId: number, jobIds: number[]) => {
      await api.deleteJobs(jobIds);
      await refreshJobs(plateId);
    },
    [refreshJobs]
  );

  const deleteRun = useCallback(
    async (plateId: number, run: PlateJobRun) => {
      const related = (jobs[plateId] ?? [])
        .filter((j) => j.kind === "cam" && (j.payload as { arrange_job_id?: number } | undefined)?.arrange_job_id === run.arrange.id)
        .map((j) => j.id);
      // CAM children first; an active child refuses deletion before its preview is removed.
      const ids = [...new Set([...related, run.cam?.id, run.arrange.id].filter((id): id is number => typeof id === "number"))];
      await deleteJobsOf(plateId, ids);
    },
    [deleteJobsOf, jobs]
  );

  const savePlateParts = useCallback(
    async (plateId: number, plateParts: PlateParts) => {
      if (!category) return;
      await api.syncPlateParts(category.id, plateId, plateParts);
      latest.current = {
        ...latest.current,
        saved: { ...latest.current.saved, [plateId]: plateParts },
        local: { ...latest.current.local, [plateId]: plateParts },
      };
      await refreshServer();
    },
    [category, refreshServer]
  );

  const returnParts = useCallback(
    async (plateId: number, counts: PartCount[]) => {
      const current = latest.current.saved[plateId] ?? {};
      const next: PlateParts = Object.fromEntries(
        Object.entries(current)
          .map(([id, qty]) => [id, qty - counts.filter((c) => c.part_id === Number(id)).reduce((sum, c) => sum + c.quantity, 0)] as const)
          .filter(([, qty]) => qty > 0)
      );
      await savePlateParts(plateId, next);
    },
    [savePlateParts]
  );

  const value = useMemo<Workspace>(
    () => ({
      teamId,
      status,
      error,
      category,
      parts,
      plates,
      saved,
      local,
      jobs,
      saveStatus,
      unplaced,
      isDirty,
      reload,
      setPartQuantity,
      addPlate,
      updatePlate,
      deletePlate,
      arrange,
      deleteRun,
      deleteJobsOf,
      returnParts,
      savePlateParts,
      refreshJobs,
    }),
    [teamId, status, error, category, parts, plates, saved, local, jobs, saveStatus, unplaced, isDirty, reload, setPartQuantity, addPlate, updatePlate, deletePlate, arrange, deleteRun, deleteJobsOf, returnParts, savePlateParts, refreshJobs]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkspace(): Workspace {
  const value = useContext(Ctx);
  if (!value) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return value;
}
