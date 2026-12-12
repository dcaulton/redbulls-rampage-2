import type { ActiveZone, CameraState, RenderFrame, Transform, Vector3, ZoneId } from "@rbr2/shared";

/**
 * Golden-path fixtures (07: packages/testing owns "golden-path fixtures").
 *
 * These are deliberately tiny and deterministic. Anything that varies per test
 * should be built from these with object spreads rather than by editing them.
 */

/** Canon tick rate: 60 Hz fixed step (07, physics options). */
export const FIXED_STEP_HZ = 60;

/** One fixed simulation step in seconds. */
export const stepDt = (): number => 1 / FIXED_STEP_HZ;

export const makeVec3 = (x = 0, y = 0, z = 0): Vector3 => ({ x, y, z });

export const makeTransform = (position: Vector3 = makeVec3()): Transform => ({
  position,
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

/** Third-person hybrid orbit default from the camera contract. */
export const makeCamera = (overrides: Partial<CameraState> = {}): CameraState => ({
  target: makeVec3(0, 1, 0),
  distance: 6,
  yaw: 0,
  pitch: -0.15,
  fieldOfViewDeg: 65,
  ...overrides,
});

export const makeFrame = (tick = 0, alpha = 0, camera: CameraState = makeCamera()): RenderFrame => ({
  tick,
  alpha,
  camera,
});

export const makeZone = (zoneId: ZoneId, weight = 1): ActiveZone => ({ zoneId, weight });

/** The two zones the vertical slice is expected to stream first. */
export const ENTRY_ZONES: readonly ActiveZone[] = [makeZone("zone.dorm_hallway"), makeZone("zone.quad")];
