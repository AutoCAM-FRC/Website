"use client";

import { demoFetch } from "@/lib/demo/client";
import type { BoxTube } from "@/app/types";
import { hasDownloadableResult, resultError, tubeJobStatus, type TubeJobStatus } from "@/lib/jobResult";

export type BoxTubeWithStatus = Omit<BoxTube, "status"> & TubeJobStatus;

const NO_JOB: TubeJobStatus = { status: "pending", completedJobId: null, queuePosition: null, machiningTimeSeconds: null };
const NO_CACHE = { cache: "no-store" as const, headers: { "Cache-Control": "no-cache" } };

async function errorText(res: Response, fallback: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { message?: unknown };
    if (typeof parsed.message === "string" && parsed.message) return parsed.message;
  } catch {
    // Plain-text error body.
  }
  return text || fallback;
}

/** Latest CAM job state for one tube, or null when it can't be read just now. */
export async function pollTubeStatus(boxTubeId: number): Promise<TubeJobStatus | null> {
  try {
    const res = await demoFetch(`/api/boxTubes/${boxTubeId}/jobs`, NO_CACHE);
    if (!res.ok) return null;
    const jobs = (await res.json()) as Parameters<typeof tubeJobStatus>[0];
    return Array.isArray(jobs) && jobs.length > 0 ? tubeJobStatus(jobs) : NO_JOB;
  } catch (err) {
    console.error("Failed to fetch jobs for box tube", boxTubeId, err);
    return null;
  }
}

/** The same for a first load; a failure reads as "no job yet" so the page still renders. */
export const fetchTubeStatus = async (boxTubeId: number): Promise<TubeJobStatus> => (await pollTubeStatus(boxTubeId)) ?? NO_JOB;

export async function fetchTeamTubes(teamId: number): Promise<BoxTubeWithStatus[]> {
  const res = await demoFetch(`/api/teams/${teamId}/boxTubes`, NO_CACHE);
  if (!res.ok) throw new Error(await errorText(res, "Couldn’t load box tubes."));
  const tubes = (await res.json()) as BoxTube[];
  return Promise.all(tubes.map(async (tube) => ({ ...tube, ...(await fetchTubeStatus(tube.id)) })));
}

/** One of the team's tubes, read from the team list (the single-tube route also signs a file URL we don't need). */
export async function fetchTube(teamId: number, boxTubeId: number): Promise<BoxTube | null> {
  const res = await demoFetch(`/api/teams/${teamId}/boxTubes`, NO_CACHE);
  if (!res.ok) throw new Error(await errorText(res, "Couldn’t load the box tube."));
  const tubes = (await res.json()) as BoxTube[];
  return tubes.find((tube) => tube.id === boxTubeId) ?? null;
}

export interface TubeCamRequest {
  machine_id: number;
  tool_ids: number[];
  tool_items: Array<{ tool_id: number; tool_guid: string }>;
  orientation: "vertical" | "horizontal";
  material_id?: number;
}

export async function startTubeCam(boxTubeId: number, body: TubeCamRequest): Promise<void> {
  const res = await demoFetch(`/api/boxTubes/${boxTubeId}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorText(res, "Couldn’t start CAM."));
}

/** Downloads the verified CAM bundle of a finished job through a fresh signed link. */
export async function downloadTubeBundle(jobId: number, name: string): Promise<void> {
  const res = await demoFetch(`/api/jobs/${jobId}`);
  if (!res.ok) throw new Error(await errorText(res, "Couldn’t fetch the CAM bundle."));
  const data = await res.json();
  if (!hasDownloadableResult(data)) throw new Error(resultError(data.response) ?? "No verified CAM bundle. Run CAM again.");
  if (typeof data?.file !== "string") throw new Error("No CAM bundle is stored for this job.");
  const link = document.createElement("a");
  link.href = data.file;
  link.download = `${name || "boxtube"}-cam`;
  link.rel = "noopener noreferrer";
  link.click();
}
