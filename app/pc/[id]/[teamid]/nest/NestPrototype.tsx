"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { formatInches } from "../workspace/model";
import { useNestParts } from "./shared";
import { NestStudio } from "./NestStudio";
import styles from "./nest.module.css";

export function NestPrototype() {
  const params = useSearchParams();
  const pathname = usePathname();
  // Demo: ?x=5 nests every quantity ×5, in this browser only. Without it the nest is shared and saved.
  const asked = Number(params.get("x"));
  const multiplier =
    params.has("x") && Number.isInteger(asked) && asked >= 1 && asked <= 50
      ? asked
      : null;
  const { ws, parts, loading, error } = useNestParts(multiplier);
  // Dev only: ?fakeEpics=1 makes up an epic per name prefix, to try several stacks on a one-epic material.
  const fakeEpics = params.get("fakeEpics") === "1";
  const live = multiplier === null && !fakeEpics;
  const epics = useMemo(() => {
    const prefixes: string[] = [];
    return new Map(
      ws.parts.map((p) => {
        if (!fakeEpics) return [p.id, p.epic ?? ""];
        const prefix = p.name.trim().split(/\s+/)[0] ?? "";
        if (!prefixes.includes(prefix)) prefixes.push(prefix);
        return [
          p.id,
          `${prefix} Test ${String.fromCharCode(65 + prefixes.indexOf(prefix))}`,
        ];
      }),
    );
  }, [ws.parts, fakeEpics]);

  if (ws.status === "missing")
    return (
      <div className={styles.page}>
        <p className={styles.error}>This material isn’t in your team.</p>
      </div>
    );
  if (loading || !ws.category) return <PageSkeleton />;

  const header = (actions?: ReactNode) => (
    <>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <Link
            href="/dashboard/plates"
            className={styles.back}
            aria-label="Back to materials"
          >
            <ArrowLeft size={16} />
          </Link>
          <h1 className={styles.title}>
            {ws.category?.material}{" "}
            <span className={styles.titleMono}>
              {formatInches(ws.category?.thickness ?? 0)} in
            </span>
          </h1>
          <Link
            href={`${pathname.replace(/\/nest$/, "")}?view=plates`}
            className={styles.plates}
            title="Every plate for this material, one at a time"
          >
            Plates
          </Link>
          {live ? null : (
            <span
              className={styles.protoBadge}
              title="A demo in this browser: nothing saves or starts a job."
            >
              Demo
            </span>
          )}
        </div>
        <div className={styles.headerEnd}>{actions}</div>
      </header>
      {error ? <p className={styles.error}>{error}</p> : null}
    </>
  );

  return (
    <div className={styles.page}>
      {parts.length === 0 ? (
        <>
          {header()}
          <p className={`${styles.card} ${styles.empty}`}>
            No parts in this material yet.
          </p>
        </>
      ) : (
        <NestStudio
          parts={parts}
          categoryId={ws.category.id}
          teamId={ws.teamId}
          material={ws.category.material}
          epics={epics}
          header={header}
          live={live}
        />
      )}
    </div>
  );
}

