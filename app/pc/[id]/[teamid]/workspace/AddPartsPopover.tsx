"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import { Stepper } from "@/components/ui/Stepper";
import type { Part } from "@/app/types";
import { useWorkspace } from "./WorkspaceProvider";
import styles from "./workspace.module.css";

type Picks = Record<number, number>;

function groupByEpic(parts: Part[]): Array<[string, Part[]]> {
  const groups = new Map<string, Part[]>();
  for (const part of parts) groups.set(part.epic, [...(groups.get(part.epic) ?? []), part]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}

/** "Add parts": a small panel listing unplaced parts, each with a checkbox and quantity. */
export function AddPartsPopover({
  plateId,
  primary,
  disabled,
  disabledReason,
}: {
  plateId: number;
  primary: boolean;
  disabled: boolean;
  disabledReason: string;
}) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [picks, setPicks] = useState<Picks>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const reduceMotion = useReducedMotion();

  const available = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ws.parts.filter(
      (part) =>
        ws.unplaced(part.id) > 0 &&
        (!q || part.name.toLowerCase().includes(q) || part.epic.toLowerCase().includes(q) || part.ticket?.toLowerCase().includes(q))
    );
  }, [ws, query]);
  const chosen = Object.entries(picks).filter(([, qty]) => qty > 0);
  const chosenTotal = chosen.reduce((sum, [, qty]) => sum + qty, 0);

  function close(returnFocus = true) {
    setOpen(false);
    setPicks({});
    setQuery("");
    if (returnFocus) triggerRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onPointer(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(part: Part, checked: boolean) {
    setPicks((prev) => ({ ...prev, [part.id]: checked ? ws.unplaced(part.id) : 0 }));
  }

  function addChosen() {
    for (const [partId, qty] of chosen) {
      const id = Number(partId);
      ws.setPartQuantity(plateId, id, (ws.local[plateId]?.[id] ?? 0) + qty);
    }
    close();
  }

  return (
    <div className={styles.popoverRoot} ref={rootRef}>
      <Button
        ref={triggerRef}
        variant={primary ? "primary" : "secondary"}
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        disabled={disabled}
        title={disabled ? disabledReason : undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Plus aria-hidden />
        Add parts
      </Button>
      <AnimatePresence>
        {open ? (
          <motion.div
            id={panelId}
            role="dialog"
            aria-label="Add parts to this plate"
            className={styles.popover}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className={styles.popoverSearch}>
              <Search aria-hidden />
              <input
                ref={searchRef}
                type="search"
                placeholder="Filter unplaced parts"
                aria-label="Filter unplaced parts"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className={styles.popoverList}>
              {available.length === 0 ? <p className={styles.blockEmpty}>No unplaced parts match “{query}”.</p> : null}
              {groupByEpic(available).map(([epic, parts]) => (
                <fieldset key={epic} className={styles.popoverGroup}>
                  <legend>{epic}</legend>
                  {parts.map((part) => {
                    const left = ws.unplaced(part.id);
                    const qty = picks[part.id] ?? 0;
                    const checkId = `${panelId}-${part.id}`;
                    return (
                      <div key={part.id} className={`${styles.popoverRow} ${qty > 0 ? styles.popoverRowOn : ""}`}>
                        <input id={checkId} type="checkbox" checked={qty > 0} onChange={(e) => toggle(part, e.target.checked)} />
                        <label htmlFor={checkId} className={styles.popoverPart}>
                          <span className={styles.partName}>{part.name}</span>
                          <span className={styles.partTicket}>
                            <span className="num">{left}</span> left
                          </span>
                        </label>
                        <Stepper
                          label={`${part.name} to add`}
                          value={qty}
                          min={0}
                          max={left}
                          onChange={(next) => setPicks((prev) => ({ ...prev, [part.id]: next }))}
                        />
                      </div>
                    );
                  })}
                </fieldset>
              ))}
            </div>
            <div className={styles.popoverFooter}>
              <Button size="sm" variant="ghost" onClick={() => close()}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" disabled={chosenTotal === 0} onClick={addChosen}>
                {chosenTotal > 0 ? `Add ${chosenTotal} ${chosenTotal === 1 ? "part" : "parts"}` : "Add parts"}
              </Button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
