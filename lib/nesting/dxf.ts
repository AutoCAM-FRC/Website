/**
 * Read a 2D DXF part outline into closed loops, in inches.
 *
 * A TypeScript port of the Runner's `lib/dxf_profile.py`, so the website sees
 * the same outline, units and errors as the Fusion add-in that cuts the part.
 * Keep the two in step: unit rules, ignored layers and pocket layers match.
 */

export type Point = [number, number];

export interface Loop {
  points: Point[];
  /** Set for exact circles: [cx, cy, r]. */
  circle?: [number, number, number];
  area: number;
}

export interface Profile {
  /** Largest loop; every other through-cut loop is a hole inside it. */
  outer: Loop;
  holes: Loop[];
  /** depth in inches -> pocket loops, from layers named POCKET_<depth>. */
  pockets: Record<string, Loop[]>;
  ignored: Record<string, number>;
  /** Bounding box of the outer loop; loops are shifted so it starts at (0, 0). */
  width: number;
  height: number;
  /** How drawing units were read, for flagging suspicious exports. */
  units: "in" | "mm" | "ft" | "cm" | "m" | "unitless-in" | "unitless-mm";
}

export class DxfError extends Error {}

// Inches per drawing unit, keyed by $INSUNITS.
const INSUNITS: Record<number, [number, Profile["units"]]> = {
  1: [1, "in"],
  2: [12, "ft"],
  4: [1 / 25.4, "mm"],
  5: [1 / 2.54, "cm"],
  6: [1 / 0.0254, "m"],
};
const MAX_PART_INCHES = 120;
const UNITLESS_MM_THRESHOLD = 60;
const JOIN_TOLERANCE = 0.002;
const CURVE_SEGMENTS = 64;
const MAX_ARC_STEPS = 720;
const IGNORED_TYPES = new Set([
  "TEXT", "MTEXT", "HATCH", "DIMENSION", "POINT", "INSERT", "LEADER",
  "MLEADER", "SOLID", "VIEWPORT", "ATTDEF", "ATTRIB", "IMAGE", "WIPEOUT",
]);
const IGNORED_LAYER = /BEND|CENTER|CENTRE|DIM|ANNOT|TEXT|TITLE|BORDER|HIDDEN|CONSTRUCTION|NOTE/i;
const POCKET_LAYER = /^POCKET[_\- ]?(\d*\.?\d+)$/i;

type Pair = [number, string];
interface Entity {
  type: string;
  codes: Pair[];
}
type Path = { layer: string; points: Point[]; circle?: [number, number, number] };

export function signedArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function makeLoop(points: Point[], circle?: [number, number, number]): Loop {
  return { points, circle, area: signedArea(points) };
}

function bounds(loop: Loop): [number, number, number, number] {
  let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
  for (const [x, y] of loop.points) {
    if (x < lx) lx = x;
    if (y < ly) ly = y;
    if (x > hx) hx = x;
    if (y > hy) hy = y;
  }
  return [lx, ly, hx, hy];
}

export function contains(loop: Loop, [x, y]: Point): boolean {
  let inside = false;
  const pts = loop.points;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ── Reading ──────────────────────────────────────────────────────────────────

function groupPairs(text: string): Pair[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length < 2) throw new DxfError("The DXF file is empty.");
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^-?\d+$/.test(code)) {
      throw new DxfError("This is not an ASCII DXF. Export the part again as DXF (binary DXF is not supported).");
    }
    pairs.push([Number(code), lines[i + 1].trim()]);
  }
  return pairs;
}

function sections(pairs: Pair[]): Record<string, Pair[]> {
  const result: Record<string, Pair[]> = {};
  let name: string | null = null;
  let start = 0;
  pairs.forEach(([code, value], i) => {
    if (code === 0 && value === "SECTION" && i + 1 < pairs.length) {
      name = pairs[i + 1][1];
      start = i + 2;
    } else if (code === 0 && value === "ENDSEC" && name) {
      result[name] = pairs.slice(start, i);
      name = null;
    }
  });
  return result;
}

function headerScale(header: Pair[]): [number, Profile["units"]] | null {
  const values: Record<string, string> = {};
  header.forEach(([code, value], i) => {
    if (code === 9 && i + 1 < header.length) values[value] = header[i + 1][1];
  });
  const insunits = Math.trunc(Number(values.$INSUNITS || 0)) || 0;
  if (INSUNITS[insunits]) return INSUNITS[insunits];
  if ("$MEASUREMENT" in values) return values.$MEASUREMENT === "1" ? [1 / 25.4, "mm"] : [1, "in"];
  return null;
}

function entities(section: Pair[]): Entity[] {
  const items: Entity[] = [];
  let current: Entity | null = null;
  for (const [code, value] of section) {
    if (code === 0) {
      current = { type: value, codes: [] };
      items.push(current);
    } else if (current) {
      current.codes.push([code, value]);
    }
  }
  return items;
}

function first(entity: Entity, code: number): string | undefined {
  return entity.codes.find(([c]) => c === code)?.[1];
}

function floats(entity: Entity, code: number): number[] {
  return entity.codes.filter(([c]) => c === code).map(([, v]) => Number(v));
}

function num(entity: Entity, code: number, fallback = 0): number {
  const value = first(entity, code);
  return value === undefined ? fallback : Number(value);
}

// ── Geometry ─────────────────────────────────────────────────────────────────

function arcSteps(radius: number, sweep: number, scale: number, chord: number): number {
  const r = Math.abs(radius) * scale;
  if (r <= chord) return 4;
  const step = 2 * Math.acos(1 - chord / r);
  return Math.max(4, Math.min(MAX_ARC_STEPS, Math.ceil(Math.abs(sweep) / step)));
}

function arcPoints(cx: number, cy: number, r: number, startDeg: number, endDeg: number, scale: number, chord: number): Point[] {
  const sweep = ((((endDeg - startDeg) % 360) + 360) % 360) || 360;
  const steps = arcSteps(r, (sweep * Math.PI) / 180, scale, chord);
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((startDeg + (sweep * i) / steps) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function bulgePoints(p0: Point, p1: Point, bulge: number, scale: number, chord: number): Point[] {
  if (Math.abs(bulge) < 1e-9) return [p0, p1];
  const angle = 4 * Math.atan(bulge);
  const length = dist(p0, p1);
  let r = length / (2 * Math.sin(angle / 2));
  const mx = (p0[0] + p1[0]) / 2;
  const my = (p0[1] + p1[1]) / 2;
  const offset = r * Math.cos(angle / 2);
  const nx = -(p1[1] - p0[1]) / length;
  const ny = (p1[0] - p0[0]) / length;
  const cx = mx + nx * offset;
  const cy = my + ny * offset;
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
  const steps = arcSteps(r, angle, scale, chord);
  r = Math.abs(r);
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (angle * i) / steps;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function deBoor(degree: number, knots: number[], ctrl: Point[], weights: number[], t: number): Point {
  let span = ctrl.length - 1;
  for (let i = degree + 1; i < knots.length; i++) {
    if (t < knots[i]) {
      span = i - 1;
      break;
    }
  }
  const k = Math.max(degree, Math.min(ctrl.length - 1, span));
  const d: [number, number, number][] = [];
  for (let j = k - degree; j <= k; j++) d.push([ctrl[j][0] * weights[j], ctrl[j][1] * weights[j], weights[j]]);
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = j + k - degree;
      const denom = knots[i + degree - r + 1] - knots[i];
      const a = denom === 0 ? 0 : (t - knots[i]) / denom;
      d[j] = [0, 1, 2].map((n) => (1 - a) * d[j - 1][n] + a * d[j][n]) as [number, number, number];
    }
  }
  const [x, y, w] = d[degree];
  return [x / w, y / w];
}

function splinePoints(entity: Entity): Point[] {
  const degree = Math.trunc(num(entity, 71, 3));
  const knots = floats(entity, 40);
  const xs = floats(entity, 10);
  const ys = floats(entity, 20);
  const ctrl: Point[] = xs.map((x, i) => [x, ys[i] ?? 0]);
  if (ctrl.length === 0) {
    const fx = floats(entity, 11);
    const fy = floats(entity, 21);
    if (fx.length < 2) throw new DxfError("A spline in the DXF has no points.");
    return fx.map((x, i) => [x, fy[i] ?? 0]);
  }
  const weights = floats(entity, 41).length ? floats(entity, 41) : ctrl.map(() => 1);
  if (knots.length !== ctrl.length + degree + 1 || weights.length !== ctrl.length) {
    throw new DxfError("A spline in the DXF is malformed. Re-export the part.");
  }
  const lo = knots[degree];
  const hi = knots[ctrl.length];
  const pts: Point[] = [];
  for (let i = 0; i < CURVE_SEGMENTS; i++) pts.push(deBoor(degree, knots, ctrl, weights, lo + ((hi - lo) * i) / CURVE_SEGMENTS));
  pts.push(weights[weights.length - 1] ? ctrl[ctrl.length - 1] : pts[pts.length - 1]);
  return pts;
}

function ellipsePoints(entity: Entity): Point[] {
  const cx = num(entity, 10);
  const cy = num(entity, 20);
  const mx = num(entity, 11);
  const my = num(entity, 21);
  const ratio = num(entity, 40, 1);
  const t0 = num(entity, 41, 0);
  const t1 = num(entity, 42, 2 * Math.PI);
  const sweep = ((((t1 - t0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) || 2 * Math.PI;
  const major = Math.hypot(mx, my);
  const rot = Math.atan2(my, mx);
  const pts: Point[] = [];
  for (let i = 0; i <= CURVE_SEGMENTS; i++) {
    const t = t0 + (sweep * i) / CURVE_SEGMENTS;
    const x = major * Math.cos(t);
    const y = major * ratio * Math.sin(t);
    pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
  }
  return pts;
}

function polylinePoints(vertices: [number, number, number][], closed: boolean, scale: number, chord: number): Point[] {
  const pts: Point[] = [];
  vertices.forEach(([x, y, bulge], i) => {
    if (i + 1 < vertices.length || closed) {
      const next = vertices[(i + 1) % vertices.length];
      const seg = bulgePoints([x, y], [next[0], next[1]], bulge, scale, chord);
      pts.push(...(pts.length ? seg.slice(1) : seg));
    }
  });
  return pts.length ? pts : vertices.map(([x, y]) => [x, y] as Point);
}

function lwpolylineVertices(entity: Entity): [number, number, number][] {
  const vertices: [number, number, number][] = [];
  for (const [code, value] of entity.codes) {
    if (code === 10) vertices.push([Number(value), 0, 0]);
    else if (code === 20 && vertices.length) vertices[vertices.length - 1][1] = Number(value);
    else if (code === 42 && vertices.length) vertices[vertices.length - 1][2] = Number(value);
  }
  return vertices;
}

function toPaths(items: Entity[], scale: number, chord: number): { paths: Path[]; ignored: Record<string, number> } {
  const paths: Path[] = [];
  const ignored: Record<string, number> = {};
  // Entities with extrusion (0,0,-1) store X mirrored (DXF object coordinates).
  const add = (entity: Entity, layer: string, points: Point[], circle?: [number, number, number]) => {
    if (num(entity, 230, 1) >= 0) paths.push({ layer, points, circle });
    else paths.push({ layer, points: points.map(([x, y]) => [-x, y]), circle: circle && [-circle[0], circle[1], circle[2]] });
  };
  let i = 0;
  while (i < items.length) {
    const entity = items[i];
    const kind = entity.type;
    const layer = first(entity, 8) ?? "0";
    i += 1;
    if (kind === "POLYLINE") {
      const vertices: [number, number, number][] = [];
      while (i < items.length && items[i].type === "VERTEX") {
        vertices.push([num(items[i], 10), num(items[i], 20), num(items[i], 42)]);
        i += 1;
      }
      if (i < items.length && items[i].type === "SEQEND") i += 1;
      add(entity, layer, polylinePoints(vertices, (Math.trunc(num(entity, 70, 0)) & 1) === 1, scale, chord));
    } else if (kind === "LINE") {
      paths.push({ layer, points: [[num(entity, 10), num(entity, 20)], [num(entity, 11), num(entity, 21)]] });
    } else if (kind === "CIRCLE") {
      const cx = num(entity, 10), cy = num(entity, 20), r = num(entity, 40);
      add(entity, layer, arcPoints(cx, cy, r, 0, 360, scale, chord).slice(0, -1), [cx, cy, r]);
    } else if (kind === "ARC") {
      add(entity, layer, arcPoints(num(entity, 10), num(entity, 20), num(entity, 40), num(entity, 50), num(entity, 51), scale, chord));
    } else if (kind === "LWPOLYLINE") {
      add(entity, layer, polylinePoints(lwpolylineVertices(entity), (Math.trunc(num(entity, 70, 0)) & 1) === 1, scale, chord));
    } else if (kind === "SPLINE") {
      paths.push({ layer, points: splinePoints(entity) });
    } else if (kind === "ELLIPSE") {
      paths.push({ layer, points: ellipsePoints(entity) });
    } else if (kind === "SEQEND" || kind === "VERTEX") {
      continue;
    } else {
      const reason = IGNORED_TYPES.has(kind) ? kind : `unsupported ${kind}`;
      ignored[reason] = (ignored[reason] ?? 0) + 1;
    }
  }
  return { paths, ignored };
}

function extent(paths: Path[]): number {
  let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
  for (const { points } of paths) {
    for (const [x, y] of points) {
      lx = Math.min(lx, x); ly = Math.min(ly, y);
      hx = Math.max(hx, x); hy = Math.max(hy, y);
    }
  }
  return Number.isFinite(lx) ? Math.max(hx - lx, hy - ly) : 0;
}

// ── Loops ────────────────────────────────────────────────────────────────────

/** Join open paths end to end into closed loops. */
function chain(paths: Point[][], tol: number): Point[][] {
  const loops: Point[][] = [];
  const open: Point[][] = [];
  for (const pts of paths) {
    if (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) <= tol) loops.push(pts.slice(0, -1));
    else open.push([...pts]);
  }
  const seen = new Set<string>();
  const unique: Point[][] = [];
  for (const pts of open) {
    const ends = [pts[0], pts[pts.length - 1]].map((p) => p.map((c) => Math.round(c / tol)).join(",")).sort();
    const key = `${ends.join("|")}|${pts.length}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(pts);
    }
  }
  while (unique.length) {
    let current = unique.pop()!;
    let progress = true;
    while (progress && dist(current[0], current[current.length - 1]) > tol) {
      progress = false;
      for (let j = 0; j < unique.length; j++) {
        const other = unique[j];
        const head = current[0];
        const tail = current[current.length - 1];
        if (dist(tail, other[0]) <= tol) current = [...current, ...other.slice(1)];
        else if (dist(tail, other[other.length - 1]) <= tol) current = [...current, ...other.slice(0, -1).reverse()];
        else if (dist(head, other[other.length - 1]) <= tol) current = [...other, ...current.slice(1)];
        else if (dist(head, other[0]) <= tol) current = [...[...other].reverse(), ...current.slice(1)];
        else continue;
        unique.splice(j, 1);
        progress = true;
        break;
      }
    }
    if (dist(current[0], current[current.length - 1]) > tol) {
      const [x, y] = current[current.length - 1];
      throw new DxfError(`The DXF outline is not closed near (${x.toFixed(3)}, ${y.toFixed(3)}) in. Close the gap in CAD and export again.`);
    }
    loops.push(current.slice(0, -1));
  }
  return loops;
}

function dedupe(loops: Loop[]): Loop[] {
  const seen = new Set<string>();
  return loops.filter((loop) => {
    const key = [Math.abs(loop.area).toFixed(5), ...bounds(loop).map((c) => c.toFixed(3))].join(",");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function buildLoops(layerPaths: Path[], scale: number, tol: number): Loop[] {
  const exact: Loop[] = [];
  const rest: Point[][] = [];
  for (const { points, circle } of layerPaths) {
    const scaled = points.map(([x, y]) => [x * scale, y * scale] as Point);
    if (circle) exact.push(makeLoop(scaled, [circle[0] * scale, circle[1] * scale, circle[2] * scale]));
    else rest.push(scaled);
  }
  return dedupe([...exact, ...chain(rest, tol).filter((p) => p.length >= 3).map((p) => makeLoop(p))]);
}

function classify(loops: Loop[]): { outer: Loop; holes: Loop[] } {
  if (!loops.length) throw new DxfError("The DXF has no closed outline to cut.");
  const ordered = [...loops].sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  const [outer, ...rest] = ordered;
  const holes: Loop[] = [];
  for (const loop of rest) {
    if (!contains(outer, loop.points[0])) throw new DxfError("The DXF contains more than one separate part. Export one part per DXF.");
    if (holes.some((hole) => contains(hole, loop.points[0]))) {
      throw new DxfError("The DXF has an island inside a cutout. Export that island as its own part.");
    }
    holes.push(loop);
  }
  return { outer, holes };
}

/**
 * Parse DXF text into a Profile in inches, or throw DxfError.
 * `chordTolerance` (inches) trades arc smoothness for point count; the Runner
 * cuts with 0.0005, a preview can use a coarser value.
 */
export function parseDxf(text: string, { chordTolerance = 0.0005, tol = JOIN_TOLERANCE } = {}): Profile {
  const parts = sections(groupPairs(text));
  if (!parts.ENTITIES) throw new DxfError("The DXF has no ENTITIES section.");
  const items = entities(parts.ENTITIES);
  let units = headerScale(parts.HEADER ?? []);
  if (!units) {
    // No units in the file: a drawing too big to be inches is millimetres.
    units = extent(toPaths(items, 1, chordTolerance).paths) > UNITLESS_MM_THRESHOLD ? [1 / 25.4, "unitless-mm"] : [1, "unitless-in"];
  }
  const [scale, unitName] = units;
  const { paths, ignored } = toPaths(items, scale, chordTolerance);
  const through: Path[] = [];
  const pocketPaths: Record<string, Path[]> = {};
  for (const path of paths) {
    const match = POCKET_LAYER.exec(path.layer);
    if (match) (pocketPaths[String(Number(match[1]))] ??= []).push(path);
    else if (IGNORED_LAYER.test(path.layer)) ignored[`layer ${path.layer}`] = (ignored[`layer ${path.layer}`] ?? 0) + 1;
    else through.push(path);
  }
  const { outer, holes } = classify(buildLoops(through, scale, tol));
  const [lx, ly, hx, hy] = bounds(outer);
  if (Math.max(hx - lx, hy - ly) > MAX_PART_INCHES) throw new DxfError("The DXF part is over 10 ft across. Check the export units.");
  const pockets: Record<string, Loop[]> = {};
  for (const depth of Object.keys(pocketPaths).sort((a, b) => Number(a) - Number(b))) {
    const loops = buildLoops(pocketPaths[depth], scale, tol);
    for (const loop of loops) {
      if (!contains(outer, loop.points[0])) throw new DxfError(`A ${depth} in pocket lies outside the part outline.`);
    }
    pockets[depth] = loops;
  }
  const shift = (loop: Loop): Loop =>
    makeLoop(
      loop.points.map(([x, y]) => [x - lx, y - ly]),
      loop.circle && [loop.circle[0] - lx, loop.circle[1] - ly, loop.circle[2]]
    );
  return {
    outer: shift(outer),
    holes: holes.map(shift),
    pockets: Object.fromEntries(Object.entries(pockets).map(([d, loops]) => [d, loops.map(shift)])),
    ignored,
    width: hx - lx,
    height: hy - ly,
    units: unitName,
  };
}
