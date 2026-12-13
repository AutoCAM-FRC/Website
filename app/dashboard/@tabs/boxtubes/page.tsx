"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, Timer } from "lucide-react";
import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { Button, LinkButton } from "@/components/Buttons/Buttons";
import { Badge, Card, CardGrid, EmptyState, Page } from "@/components/ui/ui";
import { formatDuration } from "@/app/pc/[id]/[teamid]/workspace/model";
import { EpicFilter, epicOf } from "./EpicFilter";
import { useBoxTubes } from "./useBoxTubes";
import { downloadTubeBundle, type BoxTubeWithStatus } from "./boxTubeApi";
import { tubeCamHref } from "./links";
import styles from "./boxtubes.module.css";

function TubeAction({ tube, epic }: { tube: BoxTubeWithStatus; epic: string | null }) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    if (tube.completedJobId == null) return;
    setDownloading(true);
    setError(null);
    try {
      await downloadTubeBundle(tube.completedJobId, tube.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t download the CAM bundle.");
    } finally {
      setDownloading(false);
    }
  }

  if (tube.status === "completed") {
    return (
      <>
        {error ? (
          <p className={styles.btError} role="alert">
            {error}
          </p>
        ) : null}
        <Button onClick={download} loading={downloading} disabled={tube.completedJobId == null}>
          <Download aria-hidden />
          Download
        </Button>
      </>
    );
  }
  if (tube.status === "in progress") return <Badge accent>CAM running</Badge>;
  if (tube.queuePosition != null) {
    return (
      <Badge>
        Queued · <span className="num">#{tube.queuePosition}</span>
      </Badge>
    );
  }
  if (tube.status === "error") {
    return (
      <>
        <p className={styles.btError} role="alert">
          {tube.error ?? "CAM failed"}
        </p>
        <LinkButton href={tubeCamHref(tube.id, epic)}>Run CAM again</LinkButton>
      </>
    );
  }
  return <LinkButton href={tubeCamHref(tube.id, epic)}>Run CAM</LinkButton>;
}

function TubeCard({ tube, epic }: { tube: BoxTubeWithStatus; epic: string | null }) {
  return (
    <Card className={styles.btCard}>
      <div className={styles.btHead}>
        <h2 className={styles.btName} title={tube.name}>
          {tube.name}
        </h2>
        <span className={`${styles.btQty} num`} aria-label={`Quantity ${tube.quantity}`}>
          ×{tube.quantity}
        </span>
      </div>
      {epic ? null : <p className={styles.btMeta}>{epicOf(tube)}</p>}
      {tube.status === "completed" && tube.machiningTimeSeconds != null ? (
        <p className={`${styles.btMeta} num`} title="Machining time">
          <Timer aria-hidden className={styles.btIcon} />
          <span className={styles.srOnly}>Machining time </span>
          {formatDuration(tube.machiningTimeSeconds)}
        </p>
      ) : null}
      <div className={styles.btActions}>
        <TubeAction tube={tube} epic={epic} />
      </div>
    </Card>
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
          <EpicFilter tubes={tubes} current={epic} />
          {epicParam && !epic ? (
            <p className={styles.epicEmpty} role="status">
              No “{epicParam}” box tubes
            </p>
          ) : null}
          <CardGrid className="page-enter">
            {visible.map((tube) => (
              <TubeCard key={tube.id} tube={tube} epic={epic} />
            ))}
          </CardGrid>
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
