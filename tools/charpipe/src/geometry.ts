/**
 * Primitive geometry for `tools/charpipe` (CHRP-001).
 *
 * `docs/ws2/06_designer_converter.md:55-86` freezes the rigid-mesh contract, and
 * the primitive vocabulary is its first row: **box, capsule and sphere only**,
 * authored in Y-up metres, +Z forward, root between the feet at `y = 0`. Nothing
 * here is authored by hand in an external tool — every vertex is generated from
 * the prefab numbers, which is what makes the byte-for-byte re-runnability clause
 * of that contract (`:86`) testable.
 *
 * Two rules keep output reproducible across machines and runs:
 *
 * 1. **No hidden state.** No `Math.random`, no `Date`, no iteration over
 *    insertion-ordered maps of user data. Vertices, normals and indices are
 *    emitted in a fixed order derived from the loop counters below.
 * 2. **Quantised positions.** Every coordinate is snapped to `QUANTISE_STEP`
 *    metres (0.1 mm) before it reaches the binary buffer, so a float that lands
 *    on a different last bit elsewhere still serialises identically. That is four
 *    orders below the smallest dimension the schema allows
 *    (`char.schema.json:254` puts `footLengthMetres` at 0.12 minimum), so it
 *    cannot change a silhouette.
 */

export type Vec3 = [number, number, number];

export interface Geometry {
  /** Object-space vertex positions, already quantised. */
  positions: Vec3[];
  /** Unit normals, parallel to `positions`. */
  normals: Vec3[];
  /** Triangles as flat vertex indices, CCW when viewed from outside. */
  indices: number[];
}

/** Grid every coordinate is snapped to, in metres. */
export const QUANTISE_STEP = 1e-4;

/** Tessellation knobs, shared by every part so all assets cost the same. */
export const SPHERE_SEGMENTS = 8;
export const SPHERE_RINGS = 4;
export const CAPSULE_SEGMENTS = 8;
export const CAPSULE_CAP_RINGS = 1;
export const CAPSULE_BODY_RINGS = 1;

export function quantise(value: number, step: number = QUANTISE_STEP): number {
  if (!Number.isFinite(value)) {
    throw new Error(`cannot quantise non-finite value ${String(value)}`);
  }
  const snapped = Math.round(value / step) * step;
  // Math.round(-0.00001 / step) * step is -0, which serialises as "-0" in a text
  // chunk. Normalise so identical geometry stays byte-identical.
  return snapped === 0 ? 0 : snapped;
}

export function quantiseVec3(v: Vec3): Vec3 {
  return [quantise(v[0]), quantise(v[1]), quantise(v[2])];
}

function finiteVec3(v: Vec3, label: string): void {
  for (const component of v) {
    if (!Number.isFinite(component)) {
      throw new Error(`${label} has a non-finite component: ${String(component)}`);
    }
  }
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function normalise(v: Vec3): Vec3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  if (length === 0) return [0, 1, 0];
  return [v[0] / length, v[1] / length, v[2] / length];
}

function emptyGeometry(): Geometry {
  return { positions: [], normals: [], indices: [] };
}

/**
 * Emit one triangle, flipping the winding when the geometric normal disagrees
 * with the vertex normals. The parametrisations below are easier to read than to
 * get sign-correct by inspection, and a backwards hull is invisible until it is
 * inside-out on screen — so the check happens at generation time.
 */
function pushTriangle(out: Geometry, a: number, b: number, c: number): void {
  const pa = out.positions[a];
  const pb = out.positions[b];
  const pc = out.positions[c];
  const na = out.normals[a];
  const nb = out.normals[b];
  const nc = out.normals[c];
  if (pa === undefined || pb === undefined || pc === undefined) return;
  if (na === undefined || nb === undefined || nc === undefined) return;
  const face = cross(sub(pb, pa), sub(pc, pa));
  const outward: Vec3 = [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]];
  if (dot(face, outward) < 0) out.indices.push(a, c, b);
  else out.indices.push(a, b, c);
}

/**
 * The six faces of a box as unit corner rings, each listed so the ring walks
 * counter-clockwise seen from outside. Half-extents scale them.
 */
const BOX_FACES: ReadonlyArray<{ normal: Vec3; corners: readonly Vec3[] }> = [
  { normal: [1, 0, 0], corners: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { normal: [-1, 0, 0], corners: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
  { normal: [0, 1, 0], corners: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
  { normal: [0, -1, 0], corners: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
  { normal: [0, 0, 1], corners: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { normal: [0, 0, -1], corners: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

/** Axis-aligned box centred on the origin: 24 vertices, 12 triangles. */
export function boxGeometry(width: number, height: number, depth: number): Geometry {
  const out = emptyGeometry();
  const hx = width / 2;
  const hy = height / 2;
  const hz = depth / 2;
  for (const face of BOX_FACES) {
    const start = out.positions.length;
    for (const corner of face.corners) {
      out.positions.push(quantiseVec3([corner[0] * hx, corner[1] * hy, corner[2] * hz]));
      out.normals.push([face.normal[0], face.normal[1], face.normal[2]]);
    }
    out.indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  return out;
}

/**
 * UV sphere centred on `center`. Rows run bottom to top so vertex order follows
 * increasing Y; the pole rows collapse to a single vertex each.
 */
export function sphereGeometry(radius: number, center: Vec3 = [0, 0, 0]): Geometry {
  const out = emptyGeometry();
  for (let ring = 0; ring <= SPHERE_RINGS; ring += 1) {
    // theta is PI at the south pole and 0 at the north pole.
    const theta = Math.PI * (1 - ring / SPHERE_RINGS);
    const ringRadius = radius * Math.sin(theta);
    const y = radius * Math.cos(theta);
    for (let segment = 0; segment < SPHERE_SEGMENTS; segment += 1) {
      const phi = (segment / SPHERE_SEGMENTS) * Math.PI * 2;
      out.positions.push(
        quantiseVec3([
          center[0] + ringRadius * Math.cos(phi),
          center[1] + y,
          center[2] + ringRadius * Math.sin(phi),
        ]),
      );
      out.normals.push(
        quantiseVec3([Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)]),
      );
    }
  }
  for (let ring = 0; ring < SPHERE_RINGS; ring += 1) {
    const southRow = ring === 0;
    const northRow = ring === SPHERE_RINGS - 1;
    for (let segment = 0; segment < SPHERE_SEGMENTS; segment += 1) {
      const next = (segment + 1) % SPHERE_SEGMENTS;
      const a = ring * SPHERE_SEGMENTS + segment;
      const b = ring * SPHERE_SEGMENTS + next;
      const c = (ring + 1) * SPHERE_SEGMENTS + segment;
      const d = (ring + 1) * SPHERE_SEGMENTS + next;
      // In the north row `c` and `d` are the same pole vertex, and in the south
      // row `a` and `b` are. Each row therefore contributes one real triangle
      // rather than a quad plus a zero-area sliver.
      if (!northRow) pushTriangle(out, a, c, d);
      if (!southRow) pushTriangle(out, a, d, b);
    }
  }
  return out;
}

/**
 * Capsule whose axis is +Y, hanging from the node origin: the cylinder runs from
 * `y = 0` down to `y = -length`, with hemispherical caps beyond both ends. The
 * node origin sits at the joint at the top of the segment, which is how a
 * hierarchy hangs and how a child joint is reached — `(0, -length, 0)` (`:62-66`).
 *
 * `length` is the cylinder span, not tip-to-tip — the same reading
 * `char.schema.json:240-253` documents for `footLengthMetres`.
 */
export function capsuleGeometry(radius: number, length: number): Geometry {
  interface Row {
    y: number;
    ring: number;
    /** Centre of the cap the row belongs to, or null for the cylinder wall. */
    capY: number | null;
  }
  const profile: Row[] = [];
  // Bottom cap, south pole up to the lower rim.
  for (let step = 0; step <= CAPSULE_CAP_RINGS; step += 1) {
    const theta = Math.PI - (Math.PI / 2) * (step / CAPSULE_CAP_RINGS);
    profile.push({ y: -length + radius * Math.cos(theta), ring: radius * Math.sin(theta), capY: -length });
  }
  // Cylinder wall. One row at the top rim is enough: the wall is straight.
  for (let step = 1; step <= CAPSULE_BODY_RINGS; step += 1) {
    profile.push({ y: -length + (length * step) / CAPSULE_BODY_RINGS, ring: radius, capY: null });
  }
  // Top cap, upper rim up to the north pole. The rim itself is already listed.
  for (let step = 1; step <= CAPSULE_CAP_RINGS; step += 1) {
    const theta = (Math.PI / 2) * (1 - step / CAPSULE_CAP_RINGS);
    profile.push({ y: radius * Math.cos(theta), ring: radius * Math.sin(theta), capY: 0 });
  }

  const out = emptyGeometry();
  for (const row of profile) {
    for (let segment = 0; segment < CAPSULE_SEGMENTS; segment += 1) {
      const phi = (segment / CAPSULE_SEGMENTS) * Math.PI * 2;
      const radial: Vec3 = [Math.cos(phi), 0, Math.sin(phi)];
      out.positions.push(quantiseVec3([row.ring * radial[0], row.y, row.ring * radial[2]]));
      out.normals.push(
        row.capY === null
          ? quantiseVec3(radial)
          : quantiseVec3(normalise(sub([row.ring * radial[0], row.y, row.ring * radial[2]], [0, row.capY, 0]))),
      );
    }
  }

  for (let row = 0; row < profile.length - 1; row += 1) {
    const lower = profile[row];
    const upper = profile[row + 1];
    if (lower === undefined || upper === undefined) continue;
    const lowerCollapsed = lower.ring < 1e-9;
    const upperCollapsed = upper.ring < 1e-9;
    for (let segment = 0; segment < CAPSULE_SEGMENTS; segment += 1) {
      const next = (segment + 1) % CAPSULE_SEGMENTS;
      const a = row * CAPSULE_SEGMENTS + segment;
      const b = row * CAPSULE_SEGMENTS + next;
      const c = (row + 1) * CAPSULE_SEGMENTS + segment;
      const d = (row + 1) * CAPSULE_SEGMENTS + next;
      if (!upperCollapsed) pushTriangle(out, a, c, d);
      if (!lowerCollapsed) pushTriangle(out, a, d, b);
    }
  }
  return out;
}

/** Move a geometry without touching its normals. Returns a new geometry. */
export function translateGeometry(geometry: Geometry, offset: Vec3): Geometry {
  finiteVec3(offset, 'translate offset');
  return {
    positions: geometry.positions.map((p) => quantiseVec3([p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]])),
    normals: geometry.normals.map((n) => [n[0], n[1], n[2]]),
    indices: [...geometry.indices],
  };
}

/**
 * Per-vertex displacement as morph-target offsets, in metres, parallel to
 * `positions`. Morph targets are offsets only — no bone scales, no extra nodes,
 * no new materials (`06_designer_converter.md:74-79`).
 */
export function offsetsFromDisplacement(geometry: Geometry, displace: (position: Vec3) => Vec3): Vec3[] {
  return geometry.positions.map((position) => {
    const delta = displace(position);
    finiteVec3(delta, 'morph offset');
    return quantiseVec3(delta);
  });
}

/**
 * Non-uniform scale about a pivot, expressed as offsets. This is how the torso
 * squash/stretch pair is generated: scale the mesh about its own centre and store
 * the difference per vertex, so the runtime never has to scale a node.
 */
export function scaleOffsets(geometry: Geometry, pivot: Vec3, scaleDelta: Vec3): Vec3[] {
  return offsetsFromDisplacement(geometry, (position) => [
    (position[0] - pivot[0]) * scaleDelta[0],
    (position[1] - pivot[1]) * scaleDelta[1],
    (position[2] - pivot[2]) * scaleDelta[2],
  ]);
}

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

/**
 * Axis-aligned bounds of geometries that share a space, each shifted by its own
 * world translation. This is the `bounds` field of the sidecar, and the value
 * RNDR-002 uses to place a 1.9 m capsule collider against the mesh.
 */
export function boundsOf(geometries: Geometry[], translations: Vec3[] = []): Bounds {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let seen = false;
  geometries.forEach((geometry, geometryIndex) => {
    const shift: Vec3 = translations[geometryIndex] ?? [0, 0, 0];
    for (const position of geometry.positions) {
      seen = true;
      const point: Vec3 = [position[0] + shift[0], position[1] + shift[1], position[2] + shift[2]];
      for (let axis = 0; axis < 3; axis += 1) {
        const value = point[axis] ?? 0;
        if (value < (min[axis] ?? Infinity)) min[axis] = value;
        if (value > (max[axis] ?? -Infinity)) max[axis] = value;
      }
    }
  });
  if (!seen) throw new Error('boundsOf: no geometry to measure');
  return { min: quantiseVec3(min), max: quantiseVec3(max) };
}

export function triangleCount(geometry: Geometry): number {
  if (geometry.indices.length % 3 !== 0) {
    throw new Error(`geometry has ${String(geometry.indices.length)} indices, not a whole number of triangles`);
  }
  return geometry.indices.length / 3;
}

export function totalTriangles(geometries: Geometry[]): number {
  return geometries.reduce((sum, geometry) => sum + triangleCount(geometry), 0);
}

/** A dangling index or a NaN coordinate must never reach a `.glb`. */
export function assertSound(geometry: Geometry, label: string): void {
  for (const index of geometry.indices) {
    if (!Number.isInteger(index) || index < 0 || index >= geometry.positions.length) {
      throw new Error(`${label}: index ${String(index)} is outside ${String(geometry.positions.length)} vertices`);
    }
  }
  for (const position of geometry.positions) finiteVec3(position, `${label} position`);
  for (const normal of geometry.normals) finiteVec3(normal, `${label} normal`);
  if (geometry.normals.length !== geometry.positions.length) {
    throw new Error(`${label}: ${String(geometry.normals.length)} normals for ${String(geometry.positions.length)} positions`);
  }
}
