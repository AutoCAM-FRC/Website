"use client";

import { Button } from "@/components/Buttons/Buttons";
import { ModalMessage, WorkspaceModal } from "./WorkspaceModal";
import styles from "../../partstoplates.module.css";

type CamErrorModalProps = {
  open: boolean;
  title: string;
  message: string | null;
  machineName: string | null;
  retryBusy: boolean;
  onClose: () => void;
  onRetry: () => void;
};

export function CamErrorModal({
  open,
  title,
  message,
  machineName,
  retryBusy,
  onClose,
  onRetry,
}: CamErrorModalProps) {
  return (
    <WorkspaceModal
      open={open}
      busy={retryBusy}
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={retryBusy}>
            Close
          </Button>
          <Button variant="primary" onClick={onRetry} loading={retryBusy}>
            Run CAM again
          </Button>
        </>
      }
    >
      <ModalMessage title="This CAM job finished with an error.">
        <p>{message ?? "Fusion didn't return details. Run CAM again, or check the Fusion server in team settings."}</p>
        {machineName ? <p className={styles.modalMeta}>Machine: {machineName}</p> : null}
      </ModalMessage>
    </WorkspaceModal>
  );
}
