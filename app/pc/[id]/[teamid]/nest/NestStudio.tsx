"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Eraser,
  PaintBucket,
  Plus,
  Settings2,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  CUTTER_CLEARANCE,
  DEFAULT_MARGINS,
  planRun,
  sumCounts,
  type Counts,
  type Margins,
  type NestPart,
  type PlacedPart,
  type RunSheet,
  type SheetSize,
} from "./engine";
import { NumberField, PartFlags, PartThumb, SheetView } from "./shared";
import {
  diameterLabel,
  spacingFor,
  suggestedMill,
  useEndMills,
  type EndMill,
} from "./tools";
import { groupOrder, splitEpic, useGroups, type PartGroup } from "./groups";
import { asSettled, shareSettled, useNestPlan } from "./useNestPlan";
import { useSharedNest, type NestState } from "./useSharedNest";
import {
  DeleteSheetDialog,
  deleteSheetBody,
  SheetCamButton,
  SheetCamPanel,
  SheetJobBar,
  isWorking,
  useDownloaded,
  type CamSelection,
  type ToolWarning,
} from "./SheetCam";
import { useCamSetup } from "../workspace/useCamSetup";
import type { NestSheetEdit, NestCounts } from "@/lib/nesting/nestDoc";
import { locate } from "@/lib/machining/locate";
import type { Problem } from "@/lib/machining/choices";
import styles from "./studio.module.css";
import { randomUUID } from "@/lib/uuid";

interface StudioSheet extends SheetSize {
  key: string;
  auto: boolean;
  /** Contour end mill for this sheet; null uses the material default. */
  millId: string | null;
  /** This sheet's edge margin; null uses the material default. */
  edge: number | null;
  /** This sheet's part spacing; null takes it from the default or the sheet's end mill. */
  spacing: number | null;
}

interface Defaults {
  millId: string | null;
  edge: number;
  /** Typed-in part spacing; null takes it from the end mill. */
  spacing: number | null;
}

type DragItem =
  | { kind: "part"; partId: number; from: string }
  | { kind: "group"; groupId: string };
type DropTarget =
  | { kind: "sheet"; key: string }
  /** Over a stack; `after`: below its middle, so a dropped stack goes after it. */
  | { kind: "group"; groupId: string; after: boolean }
  | { kind: "tray" };
interface Drag {
  item: DragItem;
  x: number;
  y: number;
  over: DropTarget | null;
}

/** Copies of one part picked up from a stack, following the cursor. */
interface Hand {
  partId: number;
  count: number;
  x: number;
  y: number;
  /** Sheet under the cursor. */
  over: string | null;
}

/** A sheet key no one else will pick: sheets are shared, so keys come from many browsers. */
const randomKey = () => `s${randomUUID().replace(/-/g, "").slice(0, 10)}`;

/** A new sheet at a size. */
const newSheet = (size: SheetSize): StudioSheet => {
  return {
    key: randomKey(),
    length: size.length,
    width: size.width,
    auto: true,
    millId: null,
    edge: null,
    spacing: null,
  };
};
const DRAG_THRESHOLD = 4;
/** The old first-time hint's flag; the hint is gone, so it's removed on load. */
const OLD_HINT_KEY = "autocam:nest-hand-hint";

// ── The shared nest, as the studio edits it ─────────────────────────────────

/** A new sheet's size until the server says what this material's machines take. */
const STANDARD: SheetSize = { length: 48, width: 24 };

const toStudio = (s: NestSheetEdit): StudioSheet => ({
  key: s.key,
  length: s.length,
  width: s.width,
  auto: s.auto,
  millId: s.mill_id,
  edge: s.edge,
  spacing: s.spacing,
});

/** Counts as saved: whole positive numbers only. */
function cleanCounts(counts: Counts | undefined): NestCounts {
  const out: NestCounts = {};
  for (const [id, n] of Object.entries(counts ?? {}))
    if (Number.isInteger(n) && n > 0) out[id] = n;
  return out;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Empty sheets stay in this browser; a sheet with pinned parts is saved, and
 * so is every sheet before it, so the order holds.
 */
function promotePinned(state: NestState): NestState {
  const last = state.local.findLastIndex((s) => Object.keys(s.pins).length > 0);
  if (last < 0) return state;
  return {
    ...state,
    edit: { ...state.edit, sheets: [...state.edit.sheets, ...state.local.slice(0, last + 1)] },
    local: state.local.slice(last + 1),
  };
}

// ── Small pieces ─────────────────────────────────────────────────────────────

function Popover({
  open,
  onClose,
  children,
  align = "left",
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "left" | "right";
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.parentElement?.contains(e.target as Node))
        onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      className={`${styles.popover} ${align === "right" ? styles.popoverRight : ""} ${className}`}
      role="dialog"
    >
      {children}
    </div>
  );
}

/** End mills for one sheet. The star marks (and sets) the material default; `onDefault` null hides it. */
function MillPicker({
  mills,
  value,
  defaultId,
  onPick,
  onDefault,
}: {
  mills: EndMill[];
  value: string | null;
  defaultId: string | null;
  onPick: (id: string) => void;
  onDefault: ((id: string) => void) | null;
}) {
  return (
    <ul className={styles.millList} role="listbox">
      {mills.map((mill) => {
        const isDefault = mill.id === defaultId;
        return (
          <li key={mill.id} className={styles.millItem}>
            <button
              type="button"
              role="option"
              aria-selected={value === mill.id}
              className={styles.millRow}
              onClick={() => onPick(mill.id)}
              title={`${mill.name} · ${mill.libraries.join(", ")}`}
            >
              <span className={styles.millDia}>
                {diameterLabel(mill.diameter)}
              </span>
              <span className={styles.millName}>{mill.name}</span>
            </button>
            {onDefault ? (
              <button
                type="button"
                className={`${styles.starButton} ${isDefault ? styles.starOn : ""}`}
                aria-pressed={isDefault}
                aria-label={
                  isDefault
                    ? "Default for this material"
                    : "Make default for this material"
                }
                title={isDefault ? "Default for this material" : "Make default"}
                onClick={() => onDefault(mill.id)}
              >
                <Star size={13} />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function SizeInputs({
  size,
  onChange,
}: {
  size: SheetSize;
  onChange: (size: SheetSize) => void;
}) {
  const [draft, setDraft] = useState<{ width?: string; length?: string }>({});
  const field = (key: "width" | "length", label: string) => (
    <input
      aria-label={label}
      className={styles.sizeInput}
      type="number"
      inputMode="decimal"
      min={1}
      step={0.5}
      value={draft[key] ?? String(size[key])}
      onChange={(e) => {
        setDraft((d) => ({ ...d, [key]: e.target.value }));
        const n = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(n) && n >= 1)
          onChange({ ...size, [key]: n });
      }}
      onBlur={() => setDraft((d) => ({ ...d, [key]: undefined }))}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
  return (
    <span className={styles.sizeInputs}>
      {field("width", "Sheet width")}
      <span aria-hidden>×</span>
      {field("length", "Sheet length")}
    </span>
  );
}

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** The shared name a sheet's card and its full-size view zoom between. */
const ZOOM_NAME = "nest-sheet-zoom";

// ── The studio ───────────────────────────────────────────────────────────────

export function NestStudio({
  parts: allParts,
  categoryId,
  teamId,
  material,
  epics,
  header,
  live,
}: {
  parts: NestPart[];
  /** Shared with everyone and saved; off for demos, which stay in this browser. */
  live: boolean;
  /** Each part's epic (its subsystem), by part id. */
  epics: Map<number, string>;
  categoryId: number;
  teamId: string | number;
  material: string;
  /**
   * The page header; NestStudio hands it the sheet buttons for its right side,
   * and inside a sheet, a check for its back link (it may hold the click to ask first).
   */
  header: (actions: ReactNode, onBack?: (e: ReactMouseEvent<HTMLAnchorElement>) => void) => ReactNode;
}) {
  const nest = useSharedNest(categoryId, live);
  // New sheets fit every machine that cuts this material (lib/nesting/sheetSize.ts).
  const STARTER: SheetSize = nest.defaultSheet ?? STANDARD;
  const [starterKey] = useState(randomKey);
  const { edit, saved, change } = nest;
  // Live, the nest places what isn't on a plate yet; it changes as others send sheets to CAM.
  // A part the server no longer lists was deleted (all made, its sheet deleted as cut): nothing to place.
  const availableKey = live && nest.available ? JSON.stringify(nest.available) : "";
  const parts = useMemo(() => {
    if (!availableKey) return allParts;
    const available = JSON.parse(availableKey) as Record<string, number>;
    return allParts.map((p) => ({ ...p, demand: Math.max(0, available[p.id] ?? 0) }));
  }, [allParts, availableKey]);
  const byId = useMemo(() => new Map(parts.map((p) => [p.id, p])), [parts]);
  const {
    mills,
    loading: millsLoading,
    error: millsError,
  } = useEndMills(teamId, material);
  const defaults: Defaults = {
    millId: edit.defaults.mill_id,
    edge: edit.defaults.edge,
    spacing: edit.defaults.spacing,
  };
  const setDefaults = (next: Defaults) =>
    change((st) => ({
      ...st,
      edit: { ...st.edit, defaults: { mill_id: next.millId, edge: next.edge, spacing: next.spacing } },
    }));
  const setGroupOrder = useCallback(
    (group_order: string[]) => change((st) => ({ ...st, edit: { ...st.edit, group_order } })),
    [change],
  );
  // Parts already on plates (every copy assigned) have nothing to nest: no stack for them.
  const nestable = useMemo(() => parts.filter((p) => p.demand > 0), [parts]);
  const { groups, moveGroup } = useGroups(nestable, epics, edit.group_order, setGroupOrder);
  const millsById = useMemo(
    () => new Map(mills.map((m) => [m.id, m])),
    [mills],
  );
  const defaultMill =
    (defaults.millId ? millsById.get(defaults.millId) : null) ??
    suggestedMill(mills);
  const millSpacing = defaultMill
    ? spacingFor(defaultMill)
    : DEFAULT_MARGINS.spacing;
  const defaultSpacing = defaults.spacing ?? millSpacing;

  // Saved sheets first, then this browser's empty ones; a starter sheet until the nest has any.
  const starter: NestSheetEdit = {
    key: starterKey,
    ...STARTER,
    auto: true,
    mill_id: null,
    edge: null,
    spacing: null,
    pins: {},
  };
  const localOf = (st: NestState) =>
    st.local.length || st.touched || st.edit.sheets.length ? st.local : [starter];
  const shown: NestSheetEdit[] = [...edit.sheets, ...localOf(nest)];
  const lockedOf = (key: string) => saved.get(key)?.locked ?? null;
  const sheets: StudioSheet[] = shown.map(toStudio);
  const open_ = shown.filter((s) => !lockedOf(s.key));
  const pins: Record<string, Counts> = Object.fromEntries(
    open_.map((s) => [s.key, s.pins as unknown as Counts]),
  );
  const held = edit.held as unknown as Counts;

  /** Change the sheets as one list; saved ones stay saved, new ones start in this browser. */
  const setSheets = (fn: (all: StudioSheet[]) => StudioSheet[]) =>
    change((st) => {
      const all = [...st.edit.sheets, ...localOf(st)];
      const before = new Map(all.map((s) => [s.key, s]));
      const savedKeys = new Set(st.edit.sheets.map((s) => s.key));
      const merge = (s: StudioSheet): NestSheetEdit => ({
        ...(before.get(s.key) ?? { pins: {} }),
        key: s.key,
        length: s.length,
        width: s.width,
        auto: s.auto,
        mill_id: s.millId,
        edge: s.edge,
        spacing: s.spacing,
      });
      const next = fn(all.map(toStudio));
      const kept = next.filter((s) => savedKeys.has(s.key)).map(merge);
      return promotePinned({
        edit: sameJson(kept, st.edit.sheets) ? st.edit : { ...st.edit, sheets: kept },
        local: next.filter((s) => !savedKeys.has(s.key)).map(merge),
        touched: true,
      });
    });
  const setPins = (next: Record<string, Counts>) =>
    change((st) => {
      const withPins = (s: NestSheetEdit) =>
        s.key in next ? { ...s, pins: cleanCounts(next[s.key]) } : s;
      const sheets = st.edit.sheets.map(withPins);
      return promotePinned({
        edit: sameJson(sheets, st.edit.sheets) ? st.edit : { ...st.edit, sheets },
        local: localOf(st).map(withPins),
        touched: st.touched || localOf(st) !== st.local,
      });
    });
  const setHeld = (next: Counts) =>
    change((st) => ({ ...st, edit: { ...st.edit, held: cleanCounts(next) } }));
  const [hover, setHover] = useState<number | null>(null);
  // The decision question under the pointer or focus, shown on the open sheet.
  const [pointAt, setPointAt] = useState<Problem | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [bump, setBump] = useState<{
    id: string;
    n: number;
    message: string;
    ok: boolean;
  } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  /** Open stacks: their parts show under their names in the palette. */
  const [open, setOpen] = useState<string[]>([]);
  const [hand, setHand] = useState<Hand | null>(null);
  useEffect(() => window.localStorage.removeItem(OLD_HINT_KEY), []);

  // Always by subsystem: each epic's parts (biggest first) before the next epic's, in stack order.
  const order = groupOrder(groups);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const millFor = (sheet: StudioSheet) =>
    sheet.millId ? (millsById.get(sheet.millId) ?? defaultMill) : defaultMill;
  /** The spacing a sheet gets unless it sets its own: from its own end mill, or the default. */
  const baseSpacing = (sheet: StudioSheet) => {
    const mill = sheet.millId ? millsById.get(sheet.millId) : null;
    return mill ? spacingFor(mill) : defaultSpacing;
  };
  const marginsFor = (sheet: StudioSheet): Margins => ({
    edge: sheet.edge ?? defaults.edge,
    spacing: sheet.spacing ?? baseSpacing(sheet),
  });
  /** What a sheet changes from the material defaults. */
  const overridesOf = (sheet: StudioSheet) => {
    const mill = sheet.millId !== null && sheet.millId !== defaultMill?.id;
    const edge = sheet.edge !== null && sheet.edge !== defaults.edge;
    const spacing =
      sheet.spacing !== null && sheet.spacing !== baseSpacing(sheet);
    return { mill, edge, spacing, any: mill || edge || spacing };
  };
  const runSheets: RunSheet[] = open_.map(toStudio).map((s) => ({
    key: s.key,
    length: s.length,
    width: s.width,
    auto: s.auto,
    margins: marginsFor(s),
  }));
  // The quick nest at once, then tighter layouts slide in for about a second.
  // `statuses`: each sheet's own state (nested, nesting, waiting or empty).
  const { plan, optimizing, statuses, settled, runKeys } = useNestPlan({
    parts,
    order,
    sheets: runSheets,
    pins,
    held,
  });

  const want = (id: number) =>
    Math.max(0, (byId.get(id)?.demand ?? 0) - (held[id] ?? 0));
  const placedOf = (id: number) =>
    plan.sheets.reduce((n, s) => n + (s.counts[id] ?? 0), 0);
  /** Each open sheet's place in the run, by key. */
  const runIndex = new Map(open_.map((s, i) => [s.key, i]));
  const pinnedTotal = (id: number) =>
    Object.values(pins).reduce((n, c) => n + (c[id] ?? 0), 0);
  const leftoverTotal = sumCounts(plan.leftover);
  const sheetName = (key: string) =>
    `Sheet ${sheets.findIndex((s) => s.key === key) + 1}`;

  const shake = (id: string, message: string, ok = false) =>
    setBump((prev) => ({ id, n: (prev?.n ?? 0) + 1, message, ok }));
  useEffect(() => {
    if (!bump) return;
    const t = window.setTimeout(() => setBump(null), 2200);
    return () => window.clearTimeout(t);
  }, [bump]);

  // ── Sharing the nest ──

  const ready = !live || nest.rev !== null;
  /** Each open sheet's layout as nested now, by key: what CAM gets. */
  const resultOf = (key: string) => {
    const i = runIndex.get(key);
    return i === undefined ? null : (plan.sheets[i] ?? null);
  };

  // Layouts someone else finished win: every viewer shows (and cuts) the same one.
  // Earlier layouts too, so undoing a change (unlocking a sheet) brings them back.
  const sharedLayouts = shown
    .map((s) => saved.get(s.key))
    .filter((d) => d && !d.locked)
    .flatMap((d) => [d!.layout, ...(d!.layouts ?? [])])
    .filter((l) => !!l)
    .map((l) => l!.settled);
  const sharedJson = live ? JSON.stringify(sharedLayouts) : "[]";
  useEffect(() => {
    const sheets = (JSON.parse(sharedJson) as unknown[]).map(asSettled).filter((s) => s !== null);
    if (sheets.length) shareSettled(sheets);
  }, [sharedJson]);

  // And the layouts this browser finished go to everyone.
  useEffect(() => {
    if (!live || optimizing || !settled) return;
    const entries = [];
    for (let i = 0; i < Math.min(settled.length, runKeys.length); i++) {
      const doc = saved.get(runKeys[i]);
      if (!doc || doc.locked || doc.layout?.signature === settled[i].signature) continue;
      entries.push({ plate_id: doc.plate_id, signature: settled[i].signature, settled: settled[i] });
    }
    if (entries.length) nest.shareLayouts(entries);
  });

  // A sheet is saved once the nest puts parts on it, and goes back to this browser when it's empty again.
  const trailingEmpty = (() => {
    let n = 0;
    for (let i = edit.sheets.length - 1; i >= 0; i--) {
      const s = edit.sheets[i];
      const doc = saved.get(s.key);
      const r = resultOf(s.key);
      if (!doc || doc.locked || doc.origin !== "nest" || Object.keys(s.pins).length || !r || r.placed.length) break;
      n++;
    }
    return n;
  })();
  const lastFilledLocal = localOf(nest).findLastIndex((s) => (resultOf(s.key)?.placed.length ?? 0) > 0);
  const moveKey = optimizing || !ready ? "" : `${trailingEmpty}:${lastFilledLocal}`;
  useEffect(() => {
    if (!moveKey) return;
    const [demote, promote] = moveKey.split(":").map(Number);
    if (promote >= 0)
      change((st) => {
        const all = localOf(st);
        return {
          edit: { ...st.edit, sheets: [...st.edit.sheets, ...all.slice(0, promote + 1)] },
          local: all.slice(promote + 1),
          touched: true,
        };
      });
    else if (demote > 0)
      change((st) => ({
        edit: { ...st.edit, sheets: st.edit.sheets.slice(0, -demote) },
        local: [...st.edit.sheets.slice(-demote).map((s) => ({ ...s, plate_id: undefined })), ...st.local],
        touched: true,
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey]);

  const cam = useCamSetup(String(teamId), material);
  const sendToCam = async (key: string, selection: CamSelection) => {
    const doc = saved.get(key);
    const result = resultOf(key);
    if (!doc || !result) throw new Error("Save this sheet first.");
    await nest.act("cam", {
      plate_id: doc.plate_id,
      margins: result.sheet.margins,
      placed: result.placed.map(({ key, partId, x, y, rotated, length, width, angle, tx, ty }) => ({
        key, partId, x, y, rotated, length, width, angle, tx, ty,
      })),
      ...selection,
    });
  };
  const camBlocker = (key: string): string | null => {
    if (!live) return "Demo: open the nest without ?x= to send sheets to CAM";
    const result = resultOf(key);
    if (!result || result.placed.length === 0) return "Put parts on this sheet first";
    if (statuses[runIndex.get(key)!] !== "nested") return "Wait for this sheet to finish nesting";
    if (sumCounts(result.pinnedOverflow)) return "Some pinned parts don’t fit this sheet";
    if (!saved.get(key) || nest.saving) return "Saving…";
    return null;
  };

  // ── Going into a sheet ──
  // CAM opens the sheet full size: its card zooms into the page (a view
  // transition) and back out. ?sheet=2 keeps it across reloads and Back.

  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** The card the zoom runs to or from: it alone carries the shared name. */
  const [zoomKey, setZoomKey] = useState<string | null>(null);
  const focusHeading = useRef<HTMLHeadingElement>(null);
  const pushed = useRef(false);
  const sheetsRef = useRef(sheets);
  const focusKeyRef = useRef(focusKey);
  // For the Back button's listener, which outlives renders.
  useLayoutEffect(() => {
    sheetsRef.current = sheets;
    focusKeyRef.current = focusKey;
  });

  const zoomTo = useCallback((next: string | null, card: string) => {
    const update = () => flushSync(() => setFocusKey(next));
    const settle = () => {
      setZoomKey(null);
      if (next) focusHeading.current?.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>(`[data-sheet="${CSS.escape(card)}"] [data-cam]`)?.focus({ preventScroll: true });
    };
    if (!document.startViewTransition) {
      update();
      settle();
      return;
    }
    flushSync(() => setZoomKey(card));
    document.startViewTransition(update).finished.finally(settle);
  }, []);

  const sheetUrl = (n: number | null) => {
    const url = new URL(window.location.href);
    if (n === null) url.searchParams.delete("sheet");
    else url.searchParams.set("sheet", String(n));
    return url.pathname + url.search + url.hash;
  };
  const openSheet = (key: string) => {
    const n = sheets.findIndex((s) => s.key === key) + 1;
    if (n === 0) return;
    setMenu(null);
    window.history.pushState(null, "", sheetUrl(n));
    pushed.current = true;
    zoomTo(key, key);
  };
  // Leaving a sheet whose CAM you downloaded: ask once whether it's cut and can be deleted.
  const router = useRouter();
  const leaveDoc = focusKey ? (saved.get(focusKey) ?? null) : null;
  const leaveJob = leaveDoc?.locked && leaveDoc.camJob?.status === "done" ? leaveDoc.camJob.id : null;
  const leaveDownloaded = useDownloaded(leaveJob);
  const [notNow, setNotNow] = useState<number[]>([]);
  /** Where you were going when asked: back to all sheets, or a link's address. */
  const [leaving, setLeaving] = useState<{ href: string | null } | null>(null);
  const askToLeave = leaveJob !== null && leaveDownloaded && !notNow.includes(leaveJob);
  const goOn = (to: { href: string | null }) => (to.href ? router.push(to.href) : exitSheet());
  /** Back to all sheets, asking first about a downloaded sheet that's still here. */
  function closeSheet() {
    if (askToLeave) setLeaving({ href: null });
    else exitSheet();
  }
  const onBackLink = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (!askToLeave || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    setLeaving({ href: e.currentTarget.href });
  };
  /** Out of the sheet, now. closeSheet asks first when it should. */
  function exitSheet() {
    if (!focusKey) return;
    // Back out the way we came in, so the browser's Back doesn't reopen it.
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", sheetUrl(null));
    zoomTo(null, focusKey);
  }
  useEffect(() => {
    const onPop = () => {
      const n = Number(new URLSearchParams(window.location.search).get("sheet"));
      const key = (n >= 1 && sheetsRef.current[n - 1]?.key) || null;
      const current = focusKeyRef.current;
      if (key === current) return;
      if (!key) pushed.current = false;
      zoomTo(key, key ?? current!);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [zoomTo]);
  // Opened from a link with ?sheet=2: go straight in once that sheet exists.
  const asked = useRef<number | null>(null);
  useEffect(() => {
    const n = Number(new URLSearchParams(window.location.search).get("sheet"));
    asked.current = n >= 1 ? n : null;
  }, []);
  useEffect(() => {
    const n = asked.current;
    // Live, wait for the shared sheets: until then there's only a placeholder.
    if (n === null || !ready || !sheets[n - 1]) return;
    asked.current = null;
    setFocusKey(sheets[n - 1].key);
  }, [sheets, ready]);
  // Closing the tab or reloading: the browser's own "Leave site?" is all it allows.
  useEffect(() => {
    if (!askToLeave) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [askToLeave]);
  useEffect(() => {
    if (!focusKey) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !leaving) closeSheet();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  /** Deleting a sheet sent to CAM takes a second click. */
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(null), 3000);
    return () => window.clearTimeout(t);
  }, [armed]);

  // ── Changing the run ──

  const updateSheet = (key: string, patch: Partial<StudioSheet>) =>
    setSheets((all) =>
      all.map((s) => (s.key === key ? { ...s, ...patch } : s)),
    );
  // Its pins go with it; a saved sheet's plate goes too, and its parts back to unplaced.
  const removeSheet = (key: string) =>
    setSheets((all) => all.filter((s) => s.key !== key));
  const addSheet = () =>
    setSheets((all) => [...all, newSheet(all.at(-1) ?? STARTER)]);
  const fitRest = () => {
    const size = sheets.at(-1) ?? STARTER;
    const open = open_.map(toStudio);
    let next = open;
    for (let i = 0; i < 20; i++) {
      const trial = [...next, newSheet(size)];
      const result = planRun({
        parts,
        order,
        sheets: trial.map((s) => ({ ...s, margins: marginsFor(s) })),
        pins,
        held,
      });
      if (result.sheets.at(-1)!.placed.length === 0) break;
      next = trial;
      if (sumCounts(result.leftover) === 0) break;
    }
    if (next === open) return shake("fit", "Nothing left fits a sheet this size");
    const added = next.slice(open.length);
    setSheets((all) => [...all, ...added]);
  };

  const setDefaultMill = (id: string) => {
    setDefaults({ ...defaults, millId: id, spacing: null });
    setSheets((all) =>
      all.map((s) => (s.millId === id ? { ...s, millId: null } : s)),
    );
  };
  // A sheet's own value that matches the default isn't kept as its own.
  const pickMill = (sheet: StudioSheet, id: string) =>
    updateSheet(sheet.key, { millId: id === defaultMill?.id ? null : id });
  const setEdge = (sheet: StudioSheet, edge: number | null) =>
    updateSheet(sheet.key, { edge: edge === defaults.edge ? null : edge });
  const setSpacing = (sheet: StudioSheet, spacing: number | null) =>
    updateSheet(sheet.key, {
      spacing: spacing === baseSpacing(sheet) ? null : spacing,
    });
  /** This sheet's edge and spacing become the material default; its own values go. */
  const makeDefault = (sheet: StudioSheet) => {
    const m = marginsFor(sheet);
    setDefaults({
      ...defaults,
      edge: m.edge,
      spacing: overridesOf(sheet).mill
        ? defaults.spacing
        : m.spacing === millSpacing
          ? null
          : m.spacing,
    });
    updateSheet(sheet.key, {
      edge: null,
      spacing: overridesOf(sheet).mill ? sheet.spacing : null,
    });
  };
  const fillSheet = (sheet: StudioSheet) =>
    updateSheet(sheet.key, { auto: true });
  /** Clear: the sheet stops filling and its pinned parts come off; only parts placed from now on go on it. */
  const clearSheet = (sheet: StudioSheet) => {
    updateSheet(sheet.key, { auto: false });
    setPins({ ...pins, [sheet.key]: {} });
  };

  /** Move one placed copy to another sheet, or send it back to its stack. */
  const moveOne = (
    partId: number,
    from: string,
    to: { kind: "sheet"; key: string } | { kind: "tray" },
  ) => {
    const part = byId.get(partId);
    if (!part?.outline) return;
    if (to.kind === "tray") {
      if ((pins[from]?.[partId] ?? 0) > 0) {
        setPins({
          ...pins,
          [from]: { ...pins[from], [partId]: pins[from][partId] - 1 },
        });
      } else {
        // A copy the fill put there: hold one back from the run.
        setHeld({
          ...held,
          [partId]: Math.min(part.demand, (held[partId] ?? 0) + 1),
        });
      }
      return;
    }
    if (to.key === from) return;
    const nextPins: Record<string, Counts> = { ...pins };
    if ((pins[from]?.[partId] ?? 0) > 0)
      nextPins[from] = { ...pins[from], [partId]: pins[from][partId] - 1 };
    nextPins[to.key] = {
      ...(nextPins[to.key] ?? {}),
      [partId]: (nextPins[to.key]?.[partId] ?? 0) + 1,
    };
    const trial = planRun({
      parts,
      order,
      sheets: runSheets,
      pins: nextPins,
      held,
    });
    const landed = trial.sheets.find((s) => s.sheet.key === to.key);
    if (!landed || (landed.pinnedOverflow[partId] ?? 0) > 0)
      return shake(`sheet:${to.key}`, "No room");
    setPins(nextPins);
  };

  /** Copies of a part not pinned anywhere yet. */
  const freeOf = (id: number) => Math.max(0, want(id) - pinnedTotal(id));
  /** Copies a hand can place: the free ones, then any held back. */
  const placeable = (id: number) => freeOf(id) + (held[id] ?? 0);
  const nonePlaceable = (id: number) =>
    want(id) > 0 ? `All ${want(id)} are pinned` : "None left to nest";

  /**
   * Pin more copies to one sheet. Copies with no room go back to the pool
   * (planRun's pinnedOverflow) and aren't kept as pins.
   */
  /** `held` with every copy in `add` past the free ones taken out. */
  const unheld = (add: Counts): Counts => {
    const next = { ...held };
    for (const [key, n] of Object.entries(add)) {
      const id = Number(key);
      next[id] = Math.max(0, (held[id] ?? 0) - Math.max(0, n - freeOf(id)));
    }
    return next;
  };
  const pinCounts = (sheetKey: string, add: Counts) => {
    const here: Counts = { ...(pins[sheetKey] ?? {}) };
    let added = 0;
    for (const [key, n] of Object.entries(add)) {
      if (n <= 0) continue;
      here[Number(key)] = (here[Number(key)] ?? 0) + n;
      added += n;
    }
    if (added === 0) return { added, missed: 0 };
    const trial = planRun({
      parts,
      order,
      sheets: runSheets,
      pins: { ...pins, [sheetKey]: here },
      held: unheld(add),
    });
    const overflow =
      trial.sheets.find((s) => s.sheet.key === sheetKey)?.pinnedOverflow ?? {};
    let missed = 0;
    for (const key of Object.keys(add)) {
      const id = Number(key);
      const n = Math.min(overflow[id] ?? 0, here[id] ?? 0);
      if (!n) continue;
      here[id] -= n;
      missed += n;
      if (here[id] === 0) delete here[id];
    }
    if (missed < added) {
      setPins({ ...pins, [sheetKey]: here });
      // Placing more than the free copies takes the rest out of held.
      let nextHeld: Counts | null = null;
      for (const key of Object.keys(add)) {
        const id = Number(key);
        const placedHere = (here[id] ?? 0) - (pins[sheetKey]?.[id] ?? 0);
        const fromHeld = Math.min(held[id] ?? 0, placedHere - freeOf(id));
        if (fromHeld > 0) {
          nextHeld ??= { ...held };
          nextHeld[id] = (held[id] ?? 0) - fromHeld;
        }
      }
      if (nextHeld) setHeld(nextHeld);
    }
    return { added, missed };
  };
  const report = (
    sheetKey: string,
    { added, missed }: { added: number; missed: number },
  ) =>
    missed >= added
      ? shake(`sheet:${sheetKey}`, "No room")
      : shake(
          `sheet:${sheetKey}`,
          missed
            ? `${added - missed} pinned · ${missed} didn’t fit`
            : `${added} pinned`,
          !missed,
        );

  /** Pin every still-needed copy of a group's parts to one sheet. */
  const dropGroup = (groupId: string, sheetKey: string) => {
    const group = groupById.get(groupId);
    if (!group) return;
    const add: Counts = {};
    for (const id of group.partIds)
      if (byId.get(id)?.outline && placeable(id) > 0) add[id] = placeable(id);
    if (sumCounts(add) === 0)
      return shake(
        `sheet:${sheetKey}`,
        `${splitEpic(group.name).label} is already pinned`,
      );
    report(sheetKey, pinCounts(sheetKey, add));
  };

  const unpinGroup = (groupId: string, sheetKey: string) => {
    const group = groupById.get(groupId);
    if (!group) return;
    const here = { ...(pins[sheetKey] ?? {}) };
    for (const id of group.partIds) delete here[id];
    setPins({ ...pins, [sheetKey]: here });
  };

  // ── Held stack: click a part to pick up its copies, click a sheet to place them ──

  const pickUp = (partId: number, x: number, y: number) => {
    if (!byId.get(partId)?.outline) return;
    const count = placeable(partId);
    if (count <= 0) return shake(`part:${partId}`, nonePlaceable(partId));
    setHand({ partId, count, x, y, over: null });
  };

  /** While holding: left-click a sheet places all, right-click places one; anywhere else puts them back. */
  const handDown = (e: PointerEvent) => {
    if (!hand) return;
    const el = e.target as Element | null;
    if (el?.closest("button, input, select, a, [role=dialog]")) return; // controls still work
    e.preventDefault();
    e.stopPropagation();
    const sheetEl = el?.closest<HTMLElement>("[data-drop-sheet]");
    if (sheetEl) {
      const key = sheetEl.dataset.dropSheet!;
      if (e.button === 2) {
        const result = pinCounts(key, { [hand.partId]: 1 });
        if (result.missed) return shake(`sheet:${key}`, "No room");
        setHand(hand.count > 1 ? { ...hand, count: hand.count - 1 } : null);
      } else if (e.button === 0) {
        report(
          key,
          pinCounts(key, {
            [hand.partId]: Math.min(hand.count, placeable(hand.partId)),
          }),
        );
        setHand(null);
      }
      return;
    }
    if (e.button !== 0) return;
    const tileEl = el?.closest<HTMLElement>("[data-tray-part]");
    if (tileEl && Number(tileEl.dataset.trayPart) !== hand.partId)
      return pickUp(Number(tileEl.dataset.trayPart), e.clientX, e.clientY);
    setHand(null);
  };

  const finishDrag = (item: DragItem, target: DropTarget) => {
    if (item.kind === "group") {
      if (target.kind === "sheet") return dropGroup(item.groupId, target.key);
      if (
        target.kind !== "group" ||
        !groupById.has(target.groupId) ||
        target.groupId === item.groupId
      )
        return;
      // Reorder the stacks: that order is the priority.
      const ids = groups.map((g) => g.id).filter((id) => id !== item.groupId);
      return moveGroup(
        item.groupId,
        target.after
          ? (ids[ids.indexOf(target.groupId) + 1] ?? null)
          : target.groupId,
      );
    }
    const { partId, from } = item;
    if (from === "tray") {
      // Dragging one part off its stack places one copy.
      if (target.kind !== "sheet") return;
      if (placeable(partId) <= 0)
        return shake(`sheet:${target.key}`, nonePlaceable(partId));
      return report(target.key, pinCounts(target.key, { [partId]: 1 }));
    }
    // A placed copy: onto another sheet, or anywhere else sends it back.
    moveOne(partId, from, target.kind === "sheet" ? target : { kind: "tray" });
  };

  // ── Dragging ──

  const pending = useRef<{
    item: DragItem;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  // Window listeners outlive a render; they read the latest handlers from here.
  const handlers = useRef({ finishDrag, pickUp, handDown });
  useLayoutEffect(() => {
    handlers.current = { finishDrag, pickUp, handDown };
  });

  const targetAt = (x: number, y: number): DropTarget | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const sheet = el?.closest<HTMLElement>("[data-drop-sheet]");
    if (sheet) return { kind: "sheet", key: sheet.dataset.dropSheet! };
    const group = el?.closest<HTMLElement>("[data-drop-group]");
    if (group) {
      const r = group.getBoundingClientRect();
      // An open stack is tall: its middle is its name row's.
      const after = y > r.top + Math.min(r.height, 44) / 2;
      return { kind: "group", groupId: group.dataset.dropGroup!, after };
    }
    if (el?.closest("[data-drop-tray]")) return { kind: "tray" };
    return null;
  };

  const justDragged = useRef(false);
  /** `onTap` runs when the pointer comes up without having moved. */
  const startDrag = (
    item: DragItem,
    e: ReactPointerEvent,
    onTap?: (ev: PointerEvent) => void,
  ) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    pending.current = { item, x: e.clientX, y: e.clientY, active: false };
    const move = (ev: PointerEvent) => {
      const p = pending.current;
      if (!p) return;
      if (
        !p.active &&
        Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < DRAG_THRESHOLD
      )
        return;
      p.active = true;
      setDrag({
        item: p.item,
        x: ev.clientX,
        y: ev.clientY,
        over: targetAt(ev.clientX, ev.clientY),
      });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      const p = pending.current;
      pending.current = null;
      setDrag(null);
      if (p && !p.active && ev.type === "pointerup") onTap?.(ev);
      if (!p?.active || ev.type === "pointercancel") return;
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 0);
      const target = targetAt(ev.clientX, ev.clientY);
      if (target) handlers.current.finishDrag(p.item, target);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const holding = hand !== null;
  useEffect(() => {
    if (!holding) return;
    const move = (e: PointerEvent) => {
      const el = document.elementFromPoint(
        e.clientX,
        e.clientY,
      ) as HTMLElement | null;
      const over =
        el?.closest<HTMLElement>("[data-drop-sheet]")?.dataset.dropSheet ??
        null;
      setHand((h) => (h ? { ...h, x: e.clientX, y: e.clientY, over } : h));
    };
    const down = (e: PointerEvent) => handlers.current.handDown(e);
    const menu = (e: MouseEvent) => e.preventDefault();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // put the parts back, leave the stack open
      setHand(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("contextmenu", menu, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("contextmenu", menu, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [holding]);

  // ── Drag feedback ──

  const over = drag?.over ?? null;
  const draggingPart = drag?.item.kind === "part" ? drag.item : null;
  const draggingGroup = drag?.item.kind === "group" ? drag.item.groupId : null;
  /** Insert marker on a stack being reordered. */
  const markGroup = (id: string) =>
    draggingGroup &&
    draggingGroup !== id &&
    over?.kind === "group" &&
    over.groupId === id
      ? over.after
        ? styles.markBelow
        : styles.markAbove
      : "";

  // ── Opening and closing stacks ──

  const isOpen = (id: string) => open.includes(id);
  const toggle = (id: string) =>
    setOpen(isOpen(id) ? open.filter((o) => o !== id) : [...open, id]);
  const anyOpen = open.length > 0;
  useEffect(() => {
    if (!anyOpen) return;
    // The parts sit in the page, not over it: only Esc (or the stack again) puts them away.
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement))
        setOpen([]);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [anyOpen]);

  // ── Stack pieces ──

  /** Copies of a part still in the palette: on no sheet yet, kept-out ones included. */
  const leftOf = (id: number) =>
    Math.max(0, (byId.get(id)?.demand ?? 0) - placedOf(id));
  const groupCount = (group: PartGroup) => {
    let left = 0;
    let total = 0;
    for (const id of group.partIds) {
      left += leftOf(id);
      total += byId.get(id)?.demand ?? 0;
    }
    return { left, total };
  };

  /** How many are still here to drag onto a sheet. */
  const count = (left: number, total: number) => (
    <span
      className={`${styles.count} ${total > 0 && left === 0 ? styles.countDone : ""}`}
      title={left === 0 ? "All on sheets" : `${left} still to place on a sheet`}
    >
      {left} left
    </span>
  );

  const partsOf = (ids: number[]) =>
    ids.map((id) => byId.get(id)).filter((p): p is NestPart => Boolean(p));

  /** Up to three parts fanned out: the stack, closed. */
  const fan = (group: PartGroup, size: number) => (
    <span
      className={styles.fan}
      style={{ ["--fan" as string]: `${size}px` }}
      aria-hidden
    >
      {partsOf(group.partIds)
        .slice(0, 3)
        .map((p, i) => (
          <span
            key={p.id}
            className={styles.fanCard}
            style={{ ["--i" as string]: i, zIndex: 3 - i }}
          >
            <PartThumb part={p} size={size - 6} />
          </span>
        ))}
    </span>
  );

  /** Click toggles open; drag takes the whole stack. */
  const stackHandlers = (group: PartGroup) => ({
    role: "button",
    tabIndex: 0,
    "aria-expanded": isOpen(group.id),
    onPointerDown: (e: ReactPointerEvent) =>
      startDrag({ kind: "group", groupId: group.id }, e),
    onClick: () => !justDragged.current && toggle(group.id),
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle(group.id);
      }
    },
  });

  const heldButton = (part: NestPart) =>
    held[part.id] ? (
      <button
        type="button"
        className={styles.heldButton}
        onPointerDown={stop}
        onClick={() => setHeld({ ...held, [part.id]: held[part.id] - 1 })}
        title="You took this off a sheet, so the auto-nest leaves it out. Click to let it place one again."
      >
        {held[part.id]} kept out
      </button>
    ) : null;

  const tile = (part: NestPart) => {
    const left = leftOf(part.id);
    const { code, label } = splitEpic(part.name);
    return (
      <li
        key={part.id}
        data-tray-part={part.id}
        className={`${styles.tile} ${part.demand > 0 && left === 0 ? styles.tileDone : ""} ${hover === part.id ? styles.tileHot : ""} ${(draggingPart?.partId === part.id && draggingPart.from === "tray") || hand?.partId === part.id ? styles.lifted : ""} ${bump?.id === `part:${part.id}` ? styles.shake : ""} ${!part.outline ? styles.tileDisabled : ""}`}
        onPointerDown={(e) =>
          part.outline &&
          startDrag({ kind: "part", partId: part.id, from: "tray" }, e, (ev) =>
            handlers.current.pickUp(part.id, ev.clientX, ev.clientY),
          )
        }
        onPointerEnter={() => setHover(part.id)}
        onPointerLeave={() => setHover(null)}
        title={`${part.name}\nClick to pick up · drag to place one`}
      >
        <span className={styles.tileThumb}>
          <PartThumb part={part} size={52} />
        </span>
        <span className={styles.tileName}>{label}</span>
        <span className={styles.tileMeta}>
          {count(left, part.demand)}
          {code ? <span className={styles.tileCode}>{code}</span> : null}
          <PartFlags part={part} />
          {heldButton(part)}
        </span>
      </li>
    );
  };

  const tiles = (group: PartGroup) => (
    <ol className={styles.tiles}>
      {partsOf(group.partIds).map(tile)}
      {group.partIds.length === 0 ? <li className={styles.emptyTile} /> : null}
    </ol>
  );

  /** One stack in the palette: its name row, and its parts under it when open. */
  const stack = (group: PartGroup) => {
    const { left, total } = groupCount(group);
    const opened = isOpen(group.id);
    return (
      <li
        key={group.id}
        data-drop-group={group.id}
        className={`${styles.stackItem} ${draggingGroup === group.id ? styles.lifted : ""} ${markGroup(group.id)}`}
      >
        <div
          className={`${styles.stack} ${opened ? styles.stackOpen : ""}`}
          {...stackHandlers(group)}
          title={`${group.name}\n${opened ? "Click to close" : "Click to open"} · drag onto a sheet to pin it all`}
        >
          {fan(group, 30)}
          <span className={styles.stackLabel}>
            {splitEpic(group.name).label}
          </span>
          {count(left, total)}
          <ChevronDown size={14} className={styles.chevron} />
        </div>
        {/* Always there, so opening and closing can animate its height. */}
        <div
          className={`${styles.drawer} ${opened ? styles.drawerOpen : ""}`}
          inert={!opened}
        >
          <div className={styles.drawerInner}>{tiles(group)}</div>
        </div>
      </li>
    );
  };

  const dragging = drag !== null;
  const trayOver =
    draggingPart &&
    draggingPart.from !== "tray" &&
    over &&
    over.kind !== "sheet"
      ? styles.trayOver
      : "";

  // ── Sheets ──

  const noMills = millsLoading ? null : millsError ? (
    <p className={styles.note}>{millsError}</p>
  ) : mills.length === 0 ? (
    <p className={styles.note}>
      No end mills for {material} in your tool libraries.
    </p>
  ) : null;

  /** End mill, edge and spacing for one sheet: the popover of styles 1 and 3. */
  const toolPanel = (sheet: StudioSheet) => {
    const mill = millFor(sheet);
    const own = overridesOf(sheet);
    const m = marginsFor(sheet);
    const reset = (on: boolean, to: number, clear: () => void) =>
      on ? (
        <button type="button" className={styles.linkButton} onClick={clear}>
          <span className={styles.ownDot} aria-hidden /> Reset to {to}
        </button>
      ) : undefined;
    return (
      <>
        {noMills}
        <MillPicker
          mills={mills}
          value={mill?.id ?? null}
          defaultId={defaultMill?.id ?? null}
          onPick={(id) => pickMill(sheet, id)}
          onDefault={setDefaultMill}
        />
        <div className={styles.popFoot}>
          <NumberField
            label="Edge"
            value={m.edge}
            min={0.01}
            width={56}
            onChange={(v) => setEdge(sheet, v)}
            hint={reset(own.edge, defaults.edge, () => setEdge(sheet, null))}
          />
          <NumberField
            label="Spacing"
            value={m.spacing}
            min={0.02}
            width={56}
            onChange={(v) => setSpacing(sheet, v)}
            hint={reset(own.spacing, baseSpacing(sheet), () =>
              setSpacing(sheet, null),
            )}
          />
        </div>
        {own.edge || own.spacing ? (
          <button
            type="button"
            className={`${styles.linkButton} ${styles.popLink}`}
            onClick={() => makeDefault(sheet)}
          >
            Make this edge and spacing the default
          </button>
        ) : null}
      </>
    );
  };

  /** Material defaults every sheet starts from: the header popover of style 3. */
  const defaultsPanel = (
    <>
      {noMills}
      <MillPicker
        mills={mills}
        value={defaultMill?.id ?? null}
        defaultId={null}
        onPick={setDefaultMill}
        onDefault={null}
      />
      <div className={styles.popFoot}>
        <NumberField
          label="Edge"
          value={defaults.edge}
          min={0.01}
          width={56}
          onChange={(edge) => setDefaults({ ...defaults, edge })}
        />
        <NumberField
          label="Spacing"
          value={defaultSpacing}
          min={0.02}
          width={56}
          onChange={(spacing) => setDefaults({ ...defaults, spacing })}
          hint={
            defaults.spacing !== null ? (
              <button
                type="button"
                className={styles.linkButton}
                onClick={() => setDefaults({ ...defaults, spacing: null })}
              >
                Reset to {millSpacing}
              </button>
            ) : undefined
          }
        />
      </div>
      <p className={styles.popNote}>
        Every sheet uses these unless you change it on the sheet.
      </p>
    </>
  );

  /** Each sheet's own state, in a fixed width so nothing moves. */
  const nestStatus = (index: number) => {
    const status = statuses[index] ?? "waiting";
    // An empty sheet has nothing to report; keep the space so nothing moves.
    if (status === "empty") return <span className={styles.status} aria-hidden />;
    const label = {
      nested: "Nested",
      nesting: "Nesting…",
      waiting: "Waiting",
      empty: "",
    }[status];
    const title = {
      nested: "Nested: this layout is final",
      nesting: "Nesting: looking for a tighter layout",
      waiting: "Waiting: nests after the sheets before it",
      empty: "",
    }[status];
    return (
      <span
        className={`${styles.status} ${status === "nested" ? styles.statusDone : ""}`}
        title={title}
      >
        {status === "nested" && <Check size={12} aria-hidden />}
        {status === "nesting" && (
          <span className={styles.statusPulse} aria-hidden />
        )}
        {status === "waiting" && (
          <span className={styles.statusIdle} aria-hidden />
        )}
        {label}
      </span>
    );
  };

  /** The end of a sheet's caption: status, Fill and Clear, and the settings button. */
  const sheetControls = (sheet: StudioSheet, index: number | null) => {
    const own = overridesOf(sheet);
    const id = `settings:${sheet.key}`;
    const doc = saved.get(sheet.key) ?? null;
    const camControl = (
      <SheetCamButton
        sheet={doc}
        blocker={camBlocker(sheet.key)}
        label={sheetName(sheet.key)}
        onOpen={() => openSheet(sheet.key)}
      />
    );
    const trash = (
      <button
        type="button"
        className={`${styles.iconButton} ${styles.trash} ${armed === sheet.key ? styles.trashArmed : ""}`}
        aria-label={`Delete ${sheetName(sheet.key)}`}
        title={
          doc?.locked
            ? armed === sheet.key
              ? "Click again to delete this plate, its CAM, and send its parts back to unplaced"
              : "Delete this sheet (sent to CAM: click twice)"
            : "Delete this sheet; its parts go back to unplaced"
        }
        onPointerDown={stop}
        onClick={() => {
          setMenu(null);
          if (doc?.locked && armed !== sheet.key) return setArmed(sheet.key);
          setArmed(null);
          removeSheet(sheet.key);
        }}
      >
        <Trash2 size={14} />
      </button>
    );
    if (index === null)
      return (
        <>
          <span className={styles.spacer} />
          {camControl}
          {trash}
        </>
      );
    return (
      <>
        <span className={styles.spacer} />
        {nestStatus(index)}
        {camControl}
        <button
          type="button"
          className={`${styles.iconButton} ${sheet.auto ? styles.iconOn : ""}`}
          aria-pressed={sheet.auto}
          aria-label="Fill"
          title="Fill: the nest adds parts to this sheet"
          onPointerDown={stop}
          onClick={() => fillSheet(sheet)}
        >
          <PaintBucket size={15} aria-hidden />
        </button>
        <button
          type="button"
          className={`${styles.iconButton} ${!sheet.auto ? styles.iconOn : ""}`}
          aria-pressed={!sheet.auto}
          aria-label="Clear"
          title="Clear: empty this sheet; only parts you place go on it"
          onPointerDown={stop}
          onClick={() => clearSheet(sheet)}
        >
          <Eraser size={14} />
        </button>
        {/* One settings button; a gold dot says this sheet differs from the defaults. */}
        <div className={styles.anchor} onPointerDown={stop}>
          <button
            type="button"
            className={`${styles.gear} ${menu === id ? styles.gearOn : ""}`}
            aria-expanded={menu === id}
            aria-label={`${sheetName(sheet.key)} settings`}
            title={
              own.any
                ? "Sheet settings (changed from the defaults)"
                : "Sheet settings"
            }
            onClick={() => setMenu(menu === id ? null : id)}
          >
            <Settings2 size={15} />
            {own.any ? (
              <span
                className={`${styles.ownDot} ${styles.gearDot}`}
                aria-hidden
              />
            ) : null}
          </button>
          <Popover
            open={menu === id}
            onClose={() => setMenu(null)}
            align="right"
          >
            {toolPanel(sheet)}
          </Popover>
        </div>
        {trash}
      </>
    );
  };

  const defaultsButton = (
    <div className={styles.anchor}>
      <button
        type="button"
        className={`${styles.defaultsButton} ${menu === "defaults" ? styles.defaultsOn : ""}`}
        aria-expanded={menu === "defaults"}
        onClick={() => setMenu(menu === "defaults" ? null : "defaults")}
        title={`Defaults for ${material}: every sheet uses these unless you change it on the sheet`}
      >
        <span className={styles.defaultsLabel}>Defaults</span>
        <span className={styles.mono}>
          {defaultMill ? diameterLabel(defaultMill.diameter) : "⌀ —"} · edge{" "}
          {defaults.edge} · gap {defaultSpacing}
        </span>
        <ChevronDown size={12} />
      </button>
      <Popover
        open={menu === "defaults"}
        onClose={() => setMenu(null)}
        align="right"
      >
        {defaultsPanel}
      </Popover>
    </div>
  );

  const sheetButtons = (
    <div className={styles.sheetButtons}>
      {defaultsButton}
      <button
        type="button"
        className={`${styles.button} ${leftoverTotal > 0 ? styles.primary : ""} ${bump?.id === "fit" ? styles.shake : ""}`}
        key={bump?.id === "fit" ? `fit-${bump.n}` : "fit"}
        disabled={leftoverTotal === 0}
        onClick={fitRest}
        title={
          bump?.id === "fit" ? bump.message : "Add sheets until every part fits"
        }
      >
        Fit the rest
      </button>
      <button type="button" className={styles.button} onClick={addSheet}>
        <Plus size={14} /> Sheet
      </button>
    </div>
  );

  /** What a sheet shows: its nest now, or the layout it was locked with. */
  const shownResult = (key: string) => {
    const locked = lockedOf(key);
    const index = runIndex.get(key) ?? null;
    const run = index === null ? null : plan.sheets[index];
    return (
      run ?? {
        sheet: { margins: locked?.margins ?? DEFAULT_MARGINS },
        placed: (locked?.placed ?? []) as PlacedPart[],
        pinnedOverflow: {} as Counts,
        error: null as string | null,
      }
    );
  };

  /**
   * The sheet was nested for one end mill (its gaps are sized for it): warn if
   * CAM's picks leave it out, or include an end mill too big for those gaps.
   */
  const toolWarnings = (sheet: StudioSheet): ToolWarning[] => {
    if (cam.loading || lockedOf(sheet.key)) return [];
    const warnings: ToolWarning[] = [];
    const mill = millFor(sheet);
    const spacing = shownResult(sheet.key).sheet.margins.spacing;
    const picked = cam.tools.filter((t) => cam.selected.includes(t.id));
    const machine = cam.machines.find((m) => m.id === cam.machineId)?.name ?? "this machine";
    if (mill && !picked.some((t) => t.millId === mill.id)) {
      const match = cam.tools.find((t) => t.millId === mill.id);
      warnings.push(
        match
          ? {
              message: `Nested for ${mill.name} (${diameterLabel(mill.diameter)}), but it isn’t picked for CAM.`,
              fix: { label: "Pick it", run: () => cam.toggleTool(match.id) },
            }
          : { message: `Nested for ${mill.name} (${diameterLabel(mill.diameter)}), but ${machine} has no such tool.` },
      );
    }
    const tooBig = picked.filter(
      (t) => t.diameter !== undefined && t.diameter + CUTTER_CLEARANCE > spacing + 1e-6,
    );
    if (tooBig.length > 0) {
      const names = tooBig.map((t) => `${t.name} (${diameterLabel(t.diameter!)})`).join(", ");
      warnings.push({
        message: `${names} ${tooBig.length === 1 ? "is" : "are"} too big for this sheet’s ${spacing} in gaps: the Runner may refuse the layout.`,
        fix: {
          label: tooBig.length === 1 ? "Unpick it" : "Unpick them",
          // Every one of them is picked, so toggling the lot unpicks them in one go.
          run: () => cam.toggleGroup(tooBig.map((t) => t.id)),
        },
      });
    }
    return warnings;
  };

  // ── Inside a sheet: CAM for it, zoomed in from its card ──

  const focusSheet = focusKey ? (sheets.find((s) => s.key === focusKey) ?? null) : null;
  const focusView = focusSheet
    ? (() => {
        const sheet = focusSheet;
        const result = shownResult(sheet.key);
        const doc = saved.get(sheet.key) ?? null;
        const name = sheetName(sheet.key);
        const counts = new Map<number, number>();
        for (const p of result.placed) counts.set(p.partId, (counts.get(p.partId) ?? 0) + 1);
        // Only while the question is still open on this sheet.
        const pointed =
          pointAt && doc?.decisions?.open.some((q) => q.key === pointAt.key && q.part_id === pointAt.part_id) ? pointAt : null;
        const outline = pointed ? byId.get(pointed.part_id)?.outline : null;
        const marks = pointed && outline ? new Map([[pointed.part_id, locate(outline, pointed)]]) : undefined;
        return (
          <div className={styles.focus}>
            <div className={styles.focusBar}>
              <button type="button" className={styles.button} onClick={closeSheet}>
                <ArrowLeft size={14} /> All sheets
              </button>
              <h2 className={styles.focusTitle} tabIndex={-1} ref={focusHeading}>
                {name}{" "}
                <span className={styles.mono}>
                  {sheet.width} × {sheet.length} in
                </span>
              </h2>
            </div>
            <div className={styles.focusBody}>
              <div className={styles.focusSheet} style={{ viewTransitionName: ZOOM_NAME }}>
                <SheetView
                  sheet={sheet}
                  margins={result.sheet.margins}
                  placed={result.placed}
                  parts={byId}
                  highlight={pointed ? pointed.part_id : hover}
                  onHover={setHover}
                  grid={false}
                  label={name}
                  marks={marks}
                />
              </div>
              <aside className={styles.focusAside} aria-label={`${name} CAM`} data-tour="nest-cam">
                <h3 className={styles.focusHeading}>CAM</h3>
                <SheetCamPanel
                  sheet={doc}
                  blocker={camBlocker(sheet.key)}
                  cam={cam}
                  label={name}
                  warnings={toolWarnings(sheet)}
                  onSend={async (selection) => {
                    await sendToCam(sheet.key, selection);
                    exitSheet();
                  }}
                  onUnlock={() => nest.act("unlock", { plate_id: doc!.plate_id })}
                  onDecide={(answers) => nest.act("decide", { answers })}
                  onPoint={setPointAt}
                  partName={(id) => byId.get(id)?.name ?? `Part ${id}`}
                  onDelete={async () => {
                    await nest.act("finish", { plate_id: doc!.plate_id });
                    exitSheet();
                  }}
                />
                <h3 className={styles.focusHeading}>
                  Parts <span className={styles.mono}>{result.placed.length}</span>
                </h3>
                <ul className={styles.focusParts}>
                  {[...counts].map(([id, n]) => {
                    const part = byId.get(id);
                    return (
                      <li
                        key={id}
                        className={hover === id ? styles.focusPartOn : undefined}
                        onPointerEnter={() => setHover(id)}
                        onPointerLeave={() => setHover(null)}
                      >
                        {part ? <PartThumb part={part} size={28} /> : null}
                        <span className={styles.focusPartName}>{part?.name ?? `Part ${id}`}</span>
                        <span className={styles.mono}>× {n}</span>
                      </li>
                    );
                  })}
                </ul>
              </aside>
            </div>
          </div>
        );
      })()
    : null;

  // Sheets being worked on come first; each keeps its number, so "Sheet 3" is
  // the same sheet wherever it shows.
  const working = (s: StudioSheet) => isWorking(saved.get(s.key) ?? null);
  const inOrder = [...sheets.filter(working), ...sheets.filter((s) => !working(s))];

  const sheetGrid = (
    <div
      className={`${styles.sheets} ${sheets.length === 1 ? styles.sheetsOne : ""}`}
      data-tour="nest-sheets"
    >
      {inOrder.map((sheet) => {
        const locked = lockedOf(sheet.key);
        const index = runIndex.get(sheet.key) ?? null;
        const result = shownResult(sheet.key);
        const doc = saved.get(sheet.key) ?? null;
        const isOver =
          (over?.kind === "sheet" && over.key === sheet.key) ||
          hand?.over === sheet.key;
        const bumped = bump?.id === `sheet:${sheet.key}` ? bump : null;
        const overflow = sumCounts(result.pinnedOverflow);
        const tags = locked ? [] : groups.filter((g) =>
          g.partIds.some((id) => (pins[sheet.key]?.[id] ?? 0) > 0),
        );
        const notice =
          bumped?.message ??
          (overflow ? `${overflow} pinned didn’t fit` : result.error);
        return (
          <section
            key={sheet.key}
            className={`${styles.sheetCard} ${locked ? styles.sheetLocked : ""} ${isOver ? styles.dropOver : ""} ${bumped && !bumped.ok ? styles.shake : ""}`}
            data-drop-sheet={locked ? undefined : sheet.key}
            data-sheet={sheet.key}
            data-tour="nest-sheet"
          >
            <header className={styles.sheetHead}>
              <span
                className={styles.sheetNum}
                aria-label={sheetName(sheet.key)}
              >
                {sheets.indexOf(sheet) + 1}
              </span>
              {locked ? (
                <span className={styles.mono}>
                  {sheet.width} × {sheet.length}
                </span>
              ) : (
                <SizeInputs
                  size={sheet}
                  onChange={(size) => updateSheet(sheet.key, size)}
                />
              )}
              {tags.map((g) => (
                <span key={g.id} className={styles.tag} title={g.name}>
                  <span className={styles.tagLabel}>
                    {splitEpic(g.name).label}
                  </span>
                  <button
                    type="button"
                    aria-label={`Unpin ${g.name}`}
                    title="Unpin"
                    onPointerDown={stop}
                    onClick={() => unpinGroup(g.id, sheet.key)}
                  >
                    <X size={10} />
                  </button>
                </span>
              ))}
              {sheetControls(sheet, index)}
            </header>
            <div
              className={styles.sheetBody}
              style={zoomKey === sheet.key ? { viewTransitionName: ZOOM_NAME } : undefined}
            >
              <SheetView
                sheet={sheet}
                margins={result.sheet.margins}
                placed={result.placed}
                parts={byId}
                highlight={hover}
                onHover={setHover}
                onPartPointerDown={(p: PlacedPart, e) => {
                  e.stopPropagation();
                  if (locked) return;
                  startDrag(
                    { kind: "part", partId: p.partId, from: sheet.key },
                    e,
                  );
                }}
                grid={false}
                label={sheetName(sheet.key)}
              />
              {notice ? (
                <span
                  key={bumped?.n ?? "n"}
                  className={`${styles.toast} ${bumped?.ok ? styles.toastOk : ""}`}
                  role="status"
                >
                  {notice}
                </span>
              ) : null}
            </div>
            {doc?.locked ? (
              <SheetJobBar sheet={doc} label={sheetName(sheet.key)} onOpen={() => openSheet(sheet.key)} />
            ) : null}
          </section>
        );
      })}
    </div>
  );

  return (
    <div
      data-optimizing={optimizing || undefined}
      className={`${styles.studio} ${dragging ? styles.isDragging : ""} ${holding ? styles.isHolding : ""}`}
    >
      {header(focusView ? null : sheetButtons, focusView ? onBackLink : undefined)}
      {nest.error || nest.notice ? (
        <p className={styles.banner} role="status">
          <span>{nest.error ?? nest.notice}</span>
          {nest.notice ? (
            <button type="button" className={styles.linkButton} onClick={nest.dismissNotice}>
              OK
            </button>
          ) : null}
        </p>
      ) : null}
      {focusView ?? <div className={styles.layout}>
        {/* The stacks, beside the sheets; a part dragged off a sheet and dropped here goes back. */}
        <aside
          className={`${styles.palette} ${trayOver}`}
          data-drop-tray
          data-tour="nest-parts"
          aria-label="Parts by subsystem"
        >
          <ol className={styles.stacks}>{groups.map(stack)}</ol>
          {groups.length === 0 ? (
            <p className={styles.note}>Nothing left to nest.</p>
          ) : null}
        </aside>
        {sheetGrid}
      </div>}

      {leaving && leaveDoc?.locked ? (
        <DeleteSheetDialog
          title={`Delete ${sheetName(leaveDoc.key)} before you go?`}
          body={`You downloaded its CAM. If it’s been cut, delete it now. ${deleteSheetBody(
            Object.values(leaveDoc.locked.counts).reduce((n, c) => n + c, 0),
          )}`}
          cancelLabel="Not now"
          onDelete={async () => {
            await nest.act("finish", { plate_id: leaveDoc.plate_id });
            setLeaving(null);
            goOn(leaving);
          }}
          onCancel={() => {
            setNotNow((ids) => [...ids, leaveJob!]);
            setLeaving(null);
            goOn(leaving);
          }}
          onDismiss={() => setLeaving(null)}
        />
      ) : null}
      {hand && byId.get(hand.partId) ? (
        <div
          className={styles.hand}
          style={{ left: hand.x, top: hand.y }}
          aria-hidden
        >
          <PartThumb part={byId.get(hand.partId)!} size={48} />
          <span className={styles.handCount}>{hand.count}</span>
        </div>
      ) : null}
      {drag ? (
        <DragGhost
          item={drag.item}
          x={drag.x}
          y={drag.y}
          byId={byId}
          group={
            drag.item.kind === "group"
              ? groupById.get(drag.item.groupId)
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

function DragGhost({
  item,
  x,
  y,
  byId,
  group,
}: {
  item: DragItem;
  x: number;
  y: number;
  byId: Map<number, NestPart>;
  group?: PartGroup;
}) {
  if (item.kind === "part") {
    const part = byId.get(item.partId);
    return part ? (
      <div className={styles.ghost} style={{ left: x, top: y }} aria-hidden>
        <PartThumb part={part} size={56} />
      </div>
    ) : null;
  }
  if (!group) return null;
  const thumbs = group.partIds
    .map((id) => byId.get(id))
    .filter((p): p is NestPart => Boolean(p))
    .slice(0, 3);
  return (
    <div
      className={`${styles.ghost} ${styles.ghostStack}`}
      style={{ left: x, top: y }}
      aria-hidden
    >
      <span className={styles.fan} style={{ ["--fan" as string]: "48px" }}>
        {thumbs.map((p, i) => (
          <span
            key={p.id}
            className={styles.fanCard}
            style={{ ["--i" as string]: i, zIndex: 3 - i }}
          >
            <PartThumb part={p} size={40} />
          </span>
        ))}
      </span>
      <span className={styles.ghostName}>{splitEpic(group.name).label}</span>
    </div>
  );
}
