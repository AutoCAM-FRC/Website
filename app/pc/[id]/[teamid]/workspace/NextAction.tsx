"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import { useWorkspace } from "./WorkspaceProvider";
import type { PlateView } from "./usePlateView";
import { camMachineId, formatInches, jobError } from "./model";
import { plateStepHref, workspaceHref } from "./links";
import { machineName, useMachines } from "./useMachines";
import { CamDownload } from "./CamDownload";
import styles from "./workspace.module.css";

function ActionRow({ text, detail, children, tone }: { text: ReactNode; detail?: ReactNode; children?: ReactNode; tone?: "danger" | "running" }) {
  return (
    <div className={`${styles.nextAction} ${tone ? styles[`next_${tone}`] : ""}`}>
      <div className={styles.nextText}>
        <p className={styles.nextTitle}>
          {tone === "running" ? <span className={styles.runningDot} aria-hidden="true" /> : null}
          {text}
        </p>
        {detail ? <p className={styles.nextDetail}>{detail}</p> : null}
      </div>
      {children ? <div className={styles.nextButtons}>{children}</div> : null}
    </div>
  );
}

function queueText(position: number | null) {
  return position ? <>Position <span className="num">{position}</span> in the queue.</> : "Waiting for a runner to pick it up.";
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
      text={hadRun ? "Parts changed since the last arrangement" : `${view.partTotal} ${view.partTotal === 1 ? "part is" : "parts are"} ready to arrange`}
      detail={
        error ? (
          <span className={styles.fieldError} role="alert">
            {error}
          </span>
        ) : (
          <>
            Arrange nests them on a{" "}
            <span className="num">
              {formatInches(view.plate.width)} × {formatInches(view.plate.length)} in
            </span>{" "}
            sheet{view.isDraft ? " and saves this plate" : ""}.
          </>
        )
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
      return <ActionRow text="Add parts to this plate" detail="Pick from the unplaced parts below, then arrange." />;
    case "ready":
      return <ArrangeAction view={view} />;
    case "arrange-queued":
      return <ActionRow tone="running" text="Arrange is queued" detail={queueText(queuePosition)} />;
    case "arranging":
      return <ActionRow tone="running" text="Arranging parts on the plate…" detail="This usually takes under a minute." />;
    case "arrange-failed":
      return (
        <ActionRow tone="danger" text="Some parts didn’t fit" detail={jobError(run?.arrange) ?? "Use a larger plate or fewer parts, then arrange again."}>
          <LinkButton variant="primary" href={plateStepHref(ws, plateId, "arrangement", run?.arrange.id)}>
            Review arrangement
          </LinkButton>
        </ActionRow>
      );
    case "arranged":
      return (
        <ActionRow text="Arrangement ready" detail="Check the layout, then choose a machine and tools.">
          {viewArrangement}
          <LinkButton variant="primary" href={plateStepHref(ws, plateId, "cam", run?.arrange.id)}>
            Set up CAM
          </LinkButton>
        </ActionRow>
      );
    case "cam-queued":
      return (
        <ActionRow tone="running" text="CAM is queued" detail={queueText(queuePosition)}>
          {viewArrangement}
        </ActionRow>
      );
    case "cam-running":
      return (
        <ActionRow tone="running" text={machine ? `Generating toolpaths for ${machine}…` : "Generating toolpaths…"} detail="Fusion is building the setup and NC programs.">
          {viewArrangement}
        </ActionRow>
      );
    case "cam-failed":
      return (
        <ActionRow tone="danger" text="CAM finished with an error" detail={jobError(run?.cam) ?? "Fusion didn’t return details. Run CAM again, or check the Fusion server in team settings."}>
          {viewArrangement}
          {run?.cam ? <RetryCamAction view={view} arrangeId={run.arrange.id} camId={run.cam.id} /> : null}
        </ActionRow>
      );
    case "cam-ready":
      return run?.cam ? <CamDownload view={view} run={{ arrange: run.arrange, cam: run.cam }} machine={machine} /> : null;
    default:
      return (
        <ActionRow text="Waiting" detail={<Button onClick={() => void ws.refreshJobs(plateId)}>Refresh</Button>} />
      );
  }
}

export { ActionRow };
