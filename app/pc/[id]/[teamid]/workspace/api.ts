import { demoFetch } from "@/lib/demo/client";
import type { Part, Plate, PlatesJob } from "@/app/types";
import type { PlateParts } from "./model";

async function failure(res: Response, fallback: string): Promise<Error> {
  const text = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { message?: string };
    if (parsed?.message) return new Error(parsed.message);
  } catch {
    // Plain-text error body.
  }
  return new Error(text || fallback);
}

async function getJson<T>(url: string, fallback: string): Promise<T> {
  const res = await demoFetch(url);
  if (!res.ok) throw await failure(res, fallback);
  return (await res.json()) as T;
}

export interface CategoryInfo {
  id: number;
  material: string;
  thickness: number;
}

export async function fetchCategory(teamId: string, categoryId: string): Promise<CategoryInfo | null> {
  const list = await getJson<CategoryInfo[]>(`/api/teams/${teamId}/pc`, "Couldn’t load materials.");
  const match = list.find((pc) => String(pc.id) === categoryId);
  return match ? { ...match, thickness: Number(match.thickness) } : null;
}

export const fetchParts = (categoryId: number) => getJson<Part[]>(`/api/pc/${categoryId}/parts`, "Couldn’t load parts.");

export const fetchPlates = (categoryId: number) => getJson<Plate[]>(`/api/pc/${categoryId}/plates`, "Couldn’t load plates.");

export const fetchAssignments = (categoryId: number) =>
  getJson<Array<{ plate_id: number; part_id: number; quantity: number }>>(
    `/api/pc/${categoryId}/assignments`,
    "Couldn’t load plate assignments."
  );

export const fetchPlateJobs = (plateId: number) =>
  getJson<PlatesJob[]>(`/api/plates/${plateId}/jobs`, "Couldn’t load jobs for this plate.");

export const fetchJob = (jobId: number) =>
  getJson<PlatesJob & { file?: string | null }>(`/api/jobs/${jobId}`, "Couldn’t load this job.");

/** Deletes in order; CAM children must go before the arrangement they used. */
export async function deleteJobs(jobIds: number[]): Promise<void> {
  for (const jobId of jobIds) {
    const res = await demoFetch(`/api/jobs/${jobId}`, { method: "DELETE" });
    if (!res.ok) throw await failure(res, "Couldn’t delete the job.");
  }
}

export async function createPlate(categoryId: number, plate: Plate): Promise<number> {
  const res = await demoFetch(`/api/pc/${categoryId}/plates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ width: plate.width, length: plate.length, true_depth: plate.true_depth, name: plate.name }),
  });
  if (!res.ok) throw await failure(res, "Couldn’t save the plate.");
  return ((await res.json()) as { id: number }).id;
}

export async function patchPlate(plateId: number, update: Partial<Plate>): Promise<void> {
  const res = await demoFetch(`/api/plates/${plateId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(update),
  });
  if (!res.ok) throw await failure(res, "Couldn’t save the plate size.");
}

export async function deletePlateRecord(plateId: number): Promise<void> {
  const res = await demoFetch(`/api/plates/${plateId}`, { method: "DELETE" });
  if (!res.ok) throw await failure(res, "Couldn’t delete the plate.");
}

/** Replaces everything on a plate with `parts`; the server reserves the difference. */
export async function syncPlateParts(categoryId: number, plateId: number, parts: PlateParts): Promise<void> {
  const assignments = Object.entries(parts)
    .filter(([, quantity]) => quantity > 0)
    .map(([partId, quantity]) => ({ part_id: Number(partId), quantity }));
  const res = await demoFetch(`/api/pc/${categoryId}/assignments`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plate_id: plateId, assignments }),
  });
  if (!res.ok) throw await failure(res, "Couldn’t reserve these parts.");
}

export async function startPlateJob(plateId: number, body: Record<string, unknown>): Promise<void> {
  const res = await demoFetch(`/api/plates/${plateId}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await failure(res, "Couldn’t start the job.");
}

export async function detectFileType(url: string): Promise<"image" | "pdf" | "other" | null> {
  try {
    const head = await demoFetch(url, { method: "HEAD" });
    if (!head.ok) return null;
    const type = head.headers.get("content-type")?.toLowerCase() ?? "";
    if (type.startsWith("image/")) return "image";
    if (type.includes("application/pdf")) return "pdf";
    return type ? "other" : null;
  } catch {
    // Signed URLs often refuse HEAD; callers fall back to an image.
    return null;
  }
}
