"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import trpcClient from "@/lib/trpc/client";
import type { Machine, Material } from "@/app/types";

/** A tool library as this screen edits it: links are plain id lists. */
export interface ToolLibrary {
  id: number;
  name: string;
  material_ids: number[];
  machine_ids: number[];
}

export type Orientation = "vertical" | "horizontal";
export type MachinePatch = Partial<Pick<Machine, "name" | "can_run_plates" | "can_run_box_tubes" | "box_tube_default_orientation" | "max_sheet_width" | "max_sheet_length">>;
type LoadState = "loading" | "ready" | "error";

const SAVE_DELAY_MS = 500;

function normalizeMachine(raw: Partial<Machine>): Machine {
  return {
    id: Number(raw.id),
    name: raw.name ?? "",
    file: typeof raw.file === "string" ? raw.file : "",
    can_run_plates: raw.can_run_plates === undefined ? true : Boolean(raw.can_run_plates),
    can_run_box_tubes: Boolean(raw.can_run_box_tubes),
    box_tube_default_orientation: raw.box_tube_default_orientation === "horizontal" ? "horizontal" : "vertical",
    max_sheet_width: typeof raw.max_sheet_width === "number" ? raw.max_sheet_width : null,
    max_sheet_length: typeof raw.max_sheet_length === "number" ? raw.max_sheet_length : null,
  };
}

function uniqueIds(ids: unknown): number[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(new Set(ids.map(Number).filter((id) => Number.isInteger(id))));
}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json();
    if (body && typeof body.message === "string") return body.message;
  } catch {
    // The body was not JSON; the fallback names the action that failed.
  }
  return fallback;
}

async function send(url: string, init: RequestInit, fallback: string): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(await readError(response, fallback));
  return response;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Loads a team's machines, materials and tool libraries and saves edits to them. */
export function useShopSetup(teamId: number) {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [tools, setTools] = useState<ToolLibrary[]>([]);
  const [boxTubeMaterialId, setBoxTubeMaterialId] = useState<number | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState("");
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const toolsRef = useRef<ToolLibrary[]>([]);

  useEffect(() => {
    toolsRef.current = tools;
  }, [tools]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  useEffect(() => {
    if (!teamId) return;
    let mounted = true;
    (async () => {
      try {
        const [machineRes, materialRes, toolRes, teams] = await Promise.all([
          send(`/api/teams/${teamId}/machines`, {}, "Could not load machines."),
          send(`/api/teams/${teamId}/materials`, {}, "Could not load materials."),
          send(`/api/teams/${teamId}/tools`, {}, "Could not load tool libraries."),
          trpcClient.teams.get.query(),
        ]);
        const rawMachines = (await machineRes.json()) as Partial<Machine>[];
        const rawMaterials = (await materialRes.json()) as Material[];
        const rawTools = (await toolRes.json()) as Array<{ id: number; name: string; material_ids?: unknown; machine_ids?: unknown }>;
        if (!mounted) return;
        setMachines(rawMachines.map(normalizeMachine));
        setMaterials(rawMaterials.map((m) => ({ id: Number(m.id), name: m.name ?? "" })));
        setTools(rawTools.map((t) => ({ id: Number(t.id), name: t.name ?? "", material_ids: uniqueIds(t.material_ids), machine_ids: uniqueIds(t.machine_ids) })));
        setBoxTubeMaterialId(teams.find((t) => t.id === teamId)?.box_tube_material_id ?? null);
        setState("ready");
      } catch (e) {
        if (!mounted) return;
        setError(e instanceof Error ? e.message : "Could not load this team's setup.");
        setState("error");
      }
    })();
    return () => {
      mounted = false;
    };
  }, [teamId]);

  /** Runs a save and reports a failure on screen instead of swallowing it. */
  const run = useCallback(async (task: () => Promise<unknown>) => {
    try {
      setError("");
      await task();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That change did not save. Try again.");
      return false;
    }
  }, []);

  /** Debounces a save; a refused save runs `onFail` so the screen shows what is stored. */
  const later = useCallback((key: string, task: () => Promise<unknown>, onFail?: () => void) => {
    const existing = timers.current.get(key);
    if (existing) clearTimeout(existing);
    timers.current.set(key, setTimeout(() => {
      timers.current.delete(key);
      void run(task).then((ok) => { if (!ok) onFail?.(); });
    }, SAVE_DELAY_MS));
  }, [run]);

  /** Reloads machines or tool libraries from the server after a refused save. */
  const reload = useCallback(async (kind: "machines" | "tools") => {
    try {
      const response = await send(`/api/teams/${teamId}/${kind}`, {}, "Could not reload.");
      const rows = await response.json();
      if (kind === "machines") setMachines((rows as Partial<Machine>[]).map(normalizeMachine));
      else setTools((rows as Array<{ id: number; name: string; material_ids?: unknown; machine_ids?: unknown }>).map((t) => ({ id: Number(t.id), name: t.name ?? "", material_ids: uniqueIds(t.material_ids), machine_ids: uniqueIds(t.machine_ids) })));
    } catch {
      // The save error is already on screen; a failed reload leaves the last view.
    }
  }, [teamId]);

  const patchMachine = useCallback((id: number, patch: MachinePatch) => {
    setMachines((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    const save = () => send(`/api/machines/${id}`, json("PATCH", patch), "Could not save the machine.");
    const restore = () => void reload("machines");
    if ("name" in patch) later(`machine:${id}`, save, restore);
    else void run(save).then((ok) => { if (!ok) restore(); });
  }, [later, reload, run]);

  const addMachine = useCallback(async (name: string, file: File) => {
    const form = new FormData();
    form.append("data", JSON.stringify({ name }));
    form.append("file", file);
    let created: number | null = null;
    await run(async () => {
      const response = await send(`/api/teams/${teamId}/machines`, { method: "POST", body: form }, "Could not add the machine.");
      const { id } = (await response.json()) as { id: number };
      created = id;
      setMachines((prev) => [...prev, normalizeMachine({ id, name, file: file.name })]);
    });
    return created;
  }, [run, teamId]);

  const deleteMachine = useCallback(async (id: number) => {
    const ok = await run(() => send(`/api/machines/${id}`, { method: "DELETE" }, "Could not delete the machine."));
    if (!ok) return;
    setMachines((prev) => prev.filter((m) => m.id !== id));
    setTools((prev) => prev.map((t) => ({ ...t, machine_ids: t.machine_ids.filter((m) => m !== id) })));
  }, [run]);

  /** Opens a signed download link for a machine's post processor. */
  const downloadPost = useCallback(async (id: number) => {
    await run(async () => {
      const response = await send(`/api/machines/${id}`, {}, "Could not fetch the post processor.");
      const { file } = (await response.json()) as { file?: string };
      if (!file) throw new Error("This machine has no post processor uploaded.");
      window.location.assign(file);
    });
  }, [run]);

  const addMaterial = useCallback(async () => {
    let created: number | null = null;
    await run(async () => {
      const response = await send(`/api/teams/${teamId}/materials`, json("POST", { name: "" }), "Could not add the material.");
      const { id } = (await response.json()) as { id: number };
      created = id;
      setMaterials((prev) => [...prev, { id, name: "" }]);
    });
    return created;
  }, [run, teamId]);

  const renameMaterial = useCallback((id: number, name: string) => {
    setMaterials((prev) => prev.map((m) => (m.id === id ? { ...m, name } : m)));
    later(`material:${id}`, () => send(`/api/materials/${id}`, json("PATCH", { name }), "Could not rename the material."), () => {
      void send(`/api/teams/${teamId}/materials`, {}, "Could not reload.")
        .then((r) => r.json())
        .then((rows: Material[]) => setMaterials(rows.map((m) => ({ id: Number(m.id), name: m.name ?? "" }))))
        .catch(() => undefined);
    });
  }, [later, teamId]);

  const deleteMaterial = useCallback(async (id: number) => {
    const ok = await run(() => send(`/api/materials/${id}`, { method: "DELETE" }, "Could not delete the material."));
    if (!ok) return;
    setMaterials((prev) => prev.filter((m) => m.id !== id));
    setTools((prev) => prev.map((t) => ({ ...t, material_ids: t.material_ids.filter((m) => m !== id) })));
    setBoxTubeMaterialId((prev) => (prev === id ? null : prev));
  }, [run]);

  const setBoxTubeMaterial = useCallback((id: number | null) => {
    const previous = boxTubeMaterialId;
    setBoxTubeMaterialId(id);
    const form = new FormData();
    form.append("data", JSON.stringify({ box_tube_material_id: id }));
    void run(() => send(`/api/teams/${teamId}`, { method: "PATCH", body: form }, "Could not set the box tube material."))
      .then((ok) => { if (!ok) setBoxTubeMaterialId(previous); });
  }, [boxTubeMaterialId, run, teamId]);

  const addTool = useCallback(async (name: string, file: File) => {
    const form = new FormData();
    form.append("data", JSON.stringify({ name }));
    form.append("file", file);
    let created: number | null = null;
    await run(async () => {
      const response = await send(`/api/teams/${teamId}/tools`, { method: "POST", body: form }, "Could not add the tool library.");
      const { id } = (await response.json()) as { id: number };
      created = id;
      setTools((prev) => [...prev, { id, name, material_ids: [], machine_ids: [] }]);
    });
    return created;
  }, [run, teamId]);

  /** Saves a tool library's name and links together, since the API replaces both. */
  const saveTool = useCallback((id: number) => {
    later(`tool:${id}`, async () => {
      const tool = toolsRef.current.find((t) => t.id === id);
      if (!tool) return;
      await send(`/api/tools/${id}`, json("PATCH", { name: tool.name, material_ids: tool.material_ids, machine_ids: tool.machine_ids }), "Could not save the tool library.");
    }, () => void reload("tools"));
  }, [later, reload]);

  const updateTool = useCallback((id: number, change: (tool: ToolLibrary) => ToolLibrary) => {
    setTools((prev) => {
      const next = prev.map((t) => (t.id === id ? change(t) : t));
      toolsRef.current = next;
      return next;
    });
    saveTool(id);
  }, [saveTool]);

  const deleteTool = useCallback(async (id: number) => {
    const ok = await run(() => send(`/api/tools/${id}`, { method: "DELETE" }, "Could not delete the tool library."));
    if (ok) setTools((prev) => prev.filter((t) => t.id !== id));
  }, [run]);

  return {
    state, error, clearError: () => setError(""),
    machines, materials, tools, boxTubeMaterialId,
    patchMachine, addMachine, deleteMachine, downloadPost,
    addMaterial, renameMaterial, deleteMaterial, setBoxTubeMaterial,
    addTool, updateTool, deleteTool,
  };
}

export type ShopSetup = ReturnType<typeof useShopSetup>;

/** Adds or removes one id, returning a new list. */
export function toggleId(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}
