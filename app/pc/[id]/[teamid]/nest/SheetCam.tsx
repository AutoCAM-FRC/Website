"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, Check, Download, LoaderCircle, Lock, LockOpen, Send, Trash2, TriangleAlert } from "lucide-react";
import { MachinePicker, ToolPicker } from "@/components/StepLayout/CamPickers";
import { hasDownloadableResult, resultError } from "@/lib/jobResult";
import type { NestJobState, NestSheetDoc } from "@/lib/nesting/nestDoc";
import { etaText } from "@/lib/nesting/eta";
import { tooBigFor } from "@/lib/nesting/sheetSize";
import type { useCamSetup } from "../workspace/useCamSetup";
import { fetchJob } from "../workspace/api";
import { notifyTour, reportTourDownload } from "@/components/Tutorial/bridge";
import { DecisionList, type DecisionAnswer } from "./DecisionList";
import type { Problem } from "@/lib/machining/choices";
import styles from "./studio.module.css";

export type CamSetup = ReturnType<typeof useCamSetup>;

export interface CamSelection {
  machine_id: number;
  tool_ids: number[];
  tool_items: { tool_id: number; tool_guid: string }[];
}

type Tone = "busy" | "done" | "failed" | "ask";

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
    return { label: "CAM ready", title: "", tone: "done", progress: 100, step: 2 };
  if (camJob?.status === "failed")
    return { label: "CAM failed", title: camJob.message ?? "CAM failed", tone: "failed", progress: 100, step: 1 };
  if (camJob?.status === "running")
    return { label: "CAM running", title: "Fusion is making the toolpaths", tone: "busy", progress: 78, step: 1 };
  if (camJob) return { label: "CAM queued", title: "Waiting for the Runner to start CAM", tone: "busy", progress: 58, step: 1 };
  if (arrange?.status === "failed")
    return { label: "Refused", title: arrange.message ?? "The Runner refused this layout", tone: "failed", progress: 100, step: 0 };
  if (arrange?.status === "done" && sheet.decisions?.open.length) {
    const n = sheet.decisions.open.length;
    return { label: "Needs a decision", title: `${n} ${n === 1 ? "hole or corner" : "holes or corners"} to decide before CAM`, tone: "ask", progress: 45, step: 1 };
  }
  if (arrange?.status === "done")
    return { label: "Starting CAM", title: "Layout approved; CAM starts next", tone: "busy", progress: 45, step: 1 };
  if (arrange?.status === "running")
    return { label: "Checking", title: "The Runner is checking this layout", tone: "busy", progress: 25, step: 0 };
  return { label: "Queued", title: "Waiting for the Runner", tone: "busy", progress: 8, step: 0 };
}

const STEPS = ["Layout check", "CAM", "Ready"] as const;

/** Whether this browser has downloaded a CAM job's programs: Delete waits for it. */
// ── CAM ETA ──
// One clock for the page, ticking each second only while an ETA is shown.
const clock = { now: 0, timer: 0, listeners: new Set<() => void>() };
function subscribeClock(notify: () => void) {
  clock.listeners.add(notify);
  if (!clock.timer)
    clock.timer = window.setInterval(() => {
      clock.now = Date.now();
      for (const listener of clock.listeners) listener();
    }, 1000);
  return () => {
    clock.listeners.delete(notify);
    if (!clock.listeners.size) {
      window.clearInterval(clock.timer);
      clock.timer = 0;
    }
  };
}
const readClock = () => (clock.now ||= Date.now());
// When this browser first heard each ETA: the server's elapsed counts from then.
const heardAt = new Map<string, number>();
function heard(key: string) {
  if (!heardAt.has(key)) heardAt.set(key, Date.now());
  return heardAt.get(key)!;
}

/** A running CAM job's time left, ticking: null when there's no estimate. */
function useCamEta(job: NestJobState | null) {
  const eta = job && (job.status === "queued" || job.status === "running") ? (job.eta ?? null) : null;
  const now = useSyncExternalStore(eta ? subscribeClock : noSubscribe, readClock, () => 0);
  if (!eta || !now) return null;
  const started = heard(`${job!.id}:${eta.elapsed}`) - eta.elapsed * 1000;
  const elapsed = Math.max(0, (now - started) / 1000);
  return {
    text: etaText(eta.expected - elapsed),
    /** How far through, 0–1: never quite full until it's done. */
    share: Math.min(0.96, elapsed / Math.max(1, eta.expected)),
  };
}
const noSubscribe = () => () => {};

const downloadedKey = (jobId: number) => `autocam:cam-downloaded:${jobId}`;
const downloadedEvent = "autocam:cam-downloaded";
export function useDownloaded(jobId: number | null) {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener(downloadedEvent, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(downloadedEvent, notify);
        window.removeEventListener("storage", notify);
      };
    },
    () => jobId !== null && window.localStorage.getItem(downloadedKey(jobId)) !== null,
    () => false,
  );
}
function markDownloaded(jobId: number) {
  window.localStorage.setItem(downloadedKey(jobId), new Date().toISOString());
  window.dispatchEvent(new Event(downloadedEvent));
}

/**
 * Asks before deleting a cut sheet. A modal <dialog>: Escape or a click
 * outside it dismisses it, which does neither action.
 */
export function DeleteSheetDialog({
  title,
  body,
  cancelLabel,
  onDelete,
  onCancel,
  onDismiss,
}: {
  title: string;
  body: string;
  cancelLabel: string;
  onDelete: () => Promise<void>;
  /** The cancel button: keep the sheet. */
  onCancel: () => void;
  /** Escape, or a click outside: back to where you were. */
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDelete();
      notifyTour();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t delete the sheet.");
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      data-tour-modal="true"
      aria-labelledby="delete-sheet-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onDismiss();
      }}
      onClick={(e) => e.target === ref.current && !busy && onDismiss()}
    >
      <h2 id="delete-sheet-title" className={styles.dialogTitle}>
        {title}
      </h2>
      <p className={styles.dialogBody}>{body}</p>
      {error ? <p className={styles.camError}>{error}</p> : null}
      <div className={styles.camActions}>
        <button type="button" className={styles.button} disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className={`${styles.button} ${styles.dangerButton}`} disabled={busy} onClick={remove} autoFocus>
          <Trash2 size={14} /> {busy ? "Deleting…" : "Delete"}
        </button>
      </div>
    </dialog>
  );
}

/** What deleting a cut sheet does to its parts, in a sentence. */
export const deleteSheetBody = (copies: number) =>
  `${copies === 1 ? "Its part counts" : `Its ${copies} parts count`} as made. Parts with copies still to make stay.`;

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
  const lockedNow = lockedStatus(sheet);
  const eta = useCamEta(sheet.camJob);
  // CAM's share of the bar runs from where it starts to nearly full.
  const status = eta ? { ...lockedNow, progress: Math.round(lockedNow.progress + (97 - lockedNow.progress) * eta.share) } : lockedNow;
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
      <div className={`${styles.jobEdge} ${tone}`} title={status.title || undefined}>
        <div className={styles.jobEdgeRow}>
          {status.tone === "busy" ? <span className={styles.statusPulse} aria-hidden /> : <Lock size={12} aria-hidden />}
          <span className={styles.jobLabel}>{status.label}</span>
          <span className={styles.jobTitle}>
            {status.tone === "failed" || status.tone === "ask" ? status.title : done ? "done" : (eta?.text ?? `step ${status.step + 1} of 3`)}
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

  // Inside the sheet: the status, then one bar per step with its name under it.
  const stepTone = (i: number) =>
    done || i < status.step
      ? styles.segDone
      : i === status.step
        ? status.tone === "failed"
          ? styles.segFailed
          : status.tone === "ask"
            ? styles.segAsk
            : styles.segNow
        : "";
  return (
    <div className={`${styles.camCard} ${styles[`camCard_${status.tone}`]}`}>
      <span className={styles.camCardLabel}>
        {done ? (
          <Check size={15} strokeWidth={2.5} aria-hidden />
        ) : status.tone === "failed" || status.tone === "ask" ? (
          <TriangleAlert size={15} aria-hidden />
        ) : (
          <LoaderCircle size={15} className={styles.camCardSpin} aria-hidden />
        )}
        {status.label}
      </span>
      <ol
        className={styles.camSegs}
        role="progressbar"
        aria-label={`${label} CAM job`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={status.progress}
        aria-valuetext={status.label}
      >
        {STEPS.map((name, i) => (
          <li key={name} className={stepTone(i)}>
            <span
              className={styles.camSegTrack}
              style={eta && i === status.step ? ({ "--fill": `${Math.round(eta.share * 100)}%` } as React.CSSProperties) : undefined}
            />
            <span className={styles.camSegName}>{name}</span>
          </li>
        ))}
      </ol>
      {!done && status.title ? <p className={styles.camCardSub}>{status.title}</p> : null}
      {eta ? (
        <p className={styles.camCardEta} aria-live="polite">
          {eta.text}
        </p>
      ) : null}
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
        title={status.title ? `${status.title}. Open the sheet for more.` : "Open the sheet for more."}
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
 * job's progress, Download once CAM is done, and Unlock to nest it again. Once
 * the programs are downloaded, Delete removes the cut sheet and its parts.
 */
export function SheetCamPanel({
  sheet,
  blocker,
  cam,
  onSend,
  onUnlock,
  onDelete,
  onDecide,
  onPoint,
  partName = (id) => `Part ${id}`,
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
  /** The sheet was cut: delete it; its parts count as made. */
  onDelete: () => Promise<void>;
  /** Answer one of the holes or corners the sheet waits on (DecisionList). */
  onDecide?: (answers: DecisionAnswer[]) => Promise<void>;
  /** A question is pointed at (or no longer is): show its holes or corners on the sheet. */
  onPoint?: (problem: Problem | null) => void;
  partName?: (id: number) => string;
  label: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const camDone = sheet?.locked && sheet.camJob?.status === "done" ? sheet.camJob : null;
  const downloaded = useDownloaded(camDone?.id ?? null);

  // Machines too small for this sheet are greyed out; the pick moves to one it fits.
  const machines = (cam.machines ?? []).map((m) => ({
    ...m,
    unavailable: sheet ? tooBigFor({ length: sheet.length, width: sheet.width }, m) : null,
  }));
  const picked = machines.find((m) => m.id === cam.machineId) ?? null;
  const fallback = picked?.unavailable ? (machines.find((m) => !m.unavailable) ?? null) : null;
  const { selectMachine } = cam;
  useEffect(() => {
    if (fallback && !sheet?.locked) selectMachine(fallback.id);
  }, [fallback, sheet?.locked, selectMachine]);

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
    const copies = Object.values(sheet.locked.counts).reduce((n, c) => n + c, 0);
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
        markDownloaded(camDone!.id);
        void reportTourDownload();
      });
    return (
      <div className={styles.camPanel}>
        <SheetJobBar sheet={sheet} label={label} large />
        {status.tone === "ask" && sheet.decisions && onDecide ? (
          <DecisionList decisions={sheet.decisions} partName={partName} onDecide={onDecide} onPoint={onPoint} />
        ) : null}
        {error ? <p className={styles.camError}>{error}</p> : null}
        <div className={styles.camButtons}>
          {camDone ? (
            <button type="button" className={`${styles.button} ${styles.primary} ${styles.bigButton}`} disabled={busy} onClick={download}>
              <Download size={16} /> Download
            </button>
          ) : null}
          <div className={styles.camSecondary}>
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
              <button
                type="button"
                className={`${styles.button} ${styles.dangerButton}`}
                disabled={busy || !downloaded}
                title={downloaded ? "It’s cut: delete the sheet and the parts on it" : "Download the CAM first"}
                onClick={() => setConfirming(true)}
              >
                <Trash2 size={14} /> Delete
              </button>
            ) : null}
          </div>
        </div>
        {confirming ? (
          <DeleteSheetDialog
            title={`Delete ${label}?`}
            body={deleteSheetBody(copies)}
            cancelLabel="Cancel"
            onDelete={onDelete}
            onCancel={() => setConfirming(false)}
            onDismiss={() => setConfirming(false)}
          />
        ) : null}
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
        : picked?.unavailable
          ? picked.unavailable
          : items.length === 0
          ? "Choose at least one tool"
          : null);
  const send = () =>
    run(async () => {
      await onSend({
        machine_id: cam.machineId!,
        tool_ids: [...new Set(items.map((t) => t.libraryId))],
        tool_items: items.map((t) => ({ tool_id: t.libraryId, tool_guid: t.guid })),
      });
      notifyTour();
    });
  return (
    <div className={styles.camPanel}>
      <MachinePicker machines={machines} loading={cam.loading} value={cam.machineId} onChange={cam.selectMachine} />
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
