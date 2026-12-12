"use client";

import { useId, useState } from "react";
import type { Plate } from "@/app/types";
import { useWorkspace } from "./WorkspaceProvider";
import type { PlateView } from "./usePlateView";
import type { SaveStatus } from "./usePlateSaves";
import styles from "./workspace.module.css";

type Field = "width" | "length" | "true_depth";

const STATUS_TEXT: Record<Exclude<SaveStatus, "idle">, string> = {
  saving: "Saving…",
  saved: "Saved",
  error: "Couldn’t save. Check the values and try again.",
};

/** One inch input: mono value, unit inside the field. */
export function InchInput({
  id,
  label,
  value,
  step,
  onChange,
  hideLabel,
}: {
  id: string;
  label: string;
  value: number;
  step: string;
  onChange: (value: number) => void;
  hideLabel?: boolean;
}) {
  // Keep what's typed (even an empty field) until it parses; follow outside changes.
  const [text, setText] = useState(Number.isFinite(value) ? String(value) : "");
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (Number(text) !== value) setText(Number.isFinite(value) ? String(value) : "");
  }
  const invalid = text.trim() === "" || !Number.isFinite(Number(text)) || Number(text) < 0;
  return (
    <div className={styles.inchField}>
      <label htmlFor={id} className={hideLabel ? styles.srOnly : styles.fieldLabel}>
        {label}
      </label>
      <div className={styles.inchInput}>
        <input
          id={id}
          className="num"
          type="number"
          min="0"
          step={step}
          inputMode="decimal"
          value={text}
          aria-invalid={invalid || undefined}
          onChange={(e) => {
            setText(e.target.value);
            const next = Number(e.target.value);
            if (e.target.value.trim() !== "" && Number.isFinite(next) && next >= 0) onChange(next);
          }}
        />
        <span aria-hidden="true">in</span>
      </div>
    </div>
  );
}

export function SaveIndicator({ status }: { status: SaveStatus | undefined }) {
  if (!status || status === "idle") return <span className={styles.saveStatus} aria-live="polite" />;
  return (
    <span
      className={`${styles.saveStatus} ${status === "error" ? styles.saveError : ""}`}
      role={status === "error" ? "alert" : "status"}
    >
      {STATUS_TEXT[status]}
    </span>
  );
}

/** Width × length × measured thickness, edited in place and saved as you type. */
export function DimensionsRow({ view }: { view: PlateView }) {
  const ws = useWorkspace();
  const baseId = useId();
  const { plate } = view;
  const set = (field: Field) => (value: number) => ws.updatePlate(plate.id, { [field]: value } as Partial<Plate>);

  return (
    <div className={styles.dimensions} role="group" aria-label="Plate size">
      <InchInput id={`${baseId}-w`} label="Width" value={plate.width} step="0.5" onChange={set("width")} />
      <span className={styles.times} aria-hidden="true">
        ×
      </span>
      <InchInput id={`${baseId}-l`} label="Length" value={plate.length} step="0.5" onChange={set("length")} />
      <span className={styles.times} aria-hidden="true">
        ×
      </span>
      <InchInput id={`${baseId}-t`} label="Measured thickness" value={plate.true_depth} step="0.001" onChange={set("true_depth")} />
      <SaveIndicator status={ws.saveStatus[plate.id]} />
      {view.isDraft ? <p className={styles.dimensionsNote}>Saved with the plate when you first arrange it.</p> : null}
    </div>
  );
}
