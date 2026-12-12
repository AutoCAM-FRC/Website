/** CAM page for a box tube, keeping the subsystem filter so Cancel returns to the same list. */
export function tubeCamHref(tubeId: number, epic: string | null): string {
  return `/dashboard/boxtubes/${tubeId}/cam${epic ? `?epic=${encodeURIComponent(epic)}` : ""}`;
}

export function tubeListHref(epic: string | null): string {
  return epic ? `/dashboard/boxtubes?epic=${encodeURIComponent(epic)}` : "/dashboard/boxtubes";
}
