"use client";

import { useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import { useWorkspace } from "./WorkspaceProvider";
import { StepPage, ArrangementPreview, useStepPlate } from "./StepPage";
import { InchInput, SaveIndicator } from "./DimensionsRow";
import { useCamSetup, type ToolGroup } from "./useCamSetup";
import { arrangeFailed, formatInches } from "./model";
import { startPlateJob } from "./api";
import { workspaceHref } from "./links";
import styles from "./stepPage.module.css";

function ToolGroupField({
  group,
  selected,
  onToggle,
  onToggleAll,
}: {
  group: ToolGroup;
  selected: string[];
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[]) => void;
}) {
  const ids = group.tools.map((t) => t.id);
  const count = ids.filter((id) => selected.includes(id)).length;
  const all = count === ids.length && ids.length > 0;
  const allId = useId();
  return (
    <fieldset className={styles.toolGroup}>
      <legend className={styles.srOnly}>{group.libraryName}</legend>
      <div className={styles.toolGroupHead}>
        <input
          id={allId}
          type="checkbox"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = count > 0 && !all;
          }}
          onChange={() => onToggleAll(ids)}
        />
        <label htmlFor={allId} className={styles.toolGroupName}>
          {group.libraryName}
        </label>
        <span className={`${styles.toolGroupCount} num`}>
          {count}/{ids.length}
        </span>
      </div>
      <ul className={styles.toolList}>
        {group.tools.map((tool) => (
          <li key={tool.id}>
            <label className={styles.check}>
              <input type="checkbox" checked={selected.includes(tool.id)} onChange={() => onToggle(tool.id)} />
              <span>{tool.name}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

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
    ? "Arrange this plate before setting up CAM."
    : existingCam
      ? "CAM has already started for this arrangement. Delete that attempt on the plate page to run it again."
      : null;
  const missing = cam.loading ? null : cam.machineId == null ? "Choose a machine." : cam.selected.length === 0 ? "Choose at least one tool." : null;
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
            <h2 className={styles.sectionTitle}>Stock</h2>
            <dl className={styles.facts}>
              <div>
                <dt>Plate size</dt>
                <dd className="num">
                  {formatInches(plate.width)} × {formatInches(plate.length)} in
                </dd>
              </div>
            </dl>
            <div className={styles.depthRow}>
              <InchInput id={depthId} label="Measured thickness" value={plate.true_depth} step="0.001" onChange={(v) => ws.updatePlate(plateId, { true_depth: v })} />
              <SaveIndicator status={ws.saveStatus[plateId]} />
            </div>
          </div>

          <fieldset className={styles.section}>
            <legend className={styles.sectionTitle}>Machine</legend>
            {cam.loading ? (
              <div className={styles.loadingRows} role="status" aria-label="Loading machines" />
            ) : cam.machines.length === 0 ? (
              <p className={styles.sectionText}>No plate-capable machines are set up. Add one in team settings.</p>
            ) : (
              <div className={styles.radioList}>
                {cam.machines.map((machine) => (
                  <label key={machine.id} className={`${styles.radio} ${cam.machineId === machine.id ? styles.radioOn : ""}`}>
                    <input
                      type="radio"
                      name="machine"
                      value={machine.id}
                      checked={cam.machineId === machine.id}
                      onChange={() => cam.selectMachine(machine.id)}
                    />
                    <span>{machine.name}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <div className={styles.section}>
            <h2 className={styles.sectionTitle}>
              Tools <span className={`${styles.toolGroupCount} num`}>{cam.selected.length} selected</span>
            </h2>
            {cam.loading ? (
              <div className={styles.loadingRows} role="status" aria-label="Loading tools" />
            ) : cam.tools.length === 0 ? (
              <p className={styles.sectionText}>No tools match this machine and material. Add tools in team settings under Fusion inputs.</p>
            ) : (
              cam.groups.map((group) => (
                <ToolGroupField key={group.libraryId} group={group} selected={cam.selected} onToggle={cam.toggleTool} onToggleAll={cam.toggleGroup} />
              ))
            )}
          </div>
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
