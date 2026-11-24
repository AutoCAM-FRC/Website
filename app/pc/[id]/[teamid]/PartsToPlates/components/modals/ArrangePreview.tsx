"use client";

import { Download, ExternalLink } from "lucide-react";
import { buttonClass } from "@/components/Buttons/Buttons";
import styles from "../../partstoplates.module.css";

/** Arrangement screenshot, or links when the file can't be shown inline. */
export function ArrangePreview({
  loading,
  url,
  type,
}: {
  loading: boolean;
  url: string | null;
  type: "image" | "pdf" | "other" | null;
}) {
  if (loading) return <div className={styles.camModalPlaceholder}>Loading preview…</div>;
  if (!url) return <div className={styles.camModalPlaceholder}>No arrangement preview was saved.</div>;
  if (type === "image") {
    // eslint-disable-next-line @next/next/no-img-element -- presigned S3 URL, not optimizable
    return <img src={url} alt="Arranged parts on the plate" className={styles.camModalImage} />;
  }
  return (
    <div className={styles.camModalPlaceholder}>
      <p>This preview can&apos;t be shown here.</p>
      <div className={styles.previewLinks}>
        <a href={url} target="_blank" rel="noreferrer" className={buttonClass({ size: "sm" })}>
          <ExternalLink aria-hidden="true" />
          Open
        </a>
        <a href={url} download className={buttonClass({ size: "sm" })}>
          <Download aria-hidden="true" />
          Download
        </a>
      </div>
    </div>
  );
}

