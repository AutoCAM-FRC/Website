"use client";

import { useState } from "react";
import { Check, Download, LoaderCircle, TriangleAlert } from "lucide-react";
import { formatDuration } from "@/app/pc/[id]/[teamid]/workspace/model";
import { Button } from "@/components/Buttons/Buttons";
import { useCamEta } from "@/components/useCamEta";
import { tubeBusy, type TubeJobStatus } from "@/lib/jobResult";
import { downloadTubeBundle } from "./boxTubeApi";
import styles from "./tubeCam.module.css";

/** On a tube's own page: where its latest CAM job is. Nothing until it has one. */
export function TubeStatusCard({ status, name }: { status: TubeJobStatus; name: string }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = tubeBusy(status);
  const running = status.status === "in progress";
  const eta = useCamEta(busy && status.jobId ? { id: status.jobId, running, eta: status.eta } : null);

  if (busy) {
    const share = eta?.share ?? null;
    const label = running ? "CAM running" : "Queued for CAM";
    return (
      <section className={styles.status} aria-label="CAM status">
        <p className={styles.statusLabel} role="status">
          <LoaderCircle aria-hidden className={styles.statusSpin} />
          {label}
        </p>
        <div
          className={styles.statusBar}
          role="progressbar"
          aria-label={`${name} CAM`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={running && share !== null ? Math.round(share * 100) : undefined}
          aria-valuetext={label}
        >
          <div className={share === null || !running ? styles.statusSweep : styles.statusFill} style={share === null || !running ? undefined : { width: `${share * 100}%` }} />
        </div>
        {eta ? <p className={styles.statusEta}>{eta.text}</p> : null}
        <p className={styles.statusDetail}>{running ? "Fusion is making the toolpaths" : `#${status.queuePosition} in line`}</p>
      </section>
    );
  }

  if (status.status === "error")
    return (
      <section className={`${styles.status} ${styles.statusFailed}`} aria-label="CAM status">
        <p className={styles.statusLabel} role="status">
          <TriangleAlert aria-hidden />
          CAM failed
        </p>
        <p className={styles.statusError}>{status.error}</p>
      </section>
    );

  if (status.status === "completed" && status.completedJobId != null) {
    const jobId = status.completedJobId;
    const download = async () => {
      setDownloading(true);
      setError(null);
      try {
        await downloadTubeBundle(jobId, name);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn’t download the CAM bundle.");
      } finally {
        setDownloading(false);
      }
    };
    return (
      <section className={styles.status} aria-label="CAM status">
        <p className={styles.statusLabel} role="status">
          <Check aria-hidden />
          CAM ready
        </p>
        {status.machiningTimeSeconds != null ? <p className={styles.statusDetail}>{formatDuration(status.machiningTimeSeconds)} to cut</p> : null}
        <Button onClick={download} loading={downloading}>
          <Download aria-hidden size={16} /> Download
        </Button>
        {error ? <p className={styles.statusError}>{error}</p> : null}
      </section>
    );
  }
  return null;
}
