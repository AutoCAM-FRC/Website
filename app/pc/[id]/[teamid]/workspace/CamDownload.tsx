"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button, DangerButton, LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import type { PlatesJob } from "@/app/types";
import { hasDownloadableResult, resultError } from "@/lib/jobResult";
import { useWorkspace } from "./WorkspaceProvider";
import type { PlateView } from "./usePlateView";
import { fetchJob } from "./api";
import { formatDuration, machiningSeconds } from "./model";
import { plateStepHref } from "./links";
import styles from "./workspace.module.css";

function programCount(job: PlatesJob): number | null {
  const count = (job.response as { program_count?: unknown } | null)?.program_count;
  return typeof count === "number" ? count : null;
}

/** CAM is done: download the bundle, then optionally clear the plate's jobs. */
export function CamDownload({
  view,
  run,
  machine,
}: {
  view: PlateView;
  run: { arrange: PlatesJob; cam: PlatesJob };
  machine: string | null;
}) {
  const ws = useWorkspace();
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seconds = machiningSeconds(run.cam);
  const programs = programCount(run.cam);

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      // Signed links expire in minutes, so ask for a fresh one on every click.
      const job = await fetchJob(run.cam.id);
      if (!hasDownloadableResult(job)) throw new Error(resultError(job.response) ?? "This job has no verified CAM bundle. Run CAM again.");
      if (!job.file) throw new Error("No CAM bundle is stored for this job.");
      const link = document.createElement("a");
      link.href = job.file;
      link.download = `${view.label.replace(/\s+/g, "-").toLowerCase()}-cam`;
      link.rel = "noopener noreferrer";
      link.click();
      setDownloaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t download the CAM bundle.");
    } finally {
      setDownloading(false);
    }
  }

  async function clearJobs() {
    setDeleting(true);
    setError(null);
    try {
      await ws.deleteRun(view.plate.id, run);
      window.dispatchEvent(new Event("autocam:tutorial-update"));
    } catch (err) {
      console.error("Failed to delete downloaded CAM job:", err);
      setError("Couldn’t delete the jobs. Try again.");
      setDeleting(false);
    }
  }

  return (
    <div className={styles.nextAction}>
      <div className={styles.nextText}>
        <p className={styles.nextTitle}>CAM files ready to review</p>
        <p className={styles.nextDetail}>
          {[
            machine,
            seconds != null ? `${formatDuration(seconds)} machining` : null,
            programs != null ? `${programs} ${programs === 1 ? "program" : "programs"}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className={styles.nextDetail}>
          Open the Fusion document and simulate the setup. Check stock, fixtures, tools and machine origin before running the NC programs.
        </p>
        {error ? (
          <p className={styles.fieldError} role="alert">
            {error}
          </p>
        ) : null}
        {downloaded ? (
          <div className={styles.inlineConfirm} role="group" aria-label="After download">
            <span className={styles.inlineConfirmText}>
              Downloaded. Delete this plate’s CAM and arrange jobs, or keep them so teammates can download again?
            </span>
            <Button size="sm" onClick={() => setDownloaded(false)} disabled={deleting}>
              Keep jobs
            </Button>
            <DangerButton size="sm" onClick={clearJobs} loading={deleting}>
              Delete jobs
            </DangerButton>
          </div>
        ) : null}
      </div>
      <div className={styles.nextButtons}>
        <LinkButton href={plateStepHref(ws, view.plate.id, "arrangement", run.arrange.id)}>View arrangement</LinkButton>
        <PrimaryButton onClick={download} loading={downloading}>
          <Download aria-hidden />
          Download CAM
        </PrimaryButton>
      </div>
    </div>
  );
}
