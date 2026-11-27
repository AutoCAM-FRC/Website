"use client";

import type { ReactNode } from "react";
import { Check, Trash2 } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import styles from "./shopSetup.module.css";

/** The selected item's name, edited in place as the pane's heading. */
export function DetailHeader({ name, placeholder, onRename, onDelete, deleteLabel }: {
  name: string;
  placeholder: string;
  onRename: (name: string) => void;
  onDelete: () => void;
  deleteLabel: string;
}) {
  return (
    <div className={styles.detailHead}>
      <input
        className={styles.nameInput}
        value={name}
        placeholder={placeholder}
        aria-label="Name"
        onChange={(e) => onRename(e.target.value)}
      />
      <Button size="sm" variant="ghost" className={styles.deleteButton} onClick={onDelete}>
        <Trash2 aria-hidden="true" />
        {deleteLabel}
      </Button>
    </div>
  );
}

/** One settings row: a label on the left, its control on the right. */
export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <div className={styles.rowLabel}>
        <span>{label}</span>
        {hint ? <small>{hint}</small> : null}
      </div>
      <div className={styles.rowControl}>{children}</div>
    </div>
  );
}

/** A pressable option with a check when on. */
export function Toggle({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={styles.toggle} aria-pressed={pressed} onClick={onClick}>
      <span className={styles.toggleBox} aria-hidden="true">{pressed ? <Check /> : null}</span>
      {children}
    </button>
  );
}

/** Links this item to others: one toggle per option, or a quiet line when there are none. */
export function LinkList({ options, selected, onToggle, empty }: {
  options: { id: number; name: string }[];
  selected: number[];
  onToggle: (id: number) => void;
  empty: string;
}) {
  if (options.length === 0) return <p className={styles.quiet}>{empty}</p>;
  return (
    <div className={styles.toggles}>
      {options.map((option) => (
        <Toggle key={option.id} pressed={selected.includes(option.id)} onClick={() => onToggle(option.id)}>
          {option.name || "Untitled"}
        </Toggle>
      ))}
    </div>
  );
}

/** Two-way choice, shown as a segmented control. */
export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className={styles.segmented} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
