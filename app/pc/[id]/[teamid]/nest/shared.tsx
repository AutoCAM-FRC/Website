"use client";

import { useEffect, useId, useMemo, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { demoFetch } from "@/lib/demo/client";
import type { PartOutline } from "@/lib/api/outlines";
import type { Point } from "@/lib/nesting/dxf";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import {
  SHEET_PRESETS,
  isTiny,
  largestCutter,
  makeOutline,
  type Margins,
  type NestPart,
  type Outline,
  type PlacedPart,
  type SheetSize,
} from "./engine";
import type { Mark } from "@/lib/machining/locate";
import styles from "./nest.module.css";

// ── Data ─────────────────────────────────────────────────────────────────────

/** The category's parts with their outlines. Demand is the ticket's full quantity, times `multiplier` for trying bigger runs. */
/** `multiplier`: a demo of every quantity times it; null nests what's still to cut. */
export function useNestParts(multiplier: number | null) {
  const ws = useWorkspace();
  const categoryId = ws.category?.id ?? null;
  const [fetched, setFetched] = useState<{ categoryId: number; outlines: PartOutline[] | null; error: string | null } | null>(null);

  useEffect(() => {
    if (categoryId === null) return;
    let cancelled = false;
    demoFetch(`/api/pc/${categoryId}/outlines`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`Couldn’t load part shapes (${res.status}).`);
        return (await res.json()) as PartOutline[];
      })
      .then((outlines) => !cancelled && setFetched({ categoryId, outlines, error: null }))
      .catch((err: Error) => !cancelled && setFetched({ categoryId, outlines: null, error: err.message }));
    return () => {
      cancelled = true;
    };
  }, [categoryId]);

  const current = fetched && fetched.categoryId === categoryId ? fetched : null;
  const parts = useMemo<NestPart[]>(() => {
    const byId = new Map((current?.outlines ?? []).map((o) => [o.part_id, o]));
    return ws.parts.map((part) => {
      const o = byId.get(part.id);
      const outline = o && "outer" in o ? makeOutline(o.width, o.height, o.outer, o.holes) : null;
      return {
        id: part.id,
        name: part.name,
        ticket: part.ticket,
        demand:
          multiplier === null
            ? Math.max(0, part.quantity)
            : Math.max(part.original_quantity, part.quantity) * multiplier,
        outline,
        problem: o && "error" in o ? o.error : null,
        tiny: outline ? isTiny(outline) : false,
      };
    });
  }, [ws.parts, current, multiplier]);

  return {
    ws,
    parts,
    loading: ws.status === "loading" || (categoryId !== null && !current),
    error: current?.error ?? null,
  };
}

// ── Drawing ──────────────────────────────────────────────────────────────────

/** A ring a little wider than the feature, and never too small to see on the sheet. */
function markRadius(mark: Mark, sheetLength: number): number {
  return Math.max(mark.r * 1.6, mark.r + 0.12, sheetLength * 0.009);
}

function loopPath(points: Point[], map: (p: Point) => Point): string {
  return points.map((p, i) => {
    const [x, y] = map(p);
    return `${i ? "L" : "M"}${x.toFixed(4)} ${y.toFixed(4)}`;
  }).join("") + "Z";
}

/** One SVG path (outline plus holes, even-odd fill), optionally turned 90°. */
export function outlinePath(outline: Outline, rotated = false): string {
  // Turning 90° maps the part's (x, y) to (height − y, x), keeping it in the first quadrant.
  const map = rotated ? ([x, y]: Point): Point => [outline.height - y, x] : (p: Point) => p;
  return [outline.outer, ...outline.holes].map((loop) => loopPath(loop, map)).join("");
}

export function PartThumb({ part, size = 40 }: { part: NestPart; size?: number }) {
  const outline = part.outline;
  if (!outline) {
    return (
      <span className={styles.thumbMissing} style={{ width: size, height: size }} title={part.problem ?? "No preview"}>
        {part.problem?.startsWith("STEP") ? "STEP" : "?"}
      </span>
    );
  }
  const pad = Math.max(outline.width, outline.height) * 0.08;
  return (
    <svg
      className={styles.thumb}
      width={size}
      height={size}
      viewBox={`${-pad} ${-pad} ${outline.width + 2 * pad} ${outline.height + 2 * pad}`}
      aria-hidden
    >
      <g transform={`translate(0 ${outline.height}) scale(1 -1)`}>
        <path d={outlinePath(outline)} fillRule="evenodd" />
      </g>
    </svg>
  );
}

/**
 * A sheet drawn to scale, long side across. Parts keep their key between
 * nests, so when the layout changes they slide to their new places.
 */
export function SheetView({
  sheet,
  margins,
  placed,
  parts,
  highlight = null,
  onHover,
  onPartClick,
  onPartPointerDown,
  partAction,
  grid = true,
  label,
  className,
  marks,
}: {
  sheet: SheetSize;
  margins: Margins;
  placed: PlacedPart[];
  parts: Map<number, NestPart>;
  highlight?: number | null;
  onHover?: (partId: number | null) => void;
  onPartClick?: (placed: PlacedPart) => void;
  /** Start dragging a placed part. */
  onPartPointerDown?: (placed: PlacedPart, event: ReactPointerEvent) => void;
  /** Tooltip verb for clickable parts, e.g. "remove". */
  partAction?: string;
  grid?: boolean;
  label: string;
  className?: string;
  /** Spots to ring on parts, in each part's own frame: the holes or corners a question is about. */
  marks?: Map<number, Mark[]>;
}) {
  const { length: L, width: W } = sheet;
  const pad = Math.max(L, W) * 0.015;
  const clipId = useId();
  const paths = useMemo(() => {
    // Drawn in the part's own frame; each placement turns and moves it.
    const cache = new Map<number, string>();
    for (const p of placed) {
      const outline = parts.get(p.partId)?.outline;
      if (outline && !cache.has(p.partId)) cache.set(p.partId, outlinePath(outline));
    }
    return cache;
  }, [placed, parts]);

  const gridLines: ReactNode[] = [];
  if (grid) {
    for (let x = 6; x < L; x += 6) gridLines.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={W} />);
    for (let y = 6; y < W; y += 6) gridLines.push(<line key={`y${y}`} x1={0} y1={y} x2={L} y2={y} />);
  }
  const inner = { x: margins.edge, y: margins.edge, w: L - 2 * margins.edge, h: W - 2 * margins.edge };

  return (
    <svg
      className={`${styles.sheet} ${className ?? ""}`}
      viewBox={`${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}`}
      role="img"
      aria-label={label}
      onPointerLeave={() => onHover?.(null)}
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={0} y={0} width={L} height={W} />
        </clipPath>
      </defs>
      <rect className={styles.sheetStock} x={0} y={0} width={L} height={W} rx={Math.min(L, W) * 0.006} />
      <g className={styles.sheetGrid} clipPath={`url(#${clipId})`}>{gridLines}</g>
      {inner.w > 0 && inner.h > 0 ? (
        <rect className={styles.sheetMargin} x={inner.x} y={inner.y} width={inner.w} height={inner.h} />
      ) : null}
      <g transform={`translate(0 ${W}) scale(1 -1)`}>
        {placed.map((p) => {
          const d = paths.get(p.partId);
          if (!d) return null;
          const part = parts.get(p.partId);
          const dim = highlight !== null && highlight !== p.partId;
          return (
            <g
              key={p.key}
              className={`${styles.placed} ${highlight === p.partId ? styles.placedHot : ""} ${dim ? styles.placedDim : ""} ${onPartClick ? styles.placedClickable : ""} ${onPartPointerDown ? styles.placedGrab : ""}`}
              style={{ transform: `translate(${p.tx}px, ${p.ty}px) rotate(${p.angle}deg)` }}
              onPointerEnter={() => onHover?.(p.partId)}
              onClick={onPartClick ? () => onPartClick(p) : undefined}
              onPointerDown={onPartPointerDown ? (e) => onPartPointerDown(p, e) : undefined}
            >
              <title>{`${part?.name ?? "Part"}${partAction ? ` (click to ${partAction})` : ""}`}</title>
              <path d={d} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
              {marks?.get(p.partId)?.map((m, i) => (
                <g key={i} className={styles.mark}>
                  <circle className={styles.markHalo} cx={m.x} cy={m.y} r={markRadius(m, L)} vectorEffect="non-scaling-stroke" />
                  <circle className={styles.markRing} cx={m.x} cy={m.y} r={markRadius(m, L)} vectorEffect="non-scaling-stroke" />
                </g>
              ))}
            </g>
          );
        })}
      </g>
    </svg>
  );
}

// ── Inputs ───────────────────────────────────────────────────────────────────

export function NumberField({
  label,
  value,
  onChange,
  step = 0.01,
  min = 0,
  suffix = "in",
  hint,
  width = 72,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  suffix?: string;
  hint?: ReactNode;
  width?: number;
}) {
  const id = useId();
  // Keep what's typed (e.g. "0.") until it parses; push valid numbers up immediately.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.fieldLabel}>{label}</label>
      <span className={styles.fieldBox}>
        <input
          id={id}
          className={styles.fieldInput}
          style={{ width }}
          type="number"
          inputMode="decimal"
          step={step}
          min={min}
          value={draft ?? String(value)}
          onChange={(e) => {
            setDraft(e.target.value);
            const next = Number(e.target.value);
            if (e.target.value !== "" && Number.isFinite(next) && next >= min) onChange(next);
          }}
          onBlur={() => setDraft(null)}
        />
        <span className={styles.fieldSuffix}>{suffix}</span>
      </span>
      {hint ? <span className={styles.fieldHint}>{hint}</span> : null}
    </div>
  );
}

export function SheetSizeFields({
  size,
  onChange,
  presets = true,
}: {
  size: SheetSize;
  onChange: (size: SheetSize) => void;
  /** Show the common-size dropdown; offcuts are odd sizes, so they skip it. */
  presets?: boolean;
}) {
  const preset = SHEET_PRESETS.find((p) => p.length === size.length && p.width === size.width)?.label ?? "custom";
  const presetId = useId();
  return (
    <div className={styles.fieldRow}>
      {presets ? (
        <div className={styles.field}>
          <label htmlFor={presetId} className={styles.fieldLabel}>Sheet</label>
          <select
            id={presetId}
            className={styles.select}
            value={preset}
            onChange={(e) => {
              const p = SHEET_PRESETS.find((x) => x.label === e.target.value);
              if (p) onChange({ length: p.length, width: p.width });
            }}
          >
            {SHEET_PRESETS.map((p) => (
              <option key={p.label} value={p.label}>{p.label} in</option>
            ))}
            <option value="custom" disabled>Custom</option>
          </select>
        </div>
      ) : null}
      <NumberField label="Width" value={size.width} step={0.5} min={1} onChange={(width) => onChange({ ...size, width })} />
      <span className={styles.times} aria-hidden>×</span>
      <NumberField label="Length" value={size.length} step={0.5} min={1} onChange={(length) => onChange({ ...size, length })} />
    </div>
  );
}

export function MarginFields({ margins, onChange }: { margins: Margins; onChange: (margins: Margins) => void }) {
  const cutter = largestCutter(margins.spacing);
  return (
    <div className={styles.fieldRow}>
      <NumberField label="Edge distance" value={margins.edge} min={0.01} onChange={(edge) => onChange({ ...margins, edge })} />
      <NumberField
        label="Part spacing"
        value={margins.spacing}
        min={0.02}
        onChange={(spacing) => onChange({ ...margins, spacing })}
        hint={<>Fits end mills up to <span className={styles.mono}>{cutter}</span> in</>}
      />
    </div>
  );
}

export function percent(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

export function sizeLabel(size: SheetSize): string {
  return `${size.width} × ${size.length} in`;
}

/** Small notice for parts the nester can't use. */
export function PartFlags({ part }: { part: NestPart }) {
  if (part.problem) return <span className={styles.flagBad}>{part.problem}</span>;
  if (part.tiny) return <span className={styles.flagWarn} title="Under 0.5 in: the DXF may have been exported in the wrong units.">Check units</span>;
  return null;
}
