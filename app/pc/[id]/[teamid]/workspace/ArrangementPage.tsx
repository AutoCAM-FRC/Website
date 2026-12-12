"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import type { PlatesJob } from "@/app/types";
import { useWorkspace } from "./WorkspaceProvider";
import { StepPage, ArrangementPreview, useStepPlate } from "./StepPage";
import { StatusPill } from "./StatusPill";
import { arrangeFailed, excessParts, formatInches, jobError, oversizedParts, type PartCount } from "./model";
import { plateStepHref, workspaceHref } from "./links";
import styles from "./stepPage.module.css";

function LeftoverTable({ title, counts }: { title: string; counts: PartCount[] }) {
  const { parts } = useWorkspace();
  if (counts.length === 0) return null;
  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      <ul className={styles.rows}>
        {counts.map((c) => (
          <li key={c.part_id} className={styles.row}>
            <span>{parts.find((p) => p.id === c.part_id)?.name ?? `Part ${c.part_id}`}</span>
            <span className="num">× {c.quantity}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function useArrangeJob(plateId: number): PlatesJob | null {
  const ws = useWorkspace();
  const params = useSearchParams();
  const jobs = ws.jobs[plateId] ?? [];
  const requested = Number(params.get("arrange"));
  const arranges = jobs.filter((j) => j.kind === "arrange").sort((a, b) => b.id - a.id);
  return arranges.find((j) => j.id === requested) ?? arranges[0] ?? null;
}

/** The arrangement for one plate, full size, with anything that didn't fit. */
export function ArrangementPage({ plateId }: { plateId: number }) {
  const ws = useWorkspace();
  const router = useRouter();
  const { view, fallback } = useStepPlate(plateId);
  const job = useArrangeJob(plateId);
  const [busy, setBusy] = useState<"retry" | "return" | null>(null);
  const [returned, setReturned] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!view) return fallback;
  const { plate } = view;
  const failed = arrangeFailed(job ?? undefined);
  const leftovers = [...excessParts(job ?? undefined), ...oversizedParts(job ?? undefined)];
  const camStarted = (ws.jobs[plateId] ?? []).some(
    (j) => j.kind === "cam" && (j.payload as { arrange_job_id?: number } | undefined)?.arrange_job_id === job?.id
  );
  const backHref = workspaceHref(ws, { plate: plateId });

  async function arrangeAgain() {
    if (!job) return;
    setBusy("retry");
    setError(null);
    try {
      await ws.deleteJobsOf(plateId, [job.id]);
      const realId = await ws.arrange(plateId);
      router.push(workspaceHref(ws, { plate: realId }));
    } catch (err) {
      console.error("Failed to retry arrange job:", err);
      setError(err instanceof Error ? err.message : "Couldn’t start the arrangement again.");
      setBusy(null);
    }
  }

  async function returnLeftovers() {
    setBusy("return");
    setError(null);
    try {
      await ws.returnParts(plateId, leftovers);
      setReturned(true);
    } catch (err) {
      console.error("Failed to return leftover parts:", err);
      setError(err instanceof Error ? err.message : "Couldn’t move the parts back.");
    } finally {
      setBusy(null);
    }
  }

  const status = !job
    ? null
    : job.status !== "completed"
      ? <StatusPill tone="running" label={job.status === "pending" ? "Queued" : "Arranging"} />
      : failed
        ? <StatusPill tone="danger" label="Some parts didn’t fit" />
        : <StatusPill tone="neutral" label="Arranged" />;

  return (
    <StepPage
      view={view}
      step="Arrangement"
      preview={<ArrangementPreview jobId={job?.status === "completed" ? job.id : null} width={plate.width} length={plate.length} />}
      aside={
        <>
          <div className={styles.section}>
            <h2 className={styles.sectionTitle}>Plate</h2>
            <dl className={styles.facts}>
              <div>
                <dt>Size</dt>
                <dd className="num">
                  {formatInches(plate.width)} × {formatInches(plate.length)} in
                </dd>
              </div>
              <div>
                <dt>Measured thickness</dt>
                <dd className="num">{formatInches(plate.true_depth)} in</dd>
              </div>
              <div>
                <dt>Parts</dt>
                <dd className="num">{view.partTotal}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{status ?? "Not arranged"}</dd>
              </div>
            </dl>
          </div>
          {failed ? (
            <div className={`${styles.section} ${styles.problem}`} role="alert">
              <h2 className={styles.sectionTitle}>Some parts didn’t fit</h2>
              <p className={styles.sectionText}>{jobError(job ?? undefined) ?? "Use a larger plate or fewer parts, then arrange again."}</p>
              <LeftoverTable title="Didn’t fit on the plate" counts={excessParts(job ?? undefined)} />
              <LeftoverTable title="Larger than the plate" counts={oversizedParts(job ?? undefined)} />
              {leftovers.length > 0 ? (
                <Button size="sm" onClick={returnLeftovers} loading={busy === "return"} disabled={returned || busy !== null}>
                  {returned ? "Moved back to unplaced" : "Move these back to unplaced"}
                </Button>
              ) : null}
              <p className={styles.sectionText}>Change the plate size or its parts on the plate page, or arrange again as it is.</p>
            </div>
          ) : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </>
      }
      footerStatus={camStarted ? "CAM has already run on this arrangement." : null}
      footer={
        <>
          <LinkButton href={backHref}>Back to plate</LinkButton>
          {failed ? (
            <PrimaryButton onClick={arrangeAgain} loading={busy === "retry"} disabled={busy !== null}>
              Arrange again
            </PrimaryButton>
          ) : job?.status === "completed" && !camStarted ? (
            <LinkButton variant="primary" href={plateStepHref(ws, plateId, "cam", job.id)}>
              Set up CAM
            </LinkButton>
          ) : null}
        </>
      }
    />
  );
}
