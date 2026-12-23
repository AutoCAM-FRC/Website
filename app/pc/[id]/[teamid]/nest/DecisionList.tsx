"use client";

import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import type { NestDecisions } from "@/lib/nesting/nestDoc";
import type { Problem, SheetTool } from "@/lib/machining/choices";
import styles from "./studio.module.css";

/** What a pick in the list sends to the server (POST …/nest/decide). */
export type DecisionPick =
  | { do: "drill" | "relief"; tool: { tool_id: number; tool_guid: string } }
  | { do: "skip" | "keep" | "dogbone" };

/** One answered question, as Save & start CAM sends it. */
export interface DecisionAnswer {
  part_id: number;
  key: string;
  choice: DecisionPick;
}

/** A dropdown value ("drill:12|guid", "skip", …) as the server wants it. */
function toPick(value: string): DecisionPick {
  const [kind, rest] = value.split(":", 2) as [string, string | undefined];
  if (kind === "drill" || kind === "relief") {
    const [tool_id, tool_guid] = (rest ?? "").split("|");
    return { do: kind, tool: { tool_id: Number(tool_id), tool_guid } };
  }
  return { do: kind as "skip" | "keep" | "dogbone" };
}

const inches = (n: number) => `${n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")} in`;
const toolValue = (t: SheetTool) => `${t.tool_id}|${t.tool_guid}`;
/** Library names often carry the size already ("Drill #F (0.257")"); then don't say it twice. */
const namesSize = (t: SheetTool) => [t.diameter.toFixed(3), t.diameter.toFixed(3).replace(/^0/, ""), String(t.diameter)].some((s) => t.name.includes(s));
const drillLabel = (t: SheetTool, hole?: number) => {
  const parts = [namesSize(t) ? null : inches(t.diameter), hole === undefined ? null : fit(t.diameter, hole)].filter(Boolean);
  return parts.length ? `${t.name} (${parts.join(", ")})` : t.name;
};

/** A drill's size against the hole's, as a reader wants it: "0.009 in under". */
function fit(drill: number, hole: number) {
  const diff = drill - hole;
  if (Math.abs(diff) < 0.0005) return "exact";
  return `${inches(Math.abs(diff))} ${diff < 0 ? "under" : "over"}`;
}

function describe(p: Problem) {
  if (p.kind === "hole")
    return {
      title: `${p.count} ${p.count === 1 ? "hole" : "holes"} of ${inches(p.size)}`,
      why: "No drill matches it, and it’s too small for the end mill to spiral into.",
    };
  const where = p.where === "outline" ? "on the outline" : "inside the part";
  const what = p.size === 0 ? "sharp" : `${inches(p.size)} radius`;
  return {
    title: `${p.count} ${p.count === 1 ? "corner" : "corners"} ${where}, ${what}`,
    why: `The ${inches(p.cutter)} end mill leaves a ${inches(p.cutter / 2)} radius there.`,
  };
}

/**
 * Inside a sent sheet whose layout passed: the holes and corners its tools
 * can't cut as drawn. Picks stay in the list until Save & start CAM saves
 * them all on their parts, for every sheet they go on, and CAM starts.
 */
export function DecisionList({
  decisions,
  partName,
  onDecide,
  onPoint,
}: {
  decisions: NestDecisions;
  partName: (id: number) => string;
  onDecide: (answers: DecisionAnswer[]) => Promise<void>;
  /** The question under the pointer or keyboard focus, to show on the sheet; null when none. */
  onPoint?: (problem: Problem | null) => void;
}) {
  // Picks not saved yet, by question; questions answered elsewhere drop out.
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drills = decisions.drills;
  const idOf = (p: Problem) => `${p.part_id}:${p.key}`;
  const answered = decisions.open.filter((p) => picks[idOf(p)]);
  const ready = answered.length === decisions.open.length;

  const save = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onDecide(answered.map((p) => ({ part_id: p.part_id, key: p.key, choice: toPick(picks[idOf(p)]) })));
      setPicks({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t save those choices.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.decisions} aria-label="Needs a decision before CAM">
      <p className={styles.decisionsHead}>
        <TriangleAlert size={14} aria-hidden />
        <span>
          Answer each of these, then save to start CAM. Answers are saved on the part, for every sheet it goes on.
        </span>
      </p>
      <ul className={styles.decisionRows}>
        {decisions.open.map((p) => {
          const id = idOf(p);
          const picked = Boolean(picks[id]);
          const { title, why } = describe(p);
          const byFit = p.kind === "hole" ? [...drills].sort((a, b) => Math.abs(a.diameter - p.size) - Math.abs(b.diameter - p.size)) : drills;
          return (
            <li
              key={id}
              className={`${styles.decisionRow} ${picked ? styles.decisionRowPicked : ""}`}
              onPointerEnter={() => onPoint?.(p)}
              onPointerLeave={() => onPoint?.(null)}
              onFocus={() => onPoint?.(p)}
              onBlur={() => onPoint?.(null)}
            >
              <span className={styles.decisionPart}>
                {partName(p.part_id)}
                {picked ? <Check size={14} className={styles.decisionCheck} aria-label="Answered" /> : null}
              </span>
              <span className={styles.decisionWhat}>{title}</span>
              <span className={styles.decisionWhy}>{why}</span>
              <select
                className={styles.decisionSelect}
                aria-label={`${partName(p.part_id)}: ${title}`}
                disabled={saving}
                value={picks[id] ?? ""}
                onChange={(e) => {
                  const value = e.target.value;
                  setPicks((now) => ({ ...now, [id]: value }));
                }}
              >
                <option value="">Choose…</option>
                {p.kind === "hole" ? (
                  <>
                    <optgroup label="Drill it with">
                      {byFit.map((t) => (
                        <option key={toolValue(t)} value={`drill:${toolValue(t)}`}>
                          {drillLabel(t, p.size)}
                        </option>
                      ))}
                    </optgroup>
                    <option value="skip">Leave it uncut: drill it by hand</option>
                  </>
                ) : (
                  <>
                    <option value="keep">Keep the end mill’s {inches(p.cutter / 2)} radius</option>
                    <option value="dogbone">Dogbone the corners</option>
                    <optgroup label="Drill a relief hole first with">
                      {byFit.map((t) => (
                        <option key={toolValue(t)} value={`relief:${toolValue(t)}`}>
                          {drillLabel(t)}
                        </option>
                      ))}
                    </optgroup>
                  </>
                )}
              </select>
            </li>
          );
        })}
      </ul>
      {error ? <p className={styles.camError}>{error}</p> : null}
      <div className={styles.decisionsFoot}>
        <span className={styles.decisionsCount} aria-live="polite">
          {answered.length} of {decisions.open.length} answered
        </span>
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          disabled={!ready || saving}
          onClick={() => void save()}
        >
          {saving ? "Saving…" : "Save & start CAM"}
        </button>
      </div>
    </section>
  );
}
