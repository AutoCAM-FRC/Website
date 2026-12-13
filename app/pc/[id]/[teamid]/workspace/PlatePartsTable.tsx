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
    <section
      className={styles.block}
      aria-labelledby="plate-parts-title"
      id="mt-parts"
      data-tour="plate-drop"
      data-plate-id={view.plate.id}
    >
      <div className={styles.blockHeader}>
        <h3 id="plate-parts-title" className={styles.blockTitle}>
          Parts <span className={`${styles.blockCount} num`}>{view.partTotal}</span>
          {view.locked ? (
            <span className={styles.lockIcon} role="img" aria-label="Locked while a job runs" title="Locked while a job runs">
              <Lock aria-hidden />
            </span>
          ) : null}
        </h3>
        <AddPartsPopover
          plateId={plateId}
          primary={view.status.stage === "empty"}
          disabled={view.locked || !anyUnplaced}
          disabledReason={view.locked ? "Parts are locked while a job runs" : "Every part is already on a plate"}
        />
      </div>
      {rows.length === 0 ? null : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead className={styles.srOnlyHead}>
              <tr>
                <th scope="col">Part</th>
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
