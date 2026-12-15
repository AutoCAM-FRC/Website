"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NoTeam } from "@/components/ui/NoTeam";
import { EmptyState, Page } from "@/components/ui/ui";
import { Button } from "@/components/Buttons/Buttons";
import { formatInches } from "@/app/pc/[id]/[teamid]/workspace/model";
import { demoFetch } from "@/lib/demo/client";
import type { PartOutline } from "@/lib/api/outlines";
import type { NestPlaced } from "@/lib/nesting/nestDoc";
import { makeOutline, type NestPart } from "@/app/pc/[id]/[teamid]/nest/engine";
import { SheetView } from "@/app/pc/[id]/[teamid]/nest/shared";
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
  /** The sheet as it was cut; null on deletions from before restore. */
  layout: { margins: { edge: number; spacing: number }; placed: NestPlaced[] } | null;
  outlines: PartOutline[];
}

type State = { teamId: number; rows: DeletedPlate[] | null; error: string | null };

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Cut sheets deleted from the nest page, newest first: what was made, and which tickets are finished. */
export default function RecentlyDeleted() {
  const { team, teamsLoaded } = useDashboardEvents();
  const teamId = team?.id ?? null;
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [restoring, setRestoring] = useState<DeletedPlate | null>(null);
  const [restored, setRestored] = useState<{ id: number; href: string; label: string } | null>(null);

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
      {restored ? (
        <p className={styles.notice} role="status">
          Restored. It’s back on <Link href={restored.href}>{restored.label}</Link>.
        </p>
      ) : null}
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
                  <span>
                    Deleted <time dateTime={row.deleted_at}>{when.format(new Date(row.deleted_at))}</time>
                  </span>
                </span>
                {row.layout ? (
                  <Button size="sm" onClick={() => setRestoring(row)}>
                    <RotateCcw size={14} aria-hidden /> Restore
                  </Button>
                ) : null}
              </div>
              {row.layout ? <DeletedSheet row={row} layout={row.layout} /> : null}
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
      {restoring ? (
        <RestoreDialog
          row={restoring}
          onClose={() => setRestoring(null)}
          onRestored={() => {
            setRestored({ id: restoring.id, href: `/pc/${restoring.category_id}/${team.id}`, label: `${restoring.material} ${formatInches(restoring.thickness)} in` });
            setRestoring(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : null}
    </Page>
  );
}

/** The deleted sheet, drawn as it was cut. */
function DeletedSheet({ row, layout }: { row: DeletedPlate; layout: NonNullable<DeletedPlate["layout"]> }) {
  const parts = useMemo(() => {
    const names = new Map(row.parts.map((p) => [p.part_id, p]));
    const map = new Map<number, NestPart>();
    for (const o of row.outlines) {
      if (!("outer" in o)) continue;
      const part = names.get(o.part_id);
      map.set(o.part_id, {
        id: o.part_id,
        name: part?.name ?? "Part",
        ticket: part?.ticket ?? "",
        demand: part?.made ?? 0,
        outline: makeOutline(o.width, o.height, o.outer, o.holes),
        problem: null,
        tiny: false,
      });
    }
    return map;
  }, [row]);
  return (
    <div className={styles.sheet}>
      <SheetView
        sheet={{ length: row.length, width: row.width }}
        margins={layout.margins}
        placed={layout.placed}
        parts={parts}
        label={`${row.name}, as it was cut`}
      />
    </div>
  );
}

/** Asks before putting a deleted sheet back. */
function RestoreDialog({ row, onClose, onRestored }: { row: DeletedPlate; onClose: () => void; onRestored: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  const copies = row.parts.reduce((n, p) => n + p.made, 0);
  const gone = row.parts.filter((p) => p.done).length;
  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await demoFetch(`/api/deleted-plates/${row.id}/restore`, { method: "POST" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(body?.message ?? `Couldn’t restore it (${res.status}).`);
      }
      onRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t restore it.");
      setBusy(false);
    }
  };
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="restore-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => e.target === ref.current && !busy && onClose()}
    >
      <h2 id="restore-title" className={styles.dialogTitle}>
        Restore this sheet?
      </h2>
      <p className={styles.dialogBody}>
        It goes back on the {row.material} {formatInches(row.thickness)} in page with its {copies === 1 ? "part" : `${copies} parts`} on it, as if it
        was never deleted.{gone ? ` ${gone === 1 ? "1 part that was" : `${gone} parts that were`} all made come back too.` : ""} Its parts count as
        not made again.
      </p>
      {error ? <p className={styles.dialogError}>{error}</p> : null}
      <div className={styles.dialogActions}>
        <Button disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy} onClick={restore} autoFocus>
          <RotateCcw size={14} aria-hidden /> {busy ? "Restoring…" : "Restore"}
        </Button>
      </div>
    </dialog>
  );
}
