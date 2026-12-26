/**
 * DSGN-002 — the live 3D preview of the character being edited.
 *
 * Two halves, deliberately split:
 *
 *   - the **controller** (`createPreviewController`) is DOM-free. It owns the debounce, the
 *     "one document at a time" rule, and the asset-swap order, which are the parts that can
 *     leak GPU memory or fight themselves when edits arrive faster than the build.
 *   - the **mount** (`mountCharacterPreview`) owns the canvas, the backend choice, the frame
 *     loop, and the orbit/turntable input. Nothing in it is worth a unit test.
 *
 * The pipeline per accepted edit is `prefab → charpipe → .glb + sidecar → the adapter's
 * character asset loader → one entity`. The build half cannot run in the page:
 * `@rbr2/charpipe/src/builder.ts` imports `node:fs` at module scope (07 forbids a WASM fs),
 * so the bytes are produced by the dev-server route in `vite.config.ts` and come back base64.
 *
 * The asset id is always `char.preview_<record>`: it carries the `char.` prefix RNDR-002's
 * `characterAssetIdOf` requires, and it is never a committed id (`char.roger`), so the preview
 * cannot overwrite the pack. A fresh document with no id yet lands on `char.preview_unnamed`.
 *
 * The dispose contract, which `preview.test.ts` pins: every swap releases the asset the
 * previous render used, and an asset id is only ever released while nothing references it — a
 * superseded load is cancelled before the release, or the cache entry would be freed while its
 * `.glb` bytes are still being parsed.
 */

import { CharacterJointRig, createThreeRenderer } from "@rbr2/render-three";
import type {
  CharacterAssetLibraryStats,
  CharacterAssetSource,
  GaitPose,
  JointAngles,
} from "@rbr2/render-three";
import type {
  CameraState,
  EntityId,
  RenderEntity,
  RenderFrame,
  RendererBackend,
  RendererOptions,
  QualityTier,
} from "@rbr2/shared";
import { createDiagnostics, type Diagnostics } from "./diagnostics";

// ---------------------------------------------------------------------------
// Ids, framing, and the empty source
// ---------------------------------------------------------------------------

/** The one entity this tool shows. `EntityId` is a plain string (shared/src/ids:11). */
export const PREVIEW_ENTITY_ID: EntityId = "preview.character";
/** Every preview asset id starts here, so it can never collide with a committed `char.*`. */
export const PREVIEW_ASSET_PREFIX = "char.preview_";
/** Fallback id for a document that has no `id` field yet. */
export const PREVIEW_UNNAMED_ASSET_ID = `${PREVIEW_ASSET_PREFIX}unnamed`;
/**
 * How long a keystroke waits before it earns a build. charpipe is fast (tens of ms) but the
 * browser pays for a parse plus an upload per accepted build, and a slider drag fires one per
 * pixel. The last edit in a burst is the only one that reaches the loader.
 */
export const PREVIEW_DEBOUNCE_MS = 150;
export const PREVIEW_FIELD_OF_VIEW_DEG = 38;
export const PREVIEW_ELEVATION_DEG = 7;
/** Slow enough to read a silhouette, cheap enough to leave running. */
export const PREVIEW_SPIN_RAD_PER_SEC = 0.42;
/** One press of the ±15° step (ALIVE-6's `±15° steps`). */
export const TURNTABLE_STEP_DEG = 15;
export const DEGREES_PER_RADIAN = 180 / Math.PI;
export const RADIANS_PER_DEGREE = Math.PI / 180;
/** A drag moves the turntable by this many radians per pixel - the sensitivity DSGN-002 shipped. */
export const TURNTABLE_DRAG_RAD_PER_PX = 0.01;

/** Wrap into `[0, 360)`. A non-finite angle reads as 0 rather than as `NaN` in the readout. */
export function normalizeDegrees(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  return ((degrees % 360) + 360) % 360;
}

/** The turntable's readout: exactly `((yaw * 180/π) % 360 + 360) % 360`, so it never shows 361°. */
export function degreesOf(yawRadians: number): number {
  return normalizeDegrees(yawRadians * DEGREES_PER_RADIAN);
}

/** Degrees back to radians, wrapped the same way, so `step` can be spelled in the unit humans read. */
export function radiansOf(degrees: number): number {
  return normalizeDegrees(degrees) * RADIANS_PER_DEGREE;
}

/**
 * The turntable: where the camera sits around the body, and nothing else.
 *
 * Degrees rather than radians despite `CameraState` taking radians, because every control on this
 * row is a degree: the readout, the ±15° step and the reset all speak the unit a person reading the
 * screen uses, and converting at the edge leaves exactly one rounding in the chain.
 *
 * The one behaviour worth stating: **any explicit move stops the idle spin.** DSGN-002's turntable
 * turns by itself so a still character is never a front view only, but a readout that keeps moving
 * cannot be read, and a pose or a reload compared at 17° would not be compared at all. So `reset`,
 * `step`, `turnTo` and `drag` pause the spin (the Spin button resumes it) and the chosen angle
 * stays exactly where it was put.
 */
export interface Turntable {
  /** Camera yaw in radians, as `previewCamera` wants it. */
  yaw(): number;
  /** The readout, in `[0, 360)`. */
  degrees(): number;
  /** Back to 0°, holding still. */
  reset(): void;
  /** One ±15° step; `-1` is counter-clockwise from above, `1` clockwise. */
  step(direction: -1 | 1): void;
  /** Put the camera at a given angle. */
  turnTo(degrees: number): void;
  /** The page's drag, in degrees of camera yaw. */
  drag(deltaDegrees: number): void;
  /** Whether the idle spin is running. */
  spinning(): boolean;
  /** Turn the idle spin on or off. */
  spin(on: boolean): void;
  /** Advance the idle spin by `elapsedMs` of wall clock; a no-op when it is paused. */
  tick(elapsedMs: number): void;
}

export function createTurntable(initialYawRadians: number = 0): Turntable {
  let yaw = Number.isFinite(initialYawRadians) ? initialYawRadians : 0;
  let autoSpin = true;

  /** Every hand-driven move lands here, so pausing the spin cannot be forgotten in one of them. */
  function place(degrees: number): void {
    yaw = radiansOf(degrees);
    autoSpin = false;
  }

  return {
    yaw: () => yaw,
    degrees: () => degreesOf(yaw),
    reset: () => place(0),
    step: (direction) => place(degreesOf(yaw) + direction * TURNTABLE_STEP_DEG),
    turnTo: (degrees) => place(degrees),
    drag: (deltaDegrees) => place(degreesOf(yaw) + deltaDegrees),
    spinning: () => autoSpin,
    spin: (on) => {
      autoSpin = on;
    },
    tick: (elapsedMs) => {
      if (!autoSpin || !Number.isFinite(elapsedMs) || elapsedMs <= 0) return;
      yaw += (PREVIEW_SPIN_RAD_PER_SEC * elapsedMs) / 1000;
      if (yaw >= Math.PI * 2) yaw -= Math.PI * 2;
    },
  };
}


/**
 * The three poses the panel can hold still (ALIVE-6: "walk / run / crouch pose hold").
 *
 * They are authored stills, not gait maths: ANIM-002 owns the speed→amplitude bands and the phase
 * machine, and this file must not pretend to reproduce them. What the hold is for is a *readable*
 * silhouette — a leg split and a flexed knee at a fixed camera angle, so a narrowed hip or a floating
 * attachment cannot hide in a neutral stance. The signs follow `gait.ts:400` (a knee flex is a negative
 * pitch) and the arms counter-swing.
 */
export const PREVIEW_POSE_IDS = ["walk", "run", "crouch"] as const;
export type PreviewPoseId = (typeof PREVIEW_POSE_IDS)[number];

const still = (pitch: number): JointAngles => ({ pitch, yaw: 0, roll: 0 });

/**
 * A pose with no joint left out. `CharacterJointRig.applyPose` skips a joint the pose omits, which
 * would leave that bone at whatever the last gait write put there — a still has to name all eleven so
 * it is the same pose on the first frame and the hundredth.
 */
const POSES: Readonly<Record<PreviewPoseId, GaitPose>> = Object.freeze({
  walk: Object.freeze({
    hips: still(0),
    torso: still(0.02),
    head: still(0.02),
    armUpperL: still(0.26),
    armUpperR: still(-0.26),
    armLowerL: still(0.2),
    armLowerR: still(0.2),
    legUpperL: still(0.42),
    legUpperR: still(-0.42),
    legLowerL: still(-0.15),
    legLowerR: still(-0.55),
  }),
  run: Object.freeze({
    hips: still(0.04),
    torso: still(0.12),
    head: still(-0.06),
    armUpperL: still(0.45),
    armUpperR: still(-0.45),
    armLowerL: still(0.35),
    armLowerR: still(0.35),
    legUpperL: still(0.72),
    legUpperR: still(-0.72),
    legLowerL: still(-0.3),
    legLowerR: still(-0.9),
  }),
  crouch: Object.freeze({
    hips: still(0.1),
    torso: still(0.5),
    head: still(-0.4),
    armUpperL: still(0.3),
    armUpperR: still(0.3),
    armLowerL: still(0.7),
    armLowerR: still(0.7),
    legUpperL: still(0.95),
    legUpperR: still(0.95),
    legLowerL: still(-1.3),
    legLowerR: still(-1.3),
  }),
});

/** The authored still for one id. Frozen: a retarget write must not be able to change it for everyone. */
export function poseById(id: PreviewPoseId): GaitPose {
  return POSES[id];
}

export interface PoseHold {
  /** The held id, or null when the body stands at rest. */
  id(): PreviewPoseId | null;
  /** Hold `id` until released. */
  hold(id: PreviewPoseId): void;
  /** Back to rest. */
  release(): void;
  /** The pose to write this frame, or null. */
  pose(): GaitPose | null;
}

/**
 * Which pose stays on the body.
 *
 * A holder rather than a per-frame argument because the contract is *persistence*: the loop asks the
 * hold every frame and writes whatever it names, last thing before the draw, so a pose cannot be
 * overwritten by the next `renderer.update()` or lost when a reload swaps the instance. The id is
 * kept even while the rig cannot be bound (the panel reports that) so the pose lands as soon as a
 * bindable instance appears.
 */
export function createPoseHold(initial: PreviewPoseId | null = null): PoseHold {
  let held = initial;
  return {
    id: () => held,
    hold: (id) => {
      held = id;
    },
    release: () => {
      held = null;
    },
    pose: () => (held === null ? null : POSES[held]),
  };
}

/**
 * The part of the scene the pose hold needs: node names and entity stamps.
 *
 * Structural and optional-member because this file may not depend on `three`: the adapter hands over a
 * `Scene`, and all this side ever does with it is `traverse` and read `userData.entityId` (which
 * `render-three.ts:1317` stamps on each character instance).
 */
export interface PreviewSceneLike {
  readonly userData?: { readonly entityId?: unknown } | undefined;
  traverse?(callback: (object: PreviewSceneLike) => void): void;
}

/**
 * The one object in `scene` stamped with `entityId`, or null before a load has put one there.
 *
 * Traversal rather than `getObjectsByProperty`: three compares `object[name]` directly, and the stamp
 * lives in `userData`, so the generic lookup would never find it. The visitor records rather than
 * recurses - `traverse` is what descends, and it visits the object it was called on first.
 */
export function previewRootOf(scene: PreviewSceneLike, entityId: EntityId): unknown | null {
  let found: unknown = null;
  const note = (object: PreviewSceneLike): void => {
    if (found === null && object.userData?.entityId === entityId) found = object;
  };
  // No `traverse` at all is an empty scene, not a reason to throw on a frame.
  if (typeof scene.traverse === "function") scene.traverse(note);
  return found;
}


/**
 * The preview asset id for the record being edited.
 *
 * Sanitised rather than validated: the id comes from a text field a human is mid-way through
 * typing, and the loader also refuses anything with `..`, `/` or `\` in it (gltf-character's
 * `httpCharacterAssetSource`), so an unsafe character becomes `_` here instead of becoming a
 * refused load and a red panel.
 */
export function previewAssetId(characterId: string): string {
  const slug = characterId
    .trim()
    .toLowerCase()
    .replace(/^char\./, "")
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^[_.]+|[_.]+$/g, "")
    .slice(0, 64);
  return slug === "" ? PREVIEW_UNNAMED_ASSET_ID : `${PREVIEW_ASSET_PREFIX}${slug}`;
}

/** Axis-aligned box in metres, the shape charpipe's sidecar reports. */
export interface PreviewBounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

/** What a build costs the browser, and what the controller needs from it. */
export interface PreviewBuild {
  /** glTF binary, exactly the bytes `charpipe` writes to `<fileBase>.glb`. */
  readonly glb: Uint8Array;
  /** The v1 binder sidecar, exactly the JSON `charpipe` writes to `<fileBase>.json`. */
  readonly binder: unknown;
  /** Body bounds, used only to frame the camera. */
  readonly bounds?: PreviewBounds;
}

/** A point in metres. `Vector3` in `@rbr2/shared` is this shape; spelled locally. */
export interface Vector3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Frame the camera on a built body.
 *
 * The distance is a multiple of the figure's height rather than a constant so a 0.6 m freshman
 * and a 2.4 m coach both fill roughly the same share of the panel. Values outside the schema's
 * 0.6-2.4 window are legal mid-edit (`state.ts` only flags them), so the distance is clamped
 * rather than trusted, and a build that reports no bounds falls back to a standing-human frame.
 */
export function frameFor(bounds: PreviewBounds | undefined): {
  readonly target: Vector3Like;
  readonly distance: number;
} {
  if (!bounds) return { target: { x: 0, y: 1, z: 0 }, distance: 4.2 };
  const [minX, minY, minZ] = bounds.min;
  const [maxX, maxY, maxZ] = bounds.max;
  const height = Math.max(maxY - minY, 0.25);
  const widest = Math.max(maxX - minX, maxZ - minZ, 0.25);
  return {
    target: { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: (minZ + maxZ) / 2 },
    distance: Math.min(Math.max(Math.max(height, widest * 1.35) * 2.1, 1.2), 24),
  };
}

/**
 * The orbit camera for one frame of the turntable.
 *
 * This is the shared `CameraState` (target + distance + yaw/pitch), which is what both
 * `setCameraState` and `RenderFrame.camera` take - the adapter does the trigonometry, so this
 * module never imports three.
 */
export function previewCamera(
  centre: Vector3Like,
  distance: number,
  yawRadians: number,
  pitchRadians = (PREVIEW_ELEVATION_DEG * Math.PI) / 180,
): CameraState {
  return {
    target: { x: centre.x, y: centre.y, z: centre.z },
    distance,
    yaw: yawRadians,
    pitch: pitchRadians,
    fieldOfViewDeg: PREVIEW_FIELD_OF_VIEW_DEG,
  };
}

/**
 * The entity the preview contributes to the scene graph.
 *
 * `visualState` is deliberately absent: with none, RNDR-002 keeps the binder's authored defaults
 * (morph weights, per-slot colour, attachment visibility), which is the honest reading of "what
 * the pipeline produced from this prefab" - this tool edits a prefab, not a look.
 */
export function previewEntity(assetId: string, debugLabel: string): RenderEntity {
  return {
    entityId: PREVIEW_ENTITY_ID,
    primitive: { kind: "mesh", meshId: assetId },
    transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
    visible: true,
    debugLabel,
  };
}

/**
 * The source the adapter is constructed with.
 *
 * It answers for exactly one asset - whatever the controller last built - and returns `null` for
 * everything else, which the adapter turns into a failed asset plus one warn. Returning `null`
 * rather than throwing for an unknown id is what stops a stale entity, or one left over from a
 * previous document, from taking the panel down.
 */
export function previewAssetSource(
  current: () => { readonly assetId: string; readonly build: PreviewBuild } | null,
): CharacterAssetSource {
  return {
    async fetchCharacter(assetId) {
      const latest = current();
      if (latest === null || latest.assetId !== assetId) return null;
      return { glb: latest.build.glb, binder: latest.build.binder };
    },
  };
}

/** WebGPU first, WebGL2 second - the same order as `apps/web/src/capability.ts`, minus the probe. */
export function pickPreviewBackend(hasWebGpu: boolean): {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;
} {
  return hasWebGpu
    ? { backend: "webgpu", qualityTier: "high" }
    : { backend: "webgl2", qualityTier: "medium" };
}

/** `navigator.gpu`, which the DOM lib does not declare — this repo installs no `@webgpu/types`. */
interface NavigatorWithGpu extends Navigator {
  readonly gpu?: unknown;
}

/** The WebGPU probe, as small as it gets: presence of `navigator.gpu`, not an adapter request. */
export function browserHasWebGpu(): boolean {
  const nav = globalThis.navigator as NavigatorWithGpu | undefined;
  return nav?.gpu !== undefined;
}

/**
 * The adapter this panel draws with.
 *
 * `characterSource` is what makes the difference between this tool and `apps/web`: with a source,
 * a `char.*` entity gets the glTF pipeline; without one (which is what `apps/web` does today,
 * render-three.ts:275) it keeps the placeholder box forever.
 */
const defaultCreatePreviewRenderer: CreatePreviewRenderer = (capability, adapterOptions) =>
  createThreeRenderer(capability, {
    characterSource: adapterOptions.characterSource,
    warn: adapterOptions.warn,
  });

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}


// ---------------------------------------------------------------------------
// The build client - the other half of the dev-server route in vite.config.ts
// ---------------------------------------------------------------------------

/**
 * Dev-only route added by this app's `vite.config.ts`; it does not exist in a production build.
 * The `__` on both sides is the repo's dev-route convention (07:25); the server builds the same
 * string from its pack route's prefix, so the two halves are one convention, not two spellings.
 */
export const PREVIEW_BUILD_ROUTE = "/__rbr2__/character-preview/build";

export interface PreviewBuildRequest {
  /** The `char.preview_*` id the bytes are filed under - the sidecar's `assetId` must match it. */
  readonly assetId: string;
  /** The record id, echoed back in the message the route returns when it refuses. */
  readonly characterId: string;
  /** The prefab exactly as the save path would write it (`prefabToJson`). */
  readonly prefab: unknown;
}

export interface PreviewBuildResponse {
  readonly assetId: string;
  /** base64 of the .glb, because the route answers in JSON. */
  readonly glb: string;
  readonly binder: unknown;
  readonly bounds: PreviewBounds;
  readonly nodes: number;
  readonly triangles: number;
  readonly materials: number;
}

/** Turns a prefab into model bytes. The controller's seam: tests hand it a stub, never charpipe. */
export type BuildPrefab = (assetId: string, prefab: unknown) => Promise<PreviewBuild>;

/** The route's refusal, in the one line the panel has room for. */
export class PreviewBuildRefusedError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly problems: readonly string[],
  ) {
    super(problems.length > 0 ? `${message}: ${problems.join("; ")}` : message);
    this.name = "PreviewBuildRefusedError";
  }
}

/** base64 to bytes without `Buffer` - this module is bundled into the browser build. */
export function decodeBase64(value: string): Uint8Array {
  const binary = globalThis.atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * A `BuildPrefab` that asks the dev server.
 *
 * `fetchImpl` is a parameter rather than a bare global so the failure paths (route missing, route
 * refusing) are testable without a server, and so nothing in this module's import graph reaches
 * for node.
 */
export function previewBuildFetcher(
  fetchImpl: typeof globalThis.fetch = ((...args: Parameters<typeof globalThis.fetch>) =>
    globalThis.fetch(...args)) as typeof globalThis.fetch,
  route: string = PREVIEW_BUILD_ROUTE,
): BuildPrefab {
  return async (assetId, prefab) => {
    const response = await fetchImpl(route, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assetId, characterId: assetId, prefab } satisfies PreviewBuildRequest),
    });
    const text = await response.text();
    let payload: unknown = null;
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const refusal = (payload ?? {}) as { error?: string; problems?: string[] };
      throw new PreviewBuildRefusedError(
        response.status,
        refusal.error ?? `the preview build route answered ${String(response.status)}`,
        refusal.problems ?? [],
      );
    }
    const built = payload as Partial<PreviewBuildResponse> | null;
    if (built === null || typeof built !== "object" || typeof built.glb !== "string" || built.binder === undefined) {
      throw new PreviewBuildRefusedError(response.status, "the preview build route returned no model or sidecar", []);
    }
    return { glb: decodeBase64(built.glb), binder: built.binder, bounds: built.bounds };
  };
}

// ---------------------------------------------------------------------------
// The controller - DOM-free, and the half the tests live on
// ---------------------------------------------------------------------------

/** The slice of the adapter the controller drives. `ThreeRenderer` satisfies it structurally. */
export interface PreviewRendererApi {
  createOrUpdateEntity(entity: RenderEntity): void;
  removeEntity(entityId: EntityId): void;
  loadCharacterAsset(assetId: string): Promise<unknown>;
  disposeCharacterAsset(assetId: string): boolean;
  characterAssetStats(): CharacterAssetLibraryStats;
}

/** One edit as the form sees it: the document, and whether it is worth building. */
export interface PreviewEdit {
  /** The record's `id` field - the source of the asset id, and it may be mid-typing. */
  readonly characterId: string;
  /** `prefabToJson(model.state)`, i.e. the bytes the save path would write. */
  readonly prefab: unknown;
  /** `char.schema.json` says this prefab is well-formed. */
  readonly valid: boolean;
  /** Schema issues, used only for the message. */
  readonly problems?: readonly string[];
}

/** What the panel reads, and what the leak test is asserted against. */
export interface PreviewStatus {
  /** The asset on screen, or `null` when the panel shows a message instead of a model. */
  readonly displayedAssetId: string | null;
  /** The asset id the edit still queued would build under, or `null`. */
  readonly requestedAssetId: string | null;
  /** Accepted builds this session - read this against `residentAssets` for the leak rule. */
  readonly builds: number;
  /** Model loads the adapter completed. */
  readonly loads: number;
  /** Live character instances the adapter reports - stays 1 across rebuilds. */
  readonly instances: number;
  /** Resident assets - stays at 0 or 1, which is the whole leak question. */
  readonly residentAssets: number;
  /** Why the canvas is not showing the current document, or `null`. */
  readonly error: string | null;
  /** A build or load is in flight, or an edit is waiting out its debounce. */
  readonly busy: boolean;
  /** How the camera should sit for whatever is on screen. */
  readonly camera: { readonly target: Vector3Like; readonly distance: number };
}

export interface PreviewControllerOptions {
  readonly renderer: PreviewRendererApi;
  readonly build: BuildPrefab;
  /** `0` builds without waiting (tests); the default coalesces a burst of keystrokes. */
  readonly debounceMs?: number;
  readonly warn?: (message: string) => void;
}

export interface PreviewController {
  /**
   * Record the current document. Cheap and safe on every edit: the debounce plus the single
   * in-flight drain mean only the last edit of a burst reaches charpipe.
   */
  edit(edit: PreviewEdit): void;
  /** Run whatever is waiting and await it, however many rounds that takes. For tests. */
  flush(): Promise<void>;
  /** Take the model off screen and free its asset. Idempotent. */
  clear(): void;
  /** Drop queued work. Does not touch the scene graph - the mount calls `clear()` for that. */
  abort(): void;
  status(): PreviewStatus;
  /** The bytes the adapter's source should be serving right now. */
  current(): { readonly assetId: string; readonly build: PreviewBuild } | null;
}

/**
 * The state machine behind the panel: one document in flight, at most one asset resident.
 *
 * The order inside a swap is load-bearing. It is `create entity` last, and
 * `remove entity -> release old asset -> file new bytes -> load` first, because an asset with a
 * live instance cannot be released (RNDR-002 keeps its geometry alive for that instance and
 * counts it against the ceiling), and creating the entity before its load completes would paint
 * the box placeholder and then start a second load for the same id from `maybeLoadCharacter`.
 *
 * And because the drain is strictly sequential, the controller never holds two loads at once -
 * which matters: `disposeCharacterAsset` drops the cache entry even while a parse is reading it,
 * so releasing a superseded asset mid-flight would free the bytes under the loader.
 */
export function createPreviewController(options: PreviewControllerOptions): PreviewController {
  const { renderer, build } = options;
  const debounceMs = options.debounceMs ?? PREVIEW_DEBOUNCE_MS;
  const warn =
    options.warn ?? ((message: string): void => { console.warn(`[character-designer] ${message}`); });

  let requested: PreviewEdit | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let currentAsset: { assetId: string; build: PreviewBuild } | null = null;
  let displayed: string | null = null;
  let camera = frameFor(undefined);
  let builds = 0;
  let error: string | null = null;

  /** Take the model out of the scene graph and give its asset back. */
  function release(): void {
    if (displayed === null) return;
    renderer.removeEntity(PREVIEW_ENTITY_ID);
    renderer.disposeCharacterAsset(displayed);
    displayed = null;
    currentAsset = null;
  }

  async function runOne(edit: PreviewEdit): Promise<void> {
    const assetId = previewAssetId(edit.characterId);
    if (!edit.valid) {
      release();
      error = `the prefab does not satisfy char.schema.json (${String(edit.problems?.length ?? 0)} issue(s)) - the model returns when it does`;
      return;
    }
    let built: PreviewBuild;
    builds += 1;
    try {
      built = await build(assetId, edit.prefab);
    } catch (cause) {
      release();
      error = `charpipe could not build this prefab: ${describe(cause)}`;
      return;
    }
    // Filing the new bytes after the release keeps `current()` single-valued, so the source the
    // adapter holds can never answer for an id that has already been freed.
    release();
    currentAsset = { assetId, build: built };
    try {
      await renderer.loadCharacterAsset(assetId);
    } catch (cause) {
      release();
      error = `three could not load the model charpipe built: ${describe(cause)}`;
      return;
    }
    displayed = assetId;
    camera = frameFor(built.bounds);
    renderer.createOrUpdateEntity(previewEntity(assetId, assetId));
    error = null;
  }

  async function drain(): Promise<void> {
    while (requested !== null) {
      const edit = requested;
      requested = null;
      try {
        await runOne(edit);
      } catch (cause) {
        // `runOne` handles the failures it expects; this is the belt for a renderer that throws.
        release();
        error = describe(cause);
        warn(`preview: ${error}`);
      }
    }
  }

  function start(): void {
    const run = drain();
    running = run;
    void run.then(undefined, (cause: unknown) => warn(`preview: ${describe(cause)}`));
  }

  return {
    edit(edit) {
      requested = edit;
      if (timer !== undefined) clearTimeout(timer);
      if (debounceMs <= 0) {
        start();
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        start();
      }, debounceMs);
    },
    async flush() {
      for (let round = 0; round < 64; round += 1) {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        if (running !== undefined) {
          const settled = running;
          await settled;
          if (running === settled) running = undefined;
          continue;
        }
        if (requested === null) return;
        start();
      }
      throw new Error("the preview controller did not settle within 64 rounds");
    },
    clear() {
      release();
      error = null;
    },
    abort() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      requested = null;
      // An in-flight load is left alone deliberately - see the note on the drain above. Teardown
      // releases only settled assets, and `renderer.dispose()` takes the rest with the ledger.
    },
    status() {
      const assets = renderer.characterAssetStats();
      return {
        displayedAssetId: displayed,
        requestedAssetId: requested === null ? null : previewAssetId(requested.characterId),
        builds,
        loads: assets.loads,
        instances: displayed === null ? 0 : (assets.instances[displayed] ?? 0),
        residentAssets: assets.assets,
        error,
        busy: timer !== undefined || running !== undefined || requested !== null,
        camera,
      };
    },
    current: () => currentAsset,
  };
}

// ---------------------------------------------------------------------------
// The mount - canvas, backend, frame loop, orbit input. Browser-only by design.
// ---------------------------------------------------------------------------

/** The renderer plus the frame calls the loop needs. `ThreeRenderer` satisfies it. */
export interface PreviewFrameApi {
  update(frame: RenderFrame): void;
  render(frame: RenderFrame): void;
  resize(width: number, height: number, dpr: number): void;
  dispose(): void;
}

/** The adapter as the mount sees it: the controller's calls, the loop's calls, and `init`. */
export interface PreviewRendererHandle extends PreviewRendererApi, PreviewFrameApi {
  init(canvas: HTMLCanvasElement, options: RendererOptions): Promise<void>;
  /**
   * The backend actually in use. Optional because a test fake need not declare one; when present
   * the panel reports it rather than the capability the mount probed, which is the difference
   * between "what this page asked for" and "what is painting".
   */
  readonly backend?: RendererBackend;
  /**
   * The scene being drawn, when the adapter can name one. The pose hold needs it to find the
   * character instance by its `userData.entityId` stamp; an adapter that cannot hand one over leaves
   * the hold unapplied and the panel says so, rather than writing a pose into nothing.
   */
  readonly sceneGraph?: () => PreviewSceneLike;
}

/** What the mount hands the adapter factory - the same shape `apps/web` passes it. */
export type CreatePreviewRenderer = (
  capability: { readonly backend: RendererBackend; readonly qualityTier: QualityTier },
  options: { readonly characterSource: CharacterAssetSource; readonly warn: (message: string) => void },
) => PreviewRendererHandle;

/** What the readout column shows about the preview itself. */
export interface PreviewPanelStats {
  readonly backend: RendererBackend;
  readonly displayedAssetId: string | null;
  readonly builds: number;
  readonly loads: number;
  readonly residentAssets: number;
  readonly instances: number;
  readonly message: string;
  /** Frames painted since the mount; ALIVE-6's `frames > 0`. */
  readonly frames: number;
  /** The turntable readout, `[0, 360)`. */
  readonly yawDegrees: number;
  /** The held pose, or null when the body stands at rest. */
  readonly pose: PreviewPoseId | null;
  /**
   * Whether the held pose was actually written to a bound rig on the last frame. False with a pose
   * held means "the id is chosen but there was nothing to write it on" - a body still loading, or a
   * rig that is not `biped_v1` - which is a fact the panel has to say instead of implying a pose.
   */
  readonly poseApplied: boolean;
}

export interface PreviewPanel {
  readonly controller: PreviewController;
  /** Feed the panel the document the form is now showing; `renderDerived` calls this. */
  show(edit: PreviewEdit): void;
  stats(): PreviewPanelStats;
  /** The turntable the canvas is driven by; the readout row and the ±15° buttons call this. */
  readonly turntable: Turntable;
  /** The pose hold; the walk/run/crouch chips call this. */
  readonly poses: PoseHold;
  /** The four readings this mount owns; `main.ts` merges in what the page owns and publishes it. */
  readonly diagnostics: Diagnostics;
  dispose(): void;
}

export interface MountPreviewOptions {
  /** The panel's host element. The mount owns everything inside it. */
  readonly host: HTMLElement;
  readonly build: BuildPrefab;
  /**
   * The adapter, when the caller already has one.
   *
   * It has to be a *character* adapter: `render-three`'s `bootRenderer()` builds one with no
   * `characterSource` (apps/web's path), and an adapter without a source answers every `char.*`
   * load with the placeholder box — which would make this panel draw a grey crate no matter what
   * the prefab says. That is why `main.ts` lets the mount build its own instead of borrowing the
   * page's; this seam is for a caller that owns a source-backed adapter, and for tests.
   *
   * With it, the capability choice (backend, quality tier) belongs to the caller, and `warn` goes
   * where the caller sends it. Without it, the mount creates its own adapter through
   * `createRenderer` and picks WebGPU or WebGL2 itself.
   */
  readonly renderer?: PreviewRendererHandle;
  /**
   * The adapter factory. Defaults to `createThreeRenderer`; a test hands in one built on
   * `@rbr2/render-three`'s fake backend so the whole panel can run without a GPU.
   */
  readonly createRenderer?: CreatePreviewRenderer;
  /** The WebGPU probe. `navigator.gpu` in the page; a constant in a test. */
  readonly hasWebGpu?: () => boolean;
  readonly debounceMs?: number;
  readonly warn?: (message: string) => void;
  /** `requestAnimationFrame`/`cancelAnimationFrame`, injectable for tests. */
  readonly raf?: (callback: (timeMs: number) => void) => number;
  readonly cancelRaf?: (handle: number) => void;
  /**
   * Where `binder` and `frames` are reported. The page owns `schema` and `record` and hands the same
   * object in, so one status line speaks for all four stages (D-766). Defaults to a fresh record, which
   * is what a test that only asserts the mount needs.
   */
  readonly diagnostics?: Diagnostics;
  /**
   * Called after every painted frame, with the mount's diagnostics. `main.ts` uses it to keep the
   * degrees readout, the pose chips and `window.__designer` in step with the loop without re-rendering
   * the whole page.
   */
  readonly onFrame?: (diagnostics: Diagnostics) => void;
}

/**
 * Attach the preview to the DOM: the canvas, the turntable, and the drag-to-orbit input.
 *
 * The loop exists because a static character is hard to read - the point of this panel is the
 * silhouette a prefab change moved, and a quarter turn per two seconds shows a wrong hip width or
 * a floating attachment that a front view hides. It stops on its own when the tab is hidden.
 */
export function mountCharacterPreview(options: MountPreviewOptions): PreviewPanel {
  const warn = options.warn ?? ((message: string): void => { console.warn(`[character-designer] ${message}`); });
  const raf = options.raf ?? ((callback: (time: number) => void) => requestAnimationFrame(callback));
  const cancelRaf = options.cancelRaf ?? ((handle: number) => cancelAnimationFrame(handle));

  const capability = pickPreviewBackend(options.hasWebGpu?.() ?? browserHasWebGpu());
  const createRenderer = options.createRenderer ?? defaultCreatePreviewRenderer;

  const canvas = document.createElement("canvas");
  canvas.className = "preview-canvas";
  canvas.setAttribute("aria-label", "Turntable view of the character being edited, in three dimensions");
  const message = document.createElement("p");
  message.className = "preview-msg";
  message.hidden = true;
  const host = options.host;
  host.append(canvas, message);

  // The adapter asks its source for bytes the instant a load starts, and the controller is what
  // holds those bytes - so the source closes over a holder the controller fills in below it.
  let served = (): { readonly assetId: string; readonly build: PreviewBuild } | null => null;
  // One adapter, whichever way it arrived. Building a second one when the caller supplied an
  // adapter would mean two GPU contexts on one canvas, and the controller driving the idle one.
  const renderer: PreviewRendererHandle =
    options.renderer ??
    createRenderer(capability, {
      characterSource: previewAssetSource(() => served()),
      warn,
    });
  const controller = createPreviewController({
    renderer,
    build: options.build,
    debounceMs: options.debounceMs,
    warn,
  });
  served = controller.current;

  let mountError: string | null = null;
  void renderer
    .init(canvas, { forceBackend: capability.backend, qualityTier: capability.qualityTier })
    .catch((cause: unknown) => {
      mountError = `the ${capability.backend} backend could not start on this canvas: ${describe(cause)}`;
      warn(`preview: ${mountError}`);
    });

  const diagnostics = options.diagnostics ?? createDiagnostics();
  const turntable = createTurntable(0.6);
  const poses = createPoseHold();
  let dragging = false;
  let lastPointerX = 0;
  let lastTimeMs = 0;
  let tick = 0;
  let frames = 0;
  let poseApplied = false;
  let handle: number | undefined;
  let disposed = false;
  /**
   * The last `binder` state written to the diagnostics, so a quiet frame allocates nothing and a
   * changed one is still reported the moment it changes. `start()` is deliberately not sticky-cached:
   * it is the panel's "in progress" and repeating it is harmless.
   */
  let binderReport = "";
  /**
   * The rig bound to the instance the adapter is currently drawing, and the instance itself. Rebound
   * whenever that object differs, because a reload swaps the instance and a pose written on the dead
   * one would be a pose the user cannot see.
   */
  let rig: CharacterJointRig | null = null;
  let rigRoot: unknown = null;

  const onPointerDown = (event: PointerEvent): void => {
    dragging = true;
    lastPointerX = event.clientX;
    canvas.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    turntable.drag((event.clientX - lastPointerX) * TURNTABLE_DRAG_RAD_PER_PX * DEGREES_PER_RADIAN);
    lastPointerX = event.clientX;
  };
  const onPointerUp = (): void => {
    dragging = false;
  };
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);

  const sizeTo = (): void => {
    const width = Math.max(canvas.clientWidth, 1);
    const height = Math.max(canvas.clientHeight, 1);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    renderer.resize(width, height, globalThis.devicePixelRatio ?? 1);
  };

  /**
   * `binder` is this mount's stage: the backend started, charpipe built, the adapter loaded it.
   *
   * Written on change only. A frame that reports nothing new allocates nothing, and a frame that
   * carries a new problem says so the first time it is seen - which is what makes the panel's failure
   * the *reason* (`The 3D preview could not start: …`) rather than a guess.
   */
  const reportBinder = (): void => {
    const status = controller.status();
    const problem = mountError ?? status.error;
    if (problem !== null) {
      const report = `failed:${problem}`;
      if (binderReport !== report) {
        binderReport = report;
        diagnostics.fail("binder", problem);
      }
      return;
    }
    if (status.displayedAssetId !== null) {
      const report = `ok:${status.displayedAssetId}`;
      if (binderReport !== report) {
        binderReport = report;
        diagnostics.pass("binder", `charpipe built and the adapter loaded ${status.displayedAssetId}`);
      }
      return;
    }
    const requested = status.requestedAssetId;
    binderReport = `pending:${requested ?? ""}`;
    diagnostics.start("binder", requested === null ? "waiting for the first document" : `building ${requested}…`);
  };

  const sync = (): void => {
    const problem = mountError ?? controller.status().error;
    message.hidden = problem === null;
    message.textContent = problem ?? "";
    message.classList.toggle("bad", problem !== null);
    canvas.hidden = problem !== null;
  };

  /**
   * Write the held pose, last thing before the draw.
   *
   * Order is the contract: `renderer.update()` may have run a locomotion pass over these same joints
   * (`CharacterLocomotion.apply`), so a pose written before it would be overwritten every frame. The
   * pose is also re-established from the hold rather than pushed once, which is what makes it survive
   * the reload that swaps the instance under it. Both facts are why `poseApplied` is an observation of
   * the last frame and not a flag from the click.
   */
  const applyHeldPose = (): void => {
    poseApplied = false;
    const pose = poses.pose();
    if (pose === null) return;
    const scene = renderer.sceneGraph?.();
    if (scene === undefined) return;
    // A held pose with no instance yet walks the scene once per frame until the body appears; the
    // scene is small and this stops the moment a bind succeeds.
    const root = previewRootOf(scene, PREVIEW_ENTITY_ID);
    if (root === null) return;
    if (rig === null || rigRoot !== root) {
      // `bind` wants a `three` `Object3D` and this file does not import `three`; the adapter's scene is
      // the authority on what the stamped object is, so the cast sits at this one seam.
      rig = CharacterJointRig.bind(root as Parameters<typeof CharacterJointRig.bind>[0]);
      rigRoot = root;
    }
    if (rig === null) return;
    rig.applyPose(pose);
    poseApplied = true;
  };

  const frame = (timeMs: number): void => {
    if (disposed) return;
    handle = raf(frame);
    const deltaMs = lastTimeMs === 0 ? 16 : Math.min(timeMs - lastTimeMs, 250);
    lastTimeMs = timeMs;
    turntable.tick(deltaMs);
    tick += 1;
    sizeTo();
    const { camera } = controller.status();
    const state = previewCamera(camera.target, camera.distance, turntable.yaw());
    const renderFrame = { tick, alpha: 0, camera: state };
    renderer.update(renderFrame);
    applyHeldPose();
    renderer.render(renderFrame);
    frames += 1;
    diagnostics.setFrames(frames);
    sync();
    reportBinder();
    options.onFrame?.(diagnostics);
  };
  handle = raf(frame);

  return {
    controller,
    turntable,
    poses,
    diagnostics,
    show(edit) {
      controller.edit(edit);
    },
    stats() {
      const status = controller.status();
      return {
        backend: renderer.backend ?? capability.backend,
        displayedAssetId: status.displayedAssetId,
        builds: status.builds,
        loads: status.loads,
        residentAssets: status.residentAssets,
        instances: status.instances,
        message: mountError ?? status.error ?? status.displayedAssetId ?? "no model yet",
        frames,
        yawDegrees: turntable.degrees(),
        pose: poses.id(),
        poseApplied,
      };
    },
    dispose() {
      disposed = true;
      if (handle !== undefined) cancelRaf(handle);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      controller.abort();
      controller.clear();
      // `dispose()` only releases settled assets; an asset whose load never completed goes with
      // the adapter's ledger, which is what the next line frees.
      renderer.dispose();
      rig = null;
      rigRoot = null;
      host.replaceChildren();
    },
  };
}



