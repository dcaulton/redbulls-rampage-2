/**
 * Render-side pose buffering for render entities (RNDR-001a).
 *
 * Canon (07 "Renderer abstraction" + D-708 "fixed-rate simulation, variable-rate
 * render"): a `RenderFrame` carries the simulation `tick` it is interpolated against
 * plus an `alpha` in `[0,1)` "between tick-1 and tick". The simulation publishes
 * entity transforms at 60 Hz; the display may run at any rate. Without interpolation
 * the scene visibly stutters on a 120 Hz panel, while the simulation itself stays
 * deterministic — which is why the renderer, and not game-core, owns the smoothing.
 *
 * This module is deliberately Three.js-free: it works on the plain `Transform` values
 * from `@rbr2/shared`, so the maths is unit-testable in `node` and reusable by any
 * future backend.
 */

import type { EntityId, Quaternion, Transform, Vector3 } from "@rbr2/shared";

interface PoseRecord {
  /** Transform as of `previousTick`; equals `current` until a second tick arrives. */
  previous: Transform;
  previousTick: number;
  current: Transform;
  currentTick: number;
}

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * Fractional simulation tick a frame represents. `RenderFrame` says the frame sits at
 * `alpha` between `tick-1` and `tick`, so the fractional coordinate is `tick-1+alpha`.
 */
export function frameTick(tick: number, alpha: number): number {
  return tick - 1 + clamp01(alpha);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVector3(a: Vector3, b: Vector3, t: number): Vector3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

/**
 * Shortest-arc quaternion interpolation on the plain shared type.
 *
 * Three's `Quaternion.slerp` is not used so the maths stays testable without a scene;
 * the adapter hands the result to `Object3D.quaternion.set()`.
 */
export function slerpQuaternion(a: Quaternion, b: Quaternion, t: number): Quaternion {
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;

  // Negative dot: the antipodal representative traces the same rotation the short way.
  const dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  const magnitude = Math.sqrt(bx * bx + by * by + bz * bz + bw * bw);
  if (magnitude === 0) return { ...a };
  const inverse = 1 / magnitude;
  bx *= inverse;
  by *= inverse;
  bz *= inverse;
  bw *= inverse;

  const cosTheta = Math.min(1, Math.max(-1, a.x * bx + a.y * by + a.z * bz + a.w * bw));
  const out = {
    x: lerp(a.x, bx, t),
    y: lerp(a.y, by, t),
    z: lerp(a.z, bz, t),
    w: lerp(a.w, bw, t),
  };
  const length = Math.hypot(out.x, out.y, out.z, out.w) || 1;
  const normalised = { x: out.x / length, y: out.y / length, z: out.z / length, w: out.w / length };

  // Near-parallel (or antipodal after the flip above): lerp + normalise is stable and
  // sidesteps the divide-by-sin(0) blow-up in the exact formula.
  if (1 - Math.abs(cosTheta) < 1e-6) return normalised;

  const theta = Math.acos(cosTheta);
  const sinTheta = Math.sin(theta);
  const weightA = Math.sin((1 - t) * theta) / sinTheta;
  const weightB = Math.sin(t * theta) / sinTheta;
  return {
    x: a.x * weightA + bx * weightB,
    y: a.y * weightA + by * weightB,
    z: a.z * weightA + bz * weightB,
    w: a.w * weightA + bw * weightB,
  };
}

/** Interpolate two transforms: position lerp, rotation shortest-arc slerp. */
export function lerpTransform(a: Transform, b: Transform, t: number): Transform {
  const k = clamp01(t);
  return {
    position: lerpVector3(a.position, b.position, k),
    rotation: slerpQuaternion(a.rotation, b.rotation, k),
  };
}

/**
 * One pose history per entity.
 *
 * `record` is called from `createOrUpdateEntity`, which carries no tick, so the
 * adapter stamps it with the latest `RenderFrame.tick` it has seen — see
 * `ThreeRenderer.createOrUpdateEntity` for the seeding and restyle rules.
 */
export class PoseBuffer {
  private readonly records = new Map<EntityId, PoseRecord>();

  /** Entities with a pose record — reported through the adapter's stats. */
  get size(): number {
    return this.records.size;
  }

  /**
   * Store `transform` as the entity's state at `tick`.
   *
   * - First sighting: previous and current are both this transform, so the entity
   *   appears where it belongs instead of sliding in from the origin.
   * - Same tick again: a restyle (colour, label, visibility) is not motion, so the
   *   current transform is replaced in place and `previous` is untouched. Without
   *   this rule a re-send inside one tick would halve the entity's apparent speed.
   * - Later tick: the old current becomes previous, the new value becomes current.
   * - Earlier tick: ignored as stale. The buffer never walks backwards, otherwise a
   *   late event could rewind an entity mid-interpolation.
   */
  record(entityId: EntityId, transform: Transform, tick: number): void {
    const existing = this.records.get(entityId);
    if (!existing) {
      this.records.set(entityId, {
        previous: transform,
        previousTick: tick,
        current: transform,
        currentTick: tick,
      });
      return;
    }
    if (tick === existing.currentTick) {
      existing.current = transform;
      return;
    }
    if (tick < existing.currentTick) return;
    this.records.set(entityId, {
      previous: existing.current,
      previousTick: existing.currentTick,
      current: transform,
      currentTick: tick,
    });
  }

  forget(entityId: EntityId): void {
    this.records.delete(entityId);
  }

  has(entityId: EntityId): boolean {
    return this.records.has(entityId);
  }

  /**
   * The transform to draw for `entityId` at frame `(tick, alpha)`, or `undefined`
   * for an entity that has never been recorded.
   *
   * `t` is measured across the record's own tick span, so an entity the gameplay
   * layer updates less often than the sim rate still moves smoothly (it lags
   * slightly), and a frame outside the span clamps to the nearest known state.
   * Extrapolation is deliberately absent: guessing past the last known transform
   * would let the renderer invent position, which is gameplay-visible.
   */
  sample(entityId: EntityId, tick: number, alpha: number): Transform | undefined {
    const record = this.records.get(entityId);
    if (!record) return undefined;
    if (record.currentTick === record.previousTick) return record.current;
    const span = record.currentTick - record.previousTick;
    const t = clamp01((frameTick(tick, alpha) - record.previousTick) / span);
    return lerpTransform(record.previous, record.current, t);
  }

  clear(): void {
    this.records.clear();
  }
}
