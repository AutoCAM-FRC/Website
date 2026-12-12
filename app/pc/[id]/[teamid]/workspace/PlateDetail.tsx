"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button, DangerButton } from "@/components/Buttons/Buttons";
import { EmptyState } from "@/components/ui/ui";
import { useWorkspace } from "./WorkspaceProvider";
import { usePlateView } from "./usePlateView";
import { DimensionsRow } from "./DimensionsRow";
import { ProgressStrip } from "./ProgressStrip";
import { PlatePartsTable } from "./PlatePartsTable";
import { JobHistory } from "./JobHistory";
import { workspaceHref } from "./links";
import styles from "./workspace.module.css";

function DeletePlate({ plateId, label, isDraft }: { plateId: number; label: string; isDraft: boolean }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await ws.deletePlate(plateId);
      router.replace(workspaceHref(ws, { view: "unplaced" }), { scroll: false });
    } catch (err) {
      console.error("Failed to delete plate and jobs:", err);
      setError(err instanceof Error ? err.message : "Couldn’t delete the plate.");
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <Button variant="ghost" size="sm" iconOnly aria-label={`Delete ${label}`} title="Delete plate" onClick={() => setConfirming(true)}>
        <Trash2 aria-hidden />
      </Button>
    );
  }
  return (
    <div className={styles.inlineConfirm} role="group" aria-label={`Delete ${label}`}>
      <span className={styles.inlineConfirmText}>
        {isDraft ? `Remove ${label}?` : `Delete ${label} and its jobs?`}
      </span>
      {error ? (
        <span className={styles.fieldError} role="alert">
          {error}
        </span>
      ) : null}
      <Button size="sm" onClick={() => setConfirming(false)} disabled={busy}>
        Cancel
      </Button>
      <DangerButton size="sm" onClick={remove} loading={busy} autoFocus>
        Delete
      </DangerButton>
    </div>
  );
}

/** Everything about one plate: size, parts, where it is in the pipeline, and past attempts. */
export function PlateDetail({ plateId }: { plateId: number }) {
  const view = usePlateView(plateId);
  if (!view) return <EmptyState title="This plate no longer exists" />;

  return (
    <article className={styles.plateDetail} aria-labelledby="plate-title">
      <header className={styles.detailHeader}>
        <div className={styles.detailTitleRow}>
          <h2 id="plate-title" className={styles.detailTitle}>
            {view.label}
          </h2>
        </div>
        <DeletePlate plateId={plateId} label={view.label} isDraft={view.isDraft} />
      </header>
      <DimensionsRow view={view} />
      <ProgressStrip view={view} />
      <PlatePartsTable view={view} />
      <JobHistory view={view} />
    </article>
  );
}
