import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import { AnimatePresence, motion } from "framer-motion";
import { useMaterialEvents } from "../../materialEvents";
import styles from "../partstoplates.module.css";

type PartsCardProps = {
  partId: number;
  quantity: number;
  plateId: number;
};

export function PartsCard({ partId, quantity, plateId }: PartsCardProps) {
  const { parts } = useMaterialEvents();
  const [expanded, setExpanded] = useState(false);
  const part = parts.find((p) => p.id === partId) || { name: "Unknown Part" };

  const handleDragStart = (e: React.DragEvent<HTMLElement>, many: number) => {
    const payload = { partId, quantity: many, from: plateId };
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
          onDragStart={(e) => handleDragStart(e, quantity)}
        >
          <span className={styles.cardName}>{part?.name}</span>
          <span className={`${styles.cardHeaderQuantity} num`} aria-label={`${quantity} on this plate`}>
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
