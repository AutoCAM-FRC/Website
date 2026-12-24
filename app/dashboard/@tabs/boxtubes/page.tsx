"use client";

import { Suspense, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, Box, Download } from "lucide-react";
import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { Button, LinkButton } from "@/components/Buttons/Buttons";
import { EmptyState, Page } from "@/components/ui/ui";
import { formatDuration } from "@/app/pc/[id]/[teamid]/workspace/model";
import { epicOf } from "./EpicFilter";
import { useBoxTubes } from "./useBoxTubes";
import { downloadTubeBundle, type BoxTubeWithStatus } from "./boxTubeApi";
import { tubeCamHref } from "./links";
import { zoomIntoSetup } from "./tubeZoom";
import { busyTubesFirst, tubeBusy } from "@/lib/jobResult";
import { useCamEta } from "@/components/useCamEta";
import styles from "./boxtubes.module.css";

type Tone = "idle" | "busy" | "done" | "failed";

/** Jira site for ticket links, e.g. https://example.atlassian.net. Unset: tickets show as text. */
const JIRA_URL = process.env.NEXT_PUBLIC_JIRA_URL?.replace(/\/+$/, "") ?? "";

/** Where a tube's CAM is, as the card's bottom bar shows it, and what a click does. */
function stageOf(tube: BoxTubeWithStatus): { label: string; detail: string; tone: Tone; progress: number } {
  if (tube.status === "completed")
    return {
      label: "CAM ready",
      detail: tube.machiningTimeSeconds != null ? `${formatDuration(tube.machiningTimeSeconds)} to cut · click to download` : "click to download",
      tone: "done",
      progress: 100,
    };
  if (tube.status === "in progress") return { label: "CAM running", detail: "Fusion is making the toolpaths", tone: "busy", progress: 66 };
  if (tube.queuePosition != null) return { label: "Queued", detail: `#${tube.queuePosition} in line`, tone: "busy", progress: 22 };
  if (tube.status === "error") return { label: "CAM failed", detail: tube.error ?? "click to run it again", tone: "failed", progress: 100 };
  return { label: "Not run yet", detail: "click to run CAM", tone: "idle", progress: 0 };
}

/** The tube's picture if it has one (uploaded, or copied from its Jira ticket). */
function TubePicture({ tube }: { tube: BoxTubeWithStatus }) {
  const [state, setState] = useState<"loading" | "ready" | "none">("loading");
  return (
    <>
      {state !== "none" ? (
        // A same-origin API image behind the session cookie: next/image can't optimise it.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={styles.tcImage}
          data-ready={state === "ready"}
          src={`/api/boxTubes/${tube.id}/image`}
          alt=""
          draggable={false}
          onLoad={() => setState("ready")}
          onError={() => setState("none")}
        />
      ) : (
        <div className={styles.tcNoImage}>
          <Box aria-hidden />
          <span>No picture</span>
        </div>
      )}
      {state === "loading" ? <div className={styles.tcLoading} aria-hidden /> : null}
    </>
  );
}

function TubeCard({ tube, epic }: { tube: BoxTubeWithStatus; epic: string | null }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const running = tube.status === "in progress";
  const eta = useCamEta(tubeBusy(tube) && tube.jobId ? { id: tube.jobId, running, eta: tube.eta } : null);
  const still = stageOf(tube);
  const stage = running && eta ? { ...still, detail: eta.text, progress: eta.share === null ? still.progress : Math.round(eta.share * 100) } : still;
  const subsystem = epicOf(tube);

  const body = (
    <>
      <div className={styles.tcPicture}>
        <TubePicture tube={tube} />
      </div>
      <span className={`${styles.tcQty} num`} aria-label={`Quantity ${tube.quantity}`}>
        ×{tube.quantity}
      </span>
      <div className={styles.tcText}>
        {epic ? null : <span className={styles.tcEpic}>{subsystem}</span>}
        <span className={styles.tcName} title={tube.name}>
          {tube.name}
        </span>
        {tube.ticket && JIRA_URL ? (
          <a
            className={`${styles.tcTicket} ${styles.tcTicketLink} num`}
            href={`${JIRA_URL}/browse/${encodeURIComponent(tube.ticket)}`}
            target="_blank"
            rel="noreferrer"
            title={`Open ${tube.ticket} in Jira`}
          >
            {tube.ticket}
          </a>
        ) : tube.ticket ? (
          <span className={`${styles.tcTicket} num`}>{tube.ticket}</span>
        ) : null}
      </div>
      {/* A tube that hasn't been run shows no status: clicking it opens CAM setup. */}
      {stage.tone === "idle" ? null : (
      <div className={`${styles.tcStatus} ${styles[`tone_${stage.tone}`]}`} title={error ?? (stage.tone === "failed" ? stage.detail : undefined)}>
        <div className={styles.tcStatusRow}>
          {stage.tone === "busy" ? <span className={styles.tcPulse} aria-hidden /> : null}
          <span className={styles.tcStatusLabel}>{downloading ? "Downloading" : stage.label}</span>
          <span className={styles.tcStatusDetail}>{error ?? stage.detail}</span>
          {stage.tone === "done" ? <Download className={styles.tcStatusIcon} aria-hidden /> : <ArrowUpRight className={styles.tcStatusIcon} aria-hidden />}
        </div>
        <div
          className={styles.tcBar}
          role="progressbar"
          aria-label={`${tube.name} CAM`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={stage.progress}
          aria-valuetext={stage.label}
        >
          <div className={styles.tcFill} style={{ width: `${stage.progress}%` }} />
        </div>
      </div>
      )}
    </>
  );

  // Clicking the card does the obvious next thing: download a finished tube's
  // CAM, otherwise open its CAM setup.
  if (stage.tone === "done") {
    const download = async () => {
      if (tube.completedJobId == null || downloading) return;
      setDownloading(true);
      setError(null);
      try {
        await downloadTubeBundle(tube.completedJobId, tube.name);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn’t download the CAM bundle.");
      } finally {
        setDownloading(false);
      }
    };
    return (
      <div className={styles.tc} aria-busy={downloading}>
        <button type="button" className={styles.tcCover} onClick={download} aria-label={`Download CAM for ${tube.name}`} />
        {body}
      </div>
    );
  }
  const href = tubeCamHref(tube.id, epic);
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    // Let new-tab and other modified clicks behave as normal links.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const card = event.currentTarget.parentElement ?? event.currentTarget;
    if (zoomIntoSetup(card, () => router.push(href))) event.preventDefault();
  };
  return (
    <div className={styles.tc}>
      <Link className={styles.tcCover} href={href} onClick={open} aria-label={`${stage.tone === "failed" ? "Run CAM again for" : stage.tone === "busy" ? "CAM status of" : "Run CAM for"} ${tube.name}`} />
      {body}
    </div>
  );
}

/** The widest a card gets; rows take as many cards as fit under it, and they fill the row. */
const CARD_MAX_WIDTH = 400;

/** As many columns as needed to keep every card at or under `maxWidth`. */
function useColumns(maxWidth: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState<number | null>(null);
  useEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
      const width = grid.clientWidth;
      setColumns(Math.max(1, Math.ceil((width + gap) / (maxWidth + gap))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [maxWidth]);
  return { ref, columns };
}

function TubeGrid({ children }: { children: ReactNode }) {
  const { ref, columns } = useColumns(CARD_MAX_WIDTH);
  return (
    <div
      ref={ref}
      className={`${styles.tcGrid} page-enter`}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      {children}
    </div>
  );
}

function Boxtubes() {
  const { team, teamsLoaded } = useDashboardEvents();
  const epicParam = useSearchParams().get("epic");
  const { tubes, error, retry } = useBoxTubes(team?.id ?? null);

  if (!team && teamsLoaded) return <NoTeam />;
  if (!team || (!tubes && !error)) return <PageSkeleton />;

  if (error || !tubes) {
    return (
      <Page title="Box tubes">
        <EmptyState title={error ?? "Couldn’t load box tubes."}>
          <Button onClick={retry}>Try again</Button>
        </EmptyState>
      </Page>
    );
  }

  const epic = epicParam && tubes.some((tube) => epicOf(tube) === epicParam) ? epicParam : null;
  const visible = busyTubesFirst(epic ? tubes.filter((tube) => epicOf(tube) === epic) : tubes);

  return (
    <Page title={epic ? `Box tubes · ${epic}` : "Box tubes"}>
      {tubes.length === 0 ? (
        <EmptyState title="No box tubes yet">
          <LinkButton variant="primary" href="/dashboard/upload?type=box_tube">
            Upload a box tube
          </LinkButton>
        </EmptyState>
      ) : (
        <>
          {epicParam && !epic ? (
            <p className={styles.epicEmpty} role="status">
              No “{epicParam}” box tubes
            </p>
          ) : null}
          <TubeGrid>
            {visible.map((tube) => (
              <TubeCard key={tube.id} tube={tube} epic={epic} />
            ))}
          </TubeGrid>
        </>
      )}
    </Page>
  );
}

export default function BoxtubesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Boxtubes />
    </Suspense>
  );
}
