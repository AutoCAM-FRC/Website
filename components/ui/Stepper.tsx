"use client";

import styles from "./ui.module.css";

interface StepperProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  /** Highest allowed value; the plus button disables at it. */
  max?: number;
  label: string;
}

/** Quantity stepper: minus, editable number, plus. */
export function Stepper({ value, onChange, min = 0, max = Infinity, label }: StepperProps) {
  const clamp = (next: number) =>
    onChange(Number.isFinite(next) ? Math.min(max, Math.max(min, Math.floor(next))) : min);
  return (
    <div className={styles.stepper} role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={value <= min}
        onClick={() => clamp(value - 1)}
      >
        &minus;
      </button>
      <input
        className="num"
        type="number"
        inputMode="numeric"
        aria-label={label}
        value={value}
        min={min}
        max={Number.isFinite(max) ? max : undefined}
        onChange={(e) => clamp(Number(e.target.value))}
      />
      <button type="button" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => clamp(value + 1)}>
        +
      </button>
    </div>
  );
}
