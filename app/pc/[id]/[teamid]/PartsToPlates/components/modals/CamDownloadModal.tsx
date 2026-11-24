"use client";

import { Download } from "lucide-react";
import { Button, buttonClass } from "@/components/Buttons/Buttons";
import styles from "../../partstoplates.module.css";
import { WorkspaceModal } from "./WorkspaceModal";
import { ArrangePreview } from "./ArrangePreview";

type CamDownloadModalProps = {
  open: boolean;
  loading: boolean;
  error: string | null;
  arrangePreviewUrl: string | null;
  arrangePreviewType: "image" | "pdf" | "other" | null;
  camBundleUrl: string | null;
  machineName: string | null;
  machiningTime: string | null;
  onClose: () => void;
  onOpenDeleteConfirm: () => void;
};

export function CamDownloadModal({
  open,
  loading,
  error,
  arrangePreviewUrl,
  arrangePreviewType,
  camBundleUrl,
  machineName,
  machiningTime,
  onClose,
  onOpenDeleteConfirm,
}: CamDownloadModalProps) {
  return (
    <WorkspaceModal
      open={open}
      tourTarget
      wide
      title="CAM files ready to review"
      onClose={onClose}
      footerStart={
        <>
          {machineName ? <span>Machine: {machineName}</span> : null}
          {machiningTime ? (
            <span>
              Machining time: <span className="num">{machiningTime}</span>
            </span>
          ) : null}
        </>
      }
      footer={
        <>
          <Button onClick={onClose} disabled={loading}>
            Close
          </Button>
          {camBundleUrl ? (
            <a
              href={camBundleUrl}
              download
              className={buttonClass({ variant: "primary" })}
              data-tour="download-cam"
              onClick={onOpenDeleteConfirm}
            >
              <Download aria-hidden="true" />
              Download CAM
            </a>
          ) : (
            <Button variant="primary" disabled>
              CAM not available
            </Button>
          )}
        </>
      }
    >
      <p>
        Open the included Fusion document, simulate the setup, and check stock, fixtures, tools and machine
        origin before running the NC programs.
      </p>
      <div className={styles.camModalControls}>
        <span className={styles.camModalLabel}>Arrangement preview</span>
        <ArrangePreview loading={loading} url={arrangePreviewUrl} type={arrangePreviewType} />
        {error ? (
          <p className={styles.camModalError} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </WorkspaceModal>
  );
}
