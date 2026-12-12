/**
 * @rbr2/physics-rapier — Rapier WASM adapter implementing IPhysics.
 *
 * The only package permitted to import Rapier. ARCH-001 created this stub;
 * PHYS-001 delivers the adapter and the WASM loading path.
 */

export const PHYSICS_RAPIER_PACKAGE = "@rbr2/physics-rapier";

/** Player capsule dimensions, per 05_CHARACTER_AND_CONTROLS.md. */
export const PLAYER_CAPSULE = { radius: 0.35, halfHeight: 0.6 } as const;
