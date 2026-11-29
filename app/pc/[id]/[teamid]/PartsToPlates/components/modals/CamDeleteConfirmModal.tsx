"use client";

import { Button } from "@/components/Buttons/Buttons";
import { ModalMessage, WorkspaceModal } from "./WorkspaceModal";
import styles from "../../partstoplates.module.css";

type CamDeleteConfirmModalProps = {
  open: boolean;
  busy: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
};

export function CamDeleteConfirmModal({
  open,
  busy,
  errorMessage,
  onClose,
  onConfirm,
}: CamDeleteConfirmModalProps) {
  return (
    <WorkspaceModal
      open={open}
      busy={busy}
      tourTarget
      title="After download"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Keep CAM job
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={busy}>
            Delete CAM job
          </Button>
        </>
      }
    >
      <ModalMessage title="Delete this plate's CAM and arrange jobs?">
        <p>Delete removes both jobs from the queue. You can run Arrange and CAM again later.</p>
        <p>Keep leaves them so teammates can download the files again.</p>
        {errorMessage ? (
          <p className={styles.camModalError} role="alert">
            {errorMessage}
          </p>
        ) : null}
      </ModalMessage>
    </WorkspaceModal>
  );
}
