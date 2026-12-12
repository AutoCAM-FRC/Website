"use client";

import Link from "next/link";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NoTeam } from "@/components/ui/NoTeam";
import { EmptyState, Page } from "@/components/ui/ui";
import { Button, LinkButton } from "@/components/Buttons/Buttons";
import { StatusPill } from "@/app/pc/[id]/[teamid]/workspace/StatusPill";
import { formatInches, type StageTone } from "@/app/pc/[id]/[teamid]/workspace/model";
import { usePlatesOverview, type CategoryRow, type ProgressBucket } from "./usePlatesOverview";
import styles from "./plates.module.css";

const BUCKETS: Array<{ key: ProgressBucket; tone: StageTone; label: (n: number) => string }> = [
  { key: "ready", tone: "success", label: (n) => `${n} ready` },
  { key: "running", tone: "running", label: (n) => `${n} running` },
  { key: "attention", tone: "danger", label: (n) => `${n} failed` },
  { key: "toCam", tone: "neutral", label: (n) => `${n} to CAM` },
  { key: "toArrange", tone: "neutral", label: (n) => `${n} to arrange` },
];

function Progress({ row }: { row: CategoryRow }) {
  const chips = BUCKETS.filter((b) => row.progress[b.key] > 0);
  if (chips.length === 0) return <span className={styles.muted}>No plates yet</span>;
  return (
    <span className={styles.chips}>
      {chips.map((b) => (
        <StatusPill key={b.key} tone={b.tone} label={b.label(row.progress[b.key])} />
      ))}
    </span>
  );
}

function OverviewRow({ row, teamId }: { row: CategoryRow; teamId: number }) {
  return (
    <tr className={styles.row}>
      <th scope="row" className={styles.material}>
        <Link href={`/pc/${row.id}/${teamId}`} className={styles.rowLink}>
          {row.material}
        </Link>
      </th>
      <td className={`${styles.num} num`} data-label="Thickness">
        {formatInches(row.thickness)} in
      </td>
      <td className={`${styles.num} num`} data-label="Unique parts">
        {row.uniqueParts}
      </td>
      <td className={`${styles.num} num`} data-label="Left to place">
        {row.leftToPlace}
      </td>
      <td className={`${styles.num} num`} data-label="Plates">
        {row.plateCount}
      </td>
      <td className={styles.progress} data-label="Progress">
        <Progress row={row} />
      </td>
    </tr>
  );
}

export default function Plates() {
  const { team, teamsLoaded } = useDashboardEvents();
  const { rows, error, retry } = usePlatesOverview(team);

  if (!team && teamsLoaded) return <NoTeam />;
  if (!team || (!rows && !error)) return <PageSkeleton />;

  return (
    <Page title="Plates">
      {error ? (
        <EmptyState title={error}>
          <Button onClick={retry}>Try again</Button>
        </EmptyState>
      ) : rows && rows.length === 0 ? (
        <EmptyState title="No materials yet">
          <p className={styles.muted}>Upload parts and approve their drafts; each material and thickness gets a row here.</p>
          <LinkButton variant="primary" href="/dashboard/upload">
            Upload parts
          </LinkButton>
        </EmptyState>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Materials and their plates</caption>
            <thead>
              <tr>
                <th scope="col">Material</th>
                <th scope="col" className={styles.num}>Thickness</th>
                <th scope="col" className={styles.num}>Unique parts</th>
                <th scope="col" className={styles.num}>Left to place</th>
                <th scope="col" className={styles.num}>Plates</th>
                <th scope="col">Progress</th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((row) => (
                <OverviewRow key={row.id} row={row} teamId={team.id} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
