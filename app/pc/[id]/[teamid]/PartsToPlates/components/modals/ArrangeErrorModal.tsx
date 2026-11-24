"use client";

import { Button } from "@/components/Buttons/Buttons";
import { ModalMessage, WorkspaceModal } from "./WorkspaceModal";

type ArrangeErrorModalProps = {
  open: boolean;
  message: string | null;
  retryBusy: boolean;
  onClose: () => void;
  onRetry: () => void;
};

export function ArrangeErrorModal({
  open,
  message,
  retryBusy,
  onClose,
  onRetry,
}: ArrangeErrorModalProps) {
  return (
    <WorkspaceModal
      open={open}
      busy={retryBusy}
      title="Some parts didn't fit"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={retryBusy}>
            Close
          </Button>
          <Button variant="primary" onClick={onRetry} loading={retryBusy}>
            Arrange again
          </Button>
        </>
      }
    >
      <ModalMessage title="Parts that didn't fit on this plate were moved to Unassigned.">
        <p>{message ?? "Use a larger plate or fewer parts, then arrange again."}</p>
      </ModalMessage>
    </WorkspaceModal>
  );
}
