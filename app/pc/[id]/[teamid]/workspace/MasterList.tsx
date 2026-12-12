"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Inbox, Plus } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import { useWorkspace } from "./WorkspaceProvider";
import { usePlateViews } from "./usePlateView";
import { StatusPill } from "./StatusPill";
import { formatInches } from "./model";
import { workspaceHref } from "./links";
import styles from "./workspace.module.css";

export type Selection = { kind: "unplaced" } | { kind: "plate"; plateId: number };

function useUnplacedTotal() {
  const { parts, unplaced } = useWorkspace();
  return parts.reduce((sum, part) => sum + unplaced(part.id), 0);
}

/** Desktop master column: unplaced parts, then every plate, then Add plate. */
export function MasterList({ selection, onAddPlate }: { selection: Selection; onAddPlate: () => void }) {
  const ws = useWorkspace();
  const views = usePlateViews();
  const unplacedTotal = useUnplacedTotal();
  const unplacedCurrent = selection.kind === "unplaced";

  return (
    <nav className={styles.master} aria-label="Plates in this material">
      <Link
        href={workspaceHref(ws, { view: "unplaced" })}
        replace
        scroll={false}
        className={`${styles.masterItem} ${unplacedCurrent ? styles.masterCurrent : ""}`}
        aria-current={unplacedCurrent ? "true" : undefined}
      >
        <Inbox aria-hidden className={styles.masterIcon} />
        <span className={styles.masterName}>Unplaced parts</span>
        <span className={`${styles.masterCount} num`} aria-label={`${unplacedTotal} to place`}>
          {unplacedTotal}
        </span>
      </Link>

      <h2 className={styles.masterHeading} id="master-plates">
        Plates
      </h2>
      {views.length === 0 ? <p className={styles.masterEmpty}>No plates yet. Add one for each sheet you’ll cut.</p> : null}
      <ul className={styles.masterList} aria-labelledby="master-plates">
        {views.map((view) => {
          const current = selection.kind === "plate" && selection.plateId === view.plate.id;
          return (
            <li key={view.plate.id}>
              <Link
                href={workspaceHref(ws, { plate: view.plate.id })}
                replace
                scroll={false}
                className={`${styles.masterItem} ${styles.masterPlate} ${current ? styles.masterCurrent : ""}`}
                aria-current={current ? "true" : undefined}
              >
                <span className={styles.masterPlateTop}>
                  <span className={styles.masterName}>{view.label}</span>
                  <StatusPill tone={view.isDraft ? "neutral" : view.status.tone} label={view.isDraft ? "Not saved" : view.status.label} />
                </span>
                <span className={`${styles.masterMeta} num`}>
                  {formatInches(view.plate.width)} × {formatInches(view.plate.length)} in · {view.partTotal}{" "}
                  {view.partTotal === 1 ? "part" : "parts"}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <Button variant="ghost" size="sm" className={styles.addPlate} onClick={onAddPlate}>
        <Plus aria-hidden />
        Add plate
      </Button>
    </nav>
  );
}

/** Phone master: a native select over the same items, plus Add plate. */
export function MasterSelect({ selection, onAddPlate }: { selection: Selection; onAddPlate: () => void }) {
  const ws = useWorkspace();
  const router = useRouter();
  const views = usePlateViews();
  const unplacedTotal = useUnplacedTotal();
  const value = selection.kind === "unplaced" ? "unplaced" : String(selection.plateId);

  return (
    <div className={styles.masterSelect}>
      <label htmlFor="workspace-select" className={styles.srOnly}>
        Show
      </label>
      <select
        id="workspace-select"
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          router.replace(
            next === "unplaced" ? workspaceHref(ws, { view: "unplaced" }) : workspaceHref(ws, { plate: Number(next) }),
            { scroll: false }
          );
        }}
      >
        <option value="unplaced">Unplaced parts ({unplacedTotal})</option>
        {views.map((view) => (
          <option key={view.plate.id} value={view.plate.id}>
            {view.label} · {view.isDraft ? "Not saved" : view.status.label}
          </option>
        ))}
      </select>
      <Button size="md" iconOnly aria-label="Add plate" onClick={onAddPlate}>
        <Plus aria-hidden />
      </Button>
    </div>
  );
}
