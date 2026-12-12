import type { Workspace } from "./WorkspaceProvider";

type Target = { plate: number } | { view: "unplaced" };

function base(ws: Pick<Workspace, "category" | "teamId">): string {
  return `/pc/${ws.category?.id ?? 0}/${ws.teamId}`;
}

/** The workspace with a plate (or the unplaced list) selected. */
export function workspaceHref(ws: Pick<Workspace, "category" | "teamId">, target: Target): string {
  return "plate" in target ? `${base(ws)}?plate=${target.plate}` : `${base(ws)}?view=unplaced`;
}

export function plateStepHref(
  ws: Pick<Workspace, "category" | "teamId">,
  plateId: number,
  step: "cam" | "arrangement",
  arrangeJobId?: number
): string {
  const query = arrangeJobId ? `?arrange=${arrangeJobId}` : "";
  return `${base(ws)}/plates/${plateId}/${step}${query}`;
}
