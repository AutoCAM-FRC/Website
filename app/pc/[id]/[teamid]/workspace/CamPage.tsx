"use client";

import { useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import { useWorkspace } from "./WorkspaceProvider";
import { StepPage, ArrangementPreview, useStepPlate } from "./StepPage";
import { InchInput, SaveIndicator } from "./DimensionsRow";
import { useCamSetup } from "./useCamSetup";
import { MachinePicker, ToolPicker } from "@/components/StepLayout/CamPickers";
import { arrangeFailed, formatInches } from "./model";
import { startPlateJob } from "./api";
import { workspaceHref } from "./links";
import styles from "@/components/StepLayout/stepLayout.module.css";

/** Start CAM for one arrangement: preview on the left, machine and tools on the right. */
export function CamPage({ plateId }: { plateId: number }) {
  const ws = useWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const { view, fallback } = useStepPlate(plateId);
  const cam = useCamSetup(ws.teamId, ws.category?.material ?? null);
  const depthId = useId();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const jobs = ws.jobs[plateId] ?? [];
  const requested = Number(params.get("arrange"));
  const arranges = jobs.filter((j) => j.kind === "arrange" && j.status === "completed" && !arrangeFailed(j)).sort((a, b) => b.id - a.id);
  const arrange = arranges.find((j) => j.id === requested) ?? arranges[0] ?? null;
  const existingCam = jobs.find(
    (j) => j.kind === "cam" && (j.payload as { arrange_job_id?: number } | undefined)?.arrange_job_id === arrange?.id
  );

  if (!view) return fallback;
  const { plate } = view;
  const backHref = workspaceHref(ws, { plate: plateId });

  const blocker = !arrange
    ? "Arrange this plate first"
    : existingCam
      ? "CAM already ran on this arrangement"
      : null;
  const missing = cam.loading ? null : cam.machineId == null ? "Pick a machine" : cam.selected.length === 0 ? "Pick a tool" : null;
  const canStart = !blocker && !missing && !cam.loading && cam.tools.length > 0;

  async function start() {
    if (!arrange || cam.machineId == null) return;
    const items = cam.tools.filter((t) => cam.selected.includes(t.id));
    if (items.length === 0) {
      setError("Choose at least one tool.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await startPlateJob(plateId, {
        type: "cam",
        arrange_job_id: arrange.id,
        machine_id: cam.machineId,
        tool_ids: [...new Set(items.map((t) => t.libraryId))],
        tool_items: items.map((t) => ({ tool_id: t.libraryId, tool_guid: t.guid })),
      });
      await ws.refreshJobs(plateId);
      window.dispatchEvent(new Event("autocam:tutorial-update"));
      router.push(backHref);
    } catch (err) {
      console.error("Error creating CAM job:", err);
      setError(err instanceof Error ? err.message : "Couldn’t start CAM.");
      setSubmitting(false);
    }
  }

  return (
    <StepPage
      view={view}
      step="CAM"
      preview={<ArrangementPreview jobId={arrange?.id ?? null} width={plate.width} length={plate.length} />}
      aside={
        <>
          {blocker ? (
            <div className={`${styles.section} ${styles.problem}`} role="alert">
              <p className={styles.sectionText}>{blocker}</p>
            </div>
          ) : null}
          <div className={styles.section}>
            <h2 className={styles.srOnly}>Stock</h2>
            <div className={styles.depthRow}>
              <span className={`${styles.stockSize} num`} aria-label={`Plate ${plate.width} by ${plate.length} inches`}>
                {formatInches(plate.width)} × {formatInches(plate.length)} in
              </span>
              <span className={styles.times} aria-hidden="true">
                ×
              </span>
              <InchInput id={depthId} label="Measured thickness" prefix="T" value={plate.true_depth} step="0.001" onChange={(v) => ws.updatePlate(plateId, { true_depth: v })} />
              <SaveIndicator status={ws.saveStatus[plateId]} />
            </div>
          </div>

          <MachinePicker machines={cam.machines} loading={cam.loading} value={cam.machineId} onChange={cam.selectMachine} />

          <ToolPicker
            loading={cam.loading}
            groups={cam.groups}
            selected={cam.selected}
            onToggle={cam.toggleTool}
            onToggleAll={cam.toggleGroup}
          />
          {cam.error || error ? (
            <p className={styles.error} role="alert">
              {error ?? cam.error}
            </p>
          ) : null}
        </>
      }
      footerStatus={missing}
      footer={
        <>
          <LinkButton href={backHref}>Cancel</LinkButton>
          <PrimaryButton onClick={start} loading={submitting} disabled={!canStart}>
            Start CAM
          </PrimaryButton>
        </>
      }
    />
  );
}
