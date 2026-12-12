"use client";

import { useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Button, DangerButton } from "@/components/Buttons/Buttons";
import type { PlatesJob } from "@/app/types";
import { buildPlateJobRuns, type PlateJobRun } from "../PartsToPlates/components/helpers";
import { useWorkspace } from "./WorkspaceProvider";
import type { PlateView } from "./usePlateView";
import { StatusPill } from "./StatusPill";
import { arrangeFailed, camMachineId, formatDuration, jobError, machiningSeconds, type StageTone } from "./model";
import { plateStepHref } from "./links";
import { machineName, useMachines } from "./useMachines";
import styles from "./workspace.module.css";

function arrangeState(job: PlatesJob): [StageTone, string] {
  if (job.status === "pending") return ["running", "Queued"];
  if (job.status === "in progress") return ["running", "Arranging"];
  return arrangeFailed(job) ? ["danger", "Didn’t fit"] : ["neutral", "Arranged"];
}

function camState(job: PlatesJob | undefined): [StageTone, string] | null {
  if (!job) return null;
  if (job.status === "pending") return ["running", "Queued"];
  if (job.status === "in progress") return ["running", "Running"];
  return jobError(job) ? ["danger", "Failed"] : ["success", "Ready"];
}

function RunRow({ run, index, plateId }: { run: PlateJobRun; index: number; plateId: number }) {
  const ws = useWorkspace();
  const { machines } = useMachines(ws.teamId);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [arrangeTone, arrangeLabel] = arrangeState(run.arrange);
  const cam = camState(run.cam);
  const machine = machineName(machines, camMachineId(run.cam));
  const seconds = machiningSeconds(run.cam);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await ws.deleteRun(plateId, run);
    } catch (err) {
      console.error("Failed to delete job(s):", err);
      setError(err instanceof Error ? err.message : "Couldn’t delete these jobs.");
      setBusy(false);
    }
  }

  return (
    <tr>
      <th scope="row" className="num">
        {index + 1}
      </th>
      <td>
        {run.arrange.status === "completed" ? (
          <Link className={styles.pillLink} href={plateStepHref(ws, plateId, "arrangement", run.arrange.id)}>
            <StatusPill tone={arrangeTone} label={arrangeLabel} />
          </Link>
        ) : (
          <StatusPill tone={arrangeTone} label={arrangeLabel} />
        )}
      </td>
      <td>
        {cam ? <StatusPill tone={cam[0]} label={cam[1]} /> : <span className={styles.mutedCell}>Not started</span>}
        {cam && run.cam && jobError(run.cam) ? <span className={styles.historyError}>{jobError(run.cam)}</span> : null}
      </td>
      <td className={`${styles.mutedCell} ${styles.hideSm}`}>
        {machine ?? "–"}
        {seconds != null ? <span className="num"> · {formatDuration(seconds)}</span> : null}
      </td>
      <td className={styles.actionCol}>
        {confirming ? (
          <span className={styles.inlineConfirm}>
            {error ? (
              <span className={styles.fieldError} role="alert">
                {error}
              </span>
            ) : null}
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </Button>
            <DangerButton size="sm" onClick={remove} loading={busy} autoFocus>
              Delete
            </DangerButton>
          </span>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label={`Delete attempt ${index + 1}`}
            title="Delete attempt"
            onClick={() => setConfirming(true)}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </td>
    </tr>
  );
}

/** Every arrange and CAM attempt on this plate, newest last, each deletable. */
export function JobHistory({ view }: { view: PlateView }) {
  const ws = useWorkspace();
  const runs = buildPlateJobRuns(ws.jobs[view.plate.id] ?? []);
  if (view.isDraft) return null;

  return (
    <section className={styles.block} aria-labelledby="history-title">
      <div className={styles.blockHeader}>
        <h3 id="history-title" className={styles.blockTitle}>
          Attempts <span className={`${styles.blockCount} num`}>{runs.length}</span>
        </h3>
      </div>
      {runs.length === 0 ? (
        <p className={styles.blockEmpty}>No arrange or CAM jobs yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.historyTable}`}>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Arrange</th>
                <th scope="col">CAM</th>
                <th scope="col" className={styles.hideSm}>Machine</th>
                <th scope="col">
                  <span className={styles.srOnly}>Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run, i) => (
                <RunRow key={`${run.arrange.id}:${run.cam?.id ?? 0}`} run={run} index={i} plateId={view.plate.id} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
