import type { Part, Plate, PlatesJob } from "@/app/types";
import { buildPlateJobRuns, type PlateJobRun } from "../PartsToPlates/components/helpers";

/** partId -> quantity on one plate. */
export type PlateParts = Record<number, number>;
/** plateId -> parts on that plate. */
export type AssignmentMap = Record<number, PlateParts>;

export interface PartCount {
  part_id: number;
  quantity: number;
}

export type PlateStage =
  | "empty"
  | "ready"
  | "arrange-queued"
  | "arranging"
  | "arrange-failed"
  | "arranged"
  | "cam-queued"
  | "cam-running"
  | "cam-failed"
  | "cam-ready";

export type StageTone = "neutral" | "running" | "success" | "danger";

export interface PlateStatus {
  stage: PlateStage;
  label: string;
  tone: StageTone;
  /** Newest attempt, which the stage describes. */
  run: PlateJobRun | null;
  queuePosition: number | null;
}

const STAGE_META: Record<PlateStage, { label: string; tone: StageTone }> = {
  empty: { label: "No parts", tone: "neutral" },
  ready: { label: "To arrange", tone: "neutral" },
  "arrange-queued": { label: "Arrange queued", tone: "running" },
  arranging: { label: "Arranging", tone: "running" },
  "arrange-failed": { label: "Arrange failed", tone: "danger" },
  arranged: { label: "Arranged", tone: "neutral" },
  "cam-queued": { label: "CAM queued", tone: "running" },
  "cam-running": { label: "CAM running", tone: "running" },
  "cam-failed": { label: "CAM failed", tone: "danger" },
  "cam-ready": { label: "Ready", tone: "success" },
};

export const DRAFT_ID_START = -1;

/** Plates that only exist in this browser until their first Arrange. */
export function isDraftPlate(id: number): boolean {
  return id < 0;
}

export function totalOnPlate(parts: PlateParts | undefined): number {
  return Object.values(parts ?? {}).reduce((sum, qty) => sum + qty, 0);
}

/**
 * How many of a part still need a plate. The server's part quantity already
 * excludes saved assignments, so only unsaved local edits move the number.
 */
export function unplacedQuantity(part: Part, saved: AssignmentMap, local: AssignmentMap): number {
  let pending = 0;
  for (const plateId of Object.keys(local)) {
    const id = Number(plateId);
    pending += (local[id]?.[part.id] ?? 0) - (saved[id]?.[part.id] ?? 0);
  }
  return Math.max(0, part.quantity - pending);
}

export function sameParts(a: PlateParts | undefined, b: PlateParts | undefined): boolean {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const key of keys) {
    const id = Number(key);
    if ((a?.[id] ?? 0) !== (b?.[id] ?? 0)) return false;
  }
  return true;
}

export function toAssignmentMap(rows: Array<{ plate_id: number; part_id: number; quantity: number }>): AssignmentMap {
  const map: AssignmentMap = {};
  for (const row of rows) {
    if (row.quantity <= 0) continue;
    map[row.plate_id] = { ...map[row.plate_id], [row.part_id]: row.quantity };
  }
  return map;
}

function responseObject(job?: PlatesJob): Record<string, unknown> | null {
  const response = job?.response;
  return response && typeof response === "object" ? (response as Record<string, unknown>) : null;
}

export function jobError(job?: PlatesJob): string | null {
  const error = responseObject(job)?.error;
  return typeof error === "string" ? error : null;
}

function partCounts(value: unknown): PartCount[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { part_id, quantity } = item as { part_id?: unknown; quantity?: unknown };
    return typeof part_id === "number" && typeof quantity === "number" && quantity > 0 ? [{ part_id, quantity }] : [];
  });
}

export function excessParts(job?: PlatesJob): PartCount[] {
  return partCounts(responseObject(job)?.excess_parts);
}

export function oversizedParts(job?: PlatesJob): PartCount[] {
  return partCounts(responseObject(job)?.oversized_parts);
}

export function arrangeFailed(job?: PlatesJob): boolean {
  if (!job || job.status !== "completed") return false;
  return Boolean(jobError(job)) || excessParts(job).length > 0 || oversizedParts(job).length > 0;
}

export function machiningSeconds(job?: PlatesJob): number | null {
  const value = responseObject(job)?.total_machining_time;
  return typeof value === "number" && value >= 0 ? value : null;
}

export function camMachineId(job?: PlatesJob): number | null {
  const payload = job?.payload;
  const id = payload && typeof payload === "object" ? (payload as { machine_id?: unknown }).machine_id : null;
  return typeof id === "number" ? id : null;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${secs}s`;
  return `${secs}s`;
}

function stageFromRun(run: PlateJobRun): { stage: PlateStage; queuePosition: number | null } {
  const { arrange, cam } = run;
  if (arrange.status === "pending") return { stage: "arrange-queued", queuePosition: arrange.queue_position || null };
  if (arrange.status === "in progress") return { stage: "arranging", queuePosition: null };
  if (arrangeFailed(arrange)) return { stage: "arrange-failed", queuePosition: null };
  if (!cam) return { stage: "arranged", queuePosition: null };
  if (cam.status === "pending") return { stage: "cam-queued", queuePosition: cam.queue_position || null };
  if (cam.status === "in progress") return { stage: "cam-running", queuePosition: null };
  return { stage: jobError(cam) ? "cam-failed" : "cam-ready", queuePosition: null };
}

/** Where a plate is in Parts → Arrange → CAM → Download. */
export function plateStatus(jobs: PlatesJob[], partCount: number, partsChanged: boolean): PlateStatus {
  const runs = buildPlateJobRuns(jobs);
  const run = runs.at(-1) ?? null;
  const { stage, queuePosition } =
    run && !partsChanged ? stageFromRun(run) : { stage: partCount > 0 ? "ready" : "empty", queuePosition: null };
  return { stage, ...STAGE_META[stage as PlateStage], run, queuePosition } as PlateStatus;
}

export function hasActiveJob(jobs: PlatesJob[]): boolean {
  return jobs.some((job) => job.status !== "completed");
}

export function plateLabel(plate: Plate, index: number): string {
  return plate.name?.trim() || `Plate ${index + 1}`;
}

/** Plates in reading order: saved plates by name, then unsaved drafts. */
export function sortPlates(plates: Plate[]): Plate[] {
  return [...plates].sort((a, b) => {
    const draftOrder = Number(isDraftPlate(a.id)) - Number(isDraftPlate(b.id));
    if (draftOrder !== 0) return draftOrder;
    return (a.name ?? "").localeCompare(b.name ?? "", undefined, { numeric: true }) || Math.abs(a.id) - Math.abs(b.id);
  });
}

export function formatInches(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "–";
  return String(Number(value.toFixed(4)));
}
