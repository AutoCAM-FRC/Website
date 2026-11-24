import styles from "./plateassignment.module.css";
import { useMaterialEvents } from "../materialEvents";
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import { motion, AnimatePresence } from "framer-motion";

export function Unassigned({
  loading = false,
  sectionId,
}: {
  loading?: boolean;
  sectionId?: string;
}) {
  const {
    unassignedParts,
    setUnassignedParts,
    partsToPlates,
    setPartsToPlates,
  } = useMaterialEvents();
  const unassignedEntries = useMemo(
    () =>
      Object.entries(unassignedParts).filter(([, quantity]) => quantity > 0),
    [unassignedParts]
  );
  function onReceive(data: {
    partId: number;
    quantity: number;
    from?: number;
  }) {
    if (!partsToPlates || !setPartsToPlates) return;
    if (data.from == null) return;

    const oldPlateId = data.from;
    setPartsToPlates((prev) => {
      const next = { ...prev };
      const oldPlate = next[oldPlateId] ?? [];
      next[oldPlateId] = oldPlate
        .map((part) =>
          part.partId === data.partId
            ? { partId: part.partId, quantity: part.quantity - data.quantity }
            : part
        )
        .filter((part) => part.quantity > 0);
      return next;
    });

    setUnassignedParts((prev) => ({
      ...prev,
      [data.partId]: (prev[data.partId] ?? 0) + data.quantity,
    }));
  }
  return (
    <section
      className={styles.container}
      id={sectionId}
      aria-label="Unassigned parts"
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
      <div className={styles.header}>
        <h2 className={styles.title}>Unassigned</h2>
        {!loading && unassignedEntries.length > 0 ? (
          <span className={styles.count}>
            <span className="num">{unassignedEntries.length}</span>{" "}
            {unassignedEntries.length === 1 ? "part" : "parts"}
          </span>
        ) : null}
      </div>
      <div className={styles.cardsContainer}>
        {!loading && unassignedEntries.length === 0 ? (
          <p className={styles.dropHint}>
            Set quantities in Available parts, then drag each part onto a plate. Drag a part
            back here to take it off a plate.
          </p>
        ) : null}
        {loading
          ? Array.from({ length: 3 }).map((_, index) => (
              <div className={styles.skeletonCard} key={`skeleton-${index}`}>
                <div className={styles.skeletonBlock} />
                <div className={styles.skeletonBlockShort} />
              </div>
            ))
          : unassignedEntries.map(([partId]) => (
              <UnassignedCard key={partId} partId={Number(partId)} />
            ))}
      </div>
    </section>
  );
}

function UnassignedCard({ partId }: { partId: number }) {
  const { parts, unassignedParts, plates, setPartsToPlates, setUnassignedParts } = useMaterialEvents();
  const part = parts.find((p) => p.id === partId);
  const quantity = unassignedParts[partId];
  const [expanded, setExpanded] = useState(false);
  const handleDragStart = (e: React.DragEvent<HTMLElement>, many: number) => {
    const payload = { partId, quantity: many };
    e.dataTransfer.setData("application/json", JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "move";
    const el = e.currentTarget;
    const clone = el.cloneNode(true) as HTMLElement;
    clone.style.position = "fixed";
    clone.style.top = "-1000px";
    clone.style.left = "-1000px";
    clone.style.pointerEvents = "none";
    clone.style.width = `${el.getBoundingClientRect().width}px`;
    document.body.appendChild(clone);
    e.dataTransfer.setDragImage(clone, 20, 20);
    requestAnimationFrame(() => document.body.removeChild(clone));
  };
  return (
    <div className={styles.card}>
      <div className={styles.cardHeader}>
        <div
          className={styles.dragHandle}
          draggable
          data-tour-part={partId}
          tabIndex={0}
          role="button"
          aria-label={`${part?.name}, ${quantity} unassigned. Drag onto a plate, or press Enter to place on the first plate.`}
          onKeyDown={(event) => {
            if(event.key!=="Enter"||quantity<=0||!plates[0]?.id)return;
            event.preventDefault();const plateId=plates[0].id;
            setPartsToPlates(previous=>{const rows=previous[plateId]??[];return {...previous,[plateId]:rows.some(row=>row.partId===partId)?rows.map(row=>row.partId===partId?{...row,quantity:row.quantity+quantity}:row):[...rows,{partId,quantity}]};});
            setUnassignedParts(previous=>({...previous,[partId]:0}));
          }}
          onDragStart={(e) => handleDragStart(e, quantity)}
        >
          <span className={styles.cardName}>{part?.name}</span>
          <span className={`${styles.cardHeaderQuantity} num`} aria-hidden="true">
            {quantity}
          </span>
        </div>
        {quantity > 1 ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            className={expanded ? styles.chevronOpen : undefined}
            aria-expanded={expanded}
            aria-label={expanded ? `Hide single ${part?.name}` : `Split ${part?.name} into singles`}
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDown aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <AnimatePresence>
        {expanded ? (
          <motion.div
            className={styles.cardBody}
            style={{ overflow: "hidden" }}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
          >
            {Array.from({ length: quantity }).map((_, i) => (
              <div key={i} draggable onDragStart={(e) => handleDragStart(e, 1)}>
                <span className={styles.cardName}>{part?.name}</span>
                <span className={`${styles.cardBodyQuantity} num`}>1</span>
              </div>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
