"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NoTeam } from "@/components/ui/NoTeam";
import { EmptyState, Page } from "@/components/ui/ui";
import { Button } from "@/components/Buttons/Buttons";
import { formatInches } from "@/app/pc/[id]/[teamid]/workspace/model";
import { demoFetch } from "@/lib/demo/client";
import styles from "./deleted.module.css";

interface DeletedPart {
  part_id: number;
  name: string;
  ticket: string;
  made: number;
  left: number;
  done: boolean;
}

interface DeletedPlate {
  id: number;
  deleted_at: string;
  name: string;
  width: number;
  length: number;
  category_id: number;
  material: string;
  thickness: number;
  parts: DeletedPart[];
  tickets: { ticket: string; done: boolean }[];
}

type State = { teamId: number; rows: DeletedPlate[] | null; error: string | null };

const when = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Cut sheets deleted from the nest page, newest first: what was made, and which tickets are finished. */
export default function RecentlyDeleted() {
  const { team, teamsLoaded } = useDashboardEvents();
  const teamId = team?.id ?? null;
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (teamId == null) return;
    let live = true;
    demoFetch(`/api/teams/${teamId}/deleted-plates?latest=1`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Couldn’t load recently deleted sheets (${res.status}).`);
        return (await res.json()) as DeletedPlate[];
      })
      .then((rows) => live && setState({ teamId, rows, error: null }))
      .catch((err: unknown) =>
        live && setState({ teamId, rows: null, error: err instanceof Error ? err.message : "Couldn’t load recently deleted sheets." }),
      );
    return () => {
      live = false;
    };
  }, [teamId, attempt]);

  if (!team && teamsLoaded) return <NoTeam />;
  const current = state?.teamId === teamId ? state : null;
  if (!team || !current) return <PageSkeleton />;

  return (
    <Page title="Recently deleted">
      {current.error ? (
        <EmptyState title={current.error}>
          <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
        </EmptyState>
      ) : current.rows?.length === 0 ? (
        <EmptyState title="Nothing deleted yet">
          <p className={styles.muted}>Sheets you delete after downloading their CAM show up here, with the parts that were made.</p>
        </EmptyState>
      ) : (
        <ol className={styles.list}>
          {current.rows?.map((row) => (
            <li key={row.id} className={styles.card}>
              <div className={styles.head}>
                <Link href={`/pc/${row.category_id}/${team.id}`} className={styles.material}>
                  {row.material} <span className={styles.mono}>{formatInches(row.thickness)} in</span>
                </Link>
                <span className={styles.meta}>
                  <span className={styles.mono}>
                    {row.length} × {row.width}
                  </span>
                  <time dateTime={row.deleted_at}>{when.format(new Date(row.deleted_at))}</time>
                </span>
              </div>
              <ul className={styles.parts}>
                {row.parts.map((part) => (
                  <li key={part.part_id} className={styles.part}>
                    <span className={styles.partName}>{part.name}</span>
                    {part.ticket ? <span className={styles.ticket}>{part.ticket}</span> : null}
                    <span className={styles.made}>{part.made} made</span>
                    <span className={part.done ? styles.done : styles.left}>
                      {part.done ? "All made" : `${part.left} left`}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </Page>
  );
}
