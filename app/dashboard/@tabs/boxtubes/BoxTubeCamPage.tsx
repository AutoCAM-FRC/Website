"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import type { BoxTube } from "@/app/types";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { NoTeam } from "@/components/ui/NoTeam";
import { EmptyState } from "@/components/ui/ui";
import { LinkButton, PrimaryButton } from "@/components/Buttons/Buttons";
import { StepLayout } from "@/components/StepLayout/StepLayout";
import { MachinePicker, ToolPicker } from "@/components/StepLayout/CamPickers";
import layout from "@/components/StepLayout/stepLayout.module.css";
import { tubeBusy, type TubeJobStatus } from "@/lib/jobResult";
import { fetchTube, fetchTubeStatus, pollTubeStatus, startTubeCam } from "./boxTubeApi";
import { TubeStatusCard } from "./TubeStatusCard";
import { epicOf } from "./EpicFilter";
import { tubeListHref } from "./links";
import { useTubeCamSetup, type Orientation } from "./useTubeCamSetup";
import { TUBE_ZOOM, TUBE_ZOOM_TARGET } from "./tubeZoom";
import styles from "./tubeCam.module.css";

const TubePreview = dynamic(() => import("./TubePreview").then((module) => module.TubePreview), {
  ssr: false,
  loading: () => <div className={styles.preview} role="status"><p className={styles.previewNote}>Loading STEP preview…</p></div>,
});

/** The preview panel: what a clicked tube card grows into. */
function ZoomTarget({ children }: { children: ReactNode }) {
  return (
    <div className={styles.zoomTarget} style={{ viewTransitionName: TUBE_ZOOM }} {...{ [TUBE_ZOOM_TARGET]: "" }}>
      {children}
    </div>
  );
}

/** Holds the setup page's shape while the tube loads, so nothing jumps when it arrives. */
function SetupSkeleton() {
  return (
    <div className={layout.page} role="status" aria-label="Loading">
      <div className={layout.body}>
        <div className={layout.header}>
          <div className={`skeleton ${styles.skeletonCrumb}`} />
          <div className={`skeleton ${styles.skeletonTitle}`} />
        </div>
        <div className={layout.grid}>
          <div className={layout.previewCol}>
            <ZoomTarget>
              <div className={styles.preview} />
            </ZoomTarget>
          </div>
          <div className={layout.aside}>
            {[72, 44, 44, 180].map((height, i) => (
              <div key={i} className={`skeleton ${styles.skeletonSection}`} style={{ height }} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type Loaded = { id: number; tube: BoxTube | null; status: TubeJobStatus; error: string | null };

const POLL_MS = 2500;
const NO_JOB: TubeJobStatus = { status: "pending", completedJobId: null, queuePosition: null, machiningTimeSeconds: null };

function useTube(teamId: number | null, tubeId: number) {
  const [state, setState] = useState<Loaded | null>(null);
  useEffect(() => {
    if (teamId == null) return;
    let active = true;
    Promise.all([fetchTube(teamId, tubeId), fetchTubeStatus(tubeId)])
      .then(([tube, status]) => {
        if (active) setState({ id: tubeId, tube, status, error: null });
      })
      .catch((err: Error) => active && setState({ id: tubeId, tube: null, status: NO_JOB, error: err.message }));
    return () => {
      active = false;
    };
  }, [teamId, tubeId]);

  // Keep the status live while the page is open, whoever starts the job.
  const refresh = useCallback(async () => {
    const status = await pollTubeStatus(tubeId);
    if (status) setState((prev) => (prev?.id === tubeId ? { ...prev, status } : prev));
  }, [tubeId]);
  useEffect(() => {
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  return { loaded: state?.id === tubeId ? state : null, refresh };
}

const ORIENTATIONS: Array<{ value: Orientation; label: string }> = [
  { value: "vertical", label: "Vertical" },
  { value: "horizontal", label: "Horizontal" },
];

function TubeCamForm({
  tube,
  status,
  refresh,
  teamId,
  teamMaterialId,
}: {
  tube: BoxTube & { id: number };
  status: TubeJobStatus;
  refresh: () => Promise<void>;
  teamId: number;
  teamMaterialId: number | null;
}) {
  const busy = tubeBusy(status);
  const epicParam = useSearchParams().get("epic");
  const cam = useTubeCamSetup(teamId, teamMaterialId);
  const orientationName = useId();
  const materialId = useId();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const backHref = tubeListHref(epicParam);
  const epic = epicOf(tube);

  // Start CAM waits for a machine and a tool; the footer doesn't spell it out.
  const missing = cam.loading ? null : cam.machineId == null || cam.selected.length === 0;
  const canStart = !busy && !missing && !cam.loading;

  async function start() {
    const items = cam.tools.filter((t) => cam.selected.includes(t.id));
    if (cam.machineId == null || items.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await startTubeCam(tube.id, {
        machine_id: cam.machineId,
        tool_ids: [...new Set(items.map((t) => t.libraryId))],
        tool_items: items.map((t) => ({ tool_id: t.libraryId, tool_guid: t.guid })),
        orientation: cam.orientation,
        ...(cam.materialId != null ? { material_id: cam.materialId } : {}),
      });
      // Stay here: the status card takes over from the settings.
      await refresh();
    } catch (err) {
      console.error("Failed to request box tube CAM job:", err);
      setError(err instanceof Error ? err.message : "Couldn’t start CAM.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <StepLayout
      trail={[
        { label: "Box tubes", href: "/dashboard/boxtubes" },
        { label: epic, href: tubeListHref(epic) },
      ]}
      title={tube.name}
      scrollSettings
      preview={
        <ZoomTarget>
          <TubePreview key={tube.id} tubeId={tube.id} orientation={cam.orientation} />
        </ZoomTarget>
      }
      aside={
        <>
          <TubeStatusCard status={status} name={tube.name} />
          {/* The settings are for the next run, so they wait until this one is over. */}
          {busy ? null : (
            <>
            <MachinePicker machines={cam.machines} loading={cam.loading} value={cam.machineId} onChange={cam.selectMachine} />
            <fieldset className={layout.section}>
              <legend className={layout.srOnly}>Orientation</legend>
              <div className={styles.segmented}>
                {ORIENTATIONS.map((option) => (
                  <label key={option.value} className={`${layout.radio} ${cam.orientation === option.value ? layout.radioOn : ""}`}>
                    <input
                      type="radio"
                      name={orientationName}
                      value={option.value}
                      checked={cam.orientation === option.value}
                      onChange={() => cam.selectOrientation(option.value)}
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className={layout.section}>
              <label htmlFor={materialId} className={layout.srOnly}>
                Material
              </label>
              <select
                id={materialId}
                className={styles.select}
                value={cam.materialId ?? ""}
                disabled={cam.materials.length === 0}
                onChange={(e) => cam.selectMaterial(Number(e.target.value))}
              >
                {cam.materials.length === 0 ? <option value="">No materials</option> : null}
                {cam.materials.map((material) => (
                  <option key={material.id} value={material.id}>
                    {material.name}
                  </option>
                ))}
              </select>
            </div>
            <ToolPicker loading={cam.loading} groups={cam.groups} selected={cam.selected} onToggle={cam.toggleTool} onToggleAll={cam.toggleGroup} />
            </>
          )}
          {cam.error || error ? (
            <p className={layout.error} role="alert">
              {error ?? cam.error}
            </p>
          ) : null}
        </>
      }
      footer={
        <>
          <LinkButton href={backHref}>{busy ? "Back" : "Cancel"}</LinkButton>
          {busy ? null : (
            <PrimaryButton onClick={start} loading={submitting} disabled={!canStart}>
              {status.status === "completed" || status.status === "error" ? "Run CAM again" : "Start CAM"}
            </PrimaryButton>
          )}
        </>
      }
    />
  );
}

/** Full-page CAM setup for one box tube, matching the plate CAM page. */
export function BoxTubeCamPage({ tubeId }: { tubeId: number }) {
  const { team, teamsLoaded } = useDashboardEvents();
  const { loaded, refresh } = useTube(team?.id ?? null, tubeId);

  if (!team && teamsLoaded) return <NoTeam />;
  if (!team || !loaded) return <SetupSkeleton />;
  if (!loaded.tube) {
    return (
      <EmptyState title={loaded.error ?? "This box tube isn’t in your team."}>
        <LinkButton href="/dashboard/boxtubes">Back</LinkButton>
      </EmptyState>
    );
  }
  return (
    <TubeCamForm
      tube={loaded.tube as BoxTube & { id: number }}
      status={loaded.status}
      refresh={refresh}
      teamId={team.id}
      teamMaterialId={team.box_tube_material_id ?? null}
    />
  );
}
