/**
 * The largest sheet each machine takes, and what that means for the nest's
 * default sheet. Sizes are in inches; a sheet fits either way round.
 */

export interface Size {
  length: number;
  width: number;
}

/** A machine as far as sheet size goes; no limit when either side is missing. */
export interface SheetLimited {
  name?: string;
  max_sheet_width?: number | null;
  max_sheet_length?: number | null;
}

/** The nest's sheet when no machine says otherwise. */
export const STANDARD_SHEET: Size = { length: 48, width: 24 };

const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

/** A machine's largest sheet, long side as length; null when it has no limit. */
export function sheetLimit(machine: SheetLimited): Size | null {
  const { max_sheet_width: w, max_sheet_length: l } = machine;
  if (!positive(w) || !positive(l)) return null;
  return { length: Math.max(w, l), width: Math.min(w, l) };
}

/** True when the sheet fits the machine, turned either way. */
export function fitsMachine(sheet: Size, machine: SheetLimited): boolean {
  const limit = sheetLimit(machine);
  if (!limit) return true;
  const long = Math.max(sheet.length, sheet.width);
  const short = Math.min(sheet.length, sheet.width);
  return long <= limit.length + 1e-6 && short <= limit.width + 1e-6;
}

/**
 * The default sheet for a material: the largest every machine that cuts it
 * takes, so a sheet can go to any of them. With no limits set, the standard
 * 24 × 48 (capped by any machine that is smaller).
 */
export function defaultSheetFor(machines: SheetLimited[]): Size {
  let length = STANDARD_SHEET.length;
  let width = STANDARD_SHEET.width;
  for (const m of machines) {
    const limit = sheetLimit(m);
    if (!limit) continue;
    length = Math.min(length, limit.length);
    width = Math.min(width, limit.width);
  }
  return { length, width };
}

/** "24 × 36 in". */
export const sheetSizeLabel = (s: Size) => `${Number(s.width.toFixed(3))} × ${Number(s.length.toFixed(3))} in`;

/** Why a sheet can't go to a machine, or null when it can. */
export function tooBigFor(sheet: Size, machine: SheetLimited): string | null {
  if (fitsMachine(sheet, machine)) return null;
  const limit = sheetLimit(machine)!;
  return `${machine.name ?? "This machine"} takes sheets up to ${sheetSizeLabel(limit)}; this sheet is ${sheetSizeLabel(sheet)}.`;
}
