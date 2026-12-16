import { demoFetch } from "@/lib/demo/client";
import type { Part, PlatesJob } from "@/app/types";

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

export const fetchJob = (jobId: number) =>
  getJson<PlatesJob & { file?: string | null }>(`/api/jobs/${jobId}`, "Couldn’t load this job.");
