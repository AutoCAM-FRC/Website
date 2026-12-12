"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Download, ExternalLink } from "lucide-react";
import { buttonClass } from "@/components/Buttons/Buttons";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { EmptyState } from "@/components/ui/ui";
import { LinkButton } from "@/components/Buttons/Buttons";
import { useWorkspace } from "./WorkspaceProvider";
import { usePlateView, type PlateView } from "./usePlateView";
import { Breadcrumbs, categoryLabel } from "./WorkspaceHeader";
import { detectFileType, fetchJob } from "./api";
import { workspaceHref } from "./links";
import styles from "./stepPage.module.css";

/** Loads the plate a step page is about, with the shared not-found and error states. */
export function useStepPlate(plateId: number): { view: PlateView | null; fallback: ReactNode | null } {
  const ws = useWorkspace();
  const view = usePlateView(plateId);
  if (ws.status === "loading" && !ws.category) return { view: null, fallback: <PageSkeleton /> };
  if (ws.status !== "ready" && !ws.category) {
    return {
      view: null,
      fallback: (
        <EmptyState title="Couldn’t load this material">
          <LinkButton href="/dashboard/plates">Back to plates</LinkButton>
        </EmptyState>
      ),
    };
  }
  if (!view) {
    return {
      view: null,
      fallback: (
        <EmptyState title="This plate no longer exists">
          <LinkButton href={workspaceHref(ws, { view: "unplaced" })}>Back to the workspace</LinkButton>
        </EmptyState>
      ),
    };
  }
  return { view, fallback: null };
}

/** Breadcrumb, title, a large preview on the left, settings on the right, actions pinned below. */
export function StepPage({
  view,
  step,
  aside,
  preview,
  footer,
  footerStatus,
}: {
  view: PlateView;
  step: string;
  aside: ReactNode;
  preview: ReactNode;
  footer: ReactNode;
  footerStatus?: ReactNode;
}) {
  const ws = useWorkspace();
  const category = ws.category!;
  return (
    <div className={styles.page}>
      <div className={styles.body}>
        <header className={styles.header}>
          <Breadcrumbs
            trail={[
              { label: "Plates", href: "/dashboard/plates" },
              { label: categoryLabel(category.material, category.thickness), href: workspaceHref(ws, { view: "unplaced" }) },
              { label: view.label, href: workspaceHref(ws, { plate: view.plate.id }) },
              { label: step },
            ]}
          />
          <h1 className={styles.title}>
            {step} <span className={styles.titleSub}>{view.label}</span>
          </h1>
        </header>
        <div className={styles.grid}>
          <div className={styles.previewCol}>{preview}</div>
          <div className={styles.aside}>{aside}</div>
        </div>
      </div>
      <div className={styles.footer}>
        <div className={styles.footerStatus} aria-live="polite">
          {footerStatus}
        </div>
        <div className={styles.footerActions}>{footer}</div>
      </div>
    </div>
  );
}

type PreviewState = { url: string | null; type: "image" | "pdf" | "other" | null; error: string | null; loading: boolean };

/** The arrangement screenshot saved by an arrange job. */
export function ArrangementPreview({ jobId, width, length }: { jobId: number | null; width: number; length: number }) {
  const [state, setState] = useState<PreviewState & { jobId: number | null }>({ jobId: null, url: null, type: null, error: null, loading: true });

  useEffect(() => {
    if (jobId == null) return;
    let active = true;
    (async () => {
      try {
        const job = await fetchJob(jobId);
        const url = job.file ?? null;
        const type = url ? ((await detectFileType(url)) ?? "image") : null;
        if (active) setState({ jobId, url, type, error: null, loading: false });
      } catch (err) {
        if (active) setState({ jobId, url: null, type: null, error: err instanceof Error ? err.message : "Couldn’t load the preview.", loading: false });
      }
    })();
    return () => {
      active = false;
    };
  }, [jobId]);

  const current = state.jobId === jobId ? state : { url: null, type: null, error: null, loading: jobId != null };
  const ratio = width > 0 && length > 0 ? `${width} / ${length}` : "1";

  return (
    <figure className={styles.preview}>
      <div className={styles.previewFrame} style={{ aspectRatio: ratio }}>
        {jobId == null ? (
          <p className={styles.previewNote}>No arrangement yet.</p>
        ) : current.loading ? (
          <div className={styles.previewSkeleton} aria-label="Loading preview" role="status" />
        ) : current.error ? (
          <p className={styles.previewNote} role="alert">
            {current.error}
          </p>
        ) : !current.url ? (
          <p className={styles.previewNote}>No arrangement preview was saved.</p>
        ) : current.type === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, not optimizable
          <img src={current.url} alt="Parts arranged on the plate" className={styles.previewImage} />
        ) : (
          <div className={styles.previewNote}>
            <p>This preview can’t be shown here.</p>
            <div className={styles.previewLinks}>
              <a href={current.url} target="_blank" rel="noreferrer" className={buttonClass({ size: "sm" })}>
                <ExternalLink aria-hidden />
                Open
              </a>
              <a href={current.url} download className={buttonClass({ size: "sm" })}>
                <Download aria-hidden />
                Download
              </a>
            </div>
          </div>
        )}
      </div>
      <figcaption className={styles.previewCaption}>
        <span className="num">
          {width} × {length} in
        </span>{" "}
        plate
      </figcaption>
    </figure>
  );
}
