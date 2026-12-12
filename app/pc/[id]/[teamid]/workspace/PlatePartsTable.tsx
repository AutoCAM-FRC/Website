"use client";

import { Lock, X } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import { Stepper } from "@/components/ui/Stepper";
import { useWorkspace } from "./WorkspaceProvider";
import type { PlateView } from "./usePlateView";
import { AddPartsPopover } from "./AddPartsPopover";
import styles from "./workspace.module.css";

/** The parts this plate will cut, with quantities you can change until a job holds them. */
export function PlatePartsTable({ view }: { view: PlateView }) {
  const ws = useWorkspace();
  const plateId = view.plate.id;
  const onPlate = ws.local[plateId] ?? {};
  const rows = ws.parts
    .filter((part) => (onPlate[part.id] ?? 0) > 0)
    .sort((a, b) => a.epic.localeCompare(b.epic) || a.name.localeCompare(b.name));
  const anyUnplaced = ws.parts.some((part) => ws.unplaced(part.id) > 0);

  return (
    <section className={styles.block} aria-labelledby="plate-parts-title" data-tour="plate-drop" data-plate-id={view.plate.id}>
      <div className={styles.blockHeader}>
        <h3 id="plate-parts-title" className={styles.blockTitle}>
          Parts on this plate <span className={`${styles.blockCount} num`}>{view.partTotal}</span>
        </h3>
        <AddPartsPopover
          plateId={plateId}
          primary={view.status.stage === "empty"}
          disabled={view.locked || !anyUnplaced}
          disabledReason={view.locked ? "Parts are locked while a job runs" : "Every part is already on a plate"}
        />
      </div>
      {view.locked ? (
        <p className={styles.lockNote}>
          <Lock aria-hidden />
          Parts are locked while this plate’s job runs.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className={styles.blockEmpty}>
          {anyUnplaced ? "No parts yet. Use Add parts to choose from the unplaced list." : "No parts on this plate, and nothing is left to place."}
        </p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Part</th>
                <th scope="col" className={styles.hideSm}>Subsystem</th>
                <th scope="col" className={styles.numCol}>
                  Quantity
                </th>
                <th scope="col">
                  <span className={styles.srOnly}>Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((part) => {
                const qty = onPlate[part.id] ?? 0;
                return (
                  <tr key={part.id}>
                    <th scope="row" className={styles.partCell}>
                      <span className={styles.partName}>{part.name}</span>
                      {part.ticket ? <span className={styles.partTicket}>{part.ticket}</span> : null}
                    </th>
                    <td className={`${styles.mutedCell} ${styles.hideSm}`}>{part.epic}</td>
                    <td className={styles.numCol}>
                      {view.locked ? (
                        <span className="num">{qty}</span>
                      ) : (
                        <Stepper
                          label={`${part.name} quantity`}
                          value={qty}
                          min={1}
                          max={qty + ws.unplaced(part.id)}
                          onChange={(next) => ws.setPartQuantity(plateId, part.id, next)}
                        />
                      )}
                    </td>
                    <td className={styles.actionCol}>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={`Remove ${part.name} from ${view.label}`}
                        title="Remove from plate"
                        disabled={view.locked}
                        onClick={() => ws.setPartQuantity(plateId, part.id, 0)}
                      >
                        <X aria-hidden />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
