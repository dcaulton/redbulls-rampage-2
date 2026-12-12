/**
 * Spatial primitives shared across every package.
 *
 * These are plain data. Renderer and physics adapters convert to their own
 * vector types internally; nothing here imports Three.js or Rapier.
 */

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Yaw-only rotation, in radians. Used by gameplay intent and camera orbit. */
export interface Yaw {
  radians: number;
}

export interface Transform {
  position: Vector3;
  rotation: Quaternion;
}

export interface AABB {
  min: Vector3;
  max: Vector3;
}

export interface Sphere {
  center: Vector3;
  radius: number;
}

export const vec3 = (x: number, y: number, z: number): Vector3 => ({ x, y, z });

export const IDENTITY_QUATERNION: Readonly<Quaternion> = { x: 0, y: 0, z: 0, w: 1 };

export const IDENTITY_TRANSFORM: Readonly<Transform> = Object.freeze({
  position: vec3(0, 0, 0),
  rotation: IDENTITY_QUATERNION,
});
