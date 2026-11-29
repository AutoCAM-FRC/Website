"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PartCategory, Team } from "@/app/types";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { NoTeam } from "@/components/ui/NoTeam";
import { Badge, Card, CardGrid, EmptyState, Page } from "@/components/ui/ui";
import styles from "./plates.module.css";

interface EpicCount {
  epic: string;
  count: number;
}

function countPartsByEpic(category: PartCategory): EpicCount[] {
  const counts = new Map<string, number>();
  for (const part of category.parts ?? []) {
    counts.set(part.epic, (counts.get(part.epic) ?? 0) + 1);
  }
  return Array.from(counts, ([epic, count]) => ({ epic, count }));
}

interface PartCatCardProps {
  partcat: PartCategory;
  teamid: number;
}

function PartCatCard({ partcat, teamid }: PartCatCardProps) {
  const parts = partcat.parts ?? [];
  const quantity = parts.reduce((sum, { quantity }) => sum + quantity, 0);
  return (
    <Link href={`/pc/${partcat.id}/${teamid}`} className={styles.cardLink}>
    <Card interactive>
      <div className={styles.cardHead}>
        <h2 className={styles.material}>{partcat.material}</h2>
        <Badge>
          <span className="num">{partcat.thickness} in</span>
        </Badge>
      </div>
      <dl className={styles.stats}>
        <div>
          <dt>Quantity</dt>
          <dd className="num">{quantity}</dd>
        </div>
        <div>
          <dt>Unique parts</dt>
          <dd className="num">{parts.length}</dd>
        </div>
      </dl>
      {parts.length > 0 ? (
        <ul className={styles.epics} aria-label="Parts by subsystem">
          <li className={styles.epicsHead} aria-hidden="true">
            <span>Subsystem</span>
            <span>Parts</span>
          </li>
          {countPartsByEpic(partcat).map(({ epic, count }) => (
            <li key={epic}>
              <span>{epic}</span>
              <span className="num">{count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.noParts}>No parts yet</p>
      )}
    </Card>
    </Link>
  );
}

async function fetchPartCategories({
  team,
}: {
  team: Team | null;
}): Promise<PartCategory[] | undefined> {
  if (team !== null) {
    const response = await fetch(`/api/teams/${team.id}/pc`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });
    if (response.ok) {
      const data = await response.json();
      for (const cat of data) {
        const partsResponse = await fetch(`/api/pc/${cat.id}/parts`, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
          },
        });
        if (partsResponse.ok) {
          const partsData = await partsResponse.json();
          cat.parts = partsData;
        } else {
          cat.parts = [];
        }
      }
      return data;
    }
    return [];
  }
}

export default function Plates() {
  const { team, teamsLoaded } = useDashboardEvents();
  const [partcats, setCategories] = useState<PartCategory[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (!team) {
      return () => {
        mounted = false;
      };
    }
    const load = async () => {
      setIsLoading(true);
      const categories = await fetchPartCategories({ team });
      if (mounted && categories) setCategories(categories);
      if (mounted) setIsLoading(false);
    };
    load();
    return () => {
      mounted = false;
    };
  }, [team]);

  if (!team && teamsLoaded) return <NoTeam />;
  if (!team || isLoading) return <PageSkeleton />;

  return (
    <Page title="Plates">
      {partcats.length === 0 ? (
        <EmptyState title="No categories yet" />
      ) : (
        <CardGrid className="page-enter">
          {partcats.map((partcat) => (
            <PartCatCard key={partcat.id} partcat={partcat} teamid={team.id} />
          ))}
        </CardGrid>
      )}
    </Page>
  );
}
