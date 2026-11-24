import { LayoutGrid, Trash2 } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import styles from "../partstoplates.module.css";
import { PartsCard } from "./PartsCard";

type PlateDimensions = { width: number; length: number; depth: number };

type PlatePartsSectionProps = {
  plateId: number | null | undefined;
  plateIndex: number;
  dimensions: PlateDimensions | null;
  parts: { partId: number; quantity: number }[];
  onDeletePlate: (plateId: number) => void;
  onArrange: () => void;
  arrangeLoading?: boolean;
  loading?: boolean;
  onReceive: (data: { partId: number; quantity: number; from?: number }) => void;
};

const format = (value: number) => (Number.isFinite(value) ? String(value) : "–");

export function PlatePartsSection({
  plateId,
  plateIndex,
  dimensions,
  parts,
  onDeletePlate,
  onArrange,
  arrangeLoading,
  loading,
  onReceive,
}: PlatePartsSectionProps) {
  const visibleParts = parts.filter((part) => part.quantity > 0);
  const label = `Plate ${plateIndex + 1}`;
  const canArrange = visibleParts.length > 0 && !loading;

  return (
    <div
      className={styles.cardPlate}
      data-tour="plate-drop"
      data-plate-id={plateId}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }}
      onDrop={(e) => {
        e.preventDefault();
        const raw = e.dataTransfer.getData("application/json");
        if (!raw) return;
        const data = JSON.parse(raw);
        onReceive(data);
      }}
    >
      <div className={styles.plateHeader}>
        <div className={styles.plateHeading}>
          <h3 className={styles.plateName}>{label}</h3>
          {dimensions ? (
            <span className={styles.plateDims}>
              <span className="num">
                {format(dimensions.width)} × {format(dimensions.length)} × {format(dimensions.depth)}
              </span>{" "}
              in
            </span>
          ) : null}
        </div>
        {plateId != null ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className={styles.dangerGhost}
            aria-label={`Delete ${label.toLowerCase()}`}
            onClick={() => onDeletePlate(plateId)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      {plateId != null ? (
        loading ? (
          <div className={styles.partsSkeletonList} aria-hidden>
            <div className={`${styles.skeletonBlock} ${styles.partSkeletonRow}`} />
            <div
              className={`${styles.skeletonBlock} ${styles.partSkeletonRow} ${styles.partSkeletonRowShort}`}
            />
            <div className={`${styles.skeletonBlock} ${styles.partSkeletonRow}`} />
          </div>
        ) : visibleParts.length > 0 ? (
          <div className={styles.plateParts}>
            {visibleParts.map((part, index) => (
              <PartsCard
                key={`${part.partId}-${index}`}
                partId={part.partId}
                quantity={part.quantity}
                plateId={plateId}
              />
            ))}
          </div>
        ) : (
          <div className={styles.emptyPlatePlaceholder}>Drag parts from Unassigned onto this plate</div>
        )
      ) : null}
      <div className={styles.plateActions}>
        <Button
          size="sm"
          data-tour="arrange-action"
          data-plate-id={plateId ?? undefined}
          onClick={onArrange}
          disabled={!canArrange}
          loading={Boolean(arrangeLoading)}
          title={canArrange ? undefined : "Add parts to this plate first"}
        >
          {arrangeLoading ? null : <LayoutGrid aria-hidden="true" />}
          {arrangeLoading ? "Arranging…" : "Arrange"}
        </Button>
      </div>
    </div>
  );
}
