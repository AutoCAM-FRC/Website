"use client";

import { useRouter, useSearchParams } from "next/navigation";
import PageSkeleton from "@/components/PageSkeleton/PageSkeleton";
import { Button, LinkButton } from "@/components/Buttons/Buttons";
import { EmptyState } from "@/components/ui/ui";
import { useWorkspace } from "./WorkspaceProvider";
import { usePlateViews } from "./usePlateView";
import { WorkspaceHeader } from "./WorkspaceHeader";
import { TeamSettingsNotice } from "./TeamSettingsNotice";
import { MasterList, MasterSelect, type Selection } from "./MasterList";
import { PlateDetail } from "./PlateDetail";
import { UnplacedView } from "./UnplacedView";
import { workspaceHref } from "./links";
import { useTourBridge } from "./useTourBridge";
import styles from "./workspace.module.css";

function useSelection(): Selection {
  const params = useSearchParams();
  const views = usePlateViews();
  if (params.get("view") === "unplaced") return { kind: "unplaced" };
  const requested = Number(params.get("plate"));
  const match = views.find((v) => v.plate.id === requested) ?? (params.has("plate") ? null : views[0]);
  return match ? { kind: "plate", plateId: match.plate.id } : { kind: "unplaced" };
}

/** Master–detail workspace for one material and thickness. `nestHref`: where the nest is, when it's the material's main page. */
export function Workspace({ nestHref }: { nestHref?: string } = {}) {
  const ws = useWorkspace();
  const router = useRouter();
  const selection = useSelection();
  useTourBridge();

  if (ws.status === "loading" && !ws.category) return <PageSkeleton />;
  if (ws.status === "missing") {
    return (
      <EmptyState title="This material isn’t in your team">
        <Button onClick={() => router.push("/dashboard/plates")}>Back to plates</Button>
      </EmptyState>
    );
  }
  if (ws.status === "error" || !ws.category) {
    return (
      <EmptyState title="Couldn’t load this material">
        <p className={styles.muted}>{ws.error ?? "Check your connection and try again."}</p>
        <Button onClick={() => void ws.reload()}>Try again</Button>
      </EmptyState>
    );
  }

  function addPlate() {
    const id = ws.addPlate();
    router.replace(workspaceHref(ws, { plate: id }), { scroll: false });
  }

  return (
    <div className={styles.page}>
      <WorkspaceHeader
        actions={
          nestHref ? (
            <LinkButton href={nestHref} size="sm">
              Nest
            </LinkButton>
          ) : undefined
        }
      />
      <TeamSettingsNotice teamId={ws.teamId} material={ws.category.material} />
      <div className={styles.split}>
        <MasterList selection={selection} onAddPlate={addPlate} />
        <MasterSelect selection={selection} onAddPlate={addPlate} />
        <section className={styles.detail} aria-label="Selected item">
          {selection.kind === "unplaced" ? <UnplacedView /> : <PlateDetail key={selection.plateId} plateId={selection.plateId} />}
        </section>
      </div>
    </div>
  );
}
