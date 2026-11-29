"use client";
import styles from "./availableparts.module.css";
import { Part } from "@/app/types";
import { useEffect, useCallback } from "react";
import { useMaterialEvents } from "../materialEvents";
import { Button } from "@/components/Buttons/Buttons";
import { Stepper } from "@/components/ui/Stepper";

export default function AvailableParts({
  epicsMap,
  sectionId,
}: {
  epicsMap: { [key: string]: Part[] };
  sectionId?: string;
}) {
  const {
    selectedParts,
    setSelectedParts,
    setUnassignedParts,
    unassignedParts,
    plates,
    setPartsToPlates,
  } = useMaterialEvents();

  // Deduct debt from plates, newest to oldest
  const deductFromPlates = useCallback(
    (partId: number, debt: number) => {
      if (debt <= 0) return;

      setPartsToPlates((prevPartsToPlates) => {
        const newPartsToPlates = { ...prevPartsToPlates };
        let remainingDebt = debt;

        // Iterate plates from newest (end) to oldest (beginning)
        for (let i = plates.length - 1; i >= 0 && remainingDebt > 0; i--) {
          const plateId = plates[i].id;
          const plateParts = newPartsToPlates[plateId];

          if (!plateParts) continue;

          const partIndex = plateParts.findIndex((p) => p.partId === partId);
          if (partIndex === -1) continue;

          const partEntry = plateParts[partIndex];
          const deduction = Math.min(partEntry.quantity, remainingDebt);

          if (deduction > 0) {
            newPartsToPlates[plateId] = plateParts.map((p, idx) =>
              idx === partIndex
                ? { ...p, quantity: p.quantity - deduction }
                : p
            );
            remainingDebt -= deduction;
          }
        }

        return newPartsToPlates;
      });

      // After deducting from plates, reset unassigned to 0 (debt is now paid)
      setUnassignedParts((prev) => ({
        ...prev,
        [partId]: Math.max(prev[partId], 0),
      }));
    },
    [plates, setPartsToPlates, setUnassignedParts]
  );

  useEffect(() => {
    Object.entries(epicsMap).forEach(([, parts]) =>
      parts.forEach((part) => {
        setUnassignedParts((obj) => ({ ...obj, [part.id]: 0 }));
        setSelectedParts((obj) => ({ ...obj, [part.id]: 0 }));
      })
    );
  }, [epicsMap, setSelectedParts, setUnassignedParts]);

  /** Set how many of a part to cut; the difference moves in or out of Unassigned. */
  function setQuantity(partId: number, next: number) {
    const prevSelected = selectedParts[partId] || 0;
    const newSelected = Math.max(next, 0);
    const delta = newSelected - prevSelected;
    if (delta === 0) return;

    setSelectedParts((obj) => ({ ...obj, [partId]: newSelected }));

    const newUnassigned = (unassignedParts[partId] || 0) + delta;
    setUnassignedParts((obj) => ({ ...obj, [partId]: newUnassigned }));

    // If unassigned went negative, take the difference back off the plates.
    if (newUnassigned < 0) {
      deductFromPlates(partId, Math.abs(newUnassigned));
    }
  }

  function applyRecommended() {
    const recommended = new Map<number, number>();
    Object.values(epicsMap).forEach((parts) =>
      parts.forEach((part) => recommended.set(part.id, part.quantity))
    );
    setUnassignedParts((obj) => {
      const newObj = { ...obj };
      Object.keys(newObj).forEach((key) => {
        const partId = Number(key);
        const target = recommended.get(partId);
        newObj[partId] =
          target === undefined
            ? 0
            : target - selectedParts[partId] + unassignedParts[partId];
      });
      return newObj;
    });
    setSelectedParts((obj) => {
      const newObj = { ...obj };
      Object.keys(newObj).forEach((key) => {
        const partId = Number(key);
        newObj[partId] = recommended.get(partId) ?? 0;
      });
      return newObj;
    });
  }

  const epics = Object.entries(epicsMap);

  return (
    <section className={styles.container} id={sectionId} aria-labelledby="available-parts-title">
      <div className={styles.header}>
        <h2 id="available-parts-title" className={styles.title}>
          Available parts
        </h2>
        {epics.length > 0 ? (
          <Button size="sm" onClick={applyRecommended}>
            Select all
          </Button>
        ) : null}
      </div>
      {epics.length === 0 ? (
        <p className={styles.empty}>No parts in this material yet.</p>
      ) : null}
      {epics.map(([epic, parts]) => (
        <div key={epic} className={styles.group}>
          <h3 className={styles.epicTitle}>{epic}</h3>
          <ul className={styles.list}>
            {parts.map((part) => (
              <li key={part.id} className={styles.partRow}>
                <div className={styles.partDetails}>
                  <span className={styles.partName}>{part.name}</span>
                  <span className={styles.recommended}>
                    <span className="num">{part.quantity}</span> left to cut
                  </span>
                </div>
                <Stepper
                  label={part.name}
                  value={selectedParts[part.id] || 0}
                  // The server only places parts that are still left to cut.
                  max={part.quantity}
                  onChange={(value) => setQuantity(part.id, value)}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
