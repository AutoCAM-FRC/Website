"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { Button } from "@/components/Buttons/Buttons";
import styles from "../../partstoplates.module.css";
import { ModalPortal } from "./ModalPortal";

interface WorkspaceModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Blocks closing (Esc, backdrop, ×) while an action runs. */
  busy?: boolean;
  /** Marks the dialog for the guided tour's spotlight. */
  tourTarget?: boolean;
  wide?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  footerStart?: ReactNode;
}

/** The one dialog shell every workspace modal uses. */
export function WorkspaceModal({
  open,
  title,
  onClose,
  busy = false,
  tourTarget = false,
  wide = false,
  children,
  footer,
  footerStart,
}: WorkspaceModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  // Latest close handler and busy flag, read by the key listener without re-subscribing.
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => {
    closeRef.current = onClose;
    busyRef.current = busy;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    const frame = requestAnimationFrame(() => panelRef.current?.focus());
    return () => {
      document.removeEventListener("keydown", onKey);
      cancelAnimationFrame(frame);
      previous?.focus?.();
    };
  }, [open]);

  return (
    <ModalPortal>
      <AnimatePresence>
        {open && (
          <motion.div
            className={styles.camModalOverlay}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!busy) onClose();
            }}
          >
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              tabIndex={-1}
              className={`${styles.camModal} ${wide ? styles.camModalWide : ""}`}
              data-tour-modal={tourTarget ? "true" : undefined}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className={styles.camModalHeader}>
                <h2 id={titleId} className={styles.camModalTitle}>
                  {title}
                </h2>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label="Close"
                  onClick={onClose}
                  disabled={busy}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              <div className={styles.camModalBody}>{children}</div>
              {footer || footerStart ? (
                <div className={styles.camModalFooter}>
                  <div className={styles.camModalFooterLeft}>{footerStart}</div>
                  <div className={styles.camModalFooterRight}>{footer}</div>
                </div>
              ) : null}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ModalPortal>
  );
}

/** Short message block used by confirm and error dialogs. */
export function ModalMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={styles.modalMessage}>
      <p className={styles.modalMessageTitle}>{title}</p>
      {children}
    </div>
  );
}
