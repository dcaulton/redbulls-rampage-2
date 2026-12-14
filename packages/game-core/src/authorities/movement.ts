/**
 * Waypoint movement maths (CORE-002).
 *
 * Authority movement in this packet is **kinematic**: an authority integrates a position
 * along a waypoint route with plain `Vector3` arithmetic. It has no collider, cannot be
 * blocked by a wall, and cannot be pushed. That is a deliberate stub boundary
 * (`docs/packets/CORE-002.md` Notes 9, D-307): real authority movement belongs with the
 * Physics packet's character controller plus CONTENT-002's hallway nav data, and 07:72
 * forbids game-core from reaching either. Everything here is pure so the state machine can
 * be tested in `node` without a world.
 *
 * Non-finite inputs are treated as "no information" rather than poisoning an authority's
 * position with `NaN`: `distanceBetween` answers `Infinity` (so nothing is in range of a
 * broken position) and `moveToward` answers a copy of where it started.
 */

import type { Vector3 } from "@rbr2/shared";

/** True only for a usable finite 3-vector. */
export const isFiniteVector = (v: Vector3 | null | undefined): v is Vector3 =>
  v !== null &&
  v !== undefined &&
  Number.isFinite(v.x) &&
  Number.isFinite(v.y) &&
  Number.isFinite(v.z);

export const copyVector = (v: Vector3): Vector3 => ({ x: v.x, y: v.y, z: v.z });

/**
 * Straight-line distance, ignoring the y term a hallway floor makes irrelevant but a
 * basement or rooftop comparison does not. Y is included: 01's campus has a basement and a
 * roof, and an authority on the floor above Roger must not read as standing next to him.
 */
export function distanceBetween(a: Vector3, b: Vector3): number {
  if (!isFiniteVector(a) || !isFiniteVector(b)) return Number.POSITIVE_INFINITY;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Walk from `from` toward `to`, at most `maxDistance` metres.
 *
 * Arriving short of the target returns the target itself, not an approximation: a
 * waypoint advance that lands 1 cm away from the waypoint re-tests false forever, and the
 * "did I get there?" check is how `return` hands control back to `patrol` (D-307).
 */
export function moveToward(from: Vector3, to: Vector3, maxDistance: number): Vector3 {
  if (!isFiniteVector(from)) return { x: 0, y: 0, z: 0 };
  if (!isFiniteVector(to)) return copyVector(from);
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) return copyVector(from);
  const delta = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const distance = Math.sqrt(delta.x * delta.x + delta.y * delta.y + delta.z * delta.z);
  if (distance <= maxDistance || distance === 0) return copyVector(to);
  const scale = maxDistance / distance;
  return { x: from.x + delta.x * scale, y: from.y + delta.y * scale, z: from.z + delta.z * scale };
}

/**
 * Index of the route entry nearest `from`, or `-1` for an empty route.
 *
 * `return` uses this to pick the waypoint to walk back to rather than rewinding the whole
 * patrol loop: D-307's chain ends "return", and an authority that finished a chase at the
 * far end of the hallway should resume from where it is, not lurch back to waypoint 0.
 */
export function nearestWaypoint(route: readonly Vector3[], from: Vector3): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 0; index < route.length; index += 1) {
    const candidate = route[index];
    if (candidate === undefined) continue;
    const distance = distanceBetween(from, candidate);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}
