"use client";

import { useId } from "react";
import styles from "./stepLayout.module.css";

export interface PickerMachine {
  id: number;
  name: string;
  /** Why it can't be picked (a sheet too big for it, say); it shows greyed out with this. */
  unavailable?: string | null;
}

export interface PickerToolGroup {
  libraryId: number;
  libraryName: string;
  tools: Array<{ id: string; name: string; type?: string }>;
}

type ToolKind = "endmill" | "drill" | "other";

const KIND_ORDER: ToolKind[] = ["endmill", "drill", "other"];
const KIND_LABEL: Record<ToolKind, string> = { endmill: "End mills", drill: "Drill bits", other: "Other" };

/** Sorts a tool into end mills or drill bits by its Fusion type, falling back to its name. */
export function toolKind(tool: { name: string; type?: string }): ToolKind {
  const text = (tool.type ?? tool.name).toLowerCase();
  if (text.includes("drill")) return "drill";
  if (text.includes("mill")) return "endmill";
  return tool.type ? "other" : "endmill";
}

function ToolRows({ tools, selected, onToggle }: { tools: PickerToolGroup["tools"]; selected: string[]; onToggle: (id: string) => void }) {
  return (
    <ul className={styles.toolList}>
      {tools.map((tool) => (
        <li key={tool.id}>
          <label className={styles.check}>
            <input type="checkbox" checked={selected.includes(tool.id)} onChange={() => onToggle(tool.id)} />
            <span>{tool.name}</span>
          </label>
        </li>
      ))}
    </ul>
  );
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
            <label
              key={machine.id}
              className={`${styles.radio} ${value === machine.id ? styles.radioOn : ""} ${machine.unavailable ? styles.radioOff : ""}`}
              title={machine.unavailable ?? undefined}
            >
              <input
                type="radio"
                name={name}
                value={machine.id}
                checked={value === machine.id}
                disabled={Boolean(machine.unavailable)}
                onChange={() => onChange(machine.id)}
              />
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
  const kinds = KIND_ORDER.map((kind) => ({ kind, tools: group.tools.filter((t) => toolKind(t) === kind) })).filter((k) => k.tools.length > 0);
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
      {kinds.length > 1 ? (
        kinds.map(({ kind, tools }) => (
          <div key={kind} className={styles.toolKind}>
            <h3 className={styles.toolKindName}>{KIND_LABEL[kind]}</h3>
            <ToolRows tools={tools} selected={selected} onToggle={onToggle} />
          </div>
        ))
      ) : (
        <ToolRows tools={group.tools} selected={selected} onToggle={onToggle} />
      )}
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
