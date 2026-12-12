"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import { useWorkspace } from "./WorkspaceProvider";
import type { PlateView } from "./usePlateView";
import { camMachineId, jobError } from "./model";
import { plateStepHref, workspaceHref } from "./links";
import { machineName, useMachines } from "./useMachines";
import { CamDownload } from "./CamDownload";
import styles from "./workspace.module.css";

function ActionRow({ text, children, tone }: { text?: ReactNode; children?: ReactNode; tone?: "danger" | "running" }) {
  return (
    <div className={`${styles.nextAction} ${tone ? styles[`next_${tone}`] : ""}`}>
      <div className={styles.nextText}>
        {text ? (
          <p className={styles.nextTitle} role={tone === "danger" ? "alert" : undefined}>
            {tone === "running" ? <span className={styles.runningDot} aria-hidden="true" /> : null}
            {text}
          </p>
        ) : null}
      </div>
      {children ? <div className={styles.nextButtons}>{children}</div> : null}
    </div>
  );
}

function queueText(position: number | null) {
  return position ? <>Queued · <span className="num">#{position}</span></> : "Queued";
}

function ArrangeAction({ view }: { view: PlateView }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hadRun = Boolean(view.status.run) && !view.isDraft;

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const realId = await ws.arrange(view.plate.id);
      if (realId !== view.plate.id) router.replace(workspaceHref(ws, { plate: realId }), { scroll: false });
    } catch (err) {
      console.error("Error during arrange:", err);
      setError(err instanceof Error ? err.message : "Couldn’t start the arrangement.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ActionRow
      text={
        error ? (
          <span className={styles.fieldError} role="alert">
            {error}
          </span>
        ) : hadRun ? (
          "Parts changed"
        ) : null
      }
    >
      <PrimaryButton onClick={run} loading={busy}>
        Arrange
      </PrimaryButton>
    </ActionRow>
  );
}

function RetryCamAction({ view, arrangeId, camId }: { view: PlateView; arrangeId: number; camId: number }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await ws.deleteJobsOf(view.plate.id, [camId]);
      router.push(plateStepHref(ws, view.plate.id, "cam", arrangeId));
    } catch (err) {
      console.error("Failed to retry CAM job:", err);
      setError("Couldn’t clear the failed CAM job. Try again.");
      setBusy(false);
    }
  }
  return (
    <>
      {error ? (
        <span className={styles.fieldError} role="alert">
          {error}
        </span>
      ) : null}
      <PrimaryButton onClick={retry} loading={busy}>
        Run CAM again
      </PrimaryButton>
    </>
  );
}

/** The single next step for this plate, as one primary button. */
export function NextAction({ view }: { view: PlateView }) {
  const ws = useWorkspace();
  const { machines } = useMachines(ws.teamId);
  const { stage, run, queuePosition } = view.status;
  const plateId = view.plate.id;
  const viewArrangement = run ? (
    <LinkButton href={plateStepHref(ws, plateId, "arrangement", run.arrange.id)}>View arrangement</LinkButton>
  ) : null;
  const machine = machineName(machines, camMachineId(run?.cam));

  switch (stage) {
    case "empty":
      return null;
    case "ready":
      return <ArrangeAction view={view} />;
    case "arrange-queued":
      return <ActionRow tone="running" text={queueText(queuePosition)} />;
    case "arranging":
      return <ActionRow tone="running" text="Arranging…" />;
    case "arrange-failed":
      return (
        <ActionRow tone="danger" text={jobError(run?.arrange) ?? "Some parts didn’t fit"}>
          <LinkButton variant="primary" href={plateStepHref(ws, plateId, "arrangement", run?.arrange.id)}>
            Review arrangement
          </LinkButton>
        </ActionRow>
      );
    case "arranged":
      return (
        <ActionRow>
          {viewArrangement}
          <LinkButton variant="primary" href={plateStepHref(ws, plateId, "cam", run?.arrange.id)}>
            Set up CAM
          </LinkButton>
        </ActionRow>
      );
    case "cam-queued":
      return (
        <ActionRow tone="running" text={queueText(queuePosition)}>
          {viewArrangement}
        </ActionRow>
      );
    case "cam-running":
      return (
        <ActionRow tone="running" text={machine ? `CAM running · ${machine}` : "CAM running"}>
          {viewArrangement}
        </ActionRow>
      );
    case "cam-failed":
      return (
        <ActionRow tone="danger" text={jobError(run?.cam) ?? "CAM failed"}>
          {viewArrangement}
          {run?.cam ? <RetryCamAction view={view} arrangeId={run.arrange.id} camId={run.cam.id} /> : null}
        </ActionRow>
      );
    case "cam-ready":
      return run?.cam ? <CamDownload view={view} run={{ arrange: run.arrange, cam: run.cam }} machine={machine} /> : null;
    default:
      return (
        <ActionRow>
          <Button onClick={() => void ws.refreshJobs(plateId)}>Refresh</Button>
        </ActionRow>
      );
  }
}

export { ActionRow };
