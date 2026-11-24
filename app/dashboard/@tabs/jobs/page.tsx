"use client";

import { NoTeam } from "@/components/ui/NoTeam";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import styles from "./jobs.module.css";
import type { PartCategory, Plate, PlatesJob, Team } from "@/app/types";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDashboardEvents } from "@/app/dashboard/dashboardTeam";
import { Badge, Card, CardGrid, EmptyState, Page } from "@/components/ui/ui";

interface JobsCardProps {
  partcat: PartCategoryWithJobs;
  teamid: number;
}

function PartCatCard({ partcat, teamid }: JobsCardProps) {
  const router = useRouter();
  const plates = (partcat.plates ?? []) as PlateWithJobs[];
  const open = () => router.push(`/pc/${partcat.id}/${teamid}`);
  return (
    <Card
      interactive
      role="link"
      tabIndex={0}
      aria-label={`${partcat.material} ${partcat.thickness} inch`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
    >
      <div className={styles.cardHead}>
        <h2 className={styles.material}>{partcat.material}</h2>
        <Badge accent>
          <span className="num">{partcat.thickness}&Prime;</span>
        </Badge>
      </div>
      {plates.length > 0 ? (
        <ul className={styles.plates}>
          {plates.map((plate, index) => (
            <li key={plate.id}>
              <span>Plate {index + 1}</span>
              <span className="num">
                {plate.jobs?.length ?? 0} {(plate.jobs?.length ?? 0) === 1 ? "job" : "jobs"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>No plates yet</p>
      )}
    </Card>
  );
}

type PlateWithJobs = Plate & { jobs?: PlatesJob[] };
type PartCategoryWithJobs = PartCategory & { plates?: PlateWithJobs[] };

async function fetchPartCategories({
  team,
}: {
  team: Team | null;
}): Promise<PartCategoryWithJobs[] | undefined> {
  if (team !== null) {
    const response = await fetch(`/api/teams/${team.id}/pc`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });
    if (response.ok) {
      const data: PartCategoryWithJobs[] = await response.json();
      for (const cat of data) {
        const platesResponse = await fetch(`/api/pc/${cat.id}/plates`);
        if (platesResponse.ok) {
          const platesData: PlateWithJobs[] = await platesResponse.json();
          cat.plates = platesData.map((plate) => ({ ...plate, jobs: [] }));
          for (const plate of cat.plates) {
            const jobResponse = await fetch(`/api/plates/${plate.id}/jobs`);
            if (jobResponse.ok) {
              const jobsData: PlatesJob[] = await jobResponse.json();
              plate.jobs = jobsData;
            }
          }
        }
      }
      return data;
    }
    return [];
  }
}

export default function Jobs() {
  const { team, teamsLoaded } = useDashboardEvents();
  const [partcats, setCategories] = useState<PartCategoryWithJobs[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const setLoading = (value: boolean) => {
      if (mounted) setIsLoading(value);
    };
    const clear = () => {
      if (mounted) setCategories([]);
      setLoading(false);
    };
    const load = async () => {
      setLoading(true);
      const categories = await fetchPartCategories({ team });
      if (mounted && categories)
        setCategories(categories);
      setLoading(false);
    };
    if (team) {
      load();
    } else {
      clear();
    }
    return () => {
      mounted = false;
    };
  }, [team]);

  // Show no team card if user has no team
  if (!team && teamsLoaded) {
    return <NoTeam />;
  }
  if (!team || isLoading) return <PageSkeleton />;

  return (
    <Page title="Jobs">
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
