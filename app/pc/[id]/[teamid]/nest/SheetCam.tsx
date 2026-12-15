"use client";

import { useState } from "react";
import { ArrowUpRight, Download, Lock, LockOpen, Send, TriangleAlert } from "lucide-react";
import { MachinePicker, ToolPicker } from "@/components/StepLayout/CamPickers";
import { hasDownloadableResult, resultError } from "@/lib/jobResult";
import type { NestSheetDoc } from "@/lib/nesting/nestDoc";
import type { useCamSetup } from "../workspace/useCamSetup";
import { fetchJob } from "../workspace/api";
import styles from "./studio.module.css";

export type CamSetup = ReturnType<typeof useCamSetup>;

export interface CamSelection {
  machine_id: number;
  tool_ids: number[];
  tool_items: { tool_id: number; tool_guid: string }[];
}

type Tone = "busy" | "done" | "failed";

/** Something off between the tools picked and the cutter the sheet was nested for. */
export interface ToolWarning {
  message: string;
  /** A one-click fix, such as ticking the right end mill. */
  fix?: { label: string; run: () => void };
}

interface JobStatus {
  label: string;
  title: string;
  tone: Tone;
  /** How far along the job bar is, 0–100. */
  progress: number;
  /** Which of the bar's three steps it's on: 0 layout check, 1 CAM, 2 ready. */
  step: 0 | 1 | 2;
}

/** Where a sheet sent to CAM is: the Runner checks the layout first, then CAM runs. */
export function lockedStatus(sheet: NestSheetDoc): JobStatus {
  const { arrange, camJob } = sheet;
  if (camJob?.status === "done")
    return { label: "CAM ready", title: "CAM is done: download the programs", tone: "done", progress: 100, step: 2 };
  if (camJob?.status === "failed")
    return { label: "CAM failed", title: camJob.message ?? "CAM failed", tone: "failed", progress: 100, step: 1 };
  if (camJob?.status === "running")
    return { label: "CAM running", title: "Fusion is making the toolpaths", tone: "busy", progress: 78, step: 1 };
  if (camJob) return { label: "CAM queued", title: "Waiting for the Runner to start CAM", tone: "busy", progress: 58, step: 1 };
  if (arrange?.status === "failed")
    return { label: "Refused", title: arrange.message ?? "The Runner refused this layout", tone: "failed", progress: 100, step: 0 };
  if (arrange?.status === "done")
    return { label: "Starting CAM", title: "Layout approved; CAM starts next", tone: "busy", progress: 45, step: 1 };
  if (arrange?.status === "running")
    return { label: "Checking", title: "The Runner is checking this layout", tone: "busy", progress: 25, step: 0 };
  return { label: "Queued", title: "Waiting for the Runner", tone: "busy", progress: 8, step: 0 };
}

const STEPS = ["Layout check", "CAM", "Ready"] as const;

/**
 * Where a sent sheet's job is. Under the sheet: one line of status and Open
 * into the sheet, over a thin bar along the card's bottom edge. Inside it
 * (large): the job's status in words over a bar and its three steps.
 */
export function SheetJobBar({
  sheet,
  label,
  onOpen,
  large = false,
}: {
  sheet: NestSheetDoc;
  label: string;
  /** Go into the sheet; left out where you're already in it. */
  onOpen?: () => void;
  large?: boolean;
}) {
  const status = lockedStatus(sheet);
  const done = status.tone === "done";
  const tone = styles[`job_${status.tone}`];
  const progress = (className: string, width: number) => (
    <div
      className={className}
      role="progressbar"
      aria-label={`${label} CAM job`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
      aria-valuetext={status.label}
    >
      <div className={styles.jobFill} style={{ width: `${width}%` }} />
    </div>
  );

  if (!large)
    return (
      <div className={`${styles.jobEdge} ${tone}`} title={status.title}>
        <div className={styles.jobEdgeRow}>
          {status.tone === "busy" ? <span className={styles.statusPulse} aria-hidden /> : <Lock size={12} aria-hidden />}
          <span className={styles.jobLabel}>{status.label}</span>
          <span className={styles.jobTitle}>
            {status.tone === "failed" ? status.title : done ? "done" : `step ${status.step + 1} of 3`}
          </span>
          {onOpen ? (
            <button
              type="button"
              className={`${styles.jobOpen} ${done ? styles.jobOpenDone : ""}`}
              onClick={onOpen}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {done ? "Open CAM" : "Open"} <ArrowUpRight size={12} aria-hidden />
            </button>
          ) : null}
        </div>
        {progress(styles.jobEdgeLine, status.progress)}
      </div>
    );

  return (
    <div className={`${styles.jobBar} ${styles.jobBarLarge} ${tone}`}>
      <div className={styles.jobTop}>
        {status.tone === "busy" ? <span className={styles.statusPulse} aria-hidden /> : <Lock size={12} aria-hidden />}
        <span className={styles.jobLabel}>{status.label}</span>
        <span className={styles.jobTitle}>{status.title}</span>
      </div>
      {progress(styles.jobTrack, status.progress)}
      <ol className={styles.jobSteps} aria-hidden>
        {STEPS.map((name, i) => (
          <li key={name} className={i < status.step || done ? styles.stepDone : i === status.step ? styles.stepNow : undefined}>
            {name}
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The CAM control in a sheet's caption. Not sent yet: CAM, which goes into the
 * sheet to pick machine and tools. Sent: where its job is, which goes in too.
 */
export function SheetCamButton({
  sheet,
  blocker,
  label,
  onOpen,
}: {
  /** The saved sheet, or null while it's only in this browser. */
  sheet: NestSheetDoc | null;
  /** Why it can't be sent yet; null when it can. */
  blocker: string | null;
  label: string;
  onOpen: () => void;
}) {
  if (sheet?.locked) {
    const status = lockedStatus(sheet);
    return (
      <button
        type="button"
        className={`${styles.camChip} ${styles[`cam_${status.tone}`]}`}
        title={`${status.title}. Open the sheet for more.`}
        data-cam
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onOpen}
      >
        {status.tone === "busy" ? <span className={styles.statusPulse} aria-hidden /> : <Lock size={12} aria-hidden />}
        {status.label}
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`${styles.iconButton} ${styles.camButton}`}
      data-cam
      aria-label={`Send ${label} to CAM`}
      title={blocker ?? "CAM: pick a machine and tools for this exact layout"}
      disabled={Boolean(blocker)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onOpen}
    >
      <Send size={13} /> CAM
    </button>
  );
}

/**
 * Inside a sheet: CAM for it. Not sent yet: machine, tools and Send. Sent: the
 * job's progress, Download once CAM is done, and Unlock to nest it again.
 */
export function SheetCamPanel({
  sheet,
  blocker,
  cam,
  onSend,
  onUnlock,
  label,
  warnings = [],
}: {
  sheet: NestSheetDoc | null;
  blocker: string | null;
  cam: CamSetup;
  /** Checked against the picks as they change; they warn, they don't stop Send. */
  warnings?: ToolWarning[];
  onSend: (selection: CamSelection) => Promise<void>;
  onUnlock: () => Promise<void>;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  if (sheet?.locked) {
    const status = lockedStatus(sheet);
    const camDone = sheet.camJob?.status === "done" ? sheet.camJob : null;
    const download = () =>
      run(async () => {
        // Signed links expire in minutes: ask for a fresh one on every click.
        const job = await fetchJob(camDone!.id);
        if (!hasDownloadableResult(job)) throw new Error(resultError(job.response) ?? "This job has no CAM bundle.");
        if (!job.file) throw new Error("No CAM bundle is stored for this job.");
        const link = document.createElement("a");
        link.href = job.file;
        link.download = `${label.replace(/\s+/g, "-").toLowerCase()}-cam`;
        link.rel = "noopener noreferrer";
        link.click();
      });
    return (
      <div className={styles.camPanel}>
        <SheetJobBar sheet={sheet} label={label} large />
        <p className={styles.popNote}>This layout is locked: its parts are on this plate and nothing re-nests it.</p>
        {error ? <p className={styles.camError}>{error}</p> : null}
        <div className={styles.camActions}>
          <button
            type="button"
            className={styles.button}
            disabled={busy || status.tone === "busy"}
            title={status.tone === "busy" ? "Wait for the Runner to finish" : "Nest this sheet again; its parts go back to unplaced"}
            onClick={() => run(onUnlock)}
          >
            <LockOpen size={14} /> Unlock
          </button>
          {camDone ? (
            <button type="button" className={`${styles.button} ${styles.primary}`} disabled={busy} onClick={download}>
              <Download size={14} /> Download CAM
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const items = cam.tools.filter((t) => cam.selected.includes(t.id));
  const cantSend =
    blocker ??
    (cam.loading
      ? "Loading machines and tools…"
      : cam.machineId == null
        ? "No machine can run plates"
        : items.length === 0
          ? "Choose at least one tool"
          : null);
  const send = () =>
    run(() =>
      onSend({
        machine_id: cam.machineId!,
        tool_ids: [...new Set(items.map((t) => t.libraryId))],
        tool_items: items.map((t) => ({ tool_id: t.libraryId, tool_guid: t.guid })),
      }),
    );
  return (
    <div className={styles.camPanel}>
      <MachinePicker machines={cam.machines} loading={cam.loading} value={cam.machineId} onChange={cam.selectMachine} />
      <ToolPicker
        loading={cam.loading}
        groups={cam.groups}
        selected={cam.selected}
        onToggle={cam.toggleTool}
        onToggleAll={cam.toggleGroup}
      />
      {warnings.length > 0 ? (
        <div className={styles.toolWarn} role="status">
          {warnings.map((w) => (
            <p key={w.message} className={styles.toolWarnLine}>
              <TriangleAlert size={14} aria-hidden />
              <span>{w.message}</span>
              {w.fix ? (
                <button type="button" className={styles.toolWarnFix} onClick={w.fix.run}>
                  {w.fix.label}
                </button>
              ) : null}
            </p>
          ))}
        </div>
      ) : null}
      <p className={styles.popNote}>The Runner cuts this layout as shown. The sheet locks until you unlock it.</p>
      {blocker ? <p className={styles.camError}>{blocker}</p> : null}
      {cam.error || error ? <p className={styles.camError}>{error ?? cam.error}</p> : null}
      <div className={styles.camActions}>
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy || Boolean(cantSend)}
          title={cantSend ?? undefined}
          onClick={send}
        >
          <Send size={14} /> {busy ? "Sending…" : `Send ${label} to CAM`}
        </button>
      </div>
    </div>
  );
}
