/**
 * One side of a box tube, seen dead on: the outside of the wall facing its
 * widest side, flattened to 2D. Worked out once on the server from the STEP
 * file (lib/api/boxTubes/face.ts) and drawn by the CAM setup preview.
 */

export type Mesh = { positions: ArrayLike<number>; indices: ArrayLike<number> };

/**
 * Triangles in the tube's own frame: `along` its length, `side` across the
 * face, both from the face's centre, in the STEP file's units. `t` holds
 * six numbers per triangle: along, side for each corner.
 */
export interface TubeFace {
  /** Length of the tube. */
  length: number;
  /** Width of the face shown. */
  width: number;
  t: number[];
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function tubeFace(meshes: Mesh[]): TubeFace | null {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of meshes) {
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      if (positions[i] < min[axis]) min[axis] = positions[i];
      if (positions[i] > max[axis]) max[axis] = positions[i];
    }
  }
  const size = max.map((value, axis) => value - min[axis]);
  if (!size.every((s) => Number.isFinite(s))) return null;
  const long = size.indexOf(Math.max(...size));
  const [a, b] = [0, 1, 2].filter((axis) => axis !== long);
  // Look along the thinner of the two short sides, so the wider side faces us.
  const [view, across] = size[a] <= size[b] ? [a, b] : [b, a];
  const near = max[view] - size[view] * 0.3;
  const midLong = (min[long] + max[long]) / 2;
  const midAcross = (min[across] + max[across]) / 2;

  const t: number[] = [];
  for (const { positions, indices } of meshes) {
    const at = (index: number) => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
    for (let i = 0; i < indices.length; i += 3) {
      const [p, q, r] = [at(indices[i]), at(indices[i + 1]), at(indices[i + 2])];
      if (p[view] < near || q[view] < near || r[view] < near) continue;
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const length = Math.hypot(...normal);
      // The outside of the near wall only: its inside, the walls of holes and the
      // tube's sides face away or are edge-on.
      if (!length || normal[view] / length < 0.5) continue;
      for (const point of [p, q, r]) t.push(round(point[long] - midLong), round(point[across] - midAcross));
    }
  }
  if (!t.length) return null;
  return { length: round(size[long]), width: round(size[across]), t };
}
