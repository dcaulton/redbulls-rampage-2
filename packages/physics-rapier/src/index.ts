/**
 * @rbr2/physics-rapier — Rapier WASM adapter implementing IPhysics.
 *
 * The only package permitted to import Rapier. ARCH-001 created this stub; the GRND-001 packet
 * (`docs/packets/GRND-001.md`) owns this directory and covers the adapter and its WASM loading path.
 *
 * The two constants that used to sit here cited `05_CHARACTER_AND_CONTROLS.md` and an owner named
 * `PHYS-001`; neither exists — the context docs run 00-09 and 05 is `CONTENT_AND_SCHOOL_MAP.md`, and
 * PACKETS.md's Wave 1 table has no PHYS-001. `PLAYER_CAPSULE` is unowned tuning and is filed as a
 * context change request in `docs/packets/GRND-001.md`. Its single definition now lives in
 * `backend.ts` (which the adapter imports directly to avoid a cycle through this barrel), so this file
 * re-exports it instead of duplicating the numbers.
 */

export { PHYSICS_BACKEND, PLAYER_CAPSULE } from "./backend";
export { NotImplementedError } from "./not-implemented-error";
export { RapierPhysics } from "./rapier-physics";

import { RapierPhysics } from "./rapier-physics";

export const PHYSICS_RAPIER_PACKAGE = "@rbr2/physics-rapier";

/**
 * A physics world for the composition root to `init()` and drive — the Rapier implementation, and the
 * only one the engine ships (`MockPhysics` in `packages/testing` is the test double).
 *
 * Returned as the concrete class rather than as `IPhysics` because the boot smoke and the debug overlay
 * read `status()`, which `IPhysics` deliberately does not carry — `PhysicsStatus` in
 * `packages/shared/src/physics.ts` is a debug helper, not contract. `RapierPhysics` declares
 * `implements IPhysics`, so anything typed against the contract accepts this unchanged. The world is
 * still inert until the caller awaits `init()`.
 */
export const createPhysics = (): RapierPhysics => new RapierPhysics();
