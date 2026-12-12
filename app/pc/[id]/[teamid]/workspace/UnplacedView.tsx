"use client";

import { useState } from "react";
import Link from "next/link";
import { LinkButton } from "@/components/Buttons/Buttons";
import { ChevronDown } from "lucide-react";
import type { Part } from "@/app/types";
import { useWorkspace } from "./WorkspaceProvider";
import { usePlateViews, type PlateView } from "./usePlateView";
import { workspaceHref } from "./links";
import styles from "./workspace.module.css";

const NEW_PLATE = "new";

function PlaceOn({ part, views, onPlaced }: { part: Part; views: PlateView[]; onPlaced: (plateId: number, qty: number) => void }) {
  const ws = useWorkspace();
  const left = ws.unplaced(part.id);
  return (
    <span className={styles.placeOn}>
      <select
        aria-label={`Place all ${left} ${part.name} on a plate`}
        value=""
        onChange={(e) => {
          const choice = e.target.value;
          if (!choice) return;
          const plateId = choice === NEW_PLATE ? ws.addPlate() : Number(choice);
          ws.setPartQuantity(plateId, part.id, (ws.local[plateId]?.[part.id] ?? 0) + left);
          onPlaced(plateId, left);
        }}
      >
        <option value="">Place on…</option>
        {views.map((view) => (
          <option key={view.plate.id} value={view.plate.id} disabled={view.locked}>
            {view.label}
            {view.locked ? " (job running)" : ""}
          </option>
        ))}
        <option value={NEW_PLATE}>New plate</option>
      </select>
      <ChevronDown aria-hidden />
    </span>
  );
}

/** Everything still waiting for a plate, grouped by subsystem. */
export function UnplacedView() {
  const ws = useWorkspace();
  const views = usePlateViews();
  const [placed, setPlaced] = useState<{ plateId: number; text: string } | null>(null);

  const waiting = ws.parts.filter((part) => ws.unplaced(part.id) > 0);
  const total = waiting.reduce((sum, part) => sum + ws.unplaced(part.id), 0);
  const groups = new Map<string, Part[]>();
  for (const part of waiting) groups.set(part.epic, [...(groups.get(part.epic) ?? []), part]);
  const placedLabel = placed ? views.find((v) => v.plate.id === placed.plateId)?.label : null;

  return (
    <article className={styles.plateDetail} aria-labelledby="unplaced-title">
      <header className={styles.detailHeader}>
        <div className={styles.detailTitleRow}>
          <h2 id="unplaced-title" className={styles.detailTitle}>
            Unplaced parts
          </h2>
          <span className={`${styles.blockCount} num`}>{total}</span>
        </div>
      </header>
      <p className={styles.status} role="status">
        {placed && placedLabel ? (
          <>
            {placed.text} on {placedLabel}.{" "}
            <Link href={workspaceHref(ws, { plate: placed.plateId })} replace scroll={false}>
              Open {placedLabel}
            </Link>
          </>
        ) : null}
      </p>
      {ws.parts.length === 0 ? (
        <div className={styles.blockEmpty}>
          <p>No parts in this material yet.</p>
          <LinkButton href="/dashboard/upload" size="sm">
            Upload parts
          </LinkButton>
        </div>
      ) : waiting.length === 0 ? (
        <p className={styles.blockEmpty}>Every part is on a plate. Pick a plate on the left to arrange it.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Part</th>
                <th scope="col" className={styles.hideSm}>Ticket</th>
                <th scope="col" className={styles.numCol}>
                  To place
                </th>
                <th scope="col">
                  <span className={styles.srOnly}>Place</span>
                </th>
              </tr>
            </thead>
            {[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([epic, parts]) => (
              <tbody key={epic}>
                <tr className={styles.groupRow}>
                  <th scope="rowgroup" colSpan={4}>
                    {epic}
                  </th>
                </tr>
                {parts.map((part) => (
                  <tr key={part.id}>
                    <th scope="row" className={styles.partCell}>
                      <span className={styles.partName}>{part.name}</span>
                    </th>
                    <td className={`${styles.mutedCell} ${styles.hideSm} num`}>{part.ticket || "–"}</td>
                    <td className={`${styles.numCol} num`}>{ws.unplaced(part.id)}</td>
                    <td className={styles.actionCol}>
                      <PlaceOn
                        part={part}
                        views={views}
                        onPlaced={(plateId, qty) => setPlaced({ plateId, text: `Placed ${qty} × ${part.name}` })}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </article>
  );
}
