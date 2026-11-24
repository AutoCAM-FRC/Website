"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Part, PartCategory } from "@/app/types";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NoTeam } from "@/components/ui/NoTeam";
import { Stepper } from "@/components/ui/Stepper";
import { Card, EmptyState, Page } from "@/components/ui/ui";
import ui from "@/components/ui/ui.module.css";

const SAVE_DELAY_MS = 400;

interface QuantityRowProps {
  part: Part;
}

function QuantityRow({ part }: QuantityRowProps) {
  const [quantity, setQuantity] = useState<number>(part.quantity);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  // Save only after the user edits, and batch rapid clicks into one request.
  const update = useCallback(
    (next: number) => {
      setQuantity(next);
      setFailed(false);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(async () => {
        try {
          const response = await fetch(`/api/parts/${part.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: next }),
          });
          if (!response.ok) throw new Error("save failed");
        } catch {
          setFailed(true);
        }
      }, SAVE_DELAY_MS);
    },
    [part.id]
  );

  return (
    <div className={ui.row}>
      <div>
        <div className={ui.rowName} title={part.name}>
          {part.name}
        </div>
        {failed ? <div className={ui.rowError}>Not saved. Check your connection.</div> : null}
      </div>
      <div className={`${ui.rowNum} ${ui.rowOriginal} num`}>{part.original_quantity}</div>
      <Stepper label={`${part.name} quantity`} value={quantity} onChange={update} />
    </div>
  );
}

async function fetchTeamParts(teamId: number): Promise<Part[]> {
  const response = await fetch(`/api/teams/${teamId}/pc`);
  if (!response.ok) return [];
  const categories: PartCategory[] = await response.json();
  const perCategory = await Promise.all(
    categories.map(async (category) => {
      const r = await fetch(`/api/pc/${category.id}/parts`);
      return r.ok ? ((await r.json()) as Part[]) : [];
    })
  );
  return perCategory.flat();
}

export default function Quantities() {
  const { team, teamsLoaded } = useDashboardEvents();
  const [parts, setParts] = useState<Part[] | null>(null);

  useEffect(() => {
    if (!team) return;
    let mounted = true;
    fetchTeamParts(team.id).then((loaded) => {
      if (mounted) setParts(loaded);
    });
    return () => {
      mounted = false;
    };
  }, [team]);

  if (!team && teamsLoaded) return <NoTeam />;
  if (!team || parts === null) return <PageSkeleton />;

  return (
    <Page title="Quantities">
      {parts.length === 0 ? (
        <EmptyState title="No parts yet" />
      ) : (
        <Card className={`${ui.list} page-enter`}>
          <div className={ui.rowHead}>
            <span>Part</span>
            <span className={`${ui.rowNum} ${ui.rowOriginal}`}>Original</span>
            <span>Current</span>
          </div>
          {parts.map((part) => (
            <QuantityRow key={part.id} part={part} />
          ))}
        </Card>
      )}
    </Page>
  );
}
