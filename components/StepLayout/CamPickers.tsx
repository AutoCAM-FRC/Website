"use client";

import { useId } from "react";
import styles from "./stepLayout.module.css";

export interface PickerMachine {
  id: number;
  name: string;
}

export interface PickerToolGroup {
  libraryId: number;
  libraryName: string;
  tools: Array<{ id: string; name: string }>;
}

/** Radio list of machines; the section's purpose is clear from the machine names. */
export function MachinePicker({
  machines,
  loading,
  value,
  onChange,
}: {
  machines: PickerMachine[];
  loading: boolean;
  value: number | null;
  onChange: (id: number) => void;
}) {
  const name = useId();
  return (
    <fieldset className={styles.section}>
      <legend className={styles.srOnly}>Machine</legend>
      {loading ? (
        <div className={styles.loadingRows} role="status" aria-label="Loading machines" />
      ) : machines.length === 0 ? (
        <p className={styles.error}>No machines</p>
      ) : (
        <div className={styles.radioList}>
          {machines.map((machine) => (
            <label key={machine.id} className={`${styles.radio} ${value === machine.id ? styles.radioOn : ""}`}>
              <input type="radio" name={name} value={machine.id} checked={value === machine.id} onChange={() => onChange(machine.id)} />
              <span>{machine.name}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

function ToolGroupField({
  group,
  selected,
  onToggle,
  onToggleAll,
}: {
  group: PickerToolGroup;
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
        <span className={`${styles.toolGroupCount} num`} aria-label={`${count} of ${ids.length} selected`}>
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

/** Tool checklist grouped by library, each library with a tri-state select-all. */
export function ToolPicker({
  loading,
  groups,
  selected,
  onToggle,
  onToggleAll,
}: {
  loading: boolean;
  groups: PickerToolGroup[];
  selected: string[];
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[]) => void;
}) {
  return (
    <div className={styles.section}>
      <h2 className={styles.srOnly}>Tools</h2>
      {loading ? (
        <div className={styles.loadingRows} role="status" aria-label="Loading tools" />
      ) : groups.length === 0 ? (
        <p className={styles.error}>No tools for this machine and material</p>
      ) : (
        groups.map((group) => (
          <ToolGroupField key={group.libraryId} group={group} selected={selected} onToggle={onToggle} onToggleAll={onToggleAll} />
        ))
      )}
    </div>
  );
}
