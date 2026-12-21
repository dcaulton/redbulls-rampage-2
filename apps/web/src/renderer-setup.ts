import {
  cameraFrameFor,
  createThreeRenderer,
  DEFAULT_CAMERA_PRESET_ID,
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
  Vector3,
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
 * The zone ids of a content pack, in the order the pack lists them, deduplicated.
 *
 * A record's `id` is read, not cast: anything that is not a `zone.*` string is not a zone, and
 * inventing a `ZoneId` out of a malformed record would put a zone the renderer has never heard of
 * onto `setActiveZones`. Duplicates go to the first occurrence because `ActiveZone[]` is
 * id-keyed downstream — `MockRenderer.lastActiveZones` keeps the last write per id, so a repeat
 * would silently move a zone's weight rather than announce the collision.
 */
export function packZoneIds(contentZones: readonly Record<string, unknown>[]): ZoneId[] {
  const ids: ZoneId[] = [];
  for (const record of contentZones) {
    const id = record.id;
    if (typeof id !== "string" || id.startsWith("zone.") === false) continue;
    if ((ids as string[]).includes(id)) continue;
    ids.push(id as ZoneId);
  }
  return ids;
}

/**
 * What to hand `IRenderer.setActiveZones` at boot.
 *
 * WRLD-002: the zones come from the content pack, in pack order, when the pack has any. The save's
 * current zone is the one at weight 1 — it is the zone the player was standing in — and the rest
 * ride at weight 0 so the renderer is told which zones exist without being told to load them all;
 * `weight` is "how much of this zone to hold", and `ThreeRenderer.setActiveZones` is still the
 * hallway-stub `zone-roots.ts`, which builds a scene per zone id it is handed. Which zones stream
 * by proximity is WRLD-004's question, not boot's.
 *
 * When the pack carries no usable zone, boot falls back to the labelled hallway stub — the
 * pre-WRLD-002 behaviour, unchanged — so a content failure costs a zone, not the game. `boot()`
 * labels the difference on the overlay (`content: FALLBACK stub`), which is the whole point of
 * keeping the path: D-723's "no silent hallway fallback" is satisfied by *saying* hallway, not by
 * refusing to boot.
 */
export function bootActiveZones(
  contentZones: readonly Record<string, unknown>[] | undefined,
  savedZoneId: ZoneId | undefined,
): readonly ActiveZone[] {
  const ids = packZoneIds(contentZones ?? []);
  if (ids.length === 0) {
    return [{ zoneId: savedZoneId ?? DEFAULT_BOOT_ZONE_ID, weight: 1 }];
  }
  const first = ids[0] as ZoneId;
  const preferred: ZoneId =
    savedZoneId !== undefined && (ids as string[]).includes(savedZoneId) ? savedZoneId : first;
  return ids.map((zoneId) => ({ zoneId, weight: zoneId === preferred ? 1 : 0 }));
}

/**
 * What the player contributes to {@link RenderFrame.camera} (RNDR-004).
 *
 * Before this packet the shell kept its own {@code DEFAULT_CHASE_CAMERA} literal and re-derived a complete
 * framing — distance, yaw, pitch, FOV — every single frame. That literal was a second source of camera
 * truth, and because `setCameraState` took the whole state it handed the frame authority over the rig: an
 * orbit a player performed was undone by the next frame's numbers (the behaviour RNDR-004 exists to close).
 * The literal is gone rather than moved, and the framing half of what it produced now comes from
 * `cameraFrameFor`, which reads the render package's own preset table.
 *
 * The framing in the returned state is therefore *descriptive, not authoritative*: it is what the preset
 * asked for at boot, re-sent every frame, and once the rig holds framing (the resolved `"shell"` mode, or
 * `"auto"` after a command or an initial framing claim) the rig reads only `target` off it. That is what
 * lets this keep being called every frame — D-732 keeps the player's position the sim's, and the frame
 * pump has no notion of who owns which field.
 *
 * The default is `over_shoulder`, D-726's shipped framing; `boot.ts` passes the preset it resolved from
 * `?cam=` / the save, so the boot-time framing and the rig's initial framing come from one decision.
 */
export function playerCameraFraming(
  player: Transform,
  presetId: string = DEFAULT_CAMERA_PRESET_ID,
): CameraState {
  return cameraFrameFor(player.position, presetId);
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
 *
 * The three camera options are RNDR-004's and are forwarded rather than defaulted here: which framing the
 * rig should come up in (`initialCameraFraming`, from `?cam=` / the save), whether the shell is declaring
 * itself the framing source (`cameraAuthority`, whose package default `"auto"` is what lets a shell that
 * never claims framing keep driving the camera through `CameraState`), and how often the rig steps its
 * easing (`cameraStepMs`) are boot's decisions, made once next to the save and the flags. Forwarding them
 * through a `Pick` is what keeps `apps/web` from needing the rig's types anywhere else.
 */
export function createRendererAdapter(
  capability: RendererCapability,
  backendLoaders: BackendLoaderMap | undefined,
  options: Pick<
    ThreeRendererOptions,
    "warn" | "initialCameraFraming" | "cameraAuthority" | "cameraStepMs"
  > = {},
): IRenderer {
  const rendererOptions: ThreeRendererOptions = {
    ...(backendLoaders !== undefined ? { backends: backendLoaders } : {}),
    ...(options.warn !== undefined ? { warn: options.warn } : {}),
    ...(options.initialCameraFraming !== undefined
      ? { initialCameraFraming: options.initialCameraFraming }
      : {}),
    ...(options.cameraAuthority !== undefined ? { cameraAuthority: options.cameraAuthority } : {}),
    ...(options.cameraStepMs !== undefined ? { cameraStepMs: options.cameraStepMs } : {}),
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
  degrade?: (capability: RendererCapability) => RendererCapability,
): RendererCapability {
  // A machine that loses a WebGL2 context has proven it cannot hold that context, not that it has
  // no GPU: `recoverToWebgl2` asks for a replacement with the same backend and quality. Only a
  // `webgpu` boot degrades, and only by one tier — D-714's "degrade one tier, no restart".
  if (capability.backend === "webgl2") {
    return {
      ...capability,
      backend: "webgl2",
      reason: `${capability.reason}; webgl2 fallback after ${lostBackend} device loss (D-714)`,
    };
  }
  const next: RendererCapability = degrade?.(capability) ?? capability;
  return {
    ...next,
    backend: next.backend === "webgpu" ? "webgl2" : next.backend,
    reason: `${next.reason}; webgl2 fallback after ${lostBackend} device loss (D-714)`,
  };
}

/** A `Vector3` from a JSON value, or null when the value cannot say a position. */
function vec3(value: unknown): Vector3 | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, z } = value as { x?: unknown; y?: unknown; z?: unknown };
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { x, y, z };
}

export interface PropEntityPlan {
  /** One box `RenderEntity` per usable record, in pack order. */
  readonly entities: readonly RenderEntity[];
  /** Records the shell could not place, by content id, in pack order. */
  readonly unusable: readonly string[];
}

/**
 * Prop records → box `RenderEntity`s, the WRLD-002 hand-off.
 *
 * This is the props reaching the render path, not prop geometry. The box is exactly the record's
 * `bounds` AABB: size from the span, transform at the bounds centre. The centre is deliberate and
 * it is not the record's `position` — `position` is a ground anchor (a door sits at `y 0` with
 * bounds spanning `y 0…2.6`), so a mesh centred on it is buried to its middle in the slab. WRLD-001
 * states the same rule for colliders, and both the render box and the collider body have to agree
 * about where a prop is or the first smoke test disagrees with the overlay.
 *
 * Real prop geometry — meshes, materials, `yawRadians`, per-zone streaming — is WRLD-004's, and
 * colliders are WRLD-001's. Nothing here reads `kind`, `floor` or `interactable`.
 *
 * A record with no usable id, or without a `bounds` pair whose max exceeds its min on every axis,
 * is listed in `unusable` and gets no entity. No default size, no default position: a prop that
 * cannot be placed is a Content finding the boot line reports, not a grey box at the origin.
 */
export function planPropEntities(
  contentProps: readonly Record<string, unknown>[],
): PropEntityPlan {
  const entities: RenderEntity[] = [];
  const unusable: string[] = [];
  contentProps.forEach((record, index) => {
    const id = typeof record.id === "string" && record.id !== "" ? record.id : `record ${index}`;
    const bounds = record.bounds;
    const min =
      typeof bounds === "object" && bounds !== null
        ? (bounds as { min?: unknown }).min
        : undefined;
    const max =
      typeof bounds === "object" && bounds !== null
        ? (bounds as { max?: unknown }).max
        : undefined;
    const lo = vec3(min);
    const hi = vec3(max);
    if (lo === null || hi === null || hi.x <= lo.x || hi.y <= lo.y || hi.z <= lo.z) {
      unusable.push(id);
      return;
    }
    entities.push({
      entityId: id as EntityId,
      primitive: { kind: "box", size: { x: hi.x - lo.x, y: hi.y - lo.y, z: hi.z - lo.z } },
      transform: {
        position: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      },
      debugLabel: id,
      visible: true,
    });
  });
  return { entities, unusable };
}

/** `formatDebugOverlay` joins its segments with two spaces (`packages/game-core/debug-overlay.ts`). */
const OVERLAY_SEGMENT_SEPARATOR = "  ";

/**
 * Swap one `key:` segment of a formatted overlay line for the shell's own.
 *
 * The line is one string, so the substitution has to be per segment. A regex sweep over it is not
 * a substitution, it is an erasure: a pattern of `content:` plus "everything after" runs to the end
 * of the line and takes the `save:` segment with it — measured, not theorised, when this packet's
 * first draft turned CORE-001b's `save: ok · empty` and `save: error` assertions red. game-core
 * owns the formatter and its segments (`packages/game-core/**` is no-touch here), so the shell
 * replaces only the segments the formatter has no producer for, and leaves every other segment
 * exactly as formatted. If a segment is absent the shell's is appended rather than dropped.
 *
 * WRLD-001 generalised what started as `withContentSegment` so the collider count could get a
 * segment of its own instead of being folded into the pack line.
 */
export function withOverlaySegment(overlay: string, prefix: string, segment: string): string {
  const segments = overlay.split(OVERLAY_SEGMENT_SEPARATOR);
  const index = segments.findIndex((candidate) => candidate.startsWith(prefix));
  if (index === -1) segments.push(segment);
  else segments[index] = segment;
  return segments.join(OVERLAY_SEGMENT_SEPARATOR);
}

/** {@link withOverlaySegment} pinned to the `content:` slot — the name WRLD-002 shipped with. */
export function withContentSegment(overlay: string, contentSegment: string): string {
  return withOverlaySegment(overlay, "content:", contentSegment);
}
