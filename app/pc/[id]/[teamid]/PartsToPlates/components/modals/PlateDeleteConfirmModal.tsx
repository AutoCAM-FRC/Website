"use client";

import { Button } from "@/components/Buttons/Buttons";
import { ModalMessage, WorkspaceModal } from "./WorkspaceModal";

type PlateDeleteConfirmModalProps = {
  open: boolean;
  busy: boolean;
  plateLabel?: string;
  onClose: () => void;
  onConfirm: () => void;
};

export function PlateDeleteConfirmModal({
  open,
  busy,
  plateLabel = "this plate",
  onClose,
  onConfirm,
}: PlateDeleteConfirmModalProps) {
  return (
    <WorkspaceModal
      open={open}
      busy={busy}
      title={`Delete ${plateLabel}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Keep plate
          </Button>
          <Button variant="danger" onClick={onConfirm} loading={busy}>
            Delete plate
          </Button>
        </>
      }
    >
      <ModalMessage title="This removes the plate, the parts placed on it, and its arrange and CAM jobs.">
        <p>You can add the plate again later.</p>
      </ModalMessage>
    </WorkspaceModal>
  );
}
