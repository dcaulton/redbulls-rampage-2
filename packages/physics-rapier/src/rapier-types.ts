import type * as RapierNamespace from "@dimforge/rapier3d-compat";

/**
 * The Rapier module namespace. It is imported dynamically inside `RapierPhysics.init` because
 * `@dimforge/rapier3d-compat` keeps its WASM inline and must be `init()`-ed before anything in the
 * namespace is touched. It lives here, rather than beside its one user, so
 * {@link GroundedCharacterController} can take the already-loaded namespace as a parameter instead of
 * importing the module itself — which is what lets the controller be constructed in a test without a
 * second WASM load.
 */
export type RapierModule = typeof RapierNamespace;

/**
 * Plain-object stand-ins for Rapier's structural `Vector`/`Rotation` interfaces. Rapier's own versions
 * are `Vector3`/`Quaternion` classes, but every API that takes one accepts a plain object with these
 * fields, and spelling it out here keeps `Math.fround` round-trips out of the adapters' comparisons.
 */
export interface RapierVector {
  x: number;
  y: number;
  z: number;
}

/** See {@link RapierVector}. */
export interface RapierRotation {
  x: number;
  y: number;
  z: number;
  w: number;
}
