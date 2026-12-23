import { z } from "zod";
import type { Problem, SheetTool } from "@/lib/machining/choices";

/**
 * The shared nest page's saved state, as the browser and server exchange it.
 * A material's settings live in `part_categories.nest`; each sheet that has
 * parts on it is a plate whose `plates.nest` holds its own settings. Empty
 * sheets are never saved: they live only in the browser that made them.
 */

const Count = z.number().int().positive().max(100000);
/** Part id → copies. */
export const NestCounts = z.record(z.string().regex(/^\d+$/), Count);
export type NestCounts = z.infer<typeof NestCounts>;

export const NestDefaults = z.object({
  /** Contour end mill (tool library id); null picks the material's suggested one. */
  mill_id: z.string().max(200).nullable(),
  edge: z.number().positive().max(100),
  /** Typed-in part spacing; null takes it from the end mill. */
  spacing: z.number().positive().max(2).nullable(),
});
export type NestDefaults = z.infer<typeof NestDefaults>;
export const DEFAULT_NEST_DEFAULTS: NestDefaults = { mill_id: null, edge: 0.5, spacing: null };

/** One placed part as the page draws it and the Runner gets it (inches, degrees). */
export const NestPlaced = z.object({
  key: z.string().max(200),
  partId: z.number().int().positive(),
  x: z.number(),
  y: z.number(),
  rotated: z.boolean(),
  length: z.number().nonnegative(),
  width: z.number().nonnegative(),
  angle: z.number(),
  tx: z.number(),
  ty: z.number(),
});
export type NestPlaced = z.infer<typeof NestPlaced>;

export const NestMargins = z.object({ edge: z.number().positive().max(100), spacing: z.number().positive().max(2) });
export type NestMargins = z.infer<typeof NestMargins>;

/** A sheet's own settings, as edited on the page. */
export const NestSheetEdit = z.object({
  /** Set once the sheet is saved. */
  plate_id: z.number().int().positive().optional(),
  /** Stable id from the browser that made the sheet; part of its layout's signature. */
  key: z.string().min(1).max(64),
  length: z.number().positive().max(1000),
  width: z.number().positive().max(1000),
  /** Fill: the nest adds parts; off keeps only pinned parts. */
  auto: z.boolean(),
  mill_id: z.string().max(200).nullable(),
  edge: z.number().positive().max(100).nullable(),
  spacing: z.number().positive().max(2).nullable(),
  /** Parts someone put on this sheet. */
  pins: NestCounts,
});
export type NestSheetEdit = z.infer<typeof NestSheetEdit>;

/** PUT /api/pc/{id}/nest: the whole nest as the editor sees it, sheets in order. */
export const NestEdit = z.object({
  /** The version this edit is based on; a newer saved version wins and is returned. */
  version: z.number().int().nonnegative(),
  defaults: NestDefaults,
  held: NestCounts,
  /** Subsystem stacks, first nested first. */
  group_order: z.array(z.string().max(300)).max(500),
  sheets: z.array(NestSheetEdit).max(200),
});
export type NestEdit = z.infer<typeof NestEdit>;

/** POST /api/pc/{id}/nest/layouts: finished sheet layouts to share. */
export const NestLayoutPost = z.object({
  entries: z
    .array(z.object({ plate_id: z.number().int().positive(), signature: z.string().min(8).max(100), settled: z.unknown() }))
    .min(1)
    .max(50),
});

/** POST /api/pc/{id}/nest/cam: lock a saved sheet's layout and send it to the Runner. Tool fields as for plate CAM jobs. */
export const NestCamPost = z.object({
  plate_id: z.number().int().positive(),
  margins: NestMargins,
  placed: z.array(NestPlaced).min(1).max(1000),
});

/** POST /api/pc/{id}/nest/unlock: let a sent sheet nest again; its parts go back to unplaced. */
export const NestUnlockPost = z.object({ plate_id: z.number().int().positive() });
const PickedTool = z.object({ tool_id: z.number().int().positive(), tool_guid: z.string().min(1).max(200) });
/** A choice for one hole or corner size on a part; null clears it (lib/machining/choices.ts). */
export const NestAnswer = z.object({
  part_id: z.number().int().positive(),
  key: z.string().regex(/^(hole|corner:(inside|outline)):\d+\.\d{3}$/),
  choice: z.union([
    z.object({ do: z.literal("drill"), tool: PickedTool }),
    z.object({ do: z.literal("relief"), tool: PickedTool }),
    z.object({ do: z.enum(["skip", "keep", "dogbone"]) }),
    z.null(),
  ]),
});
export type NestAnswer = z.infer<typeof NestAnswer>;

/**
 * POST /api/pc/{id}/nest/decide: one answer, or several saved together
 * (the page's Save & start CAM). All are checked before any is saved.
 */
export const NestDecidePost = z.union([NestAnswer, z.object({ answers: z.array(NestAnswer).min(1).max(500) })]);

export interface NestJobState {
  id: number;
  status: "queued" | "running" | "done" | "failed";
  message: string | null;
  /**
   * CAM still going: how long it usually takes for this many parts, and how
   * long it has been going, in seconds (both from the server's clock).
   */
  eta?: { expected: number; elapsed: number };
}

/** A finished layout and the signature of what it was nested from. */
export interface NestLayout {
  signature: string;
  settled: unknown;
}

/** A sheet's layout fixed when it was sent to CAM. */
export interface NestLocked {
  at: string;
  margins: NestMargins;
  counts: NestCounts;
  placed: NestPlaced[];
}

export interface NestSheetDoc extends NestSheetEdit {
  plate_id: number;
  name: string;
  /** "api": a plate someone added by API, kept at its own size. */
  origin: "nest" | "api";
  /** The shared finished layout and the signature of what it was nested from. */
  layout: NestLayout | null;
  /**
   * The sheet's earlier layouts, newest first. When a change is undone (a sheet
   * unlocked again, say) the nest finds its old layout here instead of
   * nesting it afresh. Missing from servers before this was added.
   */
  layouts?: NestLayout[];
  locked: NestLocked | null;
  /** CAM asked for; it's queued once the Runner approves the layout. */
  camRequested: boolean;
  arrange: NestJobState | null;
  camJob: NestJobState | null;
  /**
   * Holes and corners the sheet's tools can't cut as drawn that still need a
   * choice, and the drills one may pick: CAM waits until each is answered.
   * Missing from servers before this was added, and when nothing is open.
   */
  decisions?: NestDecisions;
}

export interface NestDecisions {
  open: Problem[];
  drills: SheetTool[];
}

export interface NestDoc {
  version: number;
  /** Changes whenever anything shown changes, job states included. */
  rev: string;
  defaults: NestDefaults;
  held: NestCounts;
  group_order: string[];
  sheets: NestSheetDoc[];
  /** Copies of each part not yet on a plate sent to CAM (or any other plate): what the nest places. */
  available: Record<string, number>;
  /**
   * A new sheet's size: the largest every machine that cuts this material
   * takes (lib/nesting/sheetSize.ts). Missing from servers before machine sizes.
   */
  default_sheet?: { length: number; width: number };
}

/** Earlier layouts kept per sheet, besides the current one. */
const KEEP_LAYOUTS = 4;

/**
 * A sheet's nest with `entry` as its layout. A layout already saved for that
 * signature wins over the new one, so every browser ends up showing the same;
 * the one it replaces moves to the sheet's earlier layouts.
 */
export function withLayout<T extends { layout?: NestLayout | null; layouts?: NestLayout[] | null }>(nest: T, entry: NestLayout): T {
  if (nest.layout?.signature === entry.signature) return nest;
  const known = [nest.layout, ...(nest.layouts ?? [])].filter((l): l is NestLayout => !!l && typeof l.signature === "string");
  const layout = known.find((l) => l.signature === entry.signature) ?? entry;
  const layouts = known.filter((l) => l.signature !== entry.signature).slice(0, KEEP_LAYOUTS);
  return { ...nest, layout, layouts };
}
