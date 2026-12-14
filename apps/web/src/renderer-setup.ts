import {
  createThreeRenderer,
  HALLWAY_MAIN_ZONE,
  type BackendLoaderMap,
  type ThreeRendererOptions,
} from "@rbr2/render-three";
import { PLAYER_CAPSULE } from "@rbr2/physics-rapier";
import type {
  ActiveZone,
  CameraState,
  EntityId,
  IRenderer,
  RendererBackend,
  RendererCapability,
  RenderEntity,
  Transform,
  ZoneId,
} from "@rbr2/shared";

/**
 * Mounting the real adapter (RNDR-001b).
 *
 * Everything here is a decision the composition root has to make before `IRenderer.init`
 * can be called, kept out of `boot.ts` so each one is reachable from a test (`boot.ts`
 * itself stays integration-only; see `boot.test.ts`'s header).
 */

/**
 * The zone the dev page renders. `hallway.main` is the blockout RNDR-001a ships
 * (`buildHallwayStub` — grey boxes, no art implied), and it is the zone ARCH-001 already
 * treats as the default route. A save further along names its own zone; any zone the
 * adapter has no content for is its own loud warning plus background only, so naming a
 * not-yet-built zone here is safe rather than fatal.
 */
export const DEFAULT_BOOT_ZONE_ID: ZoneId = HALLWAY_MAIN_ZONE;

/**
 * What to hand `IRenderer.setActiveZones` at boot: exactly one zone at weight 1 — "fully
 * loaded and visible" in `ActiveZone`'s terms (`packages/shared/src/renderer.ts`) — since
 * the dev page has no zone transition to blend yet.
 */
export function bootActiveZones(savedZoneId: ZoneId | undefined): readonly ActiveZone[] {
  return [{ zoneId: savedZoneId ?? DEFAULT_BOOT_ZONE_ID, weight: 1 }];
}

/**
 * Chase-camera defaults, kept from ARCH-001's placeholder so RNDR-001b changes *what*
 * renders and not *where the camera is*. `pitch` is negative because Three's camera looks
 * down the -Z axis and 07's `CameraState` is the shared contract either backend may use.
 */
export const DEFAULT_CHASE_CAMERA: Omit<CameraState, "target"> = {
  distance: 6,
  yaw: 0,
  pitch: -0.25,
  fieldOfViewDeg: 60,
};

/** The chase camera follows the player capsule; nothing else drives the view yet. */
export function playerCameraState(player: Transform): CameraState {
  return { ...DEFAULT_CHASE_CAMERA, target: player.position };
}

/**
 * The player as a `RenderEntity`: the physics capsule, re-described, never re-measured.
 *
 * `RenderPrimitive` capsule `height` is tip-to-tip (`entity-visuals.ts:63-72` documents
 * that it equals the physics side's `2 * halfHeight + 2 * radius`), so visual and collider
 * agree by construction — the reason this reads `PLAYER_CAPSULE` instead of a literal.
 *
 * The entity id is the one `bootPhysicsInput` and `playerCharacter` already use, so the
 * renderer, the physics body and the WGLD-001 entity snapshot are three views of one
 * thing. `debugLabel` is the same id: it only ever reaches a dev-build surface (07:131
 * step 11), and a name is what makes a draw-call dump readable.
 */
export function playerRenderEntity(entityId: EntityId, transform: Transform): RenderEntity {
  return {
    entityId,
    primitive: {
      kind: "capsule",
      radius: PLAYER_CAPSULE.radius,
      height: 2 * (PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius),
    },
    transform,
    debugLabel: entityId,
  };
}

/**
 * Builds the adapter for the backend the shell decided on.
 *
 * The package takes the decision as a constructor argument — `createThreeRenderer` reads
 * `backend`/`qualityTier` off the capability — and `init()` refuses a
 * `RendererOptions.forceBackend` that contradicts it (`BackendConflictError`). `boot.ts`
 * therefore passes the decided backend in both places: the adapter never gets to second-guess
 * `capability.backend`, and a substituted factory that builds the wrong one fails the boot
 * instead of misreporting itself on the overlay.
 *
 * `backendLoaders` is injectable because the vitest projects run in `node`, where no canvas or
 * GPU exists (both configs say `environment: "node"`); every test of this path hands in fakes,
 * and the real loaders are the package's own `DEFAULT_BACKEND_LOADERS`.
 */
export function createRendererAdapter(
  capability: RendererCapability,
  backendLoaders: BackendLoaderMap | undefined,
  options: Pick<ThreeRendererOptions, "warn">,
): IRenderer {
  const rendererOptions: ThreeRendererOptions = {
    ...(backendLoaders !== undefined ? { backends: backendLoaders } : {}),
    ...(options.warn !== undefined ? { warn: options.warn } : {}),
  };
  return createThreeRenderer(capability, rendererOptions);
}

/**
 * The capability to boot after losing the current backend's device (D-714: "fallback
 * within one frame, no restart").
 *
 * Always WebGL2, including when WebGL2 is what was lost: rebuilding it is the only way to
 * ask the browser for a replacement context, and the alternative — leaving the frame dead
 * — is what D-714 exists to avoid. The original diagnostics are carried over untouched
 * rather than rewritten to look healthy, so the report still says what the machine was
 * actually capable of when the boot began.
 */
export function recoveryCapability(
  capability: RendererCapability,
  lostBackend: RendererBackend,
): RendererCapability {
  return {
    ...capability,
    backend: "webgl2",
    reason: `${capability.reason}; webgl2 fallback after ${lostBackend} device loss (D-714)`,
  };
}
