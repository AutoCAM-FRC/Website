import type { CamEta } from "@/lib/nesting/eta";

export type ResultJob = {
  id?: number;
  status?: string;
  kind?: string;
  queue_position?: number;
  response?: unknown;
  eta?: CamEta;
};

export function resultError(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const error = (response as { error?: unknown }).error;
  return typeof error === "string" ? error || "CAM failed. Review the setup and try again." : null;
}

export function hasDownloadableResult(job: ResultJob): boolean {
  if (!job.response || typeof job.response !== "object" || resultError(job.response)) return false;
  const response = job.response as { arrangement?: unknown; review_required?: unknown; program_count?: unknown };
  if (job.kind === "plate:arrange") return Boolean(response.arrangement);
  return response.review_required === true && typeof response.program_count === "number" && Number.isInteger(response.program_count) && response.program_count > 0;
}

export type TubeJobStatus = {
  status: "pending" | "in progress" | "completed" | "error";
  completedJobId: number | null;
  queuePosition: number | null;
  machiningTimeSeconds: number | null;
  error?: string;
  /** The latest job, and how long it should take while it's queued or running. */
  jobId?: number;
  eta?: CamEta;
};

/** Queued or being made in Fusion now. */
export const tubeBusy = (tube: Pick<TubeJobStatus, "status" | "queuePosition">) => tube.status === "in progress" || tube.queuePosition != null;

/** Tubes being worked on first: running, then queued in line order, then the rest as they were. */
export function busyTubesFirst<T extends Pick<TubeJobStatus, "status" | "queuePosition">>(tubes: T[]): T[] {
  const rank = (t: T) => (t.status === "in progress" ? 0 : (t.queuePosition ?? Infinity));
  // Array sort is stable, so tubes of the same rank keep their order.
  return [...tubes].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

export function tubeJobStatus(jobs: ResultJob[]): TubeJobStatus {
  const latest = jobs.filter(job => typeof job.id === "number").sort((a,b) => b.id! - a.id!)[0];
  const base: TubeJobStatus = { status: "pending", completedJobId: null, queuePosition: null, machiningTimeSeconds: null };
  if (!latest) return base;
  if (latest.status !== "completed") return { ...base, status: latest.status === "in progress" ? "in progress" : "pending", queuePosition: latest.queue_position ?? null, jobId: latest.id!, ...(latest.eta ? { eta: latest.eta } : {}) };
  const error = resultError(latest.response);
  if (error || !hasDownloadableResult(latest)) return { ...base, status: "error", error: error ?? "This older CAM result has no verified bundle metadata. Generate CAM again." };
  const seconds = (latest.response as { total_machining_time?: unknown }).total_machining_time;
  return { ...base, status: "completed", completedJobId: latest.id!, machiningTimeSeconds: typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? seconds : null };
}
