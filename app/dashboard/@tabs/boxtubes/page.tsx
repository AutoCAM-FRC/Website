"use client";

import { Suspense, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUpRight, Box, Download } from "lucide-react";
import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { Button, LinkButton } from "@/components/Buttons/Buttons";
import { EmptyState, Page } from "@/components/ui/ui";
import { formatDuration } from "@/app/pc/[id]/[teamid]/workspace/model";
import { EpicFilter, epicOf } from "./EpicFilter";
import { useBoxTubes } from "./useBoxTubes";
import { downloadTubeBundle, type BoxTubeWithStatus } from "./boxTubeApi";
import { tubeCamHref } from "./links";
import styles from "./boxtubes.module.css";

type Tone = "idle" | "busy" | "done" | "failed";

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

const DESIGNS = [
  { value: "photo", label: "Photo" },
  { value: "panel", label: "Panel" },
  { value: "blueprint", label: "Blueprint" },
] as const;
type Design = (typeof DESIGNS)[number]["value"];
const DESIGN_KEY = "autocam:tube-card-design";
const DESIGN_EVENT = "autocam:tube-card-design";

function useDesign(): [Design, (design: Design) => void] {
  const design = useSyncExternalStore(
    (notify) => {
      window.addEventListener(DESIGN_EVENT, notify);
      window.addEventListener("storage", notify);
      return () => {
        window.removeEventListener(DESIGN_EVENT, notify);
        window.removeEventListener("storage", notify);
      };
    },
    () => (DESIGNS.find((d) => d.value === window.localStorage.getItem(DESIGN_KEY))?.value ?? "photo") as Design,
    () => "photo" as Design,
  );
  const choose = (next: Design) => {
    window.localStorage.setItem(DESIGN_KEY, next);
    window.dispatchEvent(new Event(DESIGN_EVENT));
  };
  return [design, choose];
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
  const stage = stageOf(tube);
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
        {tube.ticket ? <span className={`${styles.tcTicket} num`}>{tube.ticket}</span> : null}
      </div>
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
      <button type="button" className={styles.tc} onClick={download} aria-busy={downloading} aria-label={`Download CAM for ${tube.name}`}>
        {body}
      </button>
    );
  }
  return (
    <Link className={styles.tc} href={tubeCamHref(tube.id, epic)} aria-label={`${stage.tone === "failed" ? "Run CAM again for" : "Run CAM for"} ${tube.name}`}>
      {body}
    </Link>
  );
}

function Boxtubes() {
  const { team, teamsLoaded } = useDashboardEvents();
  const epicParam = useSearchParams().get("epic");
  const { tubes, error, retry } = useBoxTubes(team?.id ?? null);
  const [design, setDesign] = useDesign();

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
  const visible = epic ? tubes.filter((tube) => epicOf(tube) === epic) : tubes;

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
          <div className={styles.tcToolbar}>
            <EpicFilter tubes={tubes} current={epic} />
            <div className={styles.designPicker} role="radiogroup" aria-label="Card style">
              {DESIGNS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  role="radio"
                  aria-checked={design === d.value}
                  className={design === d.value ? styles.designOn : undefined}
                  onClick={() => setDesign(d.value)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          {epicParam && !epic ? (
            <p className={styles.epicEmpty} role="status">
              No “{epicParam}” box tubes
            </p>
          ) : null}
          <div className={`${styles.tcGrid} page-enter`} data-design={design}>
            {visible.map((tube) => (
              <TubeCard key={tube.id} tube={tube} epic={epic} />
            ))}
          </div>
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
