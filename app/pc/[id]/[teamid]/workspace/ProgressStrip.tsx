"use client";

import { Check, X } from "lucide-react";
import type { PlateStage } from "./model";
import type { PlateView } from "./usePlateView";
import { NextAction } from "./NextAction";
import styles from "./workspace.module.css";

type StepState = "todo" | "current" | "running" | "done" | "error";

const STEPS = ["Parts", "Arrange", "CAM", "Download"] as const;

const STEP_STATES: Record<PlateStage, StepState[]> = {
  empty: ["current", "todo", "todo", "todo"],
  ready: ["done", "current", "todo", "todo"],
  "arrange-queued": ["done", "running", "todo", "todo"],
  arranging: ["done", "running", "todo", "todo"],
  "arrange-failed": ["done", "error", "todo", "todo"],
  arranged: ["done", "done", "current", "todo"],
  "cam-queued": ["done", "done", "running", "todo"],
  "cam-running": ["done", "done", "running", "todo"],
  "cam-failed": ["done", "done", "error", "todo"],
  "cam-ready": ["done", "done", "done", "current"],
};

const STATE_WORDS: Record<StepState, string> = {
  todo: "not started",
  current: "next",
  running: "in progress",
  done: "done",
  error: "needs attention",
};

function StepMarker({ state, index }: { state: StepState; index: number }) {
  if (state === "done") return <Check aria-hidden className={styles.stepIcon} />;
  if (state === "error") return <X aria-hidden className={styles.stepIcon} />;
  return (
    <span aria-hidden="true" className="num">
      {index + 1}
    </span>
  );
}

/** Parts → Arrange → CAM → Download, with the one next action underneath. */
/** Anchor the guided tutorial spotlights (components/Tutorial) for this plate's current step. */
function tourAnchor(stage: PlateView["status"]["stage"]): string {
  if (stage === "cam-ready" || stage === "cam-queued" || stage === "cam-running" || stage === "cam-failed") return "cam-result";
  if (stage === "arranged" || stage === "arrange-failed") return "arrangement-result";
  return "arrange-action";
}

export function ProgressStrip({ view }: { view: PlateView }) {
  const states = STEP_STATES[view.status.stage];
  return (
    <section className={styles.progress} aria-label="Progress" data-tour={tourAnchor(view.status.stage)} data-plate-id={view.plate.id}>
      <ol className={styles.steps}>
        {STEPS.map((step, i) => (
          <li
            key={step}
            className={`${styles.step} ${styles[`step_${states[i]}`]}`}
            aria-current={states[i] === "current" || states[i] === "running" || states[i] === "error" ? "step" : undefined}
          >
            <span className={styles.stepMarker}>
              <StepMarker state={states[i]} index={i} />
            </span>
            <span className={styles.stepLabel}>{step}</span>
            <span className={styles.srOnly}>, {STATE_WORDS[states[i]]}</span>
          </li>
        ))}
      </ol>
      <NextAction view={view} />
    </section>
  );
}
