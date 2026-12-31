import { describe, expect, it } from "vitest";
import type {
  ActiveZone,
  AudioStatus,
  CameraCommand,
  CameraState,
  CharacterDesc,
  ColliderShape,
  CollisionEvent,
  CutsceneId,
  GameEventPayload,
  IAudio,
  IRenderer,
  MovementIntent,
  PhysicsOptions,
  PhysicsStatus,
  QualityTier,
  QueryResult,
  RayHit,
  RenderEntity,
  RenderFrame,
  RendererBackend,
  RendererCapability,
  RendererOptions,
  RigidBodyDesc,
  SaveEnvelope,
  Transform,
  TriggerEvent,
  Unsubscribe,
  Vector3,
} from "@rbr2/shared";
// AUD-002: the director's own types come from `@rbr2/game-core`, which an app test is allowed to name
// (`eslint.config.js`, the `apps/**/*.test.ts` block). `@rbr2/audio` is not on that list, so the boot double below
// restates the bed seam structurally rather than importing `MusicBedControls` — see `FakeMusicBedMembers`.
import {
  MUSIC_DIRECTOR_DUCKS,
  SAVE_STORAGE_KEY,
  debugOverlayIdentity,
  GameEventBus,
  type MusicBedStatusPort,
  type MusicDuckRequest,
  type StorageLike,
} from "@rbr2/game-core";
import { HUD_HIDDEN_CLASS, HUD_STYLE_ID, type HudNode, type HudSurface } from "@rbr2/ui";
import {
  boot,
  PhysicsStartupError,
  PLAYER_CHARACTER,
  PLAYER_ENTITY_ID,
  resolveShowDebugOverlay,
  type BootOptions,
  type GameHandle,
  type PhysicsWorld,
} from "./boot";
import type { AudioGestureHost } from "./audio-setup";
import type { CapabilityProbe } from "./capability";
import {
  CAMERA_ORBIT_RADIANS_PER_PIXEL,
  CAMERA_PITCH_RADIANS_PER_PIXEL,
  CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL,
  type PointerLockRequestTarget,
} from "./camera-gestures";
import {
  CHARACTER_FALLBACK_CAPSULE,
  DEFAULT_BOOT_ZONE_ID,
  type CharacterVisualNote,
  characterVisualLine,
  playerCameraFraming,
} from "./renderer-setup";

/**
 * Composition-root contract (GRND-001 / GRND-001b / CORE-001b).
 *
 * 09_ACCEPTANCE_AND_RISKS.md "Boot and renderer" requires the debug overlay to show the
 * selected backend and quality tier, GRND-001 adds the physics backend, body count and step
 * Hz, and CORE-001b adds what game-core's save adapter and heat system contribute. Those
 * criteria are easy to ship without, because the shell's canvas is intentionally blank — so
 * they are pinned here, at the seam that produces them.
 *
 * CORE-001b moved the frame pump into game-core's `createFixedLoop` and the overlay's
 * formatting into `formatDebugOverlay`. The cases that used to construct driver-loop
 * options by hand (spiral-of-death cap, fractional remainder, stop idempotency) are now
 * `packages/game-core/src/core/fixed-loop.test.ts`'s; what remains is the composition
 * root's own responsibility: what gets registered on the loop, what one rendered frame
 * does to the renderer and the panel, and how save state reaches the boot log.
 *
 * The unit project runs in `node` (vitest.config.ts: "no browser, no GPU, no WASM"), so the
 * DOM is a structural stand-in, the frame clock is injected through `GameHandle.start`, and
 * `boot()` is always handed a renderer, a physics binding, a capability probe and a storage
 * double. Real Rapier is exercised in the integration project
 * (`test/boot-rapier-physics.test.ts`), never here. `fixedStepMs` is an exact integer so
 * tick counts never depend on float rounding of 1000/60.
 */

interface TextRoot {
  textContent: string;
}

/** The `#stub-notice` element `main.ts` hands boot; hidden until the renderer has a story. */
interface NoticeRoot {
  textContent: string;
  hidden: boolean;
}

/** A probe with no WebGPU and a WebGL2 context that always exists — no GPU needed. */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 2,
};

/** The same WebGL2 path on an 8-core machine -> tier "medium". */
const WEBGL2_MEDIUM_PROBE: CapabilityProbe = { ...WEBGL2_PROBE, hardwareConcurrency: 8 };

/** A WebGPU adapter is present -> WebGPU wins; 8 cores at dpr 1 -> tier "high". */
const WEBGPU_PROBE: CapabilityProbe = {
  gpu: { requestAdapter: async () => ({ name: "test-adapter" }) },
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/**
 * Minimal `IPhysics` + `status()` stand-in that records what the composition root asks of
 * it. `@rbr2/testing`'s MockPhysics is deliberately not used here: the integration project
 * is the only place allowed to import that package (ARCH-001).
 */
interface StubPhysics extends PhysicsWorld {
  readonly backend: string;
  readonly inits: PhysicsOptions[];
  readonly stepCalls: number[];
  readonly characters: CharacterDesc[];
  /**
   * PLY-008: every `setKinematicTarget` the composition root made, and how far the boot had come when it did.
   * The spawn placement is a one-shot that must land after `createCharacter` and before the first fixed tick,
   * and a plain call count cannot show either half of that — `charactersAt` shows the capsule existed to be
   * placed, `stepsAt` shows no tick had consumed a pose yet.
   */
  readonly placements: Array<{
    readonly id: string;
    readonly target: Transform;
    readonly charactersAt: number;
    readonly stepsAt: number;
  }>;
  /**
   * Every body id handed to `createBody`. PLY-005 needs it: a character the pack *places* is a renderer
   * entity only, and the only way to show that no physics body came with it is to count the bodies that did.
   */
  readonly bodies: string[];
  /**
   * PLY-004: every `MovementIntent` boot's movement system handed the world, and the order the two sim
   * calls arrived in — `intents` alone cannot show that the intent precedes the step that consumes it.
   */
  readonly intents: MovementIntent[];
  readonly calls: Array<"intent" | "step">;
  disposeCount: number;
}

function stubPhysics(
  behaviour: { initThrows?: Error; status?: PhysicsStatus } = {},
): StubPhysics {
  const status = behaviour.status ?? {
    initialised: true,
    wasmLoaded: true,
    bodyCount: 1,
    stepHz: 60,
  };
  const stub: StubPhysics = {
    backend: "stub",
    inits: [],
    stepCalls: [],
    characters: [],
    placements: [],
    bodies: [],
    intents: [],
    calls: [],
    disposeCount: 0,
    async init(options: PhysicsOptions): Promise<void> {
      if (behaviour.initThrows) throw behaviour.initThrows;
      stub.inits.push(options);
    },
    step(dt: number): void {
      stub.calls.push("step");
      stub.stepCalls.push(dt);
    },
    createCharacter(_id: string, desc: CharacterDesc): void {
      stub.characters.push(desc);
    },
    createBody(id: string, _desc: RigidBodyDesc): void {
      stub.bodies.push(id);
    },
    removeBody(_id: string): void {},
    applyMovementIntent(_id: string, intent: MovementIntent): void {
      stub.calls.push("intent");
      stub.intents.push(intent);
    },
    applyImpulse(_id: string, _impulse: Vector3): void {},
    setKinematicTarget(id, target): void {
      // PLY-008: a recorder, not a no-op. "The shell never moves the capsule" and "the shell placed the capsule
      // at the spawn" are the same absence of a call unless somebody is counting — and counting when, which is
      // what separates a spawn placement from a stray per-tick teleport.
      stub.placements.push({
        id,
        target,
        charactersAt: stub.characters.length,
        stepsAt: stub.stepCalls.length,
      });
    },
    getTransform: (): Transform => ({
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    }),
    getVelocity: (): Vector3 => ({ x: 0, y: 0, z: 0 }),
    raycast(): RayHit | null {
      return null;
    },
    queryShape(_shape: ColliderShape): QueryResult[] {
      return [];
    },
    drainCollisionEvents(): CollisionEvent[] {
      return [];
    },
    drainTriggerEvents(): TriggerEvent[] {
      return [];
    },
    status: (): PhysicsStatus => status,
    dispose(): void {
      stub.disposeCount += 1;
    },
  };
  return stub;
}

/**
 * The renderer boot mounts, substituted.
 *
 * `@rbr2/testing`'s MockRenderer is off-limits in this project (only the integration project may
 * import that package — ARCH-001), and until RNDR-001b the double here was the production
 * `PlaceholderRenderer` with counters bolted on. There is no placeholder any more, so the fake
 * implements the whole `IRenderer` surface (packages/shared/src/renderer.ts) and records it: what
 * is worth pinning is the sequence the composition root asks of *whatever* adapter it is handed —
 * init on the canvas, the decided backend pinned in the options, one zone at weight 1, then one
 * update+render pair per animation frame.
 *
 * A fake echoes the capability it was built with back as `backend`/`qualityTier`, which is what
 * `createThreeRenderer` does. Boot's identity check therefore passes for the right reason (both
 * sides were told the same thing) and only fails when a test overrides the echo with `reportAs`.
 */
/**
 * What the fake answers through `getCameraState` (PLY-004): the chase-camera default, yaw 0. A test that
 * wants a turned camera — which the movement basis must be pinned at, since yaw 0 is also world-forward —
 * overwrites `cameraState` on the mounted renderer.
 */
const FAKE_CAMERA_STATE: CameraState = {
  target: { x: 0, y: 0, z: 0 },
  distance: 6,
  yaw: 0,
  pitch: -0.25,
  fieldOfViewDeg: 60,
};

interface FakeRenderer extends IRenderer {
  readonly counts: {
    init: number;
    update: number;
    render: number;
    resize: number;
    dispose: number;
  };
  readonly initOptions: RendererOptions[];
  readonly zoneCalls: Array<readonly ActiveZone[]>;
  readonly resizes: Array<{ width: number; height: number; dpr: number }>;
  readonly entities: Map<string, RenderEntity>;
  readonly frames: RenderFrame[];
  /**
   * ARCH-004 camera commands the loop sent. Since `PLY-003` the only thing that can fill this is the player's own
   * gesture: the loop forwards `cameraGestureCommands()` — a left-drag as `yaw`/`pitch`, a wheel as `zoom` — and
   * nothing else. The composition root still never states a framing preference on this channel; it hands the
   * resolved framing to the adapter once, at construction, and afterwards only re-describes that framing through
   * `RenderFrame.camera`. Interpreting, clamping and owning the resulting state stays `RNDR-004`'s.
   *
   * So a test that dispatches no pointer or wheel motion reads this as `[]` — which is a fact about that test's
   * input, not evidence that the channel is unused.
   */
  readonly cameraCommands: CameraCommand[];
  /**
   * What `getCameraState` answers (PLY-004). Writable so a test can stage a turned camera — the movement
   * basis has to be pinned at a non-zero yaw, because at zero a world-relative bug is invisible — or `null`,
   * which is the contract's "no camera state yet" answer and must make boot say so.
   */
  cameraState: CameraState | null;
  /**
   * The RNDR-005 character-visuals report, present only when the case asked for one. `IRenderer` does not
   * require the accessor, so the default double has none — which is the shape `packages/testing`'s mock has,
   * and the shape boot has to keep drawing an overlay line for.
   */
  readonly characterVisualReport?: () => FakeCharacterVisualReport;
  /** Fire the handler boot registered through `onDeviceLost`, as a lost GPU would. */
  loseDevice(): void;
}

interface FakeRendererOptions {
  /** Report a backend/tier other than the one boot decided — a factory that disobeyed. */
  readonly reportAs?: { readonly backend?: RendererBackend; readonly qualityTier?: QualityTier };
  /** Fail `init` from this many builds onward (0-indexed): a backend that cannot come up. */
  readonly failInitFrom?: number;
  /** Hold `init` open this long, so a rebuild can be interrupted by `dispose()`. */
  readonly slowInitMs?: number;
  /**
   * Answer `characterVisualReport()` (RNDR-005 **R5-5**). Unset means the renderer has no such accessor —
   * today's `IRenderer` and `packages/testing`'s mock — which is a case in its own right.
   */
  readonly characterVisualReport?: () => FakeCharacterVisualReport;
}

/**
 * The zone prop stub builder boot builds per mount and hands `createRenderer` (WRLD-004 **D7**).
 *
 * Read off boot's own seam rather than named out of `@rbr2/render-three`: an `apps/web` test may name
 * `@rbr2/shared`, `@rbr2/testing`, `@rbr2/game-core` and `@rbr2/ui` only (eslint.config.js), and what the
 * fake has to hold is exactly the argument the composition root declared — never a renderer it built.

/**
 * The AUD-002 double: the AUD-001 engine plus the eight bed members, so `isMusicBedControls`
 * (`packages/audio/src/audio-adapter.ts`) accepts it and `boot()`'s music branch runs. `fakeAudioEngine()` on its own
 * is the `?audio=mock` shape — the inert path AUD-001 D5 — and it has to stay that way.
 *
 * The two call logs carry the same entries on purpose. `musicCalls` answers "did the beds start, and once"; `calls`
 * answers the question the bed log cannot, because {@link GameHandle.dispose} has to stop the beds before it hands the
 * same object to `audio.dispose()` (UI-001's listener ordering).
 */
/**
 * The status the shell and the director read, restated from game-core's `MusicBedStatusPort` plus the rows the real
 * `AudioMusicStatus` (`packages/audio/src/music/types.ts:136`) carries on top. The five fields the port declares are
 * type-checked against game-core; the rest are this double's own bookkeeping, and if one of them drifted the boot
 * tests would still pass — they are here so the fake answers a status question the way the adapter does.
 */
interface FakeMusicStatus extends MusicBedStatusPort {
  readonly scorePlaying: boolean;
  readonly ambiencePlaying: boolean;
  readonly keyName: string;
  readonly beatsPerBar: number;
  readonly barsPerLoop: number;
  readonly secondsPerBar: number;
  readonly barsPlayed: number;
  readonly sourcesActive: number;
  readonly fallbacks: Readonly<Record<string, number>>;
  readonly outputReady: boolean;
}

/**
 * The eight bed members {@link isMusicBedControls} probes (`packages/audio/src/audio-adapter.ts:147`), declared here
 * instead of imported: an app test may not name `@rbr2/audio`, so the double mirrors the adapter's seam. Required
 * rather than optional — game-core's `MusicBedPort` makes every member optional because it has to accept an engine
 * with no beds at all, and this type is the opposite case.
 *
 * Nothing type-checks the mirror against the adapter, and that is deliberate: the guard is runtime. If a member name
 * drifts, `isMusicBedControls` rejects the double, `boot()` takes the inert branch, and every assertion in the
 * `music beds at the boot seam` block below fails loudly instead of quietly passing.
 */
interface FakeMusicBedMembers {
  startMusicBed(): boolean;
  stopMusicBed(): void;
  startAmbienceBed(): boolean;
  stopAmbienceBed(): void;
  duckMusic(request?: MusicDuckRequest): boolean;
  restoreMusic(): void;
  tickMusic(): number;
  musicStatus(): FakeMusicStatus;
}

interface FakeMusicAudioEngine extends FakeAudioEngine, FakeMusicBedMembers {
  /** Bed calls in order; each one is also in {@link FakeAudioEngine.calls}, so disposal can be ordered against them. */
  readonly musicCalls: string[];
}

function fakeMusicAudioEngine(): FakeMusicAudioEngine {
  const base = fakeAudioEngine();
  const musicCalls: string[] = [];
  let score = false;
  let ambience = false;
  let ducked = false;
  let duckGain = 1;
  const ask = (name: string, then: () => void): void => {
    base.calls.push(name);
    musicCalls.push(name);
    then();
  };
  const running = (): boolean => base.status().contextState === "running";
  return {
    ...base,
    // `...base` reads the `unlocked` getter once; keep it live behind the copy.
    get unlocked(): boolean {
      return base.unlocked;
    },
    musicCalls,
    // A bed cannot start into a suspended context — the adapter's own rule, restated here because the exit gate
    // depends on it: a fake that took a start at `suspended` would let a test watch a lie.
    startMusicBed: (): boolean => {
      if (!running()) return false;
      ask("startMusicBed", () => {
        score = true;
      });
      return true;
    },
    stopMusicBed: (): void => {
      ask("stopMusicBed", () => {
        score = false;
      });
    },
    startAmbienceBed: (): boolean => {
      if (!running()) return false;
      ask("startAmbienceBed", () => {
        ambience = true;
      });
      return true;
    },
    stopAmbienceBed: (): void => {
      ask("stopAmbienceBed", () => {
        ambience = false;
      });
    },
    duckMusic: (request?: MusicDuckRequest): boolean => {
      // The adapter's answer when no bed is up: there was nothing to pull down, and a director that counted this as a
      // duck would be reporting a depth the host never applied.
      if (!score && !ambience) return false;
      ask("duckMusic", () => {
        ducked = true;
        duckGain = request?.gain ?? 1;
      });
      return true;
    },
    restoreMusic: (): void => {
      ask("restoreMusic", () => {
        ducked = false;
        duckGain = 1;
      });
    },
    // The frame pump's own counter: the boot side calls this once per rendered frame, and the assertion counts calls.
    tickMusic: (): number => {
      ask("tickMusic", () => undefined);
      return 0;
    },
    musicStatus: (): FakeMusicStatus => ({
      scorePlaying: score,
      ambiencePlaying: ambience,
      playing: score || ambience,
      ducked,
      duckGain,
      // The tempo and key the overlay prints. They come from `packages/audio/src/music/tables.ts` in the real engine
      // (**N-6**); the double states its own so a test can assert the shell printed what the host reported.
      tempoBpm: 92,
      keyLabel: "Dm",
      keyName: "D natural minor",
      beatsPerBar: 4,
      barsPerLoop: 4,
      secondsPerBar: (60 / 92) * 4,
      barsPlayed: 0,
      sourcesActive: score || ambience ? 1 : 0,
      fallbacks: {},
      outputReady: running(),
    }),
  };
}

/**
 * The zone prop stub builder boot builds per mount and hands `createRenderer` (WRLD-004 **D7**).
 *
 * Read off boot's own seam rather than named out of `@rbr2/render-three`: an `apps/web` test may name
 * `@rbr2/shared`, `@rbr2/testing`, `@rbr2/game-core` and `@rbr2/ui` only (eslint.config.js), and what the
 * fake has to hold is exactly the argument the composition root declared — never a renderer it built.
 */
type ZonePropStubBuilder = Parameters<NonNullable<BootOptions["createRenderer"]>>[1];

/**
 * Boot's structural read of `characterVisualReport()` (RNDR-005 **R5-5**), restated rather than imported.
 *
 * An `apps/web` test may name `@rbr2/shared`, `@rbr2/testing`, `@rbr2/game-core` and `@rbr2/ui` only
 * (eslint.config.js), and `boot.ts` itself reads the accessor through a local structural cast for the same
 * reason. This is the subset of the report the composition root consumes — counts, whether a source exists,
 * and the fallback fields the degradation line is built from.
 */
interface FakeCharacterVisualReport {
  readonly placement: "world" | "camera-rig";
  readonly source: boolean;
  readonly instances: number;
  readonly rigInstanceCount: number;
  readonly fallbacks: readonly {
    readonly entityId: string | null;
    readonly assetId: string;
    readonly reason: "no-source" | "missing" | "load" | "binder";
    readonly detail: string;
  }[];
}

interface FakeRendererFactory {
  /** Every renderer boot has built, in order — index 1 is a D-714 replacement. */
  readonly built: FakeRenderer[];
  /**
   * The zone prop stub builder each build was handed, parallel to `built` (WRLD-004 **D7**). `undefined` is a
   * boot that mounted an adapter with no content-fed builder — which is what the geometry seam is, so a test
   * can tell "no props in the pack" from "boot forgot to pass the builder".
   */
  readonly propSources: Array<ZonePropStubBuilder | undefined>;
  create(capability: RendererCapability, propStubSource?: ZonePropStubBuilder): IRenderer;
}

function fakeRenderers(options: FakeRendererOptions = {}): FakeRendererFactory {
  const built: FakeRenderer[] = [];
  const propSources: Array<ZonePropStubBuilder | undefined> = [];
  return {
    built,
    propSources,
    create(capability: RendererCapability, propStubSource?: ZonePropStubBuilder): IRenderer {
      const index = built.length;
      propSources.push(propStubSource);
      const deviceLostHandlers: Array<() => void> = [];
      const renderer: FakeRenderer = {
        backend: options.reportAs?.backend ?? capability.backend,
        qualityTier: options.reportAs?.qualityTier ?? capability.qualityTier,
        counts: { init: 0, update: 0, render: 0, resize: 0, dispose: 0 },
        initOptions: [],
        zoneCalls: [],
        resizes: [],
        entities: new Map<string, RenderEntity>(),
        frames: [],
        cameraCommands: [],
        cameraState: { ...FAKE_CAMERA_STATE },
        async init(_canvas, initOptions): Promise<void> {
          if (options.failInitFrom !== undefined && index >= options.failInitFrom) {
            throw new Error(`fake ${renderer.backend} backend could not initialise`);
          }
          if (options.slowInitMs !== undefined) {
            await new Promise((resolve) => setTimeout(resolve, options.slowInitMs));
          }
          renderer.counts.init += 1;
          renderer.initOptions.push(initOptions);
        },
        resize(width, height, dpr): void {
          renderer.counts.resize += 1;
          renderer.resizes.push({ width, height, dpr });
        },
        setActiveZones(zones): Promise<void> {
          renderer.zoneCalls.push(zones.map((zone) => ({ ...zone })));
          return Promise.resolve();
        },
        update(frame): void {
          renderer.counts.update += 1;
          renderer.frames.push(frame);
        },
        render(_frame): void {
          renderer.counts.render += 1;
        },
        createOrUpdateEntity(entity): void {
          renderer.entities.set(entity.entityId, entity);
        },
        removeEntity(entityId): void {
          renderer.entities.delete(entityId);
        },
        spawnVfx(): void {},
        setCameraState(): void {},
        getCameraState(): CameraState | null {
          return renderer.cameraState;
        },
        ...(options.characterVisualReport !== undefined
          ? { characterVisualReport: options.characterVisualReport }
          : {}),
        // `raycastScene` is deliberately left off this double: an `IRenderer` that cannot answer a
        // scene query has to stay a legal renderer (D-728), and boot must never assume otherwise.
        sendCameraCommand(command): void {
          renderer.cameraCommands.push(command);
        },
        onDeviceLost(handler): void {
          deviceLostHandlers.push(handler);
        },
        loseDevice(): void {
          for (const handler of deviceLostHandlers.splice(0)) handler();
        },
        dispose(): void {
          renderer.counts.dispose += 1;
        },
      };
      built.push(renderer);
      return renderer;
    },
  };
}

/** In-memory `StorageLike` (game-core's own seam) that records which keys were touched. */
interface FakeStorage extends StorageLike {
  readonly reads: string[];
  readonly writes: string[];
  raw(): string | null;
}

function fakeStorage(initial: Record<string, string> = {}): FakeStorage {
  const items = new Map<string, string>(Object.entries(initial));
  const reads: string[] = [];
  const writes: string[] = [];
  return {
    reads,
    writes,
    raw: (): string | null => items.get(SAVE_STORAGE_KEY) ?? null,
    getItem: (key: string): string | null => {
      reads.push(key);
      return items.get(key) ?? null;
    },
    setItem: (key: string, value: string): void => {
      writes.push(key);
      items.set(key, value);
    },
    removeItem: (key: string): void => {
      items.delete(key);
    },
  };
}

/**
 * A save file as a previous session would have written it. Every container
 * `parseStoredEnvelope` checks (migrations.ts `matchesEnvelopeShape`) is present: that
 * validator refuses a payload missing a field rather than repairing it, so a test envelope
 * that only carried `settings`/`progress` would read back as a corrupt save.
 */
function savedEnvelope(overrides: Partial<SaveEnvelope> = {}): string {
  const envelope: SaveEnvelope = {
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    settings: { showDebugOverlay: true },
    progress: { currentZoneId: "zone.downtown", flags: {} },
    lockerStash: {},
    watchedCutscenes: [],
    challengeScores: {},
    sandboxState: {},
    ...overrides,
  };
  return JSON.stringify(envelope);
}

/** `boot()` inputs with every browser dependency substituted. */
function bootOptions(overrides: Partial<BootOptions> = {}): BootOptions {
  return {
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    debugErrorRoot: { textContent: "" } as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createPhysics: () => ({ backend: "stub", world: stubPhysics() }),
    // RNDR-001b made the production default the real `render-three` adapter, which wants a canvas
    // and a GPU. A case that inspects the mounted renderer passes its own factory; this default
    // only has to be something `boot()` can bring up in `node`.
    createRenderer: (capability, propStubSource) => fakeRenderers().create(capability, propStubSource),
    // `null` is "storage is not available at all" — the neutral default, so a test only
    // exercises the save path when it hands boot a storage double on purpose.
    storage: null,
    ...overrides,
  };
}

/**
 * The canvas double. The unit project runs in `node` (vitest.config.ts: "no browser"), so there
 * is no layout engine to give a real element a box — and `boot()` only ever measures
 * `clientWidth`/`clientHeight` and hands the object to `IRenderer.init`, which the fake ignores.
 * The box is returned separately from the cast so a case can move the window after boot has it.
 */
interface CanvasBox {
  clientWidth: number;
  clientHeight: number;
}

function canvasBox(clientWidth = 640, clientHeight = 400): { box: CanvasBox; canvas: HTMLCanvasElement } {
  const box: CanvasBox = { clientWidth, clientHeight };
  return { box, canvas: box as unknown as HTMLCanvasElement };
}

interface Rig {
  readonly handle: GameHandle;
  readonly physics: StubPhysics;
  /** Frame counts of the renderer boot first mounted. */
  readonly counts: FakeRenderer["counts"];
  /** Every renderer boot has mounted, in order — index 1 is a D-714 replacement. */
  readonly renderers: readonly FakeRenderer[];
  /**
   * The zone prop stub builder each mount was handed, parallel to `renderers` (WRLD-004 **D7**) — what a test
   * reads to see which zones the composition root told the renderer to draw props for.
   */
  readonly propSources: Array<ZonePropStubBuilder | undefined>;
  readonly storage: FakeStorage | null;
  /** The debug panel's text — the one line game-core's formatter owns. */
  panel(): string;
  /**
   * Whether `#debug-root` is hidden — CORE-003's toggle writes this attribute, so a case that pins visibility reads
   * the attribute boot owns instead of guessing from the panel's text.
   */
  debugHidden(): boolean;
  /** The line `main.ts` mounts beneath the panel for the full save error. */
  errorLine(): string;
  /** What the renderer notice says; boot fills it on device loss and nothing else. */
  notice(): string;
  noticeHidden(): boolean;
  /** Drive `frames` animation frames, each `frameMs` of wall time apart. */
  pump(frames: number, frameMs?: number): void;
  /** Drain the microtask/timer queue — a device-loss rebuild is async, `pump` is not. */
  settle(): Promise<void>;
  stop(): void;
}

interface RigOptions {
  readonly probe?: CapabilityProbe;
  readonly physics?: StubPhysics;
  readonly storage?: StorageLike | null;
  readonly fixedStepMs?: number;
  /** How the substituted renderer should behave — `reportAs`, `failInitFrom`. */
  readonly renderer?: FakeRendererOptions;
  /** Extra boot options, for the cases that drive `?quality=` and the dev flags. */
  readonly boot?: Partial<BootOptions>;
}

/**
 * Boots the composition root with all four external dependencies substituted — renderer,
 * physics, capability probe, storage — then returns a handle whose loop is driven by
 * `pump`, which advances the injected clock and fires the frame callback the loop asked
 * for. This is the same seam `test/boot-rapier-physics.test.ts` uses; only the physics and
 * the storage differ.
 */
async function rig(options: RigOptions = {}): Promise<Rig> {
  const renderers = fakeRenderers(options.renderer ?? {});
  const physics = options.physics ?? stubPhysics();
  const storage: StorageLike | null = options.storage === undefined ? fakeStorage() : options.storage;
  // CORE-003: boot takes this element's `hidden` attribute over at the save-loaded stage, so the double carries
  // it — starting hidden, which is how `main.ts` hands the panel to boot.
  const panel: TextRoot & { hidden: boolean } = { textContent: "", hidden: true };
  const errorLine: TextRoot = { textContent: "" };
  const notice: NoticeRoot = { textContent: "", hidden: true };

  const handle = await boot(
    bootOptions({
      debugRoot: panel as unknown as HTMLElement,
      debugErrorRoot: errorLine as unknown as HTMLElement,
      rendererNoticeRoot: notice as unknown as HTMLElement,
      capabilityProbe: options.probe ?? WEBGL2_PROBE,
      createRenderer: (capability, propStubSource) => renderers.create(capability, propStubSource),
      createPhysics: () => ({ backend: "stub", world: physics }),
      storage,
      ...options.boot,
    }),
  );
  const mounted = renderers.built[0];
  if (mounted === undefined) throw new Error("boot returned without mounting a renderer");

  const fixedStepMs = options.fixedStepMs ?? 16;
  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  const stop = handle.start({
    fixedStepMs,
    now: () => clockMs,
    requestFrame: (callback) => {
      pending = callback;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  return {
    handle,
    physics,
    counts: mounted.counts,
    renderers: renderers.built,
    propSources: renderers.propSources,
    storage:
      storage !== null && typeof (storage as FakeStorage).raw === "function"
        ? (storage as FakeStorage)
        : null,
    panel: (): string => panel.textContent,
    debugHidden: (): boolean => panel.hidden,
    errorLine: (): string => errorLine.textContent,
    notice: (): string => notice.textContent,
    noticeHidden: (): boolean => notice.hidden,
    pump: (frames: number, frameMs = fixedStepMs): void => {
      for (let i = 0; i < frames; i += 1) {
        const frame = pending;
        if (!frame) throw new Error("the fixed loop stopped requesting frames");
        clockMs += frameMs;
        frame(clockMs);
      }
    },
    settle: (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0)),
    stop,
  };
}

describe("boot stage order and report", () => {
  it("records the canonical stage order, with the save read before the renderer", async () => {
    // 07:131 order, with CORE-001b's real save stage in place of GRND-001's placeholder:
    // settings must be in hand before anything that reads a preference is built.
    const handle = await boot(bootOptions({ storage: fakeStorage() }));

    const order = [
      "shell-mounted",
      "input-initialised",
      "ui-initialised",
      "save-loaded",
      "audio-gate",
      "renderer-detected",
      "content-loaded",
      "physics-loaded",
    ];
    const stages = handle.report.messages
      .map((message) => order.indexOf(message.split(":")[0] ?? ""))
      .filter((index) => index >= 0);

    expect(stages).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(handle.report.reached).toBe("loop-started");
    handle.dispose();
  });

  it("initialises the world with the contract's gravity, step rate and WASM strategy", async () => {
    const physics = stubPhysics();
    const handle = await boot(bootOptions({ createPhysics: () => ({ backend: "stub", world: physics }) }));

    // DEFAULT_GRAVITY / DEFAULT_FIXED_STEP_HZ from packages/shared/src/physics.ts,
    // plus the bundled-WASM strategy GRND-001 records for @dimforge/rapier3d-compat.
    expect(physics.inits).toEqual([
      { gravity: { x: 0, y: -24, z: 0 }, fixedStepHz: 60, wasmSource: "bundled" },
    ]);
    // The one body the boot shell owns: the player capsule, from PLAYER_CAPSULE.
    expect(physics.characters).toEqual([
      { halfHeight: 0.6, radius: 0.35, mass: 1.8, standingUp: true },
    ]);
    handle.dispose();
  });

  it("reports the backend, the WASM flag and the physics line", async () => {
    const handle = await boot(bootOptions());

    expect(handle.report.reached).toBe("loop-started");
    expect(handle.report.backend).toBe("webgl2");
    expect(handle.report.qualityTier).toBe("low");
    expect(handle.report.physicsWasmLoaded).toBe(true);
    expect(handle.report.messages).toContain("physics-loaded: stub · bodies 1 · 60 Hz");
    expect(handle.physics.backend).toBe("stub");
    handle.dispose();
  });

  it("stops the boot with a named error when the physics world cannot start", async () => {
    // 07:399 — WASM failure is a hard stop; nothing may report a running game.
    const physics = stubPhysics({
      initThrows: new Error("WebAssembly.instantiate: bad binary"),
    });
    const options = bootOptions({
      createPhysics: () => ({ backend: "stub", world: physics }),
    });

    let failure: PhysicsStartupError | undefined;
    await boot(options).catch((caught: unknown) => {
      failure = caught as PhysicsStartupError;
    });

    expect(failure).toBeInstanceOf(PhysicsStartupError);
    expect(failure?.backend).toBe("stub");
    expect(failure?.causeMessage).toBe("WebAssembly.instantiate: bad binary");
    expect(failure?.message).toContain("cannot run without physics");

    // init() never completed, so no world was created and no capsule was added.
    expect(physics.inits).toEqual([]);
    expect(physics.characters).toEqual([]);
  });
});

describe("fixed loop wiring", () => {
  it("registers the sim systems only when the handle starts", async () => {
    // `boot()` deliberately has no loop: starting frames is `start()`'s job, and the loop
    // carries exactly the three sim systems the composition root owns.
    const handle = await boot(bootOptions({ storage: fakeStorage() }));
    expect(handle.loop).toBeNull();

    const stop = handle.start({
      fixedStepMs: 16,
      now: () => 0,
      requestFrame: () => 1,
      cancelFrame: () => {},
    });

    // INP-001: `input` is registered first — see `inputSystem` in boot.ts. PLY-004 adds the movement system,
    // which is gated and registered ahead of physics. The cutscene gate wraps the simulation systems; it must
    // never wrap `input`. PRNK-002 adds the two systems INT-001 and CORE-002 shipped but nobody constructed:
    // the interaction prompt system and the prank executor, both gated, both after `physicsSystem` because the
    // reach gate measures against the capsule transform that step is what moves. CRWD-001 adds the seventh,
    // `crowd`, and AUTH-001 the eighth, `patrol` — both last and gated with the rest, so a frozen cutscene has
    // neither students nor an authority walking behind it, and both inert-but-registered when the boot zone
    // authored nothing, so the count is 8 either way (CRWD-001 SC-8's shape, kept on purpose).
    expect(handle.loop?.systemCount()).toBe(8); // input, movement, physics, heat, interact, prank, crowd, patrol
    expect(handle.loop?.running).toBe(true);
    expect(handle.loop?.fixedStepMs).toBe(16);
    // The handle carries the same instance the loop ticks, which is what lets the `crowd:` overlay, the
    // per-frame entity writes and a test read one state rather than three (`GameHandle.crowd` in boot.ts).
    expect(handle.crowd.name).toBe("crowd");
    // …and this rig's boot zone authors no `crowd` block, which is exactly SC-8's inert case: the system is
    // constructed, registered, counted among the eight, and holds nobody. The authored crowd — six students in
    // `zone.hallway_north_1`, the staggered release, the retirement — is asserted where the shipped pack can be
    // imported, in `test/crowd-boot-render.test.ts`; the `@rbr2/testing` rule cuts the same way for `@rbr2/content`.
    expect(handle.crowd.snapshot().target).toBe(0);
    expect(handle.crowd.snapshot().live).toBe(0); // nothing walks until a tick runs, and none has
    // AUTH-001: the same shape for the authority. `patrolBlockForActiveZone` found no `patrol` block, so boot
    // built the system with game-core's own unusable shapes — no id, no polyline, speed 0 — and `live` reads
    // false. It is still named, still registered and still on the handle, because the wiring is one path: the
    // authored walk is asserted below (a fabricated block) and in `test/patrol-boot-render.test.ts` (the pack).
    expect(handle.patrol.name).toBe("patrol");
    expect(handle.patrol.live).toBe(false);
    expect(handle.patrol.snapshot().speedMps).toBe(0);
    // And the boot line says who is not patrolling, the way `crowd: none authored` names an empty zone (D-723).
    expect(
      handle.report.messages.some((message) => message.startsWith("patrol: none authored for ")),
    ).toBe(true);

    stop();
    expect(handle.loop).toBeNull(); // stop clears the handle's reference
    handle.dispose();
  });

  it("steps physics once per fixed tick, at the fixed step in seconds", async () => {
    const bootRig = await rig();

    bootRig.pump(2); // two 16ms frames -> two ticks
    bootRig.pump(1, 8); // ...and a short frame that completes no tick
    expect(bootRig.physics.stepCalls).toEqual([0.016, 0.016]);

    bootRig.pump(1, 8); // the 8ms left over from frame three completes the third tick
    expect(bootRig.physics.stepCalls).toEqual([0.016, 0.016, 0.016]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("applies the player's movement intent before the step that consumes it", async () => {
    // PLY-004: `applyMovementIntent` records the velocity the *next* `step` reads, so the movement system has
    // to be registered ahead of physics — behind it, every request lands a tick late and a jump launches a
    // tick after the press. No key is held here on purpose: the system emits a zero-wish intent every tick
    // (Rapier's intent overwrites horizontal velocity rather than accumulating), which is what makes the
    // pairing observable without an input rig.
    const bootRig = await rig();

    bootRig.pump(2);
    expect(bootRig.physics.calls).toEqual(["intent", "step", "intent", "step"]);
    expect(bootRig.physics.intents).toHaveLength(2);
    expect(bootRig.physics.intents[0]).toMatchObject({ wishDirection: { x: 0, y: 0, z: 0 }, jump: false });

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("says once that the movement basis fell back when the renderer has no camera state", async () => {
    // PLY-004: the wish basis comes from `IRenderer.getCameraState`. A renderer that cannot answer must not
    // turn camera-relative movement into silent world-relative movement — at yaw 0 the two are
    // indistinguishable, so the boot-report line is the only tell there is. It is said once, not sixty times
    // a second, because the read happens inside a per-tick system.
    const bootRig = await rig();
    const mounted = bootRig.renderers[0];
    if (mounted === undefined) throw new Error("the rig mounted no renderer");
    mounted.cameraState = null;

    bootRig.pump(5);

    const lines = bootRig.handle.report.messages.filter((line) => line.startsWith("movement:"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("camera-relative walking is NOT working");

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("renders every frame but steps physics only on ticks", async () => {
    // D-708: the render rate is free, the simulation rate is not. This is the assertion
    // that stops a future change from moving `world.step` back onto the render path.
    const bootRig = await rig();

    bootRig.pump(3);
    expect(bootRig.counts.render).toBe(3);
    expect(bootRig.counts.update).toBe(3);
    expect(bootRig.physics.stepCalls).toHaveLength(3);

    bootRig.pump(1, 8); // a short frame still renders, and simulates nothing
    expect(bootRig.counts.render).toBe(4);
    expect(bootRig.counts.update).toBe(4);
    expect(bootRig.physics.stepCalls).toHaveLength(3);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("refuses to start a second loop on the same handle", async () => {
    const bootRig = await rig();

    expect(() =>
      bootRig.handle.start({
        fixedStepMs: 16,
        now: () => 0,
        requestFrame: () => 1,
        cancelFrame: () => {},
      }),
    ).toThrow(/start\(\) called twice/);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("disposes the renderer and the physics world, and stops the pump", async () => {
    const bootRig = await rig();

    bootRig.handle.dispose();
    expect(bootRig.counts.dispose).toBe(1);
    expect(bootRig.physics.disposeCount).toBe(1);
    expect(bootRig.handle.loop).toBeNull();
    expect(bootRig.handle.report.reached).toBe("loop-started");
  });

  it("publishes heat on the one bus the handle exposes", async () => {
    // 07 "Event bus": one bus per game. If boot built a second bus for heat, the listener
    // registered on `handle.bus` below would never fire.
    const handle = await boot(bootOptions({ storage: fakeStorage() }));
    expect(handle.bus).toBeInstanceOf(GameEventBus);

    const events: Array<{ from: number; to: number }> = [];
    handle.bus.on("heat.changed", (payload) => {
      events.push({ from: payload.from, to: payload.to });
    });
    handle.heat.addHeat(2, "test.trick");

    expect(events).toEqual([{ from: 0, to: 2 }]);
    handle.dispose();
  });

  it("decays heat against simulated time, not against wall-clock or render frames", async () => {
    // heat.ts decays at HEAT_MAX_VALUE / HEAT_COOLDOWN_SECONDS = 1/60 of a point per second,
    // integrated from the fixed step: 60 ticks of 16ms is 0.96s of simulated time, so the
    // accumulator drops 0.016. A frame that simulates nothing must not decay anything.
    const bootRig = await rig();
    bootRig.handle.heat.addHeat(2, "test.trick");
    expect(bootRig.handle.heat.value).toBe(2); // no frames yet: nothing has decayed

    bootRig.pump(60);
    expect(bootRig.handle.heat.value).toBeCloseTo(2 - 0.96 / 60, 6);
    expect(bootRig.handle.heat.level).toBe(2);
    expect(bootRig.panel()).toContain("heat: 2/1.98");
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

describe("debug overlay", () => {
  it("leads with the selected backend and quality tier, then the loop counters", async () => {
    const bootRig = await rig();
    bootRig.pump(1);

    expect(bootRig.panel().startsWith("webgl2/low  ticks 1")).toBe(true);
    expect(bootRig.panel()).toContain("fps 63"); // 1000 / 16ms frame
    expect(bootRig.panel()).toContain("step 16.0ms");
    expect(bootRig.panel()).toContain("frame 16.0ms  frames 1");
    // Twelve bus listeners by the time the loop is running: the cutscene manager subscribes to
    // `cutscene.requested` on construction (07:156's inbound event, CUT-001), CUT-002's BUSTED trigger
    // subscribes to `busted.started` (apps/web/src/cutscene-trigger.ts), PRNK-002's VFX sink subscribes to
    // `prank.effect` so an effect stage reaches the renderer's cue queue (D-744), BARK-001's audio dispatcher
    // subscribes to `prank.effect` *and* `prank.reacted` so the same beats reach the audio adapter (D-753),
    // BARK-002's bark director subscribes to `prank.effect` for the nearest-member panic (D-763 — its bump
    // listener is a `CrowdSystem.onBump` port, not a bus subscription, and its dev key is a DOM listener, so
    // neither moves this count), PRNK-003's fire-alarm wiring subscribes to `prank.effect` for the lamp ring and the
    // witnessed-heat window (its loop seam is a direct call from BARK-001's dispatcher, and its lamp drive is a frame
    // callback, so neither is a subscription), PRNK-006's authority link subscribes to `prank.effect` for the shell-local
    // reaction claim (it publishes nothing, so it is a listener and not a publisher), and
    // AUD-002's music director subscribes to all four of `audio.sfx` / `audio.music` / `prank.effect` /
    // `prank.reacted` (`MUSIC_DIRECTOR_EVENTS`) — eight subsystem listeners plus the director's four, which is why the
    // count is twelve. Nothing else at boot subscribes to the bus — the screen layer and the camera park are driven from
    // the frame pump, not from events.
    expect(bootRig.panel()).toContain("listeners 12");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps the identity stable while the counters advance", async () => {
    const bootRig = await rig({ probe: WEBGPU_PROBE });
    bootRig.pump(1);
    const first = bootRig.panel();
    bootRig.pump(2);

    expect(bootRig.panel().startsWith("webgpu/high  ticks 3")).toBe(true);
    expect(bootRig.panel()).not.toBe(first);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("prints the same identity string the boot record is built from", async () => {
    // The local `identityOf` GRND-001b deleted had exactly this job; the formatter in
    // game-core now owns it, so the overlay and any log line cannot disagree by accident.
    const bootRig = await rig({ probe: WEBGL2_MEDIUM_PROBE });
    bootRig.pump(1);

    expect(bootRig.panel().startsWith(`${debugOverlayIdentity("webgl2", "medium")}  ticks`)).toBe(true);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("shows the physics backend, body count and step Hz", async () => {
    // GRND-001 deliverable: "Debug overlay gains a physics line: backend, body count, step Hz."
    const bootRig = await rig({
      physics: stubPhysics({
        status: { initialised: true, wasmLoaded: true, bodyCount: 7, stepHz: 60 },
      }),
    });
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("physics: stub · bodies 7 · 60 Hz");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("reports heat as level and accumulator, and the loaded save's zone", async () => {
    const bootRig = await rig({ storage: fakeStorage({ [SAVE_STORAGE_KEY]: savedEnvelope() }) });
    bootRig.handle.heat.addHeat(1, "test.trick");
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("heat: 1/1.00");
    // Until WRLD-001 publishes an active zone, the save's progress record is the source.
    expect(bootRig.panel()).toContain("zone: zone.downtown");

    // ...and it is read live, so the zone hook WRLD-001 will call shows up next frame.
    bootRig.handle.save.setCurrentZone("zone.new_precinct");
    bootRig.pump(1);
    expect(bootRig.panel()).toContain("zone: zone.new_precinct");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("reads the score the executor pays, not a placeholder", async () => {
    // SCI-001's exit-gate clause: "the overlay's `score:` segment reads the real number in `boot.test.ts`".
    // The rig pays through the same object `createPrankExecutor` holds (`handle.score`), so the number printed is
    // the accumulator's, not a second tally the panel keeps. `heat` above is this test's shape precedent.
    const bootRig = await rig();
    bootRig.pump(1);
    expect(bootRig.panel()).toContain("score: 0"); // cold: zero, and `n/a` is gone from this slot

    bootRig.handle.score.add(150, "prank.fire_alarm");
    bootRig.pump(1);
    expect(bootRig.panel()).toContain("score: 150");

    // Accumulates rather than overwrites — the same total the `score.awarded` payload carries as `total`.
    bootRig.handle.score.award(25, "test.stunt");
    bootRig.pump(1);
    expect(bootRig.panel()).toContain("score: 175");
    expect(bootRig.handle.score.value()).toBe(175);

    // And the award reached the bus in the payload `packages/ui`'s score box mirrors — no new event, and no
    // publisher for `score.summary` (SCI-001 SD-2); `hud-mirrors-game-events.test.ts` owns the HUD half.
    const seen: GameEventPayload<"score.awarded">[] = [];
    bootRig.handle.bus.on("score.awarded", (payload) => seen.push(payload));
    bootRig.handle.score.add(10, "test.late");
    bootRig.pump(1);
    expect(seen).toEqual([{ points: 10, reason: "test.late", total: 185 }]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("cold-boots with idle heat, an empty save and a labelled content fallback", async () => {
    const bootRig = await rig();
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("heat: 0/0.00");
    expect(bootRig.panel()).toContain("zone: none");
    expect(bootRig.panel()).toContain("score: 0"); // SCI-001: a real accumulator, cold — no longer `n/a`
    expect(bootRig.panel()).toContain("authorities: none"); // AUTH-001 owns these
    // WRLD-002: this rig boots with no content pack, so this is the fallback path — and the
    // fallback names itself instead of leaving `content: none` behind (D-723: no silent hallway).
    // The loaded path is `test/boot-content.test.ts` (integration project, real pack).
    expect(bootRig.panel()).toContain("content: FALLBACK stub");
    // Naming the content path must not cost the segments that follow it: the first draft of this
    // packet substituted the whole tail of the line and quietly deleted `save:` from the panel.
    expect(bootRig.panel()).toContain("save: ok · empty");
    expect(bootRig.errorLine()).toBe("none");
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

describe("save adapter at the boot seam", () => {
  it("reports a missing save and boots from defaults", async () => {
    const handle = await boot(bootOptions({ storage: fakeStorage() }));

    expect(handle.report.messages).toContain(
      "save-loaded: no save found; starting from defaults",
    );
    expect(handle.saveStatus().available).toBe(true);
    expect(handle.save.current().progress.currentZoneId).toBeUndefined();
    handle.dispose();
  });

  it("reads the envelope into the service before anything asks for a setting", async () => {
    const storage = fakeStorage({ [SAVE_STORAGE_KEY]: savedEnvelope() });
    const handle = await boot(bootOptions({ storage }));

    expect(storage.reads).toContain(SAVE_STORAGE_KEY);
    expect(
      handle.report.messages.some((message) =>
        message.startsWith("save-loaded: loaded v1 in zone.downtown, debug overlay on"),
      ),
    ).toBe(true);
    expect(handle.save.current().progress.currentZoneId).toBe("zone.downtown");
    expect(handle.save.current().settings.showDebugOverlay).toBe(true);
    handle.dispose();
  });

  it("refuses an unreadable envelope and says so on the boot log, the line and the panel", async () => {
    // local-save-store.ts, CORE-001a Note 5: a corrupt envelope is refused, not repaired,
    // and the raw bytes stay on disk for a human to inspect. Boot must still boot.
    const bootRig = await rig({ storage: fakeStorage({ [SAVE_STORAGE_KEY]: "{not an envelope" }) });

    expect(
      bootRig.handle.report.messages.some((message) => message.startsWith("save-loaded: save refused:")),
    ).toBe(true);
    bootRig.pump(1); // the panel is frame output; nothing paints before a frame
    expect(bootRig.panel()).toContain("save: error");
    expect(bootRig.errorLine().startsWith("last save error:")).toBe(true);
    expect(bootRig.handle.saveStatus().lastError).not.toBeNull();
    // Note 5: the refused bytes are copied to a `.corrupt` sibling and the original is left
    // alone, so a bad build cannot silently eat a player's progress.
    expect(bootRig.storage?.getItem(`${SAVE_STORAGE_KEY}.corrupt`)).toBe("{not an envelope");
    expect(bootRig.storage?.raw()).toBe("{not an envelope");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("boots with saving disabled when storage is unavailable", async () => {
    // Private mode / blocked third-party storage: 07 "Error handling" forbids a save
    // problem from aborting the game, so this is a degraded boot, not a fatal one.
    const handle = await boot(bootOptions({ storage: null }));

    expect(handle.report.messages).toContain(
      "save-loaded: storage unavailable; starting from defaults, saving is disabled",
    );
    expect(handle.saveStatus().available).toBe(false);
    handle.dispose();
  });

  it("writes the envelope back through the storage adapter on flush", async () => {
    // The `beforeunload` path `main.ts` installs; the write itself is game-core's job, so
    // what is pinned here is that boot handed the service the adapter that really writes.
    const storage = fakeStorage();
    const handle = await boot(bootOptions({ storage }));

    handle.save.setCurrentZone("zone.new_precinct");
    const outcome = await handle.save.flush();

    expect(outcome.ok).toBe(true);
    expect(storage.writes).toContain(SAVE_STORAGE_KEY);
    const written = JSON.parse(storage.raw() ?? "{}") as SaveEnvelope;
    expect(written.progress.currentZoneId).toBe("zone.new_precinct");
    handle.dispose();
  });
});

describe("debug overlay visibility rule", () => {
  it("lets the loaded save decide, and falls back to the dev default", () => {
    // 07:131 step 4: settings load first, so they are the switch. `?debug=` only speaks
    // for a save that never recorded the setting.
    expect(resolveShowDebugOverlay(true, false)).toBe(true);
    expect(resolveShowDebugOverlay(false, true)).toBe(false);
    expect(resolveShowDebugOverlay(undefined, true)).toBe(true);
    expect(resolveShowDebugOverlay(undefined, false)).toBe(false);
  });
});

/**
 * CORE-003: the Backquote toggle at the composition root.
 *
 * `packages/input`'s own suite proves the edge semantics — a held key arms `pressed` once and auto-repeat never
 * re-arms it. What is pinned here is what only the shell can get wrong: that the edge is sampled *before*
 * `beginTick()` retires it, that flipping the panel also flips `settings.showDebugOverlay` through the save
 * adapter rather than decorating the DOM, and that the saved setting outranks the `?debug=` default in both
 * directions. Storage is game-core's own `StorageLike` double, so "the setting persisted" is read back out of what
 * was written instead of inferred from what the panel currently says.
 */
describe("debug overlay toggle (CORE-003)", () => {
  /** A Backquote event in the shape the adapter reads — node has no `KeyboardEvent` (see INP-001's note below). */
  const backquote = (target: EventTarget, type: "keydown" | "keyup", repeat = false): void => {
    target.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        code: "Backquote",
        repeat,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    );
  };

  /**
   * The `debug:` segment. The overlay is one line of segments joined by game-core's separator, and the shell's own
   * segments are appended to it, so the segment is matched rather than sliced at a guessed delimiter — slicing is
   * what made the first draft of this helper read `input:`'s text as `debug:`'s neighbour.
   */
  const debugSegment = (overlay: string): string =>
    /debug: (?:on|off) \((?:save|\?debug=, unrecorded)\)/.exec(overlay)?.[0] ?? "<no debug segment>";

  /**
   * A save file that has already recorded the setting. `undefined` means the opposite: an envelope with the field
   * never written, which is the first-run case the dev default speaks for.
   */
  const storageWithSetting = (showDebugOverlay: boolean | undefined): FakeStorage =>
    fakeStorage({
      [SAVE_STORAGE_KEY]: savedEnvelope({
        ...(showDebugOverlay === undefined ? { settings: {} } : { settings: { showDebugOverlay } }),
      }),
    });

  it("shows a saved-on panel and hides it on the press, writing the setting through", async () => {
    const target = new EventTarget();
    const bootRig = await rig({
      storage: storageWithSetting(true),
      // The default says off; the save says on. The save answers.
      boot: { inputTarget: target, showDebugDefault: false },
    });

    // The overlay line is painted by the frame pump rather than by `boot()` (the audio segment's test is the
    // precedent), so nothing can be read off the panel until a frame has run.
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(false);
    expect(debugSegment(bootRig.panel())).toBe("debug: on (save)");

    backquote(target, "keydown");
    bootRig.pump(1);

    expect(bootRig.debugHidden()).toBe(true);
    expect(bootRig.handle.save.current().settings.showDebugOverlay).toBe(false);
    expect(debugSegment(bootRig.panel())).toBe("debug: off (save)");

    // Released and pressed again — with a frame between, since `pressed` is `current && !previous` and `previous`
    // only moves at the boundary (see INP-001's sub-frame tap).
    backquote(target, "keyup");
    bootRig.pump(1);
    backquote(target, "keydown");
    bootRig.pump(1);

    expect(bootRig.debugHidden()).toBe(false);
    expect(bootRig.handle.save.current().settings.showDebugOverlay).toBe(true);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps a saved-off panel off in a default-on build until it is pressed", async () => {
    const target = new EventTarget();
    const bootRig = await rig({
      storage: storageWithSetting(false),
      boot: { inputTarget: target, showDebugDefault: true },
    });

    // The other half of the rule: `?debug=` — and the on-by-default shipped build — does not override a player who
    // turned the panel off, in either direction.
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(true);
    expect(debugSegment(bootRig.panel())).toBe("debug: off (save)");

    backquote(target, "keydown");
    bootRig.pump(1);

    expect(bootRig.debugHidden()).toBe(false);
    expect(bootRig.handle.save.current().settings.showDebugOverlay).toBe(true);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("names the default as the source until a press records a setting", async () => {
    const target = new EventTarget();
    const storage = fakeStorage();
    const bootRig = await rig({ storage, boot: { inputTarget: target, showDebugDefault: false } });

    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(true);
    expect(debugSegment(bootRig.panel())).toBe("debug: off (?debug=, unrecorded)");

    backquote(target, "keydown");
    bootRig.pump(1);

    expect(bootRig.debugHidden()).toBe(false);
    // The press is what makes this `(save)`: the envelope now carries the setting the default only guessed at.
    expect(debugSegment(bootRig.panel())).toBe("debug: on (save)");

    // `save.updateSettings` marks the envelope dirty and lets the adapter's debounce choose the moment, so the
    // read-back asks for the write now rather than losing a race with it.
    await bootRig.handle.save.flush();
    const persisted = JSON.parse(storage.raw() ?? "{}") as SaveEnvelope;
    expect(persisted.settings.showDebugOverlay).toBe(true);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("writes the toggle through the save adapter under the debug.toggle reason", async () => {
    const target = new EventTarget();
    const storage = fakeStorage();
    const bootRig = await rig({
      storage,
      boot: { inputTarget: target, showDebugDefault: true },
    });
    const reasons: string[] = [];
    const offBus = bootRig.handle.bus.on("save.requested", (payload) => {
      const { reason } = (payload ?? {}) as { reason?: string };
      if (reason !== undefined) reasons.push(reason);
    });

    expect(bootRig.debugHidden()).toBe(false);
    backquote(target, "keydown");
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(true);

    // The reason is the audit trail the packet names: the toggle goes through the save adapter, not a
    // `config.debug` event, because panel visibility is shell state rather than simulation state (D-708).
    expect(reasons).toContain("debug.toggle");
    await bootRig.handle.save.flush();
    const persisted = JSON.parse(storage.raw() ?? "{}") as SaveEnvelope;
    expect(persisted.settings.showDebugOverlay).toBe(false);

    offBus();
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("shows the panel on a first run of a default-on build and says where that came from", async () => {
    const target = new EventTarget();
    const bootRig = await rig({
      storage: storageWithSetting(undefined),
      boot: { inputTarget: target, showDebugDefault: true },
    });

    bootRig.pump(1);
    // A build served with the default on shows the panel on a save that never recorded it, and the panel names the
    // flag as the source rather than pretending a player chose it.
    expect(bootRig.debugHidden()).toBe(false);
    expect(debugSegment(bootRig.panel())).toBe("debug: on (?debug=, unrecorded)");

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("holds the key for twenty frames without repeating the toggle", async () => {
    const target = new EventTarget();
    const bootRig = await rig({
      storage: storageWithSetting(true),
      boot: { inputTarget: target, showDebugDefault: false },
    });

    backquote(target, "keydown");
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(true);

    // What a browser actually sends while a key is held. Each of these would be a fresh `pressed` without the
    // adapter's `#seenDown` latch, and the panel would strobe for as long as the key sat down.
    for (let i = 0; i < 20; i += 1) {
      backquote(target, "keydown", true);
      bootRig.pump(1);
    }
    expect(bootRig.debugHidden()).toBe(true);

    // Released and pressed again: a second physical press is a second toggle.
    backquote(target, "keyup");
    bootRig.pump(1);
    backquote(target, "keydown");
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(false);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("toggles while a cutscene holds the simulation", async () => {
    // The shortest timeline that freezes the sim, in the shape `parseCutsceneTimeline` accepts — INP-001's record.
    const FREEZE_RECORD: Record<string, unknown> = {
      cutscenes: [
        {
          id: "cutscene.freeze_frame",
          cast: ["char.roger"],
          steps: [{ type: "pauseGame" }, { type: "wait", ms: 60000 }, { type: "resumeGame" }],
        },
      ],
    };
    const target = new EventTarget();
    const bootRig = await rig({
      storage: storageWithSetting(false),
      boot: { inputTarget: target, showDebugDefault: true, cutsceneDefinitions: [FREEZE_RECORD] },
    });

    expect(bootRig.handle.cutscene.request("cutscene.freeze_frame" as CutsceneId)).toBe(true);
    expect(bootRig.handle.cutscene.simulationPaused).toBe(true);
    expect(bootRig.debugHidden()).toBe(true);

    // The toggle rides the ungated half of the input system, which is what lets a frozen frame still be inspected.
    // Panel visibility is shell state, so holding simulated time does not hold the panel with it.
    backquote(target, "keydown");
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(false);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("stops toggling once the handle is disposed", async () => {
    const target = new EventTarget();
    const bootRig = await rig({
      storage: storageWithSetting(true),
      boot: { inputTarget: target, showDebugDefault: false },
    });

    backquote(target, "keydown");
    bootRig.pump(1);
    expect(bootRig.debugHidden()).toBe(true);

    bootRig.stop();
    bootRig.handle.dispose();

    // A hot reload that forgot to unbind would leave a dead boot flipping the live one's panel.
    backquote(target, "keydown");
    expect(bootRig.debugHidden()).toBe(true);
  });
});

/**
 * RNDR-005 **R5-5** at the composition root: what the shell says about where the character visuals are.
 *
 * The renderer owns placement; `apps/web` owns the *telling* — the `chars:` segment on the panel and the
 * once-per-asset degradation line. Both read the adapter through a structural accessor because the method is
 * not on `IRenderer`, so these cases pin the three ways that read can answer: a report, a report naming a
 * fallback, and no accessor at all.
 */
describe("character visual report at the boot seam (RNDR-005)", () => {
  const report = (overrides: Partial<FakeCharacterVisualReport> = {}): FakeCharacterVisualReport => ({
    placement: "camera-rig",
    source: true,
    instances: 4,
    rigInstanceCount: 4,
    fallbacks: [],
    ...overrides,
  });

  const fallback = {
    entityId: "entity.npc_roger_a",
    assetId: "char.roger",
    reason: "missing" as const,
    detail: "roger/roger_body_base.glb — no bytes served",
  };

  it("counts the characters riding the rig on the overlay line", async () => {
    const bootRig = await rig({ renderer: { characterVisualReport: () => report() } });
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("chars: 4 rigs · 4 instances");
    // A clean report must not cost the segments that surround it — the same rule `content:` was caught
    // breaking, so the line's neighbours are asserted alongside the new segment.
    expect(bootRig.panel()).toContain("content: FALLBACK stub");
    expect(bootRig.panel()).toContain("input:");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("names the first fallback on the line, and the missing asset source", async () => {
    const bootRig = await rig({
      renderer: {
        characterVisualReport: () =>
          report({ instances: 1, rigInstanceCount: 0, fallbacks: [fallback, { ...fallback, assetId: "char.takemichi" }] }),
      },
    });
    bootRig.pump(1);

    expect(bootRig.panel()).toContain(
      "chars: 0 rigs · 1 instance · 2 fallbacks (char.roger: roger/roger_body_base.glb — no bytes served +1 more)",
    );
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("says so when the game has no character asset source at all", async () => {
    // The regression this exists for: someone removes the source from the wiring, every character becomes a
    // box, and the only visible clue on the panel would otherwise be a number nobody reads.
    const bootRig = await rig({
      renderer: { characterVisualReport: () => report({ instances: 0, rigInstanceCount: 0, source: false }) },
    });
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("chars: 0 rigs · 0 instances · no asset source");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("reports a persisting fallback once, not once per frame", async () => {
    const bootRig = await rig({ renderer: { characterVisualReport: () => report({ fallbacks: [fallback] }) } });
    bootRig.pump(30);

    const lines = bootRig.handle.report.messages.filter((line) => line.startsWith("character-visuals:"));
    expect(lines).toEqual([
      "character-visuals: entity.npc_roger_a is drawing its descriptor for char.roger — missing: roger/roger_body_base.glb — no bytes served",
    ]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("degrades the report for a renderer that cannot answer, rather than printing zeroes", async () => {
    // The default double has no `characterVisualReport`, which is `packages/testing`'s mock's shape. A zero
    // would read as "this game has no characters"; suppression says the truth — nobody was asked.
    const bootRig = await rig();
    bootRig.pump(5);

    expect(bootRig.panel()).not.toContain("chars:");
    expect(
      bootRig.handle.report.messages.some((line) => line.startsWith("character-visuals:")),
    ).toBe(false);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps reporting after a renderer swap, and does not repeat the old renderer's fallback", async () => {
    // D-714 rebuilds the adapter on device loss. The segment is re-read every frame, so it follows whichever
    // renderer is mounted; the once-per-asset guard (keyed on the asset, not the renderer) is what keeps the
    // replacement's clean answer from being said again as a new fallback.
    let fallbacks: FakeCharacterVisualReport["fallbacks"] = [fallback];
    const bootRig = await rig({
      renderer: { characterVisualReport: () => report({ fallbacks }) },
    });
    bootRig.pump(2);
    expect(bootRig.panel()).toContain("chars: 4 rigs · 4 instances · 1 fallback (char.roger:");

    fallbacks = [];
    bootRig.renderers[0]?.loseDevice();
    await bootRig.settle();
    bootRig.pump(2);

    expect(bootRig.renderers).toHaveLength(2);
    expect(bootRig.panel()).toContain("chars: 4 rigs · 4 instances");
    expect(bootRig.panel()).not.toContain("fallback");
    const lines = bootRig.handle.report.messages.filter((line) => line.startsWith("character-visuals:"));
    expect(lines).toHaveLength(1);
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

describe("renderer quality decision at the boot seam", () => {
  it("takes the tier from the auto ladder when nothing overrides it", async () => {
    const bootRig = await rig({ probe: WEBGPU_PROBE });

    // render-three's ladder (backend-selector.ts): webgpu supports the deferred pipeline, which
    // is the `high` profile. `renderer-detected` now reports the resolved identity, not the
    // probe's ceiling.
    expect(bootRig.handle.report.qualityTier).toBe("high");
    expect(bootRig.renderers[0]?.qualityTier).toBe("high");
    expect(bootRig.renderers).toHaveLength(1);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("puts a dev flag's tier in front of the ladder without touching the detected backend", async () => {
    // renderer-setup.ts resolves the tier, writes it back into the capability handed to the
    // factory, and pins it in `init`'s options. D-816 note 2: a flag may drop a tier a browser
    // could sustain, never invent a backend the probe refused.
    const bootRig = await rig({ probe: WEBGL2_PROBE, boot: { requestedQualityTier: "low" } });

    expect(bootRig.handle.report.qualityTier).toBe("low");
    expect(bootRig.renderers[0]?.qualityTier).toBe("low");
    // The decision is pinned into `init` (`forceBackend`, boot.ts:316) rather than left to the
    // adapter's own detection — which is what makes the identity check in the next case meaningful.
    expect(bootRig.renderers[0]?.initOptions[0]).toMatchObject({
      forceBackend: "webgl2",
      qualityTier: "low",
    });
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("applies a flag's tier over a saved preference with one probe and one adapter", async () => {
    // The tier is folded into the capability before any adapter exists (boot.ts:281), so honouring
    // `?quality=` costs nothing: the GPU is probed once and exactly one adapter is built. A refactor
    // that moved the decision after `createRenderer` would show up here as a second probe and a
    // thrown-away GPU context — the expensive way to change one number.
    let webgl2Contexts = 0;
    const probe: CapabilityProbe = {
      ...WEBGL2_MEDIUM_PROBE,
      createWebGL2Context: () => {
        webgl2Contexts += 1;
        return WEBGL2_MEDIUM_PROBE.createWebGL2Context();
      },
    };
    const bootRig = await rig({
      probe,
      storage: fakeStorage({
        [SAVE_STORAGE_KEY]: savedEnvelope({
          settings: { showDebugOverlay: true, qualityTier: "high" },
        }),
      }),
      boot: { requestedQualityTier: "low" },
    });

    expect(webgl2Contexts).toBe(1);
    expect(bootRig.renderers).toHaveLength(1);
    expect(bootRig.renderers[0]?.qualityTier).toBe("low");
    expect(bootRig.handle.report.qualityTier).toBe("low");
    // "run at this tier" has to outlive the flag: boot writes it into the save service, and it
    // reaches storage on the ordinary flush path, not as a special boot-time write.
    expect(bootRig.handle.save.current().settings.qualityTier).toBe("low");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("rejects a mounted adapter whose identity differs from the decision, and disposes it", async () => {
    // PR review round 3: the adapter reports the backend it accepted, so a factory that quietly
    // ignored the selection would otherwise leave the panel printing a lie. The rejected instance
    // is disposed here because nothing else can reach it — it was never assigned to the handle.
    const notice: NoticeRoot = { textContent: "", hidden: true };
    const factory = fakeRenderers({ reportAs: { qualityTier: "high" } });

    let message = "";
    await boot(
      bootOptions({
        rendererNoticeRoot: notice as unknown as HTMLElement,
        createRenderer: (capability) => factory.create(capability),
      }),
    ).catch((error: unknown) => {
      message = (error as Error).message;
    });

    expect(message).toContain("renderer identity mismatch");
    expect(message).toContain("webgl2/low"); // what boot decided
    expect(message).toContain("webgl2/high"); // what the adapter reported
    expect(factory.built[0]?.counts.init).toBe(1);
    expect(factory.built[0]?.counts.dispose).toBe(1);
    // And the notice stays out of it: a rejected boot has no renderer to report on, so it must
    // not leave a banner up for a scene that never mounted.
    expect(notice.hidden).toBe(true);
    expect(notice.textContent).toBe("");
  });
});

describe("camera framing decision at the boot seam (RNDR-004)", () => {
  // RNDR-004 moved the camera numbers into `packages/render-three`'s preset table, which leaves the
  // composition root exactly two camera jobs: decide the framing the rig comes up in (`?cam=` >
  // `settings.cameraPreset` > shipped default — D-726 with D-1006's fallthrough), and keep describing
  // *that* framing on every pumped frame instead of re-sending one hard-coded literal, which is what the
  // retired `DEFAULT_CHASE_CAMERA` used to do from `renderer-setup.ts`.
  //
  // `@rbr2/render-three` is not importable from an apps/web test (eslint.config.js: "Tests may import
  // @rbr2/shared, @rbr2/testing, @rbr2/game-core and @rbr2/ui only"), so the shipped preset's name is read
  // off `playerCameraFraming`'s own default argument and the preset-to-preset comparisons stay relational.
  // The absolute numbers are pinned in `packages/render-three/src/camera-rig.test.ts`, beside the table.

  const ORIGIN: Transform = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };

  /** The shipped framing's id, taken from the shell's own helper rather than the render package. */
  const SHIPPED_PRESET = playerCameraFraming(ORIGIN).presetId;

  /** The boot report's `camera-framing:` line — the only place the deciding source is visible. */
  const framingLine = (handle: GameHandle): string =>
    handle.report.messages.find((message) => message.startsWith("camera-framing:")) ?? "";

  it("comes up in the shipped framing and names the source that decided", async () => {
    const handle = await boot(bootOptions());

    expect(framingLine(handle)).toBe(`camera-framing: ${String(SHIPPED_PRESET)} — the shipped default`);
    handle.dispose();
  });

  it("lets the flag decide over a remembered preset, and says so", async () => {
    const stored = JSON.stringify({
      ...(JSON.parse(savedEnvelope()) as SaveEnvelope),
      settings: { showDebugOverlay: true, cameraPreset: "wide" },
    });

    const handle = await boot(
      bootOptions({
        storage: fakeStorage({ [SAVE_STORAGE_KEY]: stored }),
        requestedCameraFraming: { presetId: "close" },
      }),
    );

    expect(framingLine(handle)).toBe("camera-framing: close — ?cam=");
    handle.dispose();
  });

  it("falls back to the remembered preset when no flag was passed", async () => {
    // `SaveSettings` in `packages/shared/src/save.ts` has no `cameraPreset` field yet, so the remembered
    // preference can only be written from outside the type — see the header of `boot-camera.ts`, which
    // documents the same inert row. This case pins the half that is live: boot reads the field and lets it
    // decide, so the day Architecture adds it, the round-trip D-726 asked for needs no change here.
    const stored = JSON.stringify({
      ...(JSON.parse(savedEnvelope()) as SaveEnvelope),
      settings: { showDebugOverlay: true, cameraPreset: "wide" },
    });

    const handle = await boot(bootOptions({ storage: fakeStorage({ [SAVE_STORAGE_KEY]: stored }) }));

    expect(framingLine(handle)).toBe("camera-framing: wide — the saved setting");
    handle.dispose();
  });

  it("pumps the framing it resolved, and keeps it on every frame", async () => {
    const scene = await rig({ boot: { requestedCameraFraming: { presetId: "wide" } } });
    scene.pump(4);

    const frames = scene.renderers[0]?.frames ?? [];
    expect(frames.length).toBeGreaterThanOrEqual(4);
    const framings = new Set(
      frames.map((frame) => `${String(frame.camera.presetId)}@${String(frame.camera.distance)}`),
    );
    // One entry, and it is the requested one: the pump re-describes the resolved framing rather than
    // re-claiming a different one every 16 ms, which is how a boot-time preset would visibly jump.
    expect(framings.size).toBe(1);
    expect([...framings][0]?.startsWith("wide@")).toBe(true);

    scene.stop();
    scene.handle.dispose();
  });

  it("keeps two requested framings apart at the frame seam", async () => {
    const close = await rig({ boot: { requestedCameraFraming: { presetId: "close" } } });
    const wide = await rig({ boot: { requestedCameraFraming: { presetId: "wide" } } });
    close.pump(2);
    wide.pump(2);

    const closeCamera = close.renderers[0]?.frames.at(-1)?.camera;
    const wideCamera = wide.renderers[0]?.frames.at(-1)?.camera;
    if (closeCamera === undefined || wideCamera === undefined) {
      throw new Error("the loop never sent a frame to the substituted renderer");
    }

    expect(closeCamera.presetId).toBe("close");
    expect(wideCamera.presetId).toBe("wide");
    // Relational on purpose: the ordering is the promise (`?cam=close` is nearer than `?cam=wide`), and it
    // holds without restating the render package's numbers, which this project may not import.
    expect(closeCamera.distance).toBeLessThan(wideCamera.distance);
    expect(closeCamera.pitch).not.toBe(wideCamera.pitch);
    expect(closeCamera.fieldOfViewDeg).not.toBe(wideCamera.fieldOfViewDeg);

    close.stop();
    wide.stop();
    close.handle.dispose();
    wide.handle.dispose();
  });

  it("frames at the shipped preset when the requested framing is not one of the four", async () => {
    // `dev-flags.ts` already noted an unrecognised `?cam=` and left `requestedCameraFraming` unset; boot's
    // chain then answers with the default rather than throwing — D-1006's "unparseable loads defaults",
    // which at this seam means the game comes up framed instead of black.
    const scene = await rig({ boot: { requestedCameraFraming: { presetId: "not_a_preset" } } });
    scene.pump(2);

    const camera = scene.renderers[0]?.frames.at(-1)?.camera;
    expect(camera?.presetId).toBe(SHIPPED_PRESET);

    scene.stop();
    scene.handle.dispose();
  });
});

describe("device loss recovery", () => {
  it("rebuilds on the decided identity and hands the loop to the replacement", async () => {
    // D-714: a lost device is a renderer-shaped problem, so boot rebuilds the adapter it just
    // lost and keeps the loop alive. The player entity is re-pushed because the new backend has no
    // meshes; the zone list is re-pushed for the same reason.
    const bootRig = await rig({ boot: { canvas: canvasBox().canvas } });
    bootRig.pump(2);
    const lossEvents: RendererBackend[] = [];
    bootRig.handle.bus.on("renderer.deviceLost", (payload) => {
      lossEvents.push(payload.backend);
    });
    const first = bootRig.renderers[0];
    if (first === undefined) throw new Error("no renderer to lose");

    first.loseDevice();
    await bootRig.settle();
    bootRig.pump(1);

    const second = bootRig.renderers[1];
    expect(second?.backend).toBe("webgl2");
    expect(second?.qualityTier).toBe("low");
    expect(second?.counts.init).toBe(1);
    // The replacement is pinned to the recovery decision, not left to re-detect: D-714's fallback
    // is `webgl2`, and a browser that just lost a device must not be asked to pick again.
    expect(second?.initOptions[0]).toMatchObject({ forceBackend: "webgl2", qualityTier: "low" });
    expect(second?.zoneCalls).toEqual([[{ zoneId: DEFAULT_BOOT_ZONE_ID, weight: 1 }]]);
    // The player capsule is re-pushed for the same reason: the replacement has no meshes, and a
    // zone drawn without its occupant reads as a broken save rather than a recovery.
    expect(second?.entities.get(PLAYER_ENTITY_ID)).toMatchObject({
      primitive: { kind: "capsule", radius: 0.35, height: 1.9 },
      debugLabel: PLAYER_ENTITY_ID,
    });
    // The old adapter drew the frames before the loss and nothing after it; the replacement takes
    // over from the next frame. That handoff is why `GameHandle.renderer` is a getter.
    expect(first.counts.render).toBe(2);
    expect(second?.frames).toHaveLength(1);
    // A recovery that worked still says so, in the banner and on the bus: the panel's identity
    // line changes only if the replacement is a different backend, which is not enough for a
    // player to notice a stall they just lived through.
    expect(bootRig.noticeHidden()).toBe(false);
    expect(bootRig.notice()).toContain("GPU device lost on webgl2");
    expect(bootRig.notice()).toContain("rebuilt on webgl2 without a restart");
    expect(lossEvents).toEqual(["webgl2"]);
    // D-714 "no restart": the pump is the part that must never stop.
    expect(bootRig.handle.loop?.running).toBe(true);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("brings the replacement up at the size the surface was last resized to", async () => {
    // `GameHandle.resize` takes the dimensions because `main.ts` owns the ResizeObserver, and boot
    // has to remember them: a renderer rebuilt after the last resize would otherwise come up at
    // the box the canvas had at boot, and the backing store and the CSS box would disagree until
    // the next resize event.
    const { box, canvas } = canvasBox(640, 400);
    const bootRig = await rig({ boot: { canvas } });
    const first = bootRig.renderers[0];
    if (first === undefined) throw new Error("no renderer to lose");

    box.clientWidth = 700;
    box.clientHeight = 300;
    bootRig.handle.resize(700, 300, 3);
    expect(first.resizes).toEqual([{ width: 700, height: 300, dpr: 3 }]);

    first.loseDevice();
    await bootRig.settle();

    expect(bootRig.renderers[1]?.resizes).toEqual([{ width: 700, height: 300, dpr: 3 }]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("names both backends when the rebuild fails, and stops the pump", async () => {
    // The rebuild uses the same decision rule as the boot (`recoveryCapability` always lands on
    // webgl2 — the D-714 rule), so what a failed recovery has to give the player is the two
    // backends involved and the reason, and then stop: a pump that keeps drawing into a dead
    // device is 07:399's "pretending the game is running", mid-session.
    const bootRig = await rig({ renderer: { failInitFrom: 1 }, boot: { canvas: canvasBox().canvas } });
    bootRig.pump(1);
    const first = bootRig.renderers[0];
    if (first === undefined) throw new Error("no renderer to lose");

    first.loseDevice();
    await bootRig.settle();

    expect(bootRig.noticeHidden()).toBe(false);
    expect(bootRig.notice()).toContain("GPU device lost on webgl2");
    expect(bootRig.notice()).toContain("the rebuild on webgl2 failed");
    expect(bootRig.notice()).toContain("fake webgl2 backend could not initialise");
    expect(bootRig.notice()).toContain("the game is not running");
    expect(bootRig.renderers).toHaveLength(2);
    expect(bootRig.handle.loop).toBeNull();
    expect(bootRig.handle.report.messages.some((m) => m.startsWith("renderer: webgl2 device lost"))).toBe(
      true,
    );

    // The failed instance never reached `onDeviceLost`, so a driver that fires again on it cannot
    // start a second rebuild: contexts are a per-page budget, and a retry loop over dead ones is
    // how a laptop with a dying GPU takes the whole tab with it.
    bootRig.renderers[1]?.loseDevice();
    await bootRig.settle();
    expect(bootRig.renderers).toHaveLength(2);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("survives a failed rebuild with no notice root to write to", async () => {
    // `main.ts` always resolves the banner element; `boot()` may be called without one (tests, the
    // integration project). The notice handler returns early there rather than throwing inside the
    // driver's context-lost callback, where nothing upstream would catch it.
    const bootRig = await rig({
      renderer: { failInitFrom: 1 },
      boot: { canvas: canvasBox().canvas, rendererNoticeRoot: undefined },
    });
    bootRig.pump(1);

    bootRig.renderers[0]?.loseDevice();
    await bootRig.settle();

    expect(bootRig.renderers).toHaveLength(2);
    expect(bootRig.notice()).toBe("");
    expect(bootRig.handle.loop).toBeNull();
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("abandons a rebuild still in flight when the game is disposed first", async () => {
    // The teardown race: unmount while a replacement is being built and the new adapter must not
    // be mounted behind a dead loop. A WebGL context nobody owns is one the page cannot get back.
    const bootRig = await rig({
      renderer: { slowInitMs: 5 },
      boot: { canvas: canvasBox().canvas },
    });
    bootRig.pump(1);

    bootRig.renderers[0]?.loseDevice();
    await new Promise((resolve) => setTimeout(resolve, 0)); // built, `init` still pending
    bootRig.handle.dispose();
    // Let the held `init` land after the teardown: the guard is checked when the promise resolves,
    // which is the only moment at which the replacement can be recognised as unwanted.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(bootRig.renderers).toHaveLength(2);
    expect(bootRig.renderers[1]?.counts.init).toBe(1);
    expect(bootRig.renderers[1]?.counts.dispose).toBe(1);
    expect(bootRig.renderers[0]?.counts.dispose).toBe(1);
    bootRig.stop();
  });
});

/**
 * ---------------------------------------------------------------------------
 * UI-001 — the HUD the composition root mounts
 * ---------------------------------------------------------------------------
 *
 * `packages/ui` renders through the `HudSurface` port rather than `HTMLElement` (UI-001 Note 5)
 * exactly so a `node` boot test can mount a real HUD: `mountHud`, `hud-state` and `hud-render` all
 * run unmodified below, and only the DOM end is substituted. The double is written locally rather
 * than imported from `packages/ui/src/__tests__` because the import boundary forbids an app from
 * reaching into another package's test helpers — the same rule that keeps `@rbr2/testing`'s
 * MockPhysics out of this file. `test/hud-mirrors-game-events.test.ts` mounts the same HUD over
 * real game-core systems; what is pinned here is the composition root's half of the seam.
 */
class HudNodeDouble implements HudNode {
  readonly children: HudNodeDouble[] = [];
  readonly classes: Set<string>;
  readonly attrs = new Map<string, string>();
  text = "";
  detachCount = 0;
  private handlers: Array<() => void> = [];

  constructor(
    readonly tag: string,
    className: string,
  ) {
    this.classes = new Set(className.split(" ").filter((name) => name !== ""));
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  addClass(name: string): void {
    this.classes.add(name);
  }
  removeClass(name: string): void {
    this.classes.delete(name);
  }
  setTextContent(value: string): void {
    this.text = value;
  }
  appendChild(child: HudNode): void {
    this.children.push(hudNodeOf(child));
  }
  removeChild(child: HudNode): void {
    const target = hudNodeOf(child);
    const at = this.children.indexOf(target);
    if (at >= 0) this.children.splice(at, 1);
    target.detachCount += 1;
  }
  onClick(handler: () => void): Unsubscribe {
    this.handlers.push(handler);
    return (): void => {
      this.handlers = this.handlers.filter((candidate) => candidate !== handler);
    };
  }
  /** Fire the live click handlers, which is what a real click on the widget does. */
  click(): void {
    for (const handler of [...this.handlers]) handler();
  }
  /** How many click handlers are still wired — listener hygiene at the DOM edge. */
  clickHandlers(): number {
    return this.handlers.length;
  }
  /** Every non-empty text in the subtree, in document order: what this widget says. */
  texts(): string[] {
    const found = this.text === "" ? [] : [this.text];
    for (const child of this.children) found.push(...child.texts());
    return found;
  }
}

function hudNodeOf(node: HudNode): HudNodeDouble {
  if (node instanceof HudNodeDouble) return node;
  throw new TypeError("boot HUD test: a HudNode must come from the surface that mounted it");
}

/** The `#ui-root` stand-in — records the injected skin and the attached HUD root. */
class HudSurfaceDouble implements HudSurface {
  readonly styles: Array<{ css: string; id: string }> = [];
  readonly roots: HudNodeDouble[] = [];
  nodes = 0;

  create(tag: string, className = ""): HudNode {
    this.nodes += 1;
    return new HudNodeDouble(tag, className);
  }
  attach(root: HudNode): void {
    this.roots.push(hudNodeOf(root));
  }
  detach(root: HudNode): void {
    const target = hudNodeOf(root);
    const at = this.roots.indexOf(target);
    if (at >= 0) this.roots.splice(at, 1);
    target.detachCount += 1;
  }
  injectStyles(css: string, id: string): void {
    this.styles.push({ css, id });
  }
}

/** A widget by its `HudWidgetKey`, read through the handle's own `nodeFor` seam. */
function hudWidget(handle: GameHandle, key: string): HudNodeDouble {
  const node = handle.hud?.nodeFor(key);
  if (node === undefined) throw new Error(`the mounted HUD has no widget keyed "${key}"`);
  return hudNodeOf(node);
}


describe("HUD mount (UI-001)", () => {
  /** Boot with a real HUD mounted on a doubled surface; every other adapter stays stubbed. */
  async function hudBoot(overrides: Partial<BootOptions> = {}): Promise<{
    handle: GameHandle;
    surface: HudSurfaceDouble;
  }> {
    const surface = new HudSurfaceDouble();
    const handle = await boot(bootOptions({ hudSurface: surface, ...overrides }));
    return { handle, surface };
  }

  it("mounts the HUD at stage 3, ahead of the save read, and hands one to the handle", async () => {
    const { handle, surface } = await hudBoot();

    expect(handle.hud).not.toBeNull();
    // One root, attached once, and the D-603 skin injected through the surface — which is why
    // `index.html` and `styles.css` stay Architecture's and untouched (packet Note 6).
    expect(surface.roots).toHaveLength(1);
    expect(surface.styles.map((entry) => entry.id)).toEqual([HUD_STYLE_ID]);

    // 07:131 stage order: UI mount before save load, so the overlay exists even where a later
    // stage hard-stops (07:399's physics failure).
    const stages = handle.report.messages.map((line) => line.split(":")[0] ?? "");
    expect(stages.indexOf("ui-initialised")).toBeLessThan(stages.indexOf("save-loaded"));
    expect(handle.report.messages).toContain(
      "ui-initialised: HUD mounted (heat, score, popups, prompt, subtitle, pause panel, skip)",
    );

    handle.dispose();
  });

  it("boots without a HUD, and says so, where no surface is supplied", async () => {
    const handle = await boot(bootOptions());

    // The neutral default is not a silent gap in the overlay: a caller with no host (headless
    // harness, screenshot rig) gets `hud: null` and a boot log that says why.
    expect(handle.hud).toBeNull();
    expect(handle.report.messages).toContain(
      "ui-initialised: no hud surface supplied; HUD not mounted",
    );
    expect(handle.report.reached).toBe("loop-started");

    handle.dispose();
  });

  it("drives the mounted HUD off the handle's own bus, and nothing else", async () => {
    const { handle } = await hudBoot();

    expect(handle.hud?.snapshot().heat.level).toBe(0);
    handle.bus.emit("heat.changed", { from: 0, to: 2, reason: "boot.test.trick" });

    expect(handle.hud?.snapshot().heat.level).toBe(2);
    // The DOM followed the snapshot, and it carries the word as well as the attribute (06:140).
    expect(hudWidget(handle, "heat").attrs.get("data-heat")).toBe("2");
    expect(hudWidget(handle, "heat-label").texts()).toEqual(["HOT"]);

    // A second bus is not the HUD's bus (07:187). Systems publish on the handle's instance and the
    // HUD subscribed to exactly that one at mount, so this one cannot move the meter.
    new GameEventBus().emit("heat.changed", { from: 2, to: 3, reason: "boot.test.other-bus" });
    expect(handle.hud?.snapshot().heat.level).toBe(2);

    handle.dispose();
  });

  it("detaches the root, unwires the buttons and drops the HUD's bus listeners on dispose", async () => {
    const { handle, surface } = await hudBoot();
    const root = surface.roots[0];
    if (root === undefined) throw new Error("the mounted HUD never attached a root");
    const listenersBefore = handle.bus.listenerCount();
    const pauseButton = hudWidget(handle, "resume-button");
    expect(pauseButton.clickHandlers()).toBe(1);

    handle.dispose();

    expect(surface.roots).toHaveLength(0);
    expect(root.detachCount).toBe(1);
    // `hud.dispose()` runs ahead of `renderer.dispose()` in boot's teardown, and both halves of the
    // HUD's wiring have to go with it — otherwise a page reload leaks listeners per boot.
    expect(root.clickHandlers()).toBe(0);
    expect(pauseButton.clickHandlers()).toBe(0);
    expect(handle.bus.listenerCount()).toBeLessThan(listenersBefore);

    // Late events on a disposed handle are inert rather than throwing, and inert means inert: the
    // snapshot is still the one the HUD died on.
    handle.bus.emit("heat.changed", { from: 0, to: 3, reason: "boot.test.after-dispose" });
    expect(handle.hud?.snapshot().heat.level).toBe(0);
  });


  it("expires HUD transients from the render pump, not from wall-clock alone", async () => {
    const surface = new HudSurfaceDouble();
    const bootRig = await rig({ boot: { hudSurface: surface } });

    bootRig.handle.hud?.showSubtitle({ text: "I hate Mondays.", speaker: "char.roger", ttlMs: 1 });
    expect(bootRig.handle.hud?.snapshot().subtitle).not.toBeNull();

    // Let the line's whole lifetime pass in wall-clock terms without rendering: nothing expires,
    // because no bus event says "subtitle finished" and the HUD ages on frames (Note 7).
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(bootRig.handle.hud?.snapshot().subtitle).not.toBeNull();

    bootRig.pump(1);
    expect(bootRig.handle.hud?.snapshot().subtitle).toBeNull();
    expect(hudWidget(bootRig.handle, "subtitle").classes.has(HUD_HIDDEN_CLASS)).toBe(true);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("opens the pause panel from the pause action and leaves the loop alone (XWR-1)", async () => {
    const surface = new HudSurfaceDouble();
    const bootRig = await rig({ boot: { hudSurface: surface } });

    bootRig.handle.hud?.receiveAction("pause");
    expect(bootRig.handle.hud?.snapshot().paused).toBe(true);
    expect(hudWidget(bootRig.handle, "pause").classes.has(HUD_HIDDEN_CLASS)).toBe(false);
    expect(hudWidget(bootRig.handle, "root").attrs.get("data-paused")).toBe("true");

    const ticksBefore = bootRig.handle.loop?.stats.ticks ?? 0;
    bootRig.pump(3);
    // XWR-1: `FixedLoop` has no pause, so the HUD may not fake one by stopping the pump. It owns
    // the panel (06:132); freezing the simulation belongs to game-core and is not this packet's.
    expect(bootRig.handle.loop?.stats.ticks ?? 0).toBeGreaterThan(ticksBefore);

    // The panel's own button is the way back out, and it stays live the whole time (07:255).
    hudWidget(bootRig.handle, "resume-button").click();
    expect(bootRig.handle.hud?.snapshot().paused).toBe(false);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("shows the skip affordance for a live cutscene and leaves the request unanswered (XWR-2)", async () => {
    const { handle } = await hudBoot();

    expect(hudWidget(handle, "skip").classes.has(HUD_HIDDEN_CLASS)).toBe(true);
    handle.bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_morning" });
    expect(hudWidget(handle, "skip").classes.has(HUD_HIDDEN_CLASS)).toBe(false);

    hudWidget(handle, "skip-button").click();
    // CUT-001 wired this click through the composition root (`onSkipRequest → cutscene.skip()`), so it
    // does reach the runtime — and the runtime answers it with nothing: this rig never installed or
    // requested `cutscene.monday_morning`, it only put the beat on the bus, so there is no cutscene to
    // skip and no `cutscene.skipped` to publish. The HUD still must not decide its own request worked
    // (XWR-2 / Note 2) — the cutscene it was told about is the cutscene it keeps showing until the bus
    // says otherwise. The click's other half, where the manager really is playing, is
    // `test/cutscene-pauses-and-skips.test.ts`.
    expect(handle.hud?.snapshot().cutscene?.cutsceneId).toBe("cutscene.monday_morning");

    handle.bus.emit("cutscene.finished", { cutsceneId: "cutscene.monday_morning" });
    expect(hudWidget(handle, "skip").classes.has(HUD_HIDDEN_CLASS)).toBe(true);

    handle.dispose();
  });
});


/**
 * INP-001: the real input adapter at the composition root.
 *
 * `packages/input`'s own suite proves the adapter, and `test/input-mock-parity.test.ts` proves it agrees
 * with `MockInput`. What is pinned here is what only the shell can get wrong: that stage 2 constructs and
 * attaches it, that the fixed loop calls `beginTick()` exactly once per fixed tick, that `dispose()` takes
 * the listeners back down, and that the gate which freezes the simulation for a cutscene does not freeze
 * the reading of the player. The host is a bare `EventTarget` carrying plain `Event`s with the fields the
 * adapter reads — the unit project has no DOM, and `boot()` without an `inputTarget` (every other case in
 * this file) must still boot, which is what the zero-listener assertions below keep honest.
 */
describe("input adapter at the composition root (INP-001)", () => {
  /** The shortest timeline that freezes the sim, in the shape `parseCutsceneTimeline` accepts. */
  const FREEZE_RECORD: Record<string, unknown> = {
    cutscenes: [
      {
        id: "cutscene.freeze_frame",
        cast: ["char.roger"],
        steps: [{ type: "pauseGame" }, { type: "wait", ms: 60000 }, { type: "resumeGame" }],
      },
    ],
  };

  /**
   * A key event carrying the fields the adapter reads. Stamped onto a plain `Event` rather than built as a
   * `KeyboardEvent` because node has none — the package's field readers duck-type every one of these, and
   * `packages/input/src/event-source.ts` builds the same shape for its own tests.
   */
  const keyEvent = (target: EventTarget, type: "keydown" | "keyup", code: string): void => {
    target.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), {
        code,
        repeat: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        metaKey: false,
      }),
    );
  };

  /** The overlay's `input:` segment — it is appended last, so the tail of the line is the segment. */
  const inputSegment = (line: string): string => line.slice(line.indexOf("input:"));

  it("records a keyboard+mouse adapter at stage 2 in place of the CR-1 stub", async () => {
    const handle = await boot(bootOptions());

    const line = handle.report.messages.find((message) => message.startsWith("input-initialised:")) ?? "";
    expect(line).toContain("keyboard+mouse");
    expect(line).toMatch(/\d+ of \d+ actions bound on \d+ sources/);
    // Not zero bound: the shell resolved `SHIPPED_BINDINGS` rather than constructing an empty adapter. The `\b`
    // matters — CORE-003's Backquote row takes the count to ten, and a bare `/0 of \d+/` is a substring of
    // "10 of 16", so the sloppy pattern reads a healthy boot as the empty one.
    expect(line).not.toMatch(/\b0 of \d+ actions bound/);
    // CR-1's placeholder admitted there was no adapter; INP-001 removes the gap, so neither wording survives.
    expect(line).not.toMatch(/stub|not implemented/i);
    // No host here — the shape of every other case in this file, so the no-DOM boot path stays the default.
    expect(line).toContain("no host, no window, no document");
    expect(handle.input.isAttached()).toBe(false);
    expect(handle.input.stats.listeners).toBe(0);
    expect(handle.input.held("jump")).toBe(false);
    expect(handle.input.pressed("jump")).toBe(false);
    expect(handle.input.value("move")).toEqual({ x: 0, y: 0, z: 0 });
    handle.dispose();
  });

  it("binds to the host it is handed and reports what a held key produced", async () => {
    const target = new EventTarget();
    const bootRig = await rig({ boot: { inputTarget: target } });

    expect(bootRig.handle.input.isAttached()).toBe(true);
    expect(bootRig.handle.input.stats.listeners).toBeGreaterThan(0);

    keyEvent(target, "keydown", "KeyW");
    expect(bootRig.handle.input.held("move")).toBe(true);
    expect(bootRig.handle.input.pressed("move")).toBe(true);
    expect(bootRig.handle.input.value("move")).toEqual({ x: 0, y: 0, z: -1 });

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("calls beginTick exactly once per fixed tick, and never on a frame that completes none", async () => {
    const bootRig = await rig();
    expect(bootRig.handle.input.stats.ticks).toBe(0);

    bootRig.pump(3); // three 16ms frames at a 16ms step
    expect(bootRig.handle.input.stats.ticks).toBe(3);
    expect(bootRig.handle.loop?.stats.ticks).toBe(3);

    bootRig.pump(1, 8); // a short frame: rendered, but no tick, so nothing retired
    expect(bootRig.counts.render).toBe(4);
    expect(bootRig.handle.input.stats.ticks).toBe(3);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps reading the player while a cutscene freezes the simulation", async () => {
    // The decision under test: `beginTick()` sits outside the simulation gate (boot.ts). Inside it, the
    // actions held on the last pre-cutscene frame would stay open for the whole timeline and the release
    // would never be seen — the player lets go of jump and Roger keeps jumping when the sim resumes.
    const target = new EventTarget();
    const bootRig = await rig({ boot: { inputTarget: target, cutsceneDefinitions: [FREEZE_RECORD] } });

    keyEvent(target, "keydown", "Space");
    bootRig.pump(1);
    expect(bootRig.handle.input.held("jump")).toBe(true);

    expect(bootRig.handle.cutscene.request("cutscene.freeze_frame" as CutsceneId)).toBe(true);
    expect(bootRig.handle.cutscene.simulationPaused).toBe(true);

    const stepsBefore = bootRig.physics.stepCalls.length;
    keyEvent(target, "keyup", "Space");
    bootRig.pump(2);

    expect(bootRig.physics.stepCalls.length).toBe(stepsBefore); // simulated time is frozen
    expect(bootRig.handle.input.held("jump")).toBe(false); // and the release still arrived
    expect(bootRig.handle.input.stats.ticks).toBeGreaterThan(1); // input time is not

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("takes the listeners back down on dispose, so a key after teardown changes nothing", async () => {
    const target = new EventTarget();
    const bootRig = await rig({ boot: { inputTarget: target } });
    keyEvent(target, "keydown", "KeyD");
    expect(bootRig.handle.input.held("move")).toBe(true);

    bootRig.stop();
    bootRig.handle.dispose();

    expect(bootRig.handle.input.isAttached()).toBe(false);
    expect(bootRig.handle.input.stats.listeners).toBe(0);
    keyEvent(target, "keyup", "KeyD");
    expect(bootRig.handle.input.held("move")).toBe(false); // detach released what was held
  });

  it("prints the live input segment on the overlay, and never the word stubbed", async () => {
    const target = new EventTarget();
    const bootRig = await rig({ boot: { inputTarget: target } });
    keyEvent(target, "keydown", "KeyD");
    bootRig.pump(1);

    const segment = inputSegment(bootRig.panel());
    expect(segment).toBe("input: keyboard+mouse move 1.00,0.00 held 1 wheel 0 · ticks 1");
    expect(segment).not.toMatch(/stub/i);
    // `content:` prints "FALLBACK stub" in this rig — the packet's ban is on the input report, not the line.
    expect(bootRig.panel()).toContain("content: FALLBACK stub");

    bootRig.stop();
    bootRig.handle.dispose();
  });
});


/**
 * PLY-003: the player's pointer, at the composition root.
 *
 * `camera-gestures.test.ts` pins what one tick of pointer motion maps to, and `packages/input`'s own suite pins
 * that `look` and `wheelDelta()` are the right numbers for a drag and a notch. What can only be proven here is
 * the wiring: that the fixed loop forwards a left-drag as `yaw`/`pitch` and a wheel as a `zoom` to the renderer
 * it actually built, that it samples *before* the `beginTick()` that zeroes those integrals, that a gesture is
 * retired rather than repeated every tick, that nothing is forwarded while a cutscene holds the simulation, and
 * that the canvas gets its pointer-lock request on a left click and loses that listener on `dispose()`.
 *
 * The mouse and wheel events are plain `Event`s carrying the fields `@rbr2/input`'s readers duck-type, for the
 * same reason the block above stamps `code` onto `Event`: this project has no DOM (vitest.config.ts runs `node`).
 */
describe("camera gestures at the composition root (PLY-003)", () => {
  /**
   * A freeze short enough to end inside the last case — the 60s hold used above would still be gripping at its
   * final assertion, and that case has to see the resume to prove nothing was banked for it.
   */
  const FREEZE_RECORD: Record<string, unknown> = {
    cutscenes: [
      {
        id: "cutscene.freeze_frame",
        cast: ["char.roger"],
        steps: [{ type: "pauseGame" }, { type: "wait", ms: 100 }, { type: "resumeGame" }],
      },
    ],
  };

  /** A `mousedown`/`mousemove`/`mouseup` carrying the fields the adapter reads. */
  const mouseEvent = (
    target: EventTarget,
    type: "mousedown" | "mousemove" | "mouseup",
    fields: Record<string, unknown> = {},
  ): void => {
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { button: 0, ...fields }));
  };

  /** A wheel event; the absence of a `deltaMode` field is `@rbr2/input`'s signal for pixel deltas. */
  const wheelEvent = (target: EventTarget, deltaY: number): void => {
    target.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { deltaX: 0, deltaY }));
  };

  /**
   * The canvas double for the pointer-lock half. `boot()` only measures the canvas and hands it to the
   * (substituted) renderer, so an `EventTarget` with a counting `requestPointerLock` is both enough for the boot
   * path and enough to assert on. It is deliberately a *different* `EventTarget` from the input target: the
   * shell's listener asks for the lock, the adapter's listener learns whether it was granted.
   */
  function lockCanvas(options: { rejectRequest?: boolean } = {}): {
    readonly pointerLockCanvas: PointerLockRequestTarget;
    requests(): number;
    click(button?: number): void;
  } {
    const target = new EventTarget();
    let requests = 0;
    (target as unknown as { requestPointerLock(): unknown }).requestPointerLock = (): unknown => {
      requests += 1;
      return options.rejectRequest === true ? Promise.reject(new Error("the player said no")) : undefined;
    };
    return {
      pointerLockCanvas: target as unknown as PointerLockRequestTarget,
      requests: () => requests,
      click(button = 0): void {
        target.dispatchEvent(Object.assign(new Event("mousedown", { cancelable: true }), { button }));
      },
    };
  }
  /** One boot with a real input target, a counting lock canvas, and a handle on the renderer's command log. */
  async function gestureRig(options: { freeze?: boolean } = {}): Promise<{
    target: EventTarget;
    lock: ReturnType<typeof lockCanvas>;
    bootRig: Awaited<ReturnType<typeof rig>>;
    commands(): CameraCommand[];
    grantLock(): void;
  }> {
    const target = new EventTarget();
    const lock = lockCanvas();
    const bootRig = await rig({
      boot: {
        inputTarget: target,
        pointerLockCanvas: lock.pointerLockCanvas,
        ...(options.freeze === true ? { cutsceneDefinitions: [FREEZE_RECORD] } : {}),
      },
    });
    return {
      target,
      lock,
      bootRig,
      commands: () => bootRig.renderers[0]?.cameraCommands ?? [],
      // `readPointerLockState` (packages/input/src/event-source.ts:284-289) reads the event target's
      // `pointerLockElement` field — a real `pointerlockchange` carries one, node's bare `Event` does not.
      grantLock(): void {
        target.dispatchEvent(Object.assign(new Event("pointerlockchange"), { pointerLockElement: {} }));
      },
    };
  }
  it("forwards a left-drag as a yaw command and a pitch command on the tick it happened", async () => {
    const { target, bootRig, commands } = await gestureRig();
    // The `mousedown` has to carry coordinates: unlocked, `pointerTranslation` measures consecutive
    // `clientX/clientY` against the anchor the button press left behind, and an anchor taken without them makes
    // the first move read as no movement at all.
    mouseEvent(target, "mousedown", { button: 0, clientX: 300, clientY: 200 });
    mouseEvent(target, "mousemove", { clientX: 360, clientY: 230 });

    bootRig.pump(1);
    // One drag, two commands, yaw first (`docs/ws3/01_sequence.md` row 9), with the signs the rig's orbit wants.
    expect(commands()).toEqual([
      { kind: "yaw", deltaYaw: -60 * CAMERA_ORBIT_RADIANS_PER_PIXEL },
      { kind: "pitch", deltaPitch: 30 * CAMERA_PITCH_RADIANS_PER_PIXEL },
    ]);

    // The timing half of the packet: the sample is taken before the `beginTick()` that zeroes `look`. Move that
    // read after the boundary and this first assertion is empty — a camera one tick behind the mouse, losing the
    // last movement of a flick at the end of it. And the gesture is retired, not repeated every tick: a mapper
    // that remembered would orbit the level while the player held the button still.
    bootRig.pump(4);
    expect(commands()).toHaveLength(2);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("reads a pointer-lock move by `movementX`/`movementY` once the browser has granted the lock", async () => {
    // The other half of row 9's "LMB drag + pointer-lock drag". With the cursor confined there are no client
    // coordinates to diff, so the adapter switches to the browser's own per-event translation — and no button has
    // to be held, which is what `lookGateOpen()`'s locked branch is for. The yaw sign is opposite to the case
    // above because `movementX: -40` is a drag to the left.
    const { target, bootRig, commands, grantLock } = await gestureRig();
    grantLock();
    expect(bootRig.handle.input.stats.pointerLocked).toBe(true);

    mouseEvent(target, "mousemove", { movementX: -40, movementY: 12 });
    bootRig.pump(1);
    expect(commands()).toEqual([
      { kind: "yaw", deltaYaw: 40 * CAMERA_ORBIT_RADIANS_PER_PIXEL },
      { kind: "pitch", deltaPitch: 12 * CAMERA_PITCH_RADIANS_PER_PIXEL },
    ]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("forwards a wheel notch as a zoom, in either direction, once per notch", async () => {
    const { target, bootRig, commands } = await gestureRig();
    wheelEvent(target, 40); // one notch away from the player: the shot widens
    bootRig.pump(1);
    expect(commands()).toEqual([{ kind: "zoom", deltaDistance: 40 * CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL }]);

    wheelEvent(target, -40);
    bootRig.pump(1);
    expect(commands()).toHaveLength(2);
    expect(commands()[1]).toEqual({ kind: "zoom", deltaDistance: -40 * CAMERA_ZOOM_METERS_PER_WHEEL_PIXEL });
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("sends nothing at all for a still player", async () => {
    // The rig keeps its own camera state, so an idle boot must not touch the command channel — a zero-delta
    // command every tick would leave a camera with easing forever settling.
    const { bootRig, commands } = await gestureRig();
    bootRig.pump(10);
    expect(commands()).toEqual([]);
    bootRig.stop();
    bootRig.handle.dispose();
  });
  it("drops the gesture while a cutscene holds the simulation, and banks nothing for the resume", async () => {
    // The rig is not stepped during a timeline, so a command sent now would swing the camera the moment the
    // timeline ended — and `docs/ws3/01_sequence.md` row 9's framing has to survive the cutscene. Dropping rather
    // than deferring is the decision; that it is really dropped, and not queued or replayed on resume, is what
    // the pumps after `simulationPaused` goes false are for.
    const { target, bootRig, commands } = await gestureRig({ freeze: true });
    bootRig.pump(1);
    expect(bootRig.handle.cutscene.request("cutscene.freeze_frame" as CutsceneId)).toBe(true);
    expect(bootRig.handle.cutscene.simulationPaused).toBe(true);

    mouseEvent(target, "mousedown", { button: 0, clientX: 100, clientY: 100 });
    mouseEvent(target, "mousemove", { clientX: 400, clientY: 260 });
    wheelEvent(target, 120);
    bootRig.pump(2);
    expect(commands()).toEqual([]);

    // Input still ticks while the simulation is frozen (INP-001's rule), which is what consumes the gesture
    // instead of leaving it held for the resume — 100ms of a 16ms clock is seven ticks, so the hold is over.
    expect(bootRig.handle.input.stats.ticks).toBeGreaterThan(1);
    bootRig.pump(12);
    expect(bootRig.handle.cutscene.simulationPaused).toBe(false);
    expect(commands()).toEqual([]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("asks for pointer lock on a left-click of the canvas, never on the other buttons, and stops when disposed", async () => {
    const { lock, bootRig } = await gestureRig();
    // Said at attach, so the overlay records which camera-input story this page is in.
    expect(bootRig.handle.report.messages.some((m) => m.startsWith("camera-input:"))).toBe(true);

    lock.click(2); // right is the context menu's, middle the page's — the same rule DEFAULT_BINDINGS applies
    lock.click(1);
    expect(lock.requests()).toBe(0);

    lock.click(0);
    expect(lock.requests()).toBe(1);

    // Nothing has confirmed the lock, so a second click asks again; suppressing the *confirmed* case is the next
    // test's job, and a browser treats a repeat request from the same element as a no-op.
    lock.click(0);
    expect(lock.requests()).toBe(2);

    bootRig.handle.dispose();
    lock.click(0);
    expect(lock.requests()).toBe(2); // the listener went down with the handle
    bootRig.stop();
  });

  it("does not ask again once the browser has confirmed the lock", async () => {
    const { bootRig, lock, grantLock } = await gestureRig();
    lock.click(0);
    expect(lock.requests()).toBe(1);

    grantLock();
    expect(bootRig.handle.input.stats.pointerLocked).toBe(true);
    lock.click(0);
    expect(lock.requests()).toBe(1);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("boots, and says so once, when the browser refuses the lock", async () => {
    // INP-001's constraint, honoured at the seam that has to honour it: a refused lock is a degraded camera, not
    // a failed boot — the left-drag path above is what keeps working. So the report is the whole of the failure
    // handling, and it is said once because every later click refuses the same way.
    const target = new EventTarget();
    const lock = lockCanvas({ rejectRequest: true });
    const bootRig = await rig({ boot: { inputTarget: target, pointerLockCanvas: lock.pointerLockCanvas } });

    lock.click(0);
    lock.click(0);
    await bootRig.settle();

    expect(bootRig.handle.report.messages.filter((m) => m.includes("refused pointer lock"))).toHaveLength(1);
    expect(bootRig.handle.loop).not.toBeNull();
    bootRig.pump(2);
    expect(bootRig.counts.render).toBeGreaterThan(0);
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

/* ------------------------------------------------------------------------- */
/*  WRLD-004 — who draws a prop: its zone root, or the global box path        */
/* ------------------------------------------------------------------------- */

/**
 * The split WRLD-004 **D7** installs here: the pack's prop records are bucketed by `zoneId` into the builder
 * boot hands `createRenderer`, and the *same* bucket set is what removes those records from the global entity
 * loop in `mountRenderer`. Acceptance test 5 is about that pairing — one source, two consumers — so every
 * assertion below reads both halves of a single boot rather than two separately-fed fixtures.
 *
 * The records below are the shape both readers want: `planPropEntities` reads `id` / `zoneId` / `bounds`, and
 * the zone geometry source reads `semanticTag` next to them (WRLD-001's collider class; the prop schema never
 * infers it from `kind`). Bounds are a real AABB on purpose — a record without one is unusable to *both*
 * readers, which is its own test below rather than a detail hidden inside this one.
 */

/** A zone record as `@rbr2/content` delivers one: `packZoneIds` reads `id` off it and nothing else. */
function contentZoneRecord(id: string): Record<string, unknown> {
  return { id, kind: "zone" };
}

/** A prop record both consumers accept — zone, semantic tag, usable AABB, laid out along +x. */
function contentPropRecord(id: string, zoneId: string, x: number): Record<string, unknown> {
  return {
    id,
    zoneId,
    kind: "generic",
    semanticTag: "wall",
    position: { x, y: 0, z: 0 },
    bounds: {
      min: { x: x - 0.5, y: 0, z: -0.1 },
      max: { x: x + 0.5, y: 3.2, z: 0.1 },
    },
  };
}

const PACK_ZONES: readonly Record<string, unknown>[] = [
  contentZoneRecord("zone.north_entrance"),
  contentZoneRecord("zone.hallway_north_1"),
];

const PACK_PROPS: readonly Record<string, unknown>[] = [
  contentPropRecord("prop.wall.north_01", "zone.north_entrance", 0),
  contentPropRecord("prop.locker.north_01", "zone.north_entrance", 4),
  contentPropRecord("prop.railing.hall_01", "zone.hallway_north_1", 8),
];

/**
 * The entity ids the global box path was handed, with the player capsule filtered out — boot owns that one
 * entity on its own account (PLY-003), and it is not a prop.
 */
function globalPropIds(renderer: FakeRenderer): string[] {
  return [...renderer.entities.keys()].filter((id) => id.startsWith("prop.")).sort();
}

/** The `content-loaded` line, which is where the split is reported rather than folded into one number. */
function contentLine(handle: GameHandle): string {
  return handle.report.messages.find((message) => message.startsWith("content-loaded:")) ?? "";
}

/** Narrow the builder a mount was handed: a boot with no builder is the bug, not an empty case. */
function mountedBuilder(sources: Array<ZonePropStubBuilder | undefined>): ZonePropStubBuilder {
  const builder = sources[0];
  if (builder === undefined) throw new Error("boot mounted a renderer with no zone prop stub builder");
  return builder;
}

describe("prop geometry split at the boot seam (WRLD-004 D7)", () => {
  it("hands the renderer factory a builder covering exactly the zones the pack has props for", async () => {
    // **D7**'s first half. The covered set is not a list boot maintains beside the builder — it *is* the
    // builder's `propZoneIds`, so the geometry seam and the entity split cannot drift apart when Content
    // adds a third zone. Zones the pack gives no props to stay out of it (**D8**).
    const bootRig = await rig({ boot: { contentZones: PACK_ZONES, contentProps: PACK_PROPS } });

    expect([...mountedBuilder(bootRig.propSources).source.propZoneIds].sort()).toEqual([
      "zone.hallway_north_1",
      "zone.north_entrance",
    ]);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("counts every zone-fed prop and hands the global entity path none of them", async () => {
    // Acceptance 5: the same records are both "counted as placed" and "drawn by the zone". A prop that shows
    // up in `globalPropIds` *and* in the zone count is the double-draw the packet forbids — a grey box
    // inside the wall the zone already built — so the global list must come back empty here.
    const bootRig = await rig({ boot: { contentZones: PACK_ZONES, contentProps: PACK_PROPS } });

    expect(globalPropIds(bootRig.renderers[0]!)).toEqual([]);
    const line = contentLine(bootRig.handle);
    expect(line).toContain("3/3 props placed");
    expect(line).toContain("(0 global + 3 zone)");
    // And the identity the packet states: placed = records handed in - unusable. Nothing vanished.
    expect(line).not.toContain("unplaced:");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("reports a record neither reader can use instead of counting it placed and drawing nothing", async () => {
    // `planPropEntities` decides usability *before* the zone split, so a bounds-less record lands in
    // `unusable` — not in `zoneOwned`, where it would be counted as placed and draw nothing. Both halves of
    // the line name it, so the shortfall is explainable from the overlay alone.
    const broken = { id: "prop.broken.north_01", zoneId: "zone.north_entrance", kind: "generic" };
    const bootRig = await rig({
      boot: { contentZones: PACK_ZONES, contentProps: [...PACK_PROPS, broken] },
    });

    expect(globalPropIds(bootRig.renderers[0]!)).toEqual([]);
    const line = contentLine(bootRig.handle);
    expect(line).toContain("3/4 props placed");
    expect(line).toContain("unplaced: prop.broken.north_01");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("still passes a builder on a content-less boot, and it claims no zone", async () => {
    // The labelled fallback path — a pack with no usable zone — has no prop records, so the builder it hands
    // the adapter covers nothing and the global path stays empty. The seam is present on both boots, which is
    // what lets the adapter's `zoneStubFor` be one function whatever kind of boot happened.
    const bootRig = await rig();

    const builder = mountedBuilder(bootRig.propSources);
    expect([...builder.source.propZoneIds]).toEqual([]);
    expect(globalPropIds(bootRig.renderers[0]!)).toEqual([]);
    expect(contentLine(bootRig.handle)).toContain("FALLBACK");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("offers the hand-written hallway only to the fallback boot's zone", async () => {
    // **D8** at the seam boot owns: `fallbackFor` is wired only when the pack supplied no usable zone, and it
    // answers for the hallway fallback zone alone. With a pack loaded, a zone the pack says nothing about
    // builds nothing — papering over it with a corridor would hide a content fault. (`renderer-setup.test.ts`
    // covers the builder-side half; this is the proof boot wires the option the way round it should be.)
    const fallbackBoot = await rig();
    expect(mountedBuilder(fallbackBoot.propSources)(DEFAULT_BOOT_ZONE_ID)).not.toBeNull();
    expect(mountedBuilder(fallbackBoot.propSources)("zone.north_entrance")).toBeNull();
    fallbackBoot.stop();
    fallbackBoot.handle.dispose();

    const packedBoot = await rig({ boot: { contentZones: PACK_ZONES, contentProps: PACK_PROPS } });
    expect(mountedBuilder(packedBoot.propSources)("zone.unlisted_zone")).toBeNull();
    packedBoot.stop();
    packedBoot.handle.dispose();
  });

  it("frees the built zone geometry with the renderer that built it", async () => {
    // Boot owns both lifetimes (**D4**): it builds the builder and it disposes the adapter, so a batch left
    // alive after `dispose()` is geometry no renderer can reach — the state a D-714 rebuild must not inherit.
    // The fake adapter never builds a zone itself, so this drives the builder boot handed it the way
    // `ZoneRoots` would when a zone becomes resident.
    const bootRig = await rig({ boot: { contentZones: PACK_ZONES, contentProps: PACK_PROPS } });
    const builder = mountedBuilder(bootRig.propSources);

    expect(builder("zone.north_entrance")).not.toBeNull();
    expect(builder.source.builtZoneIds).toContain("zone.north_entrance");

    bootRig.stop();
    bootRig.handle.dispose();
    expect(builder.source.builtZoneIds).toEqual([]);
  });
});

/**
 * PLY-008 — where Roger stands when the game comes up.
 *
 * `boot-spawn.test.ts` pins the arithmetic (which spawn, which floor, what height) and
 * `test/boot-spawn-placement.test.ts` pins the shipped coordinates. What is pinned here is the composition
 * root's half, which neither of them can see: that `boot()` takes the answer and applies it exactly once, to
 * the player's own body, after `createCharacter` and before the loop ticks — and applies nothing at all when
 * the pack resolved no boot zone.
 */
describe("boot applies the spawn placement (PLY-008)", () => {
  /** The fabricated slab's top surface — the only floor in the fixture pack. */
  const PROBE_FLOOR_TOP_Y = 1.2;
  /** The fabricated `fresh_session` point, in plan coordinates. */
  const PROBE_SPAWN_X = 3;
  const PROBE_SPAWN_Z = -7;
  const PROBE_SPAWN_YAW_RADIANS = 0.25;

  /**
   * A pack that is nothing but the inputs the placement reads: one zone carrying a `fresh_session` spawn —
   * which also makes it the boot-zone resolver's answer — over one floor slab, authored so that a wrong pick
   * (the saved point, a wall's top, the authored height) cannot coincidentally equal the right answer.
   */
  function spawnProbePack(): { zones: Record<string, unknown>[]; props: Record<string, unknown>[] } {
    return {
      zones: [
        {
          schemaVersion: 1,
          id: "zone.spawn_probe",
          kind: "zone",
          name: "spawn probe",
          spawnPoints: [
            { name: "probe_saved", position: { x: 1, y: 0, z: 4 }, yawRadians: Math.PI, use: "after_busted" },
            // Authored 99 m up: D-770 puts these markers on the source scene's geometry, and the height is
            // supposed to come from the floor under the point, never from this number.
            {
              name: "probe_fresh",
              position: { x: PROBE_SPAWN_X, y: 99, z: PROBE_SPAWN_Z },
              yawRadians: PROBE_SPAWN_YAW_RADIANS,
              use: "fresh_session",
            },
          ],
        },
      ],
      props: [
        {
          id: "prop.floor.spawn_probe",
          zoneId: "zone.spawn_probe",
          kind: "generic",
          semanticTag: "floor",
          position: { x: 0, y: PROBE_FLOOR_TOP_Y, z: -10 },
          bounds: { min: { x: -12, y: 1.0, z: -20 }, max: { x: 12, y: PROBE_FLOOR_TOP_Y, z: 0 } },
        },
      ],
    };
  }

  /** The spawn line the boot report printed, or undefined when the boot said nothing about a spawn. */
  function spawnLine(handle: GameHandle): string | undefined {
    return handle.report.messages.find((message) => message.startsWith("spawn: "));
  }

  it("places the capsule once, after createCharacter and before the first tick", async () => {
    const pack = spawnProbePack();
    const bootRig = await rig({ boot: { contentZones: pack.zones, contentProps: pack.props } });

    expect(bootRig.physics.placements).toHaveLength(1);
    const [placement] = bootRig.physics.placements;
    expect(placement!.id).toBe(PLAYER_ENTITY_ID);
    // The ordering is the contract, not the call: a target set before `createCharacter` addresses a body that
    // does not exist yet, and one set after the first tick means a tick already ran on the default pose.
    expect(placement!.charactersAt).toBe(1);
    expect(placement!.stepsAt).toBe(0);

    // The authored x/z and yaw, and a height built from the floor under the point — never the authored 99.
    // PLAYER_CHARACTER carries the capsule, so this stays true when CHAR-004 replaces the body.
    expect(placement!.target.position.x).toBe(PROBE_SPAWN_X);
    expect(placement!.target.position.z).toBe(PROBE_SPAWN_Z);
    expect(placement!.target.position.y).toBeCloseTo(
      PROBE_FLOOR_TOP_Y + PLAYER_CHARACTER.halfHeight + PLAYER_CHARACTER.radius,
      12,
    );
    // Yaw-only: a rotation about world Y, so 0.25 rad is the quaternion (0, sin 0.125, 0, cos 0.125) — worked
    // out here rather than with the helper under test.
    expect(placement!.target.rotation.x).toBe(0);
    expect(placement!.target.rotation.z).toBe(0);
    expect(placement!.target.rotation.y).toBeCloseTo(Math.sin(PROBE_SPAWN_YAW_RADIANS / 2), 12);
    expect(placement!.target.rotation.w).toBeCloseTo(Math.cos(PROBE_SPAWN_YAW_RADIANS / 2), 12);

    // One-shot: the placement is not a constraint the shell keeps enforcing.
    bootRig.pump(5);
    expect(bootRig.physics.placements).toHaveLength(1);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("prints the zone, the spawn, the floor and the resulting pose on the spawn line", async () => {
    const pack = spawnProbePack();
    const bootRig = await rig({ boot: { contentZones: pack.zones, contentProps: pack.props } });

    const line = spawnLine(bootRig.handle);
    expect(line).toBeDefined();
    // Four different mistakes can each produce a pose that looks fine — the saved point instead of the fresh
    // one, another zone's floor, the authored height, the default at identity — so the line names every
    // decision rather than only the outcome, and this test reads each of them off separately.
    expect(line).toContain("zone.spawn_probe probe_fresh");
    expect(line).toContain("the zone's fresh_session spawn");
    expect(line).toContain("floor prop.floor.spawn_probe top 1.2");
    expect(line).toContain(
      `(${PROBE_SPAWN_X}, ${reportNumber(PROBE_FLOOR_TOP_Y + PLAYER_CHARACTER.halfHeight + PLAYER_CHARACTER.radius)}, ` +
        `${PROBE_SPAWN_Z}) yaw ${PROBE_SPAWN_YAW_RADIANS}`,
    );

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("places nothing when the pack resolved no boot zone", async () => {
    // The content-less boot: `resolveBootZone` answers null, so nothing authored a spawn. The capsule keeps the
    // pose `createCharacter` gave it — D-770's standing-invisible failure stays visible in the report as this
    // line, and must not be "fixed" by inventing coordinates.
    const bootRig = await rig();

    expect(bootRig.physics.placements).toEqual([]);
    expect(spawnLine(bootRig.handle)).toContain("no boot zone resolved");

    bootRig.stop();
    bootRig.handle.dispose();
  });
});

/** Mirrors `boot-spawn.ts`'s `fmt` so a pose can be matched against the report line as the report prints it. */
function reportNumber(value: number): string {
  return String(Number(value.toFixed(3)));
}

/**
 * PLY-005 — the pack decides who is on screen and where.
 *
 * 08:394 scopes this file to "the boot seam and the overlay line", so this is the boot half: what `boot()`
 * hands `IRenderer` when content records mark a player and place a character. The render-side half (the
 * binding, the feet drop, the placement maths) is pinned where the maths lives, in `renderer-setup.test.ts`;
 * the real-pack half is `test/character-binding-boot.test.ts`.
 *
 * The falsifier the packet is named for is the set assertion in the first case: two characters on screen, and
 * the second one is *not* wearing the player's asset.
 */
describe("character binding at the boot seam (PLY-005)", () => {
  const PLAYER_RECORD: Record<string, unknown> = {
    id: "char.roger",
    displayName: "Roger Alvarez",
    playerCharacter: true,
  };

  const NPC_RECORD: Record<string, unknown> = {
    id: "char.generic_hall_monitor",
    displayName: "Hall Monitor",
    placement: {
      zoneId: "zone.hallway_north_1",
      position: { x: 1.25, y: 0, z: 22.5 },
      yawRadians: -1.5708,
    },
  };

  /** A record with neither flag nor placement — the pack's rest, which must not appear anywhere. */
  const CAST_RECORD: Record<string, unknown> = { id: "char.bullies_1", displayName: "Bully 1" };

  /** The asset an entity draws, or `null` when it draws a primitive instead. */
  function meshIdOf(entity: RenderEntity | undefined): string | null {
    return entity !== undefined && entity.primitive.kind === "mesh" ? entity.primitive.meshId : null;
  }

  it("wears the record the pack marks and stands the NPC where the record says", async () => {
    const bootRig = await rig({ boot: { contentCharacters: [CAST_RECORD, PLAYER_RECORD, NPC_RECORD] } });
    bootRig.pump(2);

    const entities = bootRig.renderers[0]!.entities;
    // The player keeps the subject id the physics body, the camera framing and `e2e/smoke.spec.ts` all read;
    // only the asset changes (decision P5-2).
    expect(meshIdOf(entities.get(PLAYER_ENTITY_ID))).toBe("char.roger");
    // The placed character is its content id, drawing its own asset, at its record's ground point.
    const npc = entities.get("char.generic_hall_monitor");
    expect(meshIdOf(npc)).toBe("char.generic_hall_monitor");
    expect(npc?.transform.position).toEqual({ x: 1.25, y: 0, z: 22.5 });
    // PAL-5: two on-screen characters, two asset ids. A player-named NPC is what this catches.
    const worn = [...entities.values()]
      .map((entity) => meshIdOf(entity))
      .filter((meshId): meshId is string => meshId !== null);
    expect(new Set(worn)).toEqual(new Set(["char.roger", "char.generic_hall_monitor"]));
    // And the cast record that neither claims the player nor places itself stays off screen.
    expect(entities.has("char.bullies_1")).toBe(false);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("moves the player's asset when the pack moves the flag", async () => {
    // The binding reads the flag, not an id: re-tagging the records is the only change here, and the shell
    // follows without a code edit (acceptance 2).
    const retagged = [
      { ...PLAYER_RECORD, playerCharacter: false },
      { ...NPC_RECORD, playerCharacter: true },
    ];
    const bootRig = await rig({ boot: { contentCharacters: retagged } });
    bootRig.pump(2);

    const entities = bootRig.renderers[0]!.entities;
    expect(meshIdOf(entities.get(PLAYER_ENTITY_ID))).toBe("char.generic_hall_monitor");
    // The record that became the player stops being a placed character too — one subject, one entity.
    expect(entities.has("char.generic_hall_monitor")).toBe(false);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps the physics capsule, and says so, when no record claims the player", async () => {
    // D-735: the fallback stays reachable and named. This is a pack with characters and a binding nobody was
    // told about — the labelled boot's own status line is a different thing, and stays quiet.
    const bootRig = await rig({ boot: { contentCharacters: [CAST_RECORD, NPC_RECORD] } });
    bootRig.pump(2);

    expect(bootRig.renderers[0]!.entities.get(PLAYER_ENTITY_ID)?.primitive.kind).toBe("capsule");
    expect(
      bootRig.handle.report.messages.some((message) => message.startsWith("character-binding:")),
    ).toBe(true);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("draws the content-less boot as the capsule it always was, and says nothing", async () => {
    // A missing `contentCharacters` is not a missing binding — reporting one would put a content fault on
    // screen in the one case where there is no content to fault.
    const bootRig = await rig();
    bootRig.pump(2);

    expect(bootRig.renderers[0]!.entities.get(PLAYER_ENTITY_ID)?.primitive.kind).toBe("capsule");
    expect(
      bootRig.handle.report.messages.some((message) => message.startsWith("character-binding:")),
    ).toBe(false);
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("gives a placed NPC a render entity and no body", async () => {
    // Decision P5-5, stated in D-733: PLY-005 ships placement, not a populated world. A character body would
    // displace the player and change the collider count every physics assertion reads.
    const bootRig = await rig({ boot: { contentCharacters: [PLAYER_RECORD, NPC_RECORD] } });
    bootRig.pump(1);

    expect(bootRig.renderers[0]!.entities.has("char.generic_hall_monitor")).toBe(true);
    expect(bootRig.physics.characters).toHaveLength(1);
    expect(bootRig.physics.bodies).not.toContain("char.generic_hall_monitor");
    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("drops only the visual: the framing in the frame still comes from the body", async () => {
    // Acceptance 6, at the seam boot owns. The player is bound to an asset, so its entity's transform sits at
    // its feet — a full capsule below the stub world's body centre. The framing the frame carries must not
    // follow it down, and the same boot with no binding frames identically.
    const bound = await rig({ boot: { contentCharacters: [PLAYER_RECORD] } });
    bound.pump(2);
    const boundRenderer = bound.renderers[0]!;
    const player = boundRenderer.entities.get(PLAYER_ENTITY_ID);
    expect(player?.primitive.kind).toBe("mesh");
    expect(player?.transform.position.y).toBeCloseTo(-0.95, 6);
    const boundTarget = boundRenderer.frames.at(-1)!.camera.target;
    bound.stop();
    bound.handle.dispose();

    const unbound = await rig({
      boot: { contentCharacters: [{ ...PLAYER_RECORD, playerCharacter: false }] },
    });
    unbound.pump(2);
    const unboundTarget = unbound.renderers[0]!.frames.at(-1)!.camera.target;
    unbound.stop();
    unbound.handle.dispose();

    expect(boundTarget).toEqual(unboundTarget);
  });

  it("re-sends the placed characters to the renderer a device loss mounts", async () => {
    // Acceptance 7: the rebuild is a new adapter with nothing on it, and the loop's player sync is
    // diff-guarded — so characters boot knows about have to be re-sent at mount or they vanish on recovery.
    const bootRig = await rig({
      boot: { contentCharacters: [PLAYER_RECORD, NPC_RECORD], canvas: canvasBox().canvas },
    });
    bootRig.pump(1);
    bootRig.renderers[0]!.loseDevice();
    await bootRig.settle();

    const rebuilt = bootRig.renderers[1];
    expect(rebuilt).toBeDefined();
    expect(meshIdOf(rebuilt!.entities.get("char.generic_hall_monitor"))).toBe("char.generic_hall_monitor");
    bootRig.stop();
    bootRig.handle.dispose();
  });
});

/**
 * AUD-001 at the composition root: what the shell says about audio, and what it does with the engine.
 *
 * `boot()` used to record "audio-gate: not implemented; deferred to first user gesture" while nothing was listening
 * for one. The first two cases below are the ones that would have failed then: the stage line names listeners that
 * exist, and an engine nobody has gestured at has never been spoken to. The rest pin what only shows up across a
 * file boundary — the segment the overlay gains, the engine on the handle, and what `dispose()` owes a page that is
 * about to re-`boot()` itself on a hot reload.
 *
 * The engine is a fake because `@rbr2/audio` will not build an `AudioContext` in `node` (D1), so the answer a real
 * browser gives after a gesture — `running`, at some rate the pack may not have been authored for — has to be put
 * in by hand to be asserted. The default-boot case still uses the real adapter, which is what the seam is for.
 */

/** `IAudio` recording every call the shell makes, so "audio never speaks before a gesture" is checkable. */
interface FakeAudioEngine extends IAudio {
  readonly calls: string[];
  /** What `status()` reports from the moment `unlock()` resolves — the browser's answer, supplied by the case. */
  afterUnlock: AudioStatus;
}

function fakeAudioEngine(): FakeAudioEngine {
  let status: AudioStatus = { unlocked: false, contextState: "suspended", sampleRate: 0, missingAssets: 0 };
  const calls: string[] = [];
  const engine: FakeAudioEngine = {
    calls,
    afterUnlock: { unlocked: true, contextState: "running", sampleRate: 48000, missingAssets: 0 },
    get unlocked(): boolean {
      return status.unlocked;
    },
    unlock(): Promise<void> {
      calls.push("unlock");
      status = engine.afterUnlock;
      return Promise.resolve();
    },
    playCue: (): void => {
      calls.push("playCue");
    },
    playBark: (): void => {
      calls.push("playBark");
    },
    setMusic: (): void => {
      calls.push("setMusic");
    },
    setRedbullsSeparation: (): void => {
      calls.push("setRedbullsSeparation");
    },
    setBusLevel: (): void => {
      calls.push("setBusLevel");
    },
    setMasterMuted: (): void => {
      calls.push("setMasterMuted");
    },
    status: (): AudioStatus => status,
    dispose: (): void => {
      calls.push("dispose");
    },
  };
  return engine;
}

/** The page the gesture happens on — with both halves of the listener pairing visible. */
interface FakeGestureHost extends AudioGestureHost {
  readonly attached: string[];
  readonly detached: string[];
  dispatch(type: string): number;
}

function fakeGestureHost(): FakeGestureHost {
  const listeners = new Map<string, Array<() => void>>();
  const attached: string[] = [];
  const detached: string[] = [];
  const live = (type: string): Array<() => void> => listeners.get(type) ?? [];
  return {
    attached,
    detached,
    dispatch(type: string): number {
      const forType = [...live(type)];
      for (const fn of forType) {
        fn();
      }
      return forType.length;
    },
    addEventListener(type: string, listener: () => void): void {
      attached.push(type);
      listeners.set(type, [...live(type), listener]);
    },
    removeEventListener(type: string, listener: () => void): void {
      detached.push(type);
      listeners.set(type, live(type).filter((entry) => entry !== listener));
    },
  };
}

/** Every `audio-gate:` line boot has written, in order: the stage line first, a gesture's answer after it. */
function audioGateLines(handle: GameHandle): string[] {
  return handle.report.messages.filter((message) => message.startsWith("audio-gate:"));
}

const AWAITING = "audio-gate: suspended, awaiting gesture — listening for pointerdown, keydown";
const UNLOCKED = "audio-gate: running — unlocked by pointerdown @ 48000 Hz, 0 cue(s) with no file";

describe("audio gesture gate at the boot seam (AUD-001)", () => {
  it("records the listeners it actually attached, and has not spoken to the engine", async () => {
    const audio = fakeAudioEngine();
    const host = fakeGestureHost();
    const handle = await boot(bootOptions({ audio, audioGestureHost: host }));

    expect(audioGateLines(handle)).toEqual([AWAITING]);
    expect(host.attached).toEqual(["pointerdown", "keydown"]);
    // 07:69 — the stage may be reached, but audio stays locked until the player acts.
    expect(audio.calls).toEqual([]);
    expect(handle.audio).toBe(audio);

    handle.dispose();
  });

  it("says there is nothing to listen on when the page offers no host", async () => {
    // The `node` case, and the honest alternative to the old line: a shell that cannot hear a gesture must not
    // print one it is waiting for.
    const audio = fakeAudioEngine();
    const handle = await boot(bootOptions({ audio }));

    expect(audioGateLines(handle)).toEqual([
      "audio-gate: suspended — no host to listen on, so @rbr2/audio was never asked for a context",
    ]);
    expect(audio.calls).toEqual([]);

    handle.dispose();
  });

  it("appends the browser's answer after a gesture without rewriting the stage list", async () => {
    const audio = fakeAudioEngine();
    const host = fakeGestureHost();
    const handle = await boot(bootOptions({ audio, audioGestureHost: host }));

    expect(host.dispatch("pointerdown")).toBe(1);
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });

    expect(audioGateLines(handle)).toEqual([AWAITING, UNLOCKED]);
    expect(audio.calls).toEqual(["unlock"]);
    // D8: the answer arrives through `messages.push`, not `record()` — a post-boot event may not rewind the stage
    // the report claims to have reached, and it lands at the tail rather than beside its own stage line.
    expect(handle.report.reached).toBe("loop-started");
    expect(handle.report.messages.at(-1)).toBe(UNLOCKED);

    handle.dispose();
  });

  it("builds @rbr2/audio itself when the shell is not handed an engine", async () => {
    // The production default, and the reason step 5 could stop being a promise: the adapter is inert at
    // construction, so the composition root can build the real one even in a `node` process — no context, no fetch,
    // nothing to complain about before a gesture.
    const host = fakeGestureHost();
    const handle = await boot(bootOptions({ audioGestureHost: host }));

    expect(handle.audio.status()).toEqual({
      unlocked: false,
      contextState: "suspended",
      sampleRate: 0,
      missingAssets: 0,
    });
    expect(audioGateLines(handle)).toEqual([AWAITING]);
    // Nothing to close and no browser global to have touched: disposing a never-unlocked adapter is inert (D9).
    handle.dispose();
  });

  it("gives the debug line an audio segment ahead of the input segment", async () => {
    const audio = fakeAudioEngine();
    const host = fakeGestureHost();
    const bootRig = await rig({ boot: { audio, audioGestureHost: host } });
    bootRig.pump(1);

    const line = bootRig.panel();
    expect(line).toContain("audio: locked (suspended) — awaiting gesture");
    // Ahead of `input:` because INP-001 reads its own segment to the end of the line — appended after that call,
    // this would land inside someone else's slice. The neighbour still has to survive: the lesson `content:` learnt.
    expect(line.indexOf("audio:")).toBeLessThan(line.indexOf("input:"));
    expect(line).toContain("input:");

    expect(host.dispatch("pointerdown")).toBe(1);
    await bootRig.settle();
    bootRig.pump(1);

    expect(bootRig.panel()).toContain("audio: running @ 48000 Hz · missing 0");

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("detaches the gesture listeners and disposes the engine on teardown", async () => {
    // The hot-reload case: `main.ts` re-`boot()`s, so a listener left behind would unlock a game nobody owns, and
    // an open `AudioContext` would be one more per reload.
    const audio = fakeAudioEngine();
    const host = fakeGestureHost();
    const handle = await boot(bootOptions({ audio, audioGestureHost: host }));

    handle.dispose();

    expect(host.detached).toEqual(["pointerdown", "keydown"]);
    expect(audio.calls).toEqual(["dispose"]);
    expect(host.dispatch("pointerdown")).toBe(0);
    expect(audio.calls).toEqual(["dispose"]);
  });
});

describe("music beds at the boot seam (AUD-002)", () => {
  /** The director's bookkeeping with nothing asked of it — also what a `?audio=mock` boot looks like. */
  const NO_BEDS = {
    bedsRequested: false,
    ducked: false,
    duckGain: 1,
    muted: false,
    ducks: 0,
    restores: 0,
    lastDuck: null,
  };
  /** Deliverable 7's wording, printed from `musicStatus()` rather than restated by the shell. */
  const MUSIC_LINE = "music: playing (tempo 92, key Dm)";

  it("starts no bed while the gesture gate is shut, frames or no frames", async () => {
    // The exit gate: "`startMusicBed()` / `startAmbienceBed()` are called only after the AudioContext is running".
    // The frame pump is deliberately run so the claim is about the gate rather than about a loop that never turned:
    // five rendered frames, the scheduler advanced five times, and the one thing the shell never does is ask for a
    // bed. The
    // pump also puts the overlay on the page, which is where the last two assertions read from.
    const audio = fakeMusicAudioEngine();
    const bootRig = await rig({ boot: { audio, audioGestureHost: fakeGestureHost() } });
    bootRig.pump(5);

    expect(audio.musicCalls.filter((call) => call === "tickMusic")).toHaveLength(5);
    expect(audio.musicCalls.filter((call) => call.startsWith("start"))).toEqual([]);
    expect(audio.calls.filter((call) => call !== "tickMusic")).toEqual([]);
    expect(bootRig.handle.music.snapshot()).toEqual(NO_BEDS);
    // And no claim about a tempo the game does not have yet.
    expect(bootRig.panel()).not.toContain("music:");
    expect(bootRig.panel()).toContain("audio: locked (suspended) — awaiting gesture");

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("asks for the score and the ambience once, on the frame after the context is running", async () => {
    const audio = fakeMusicAudioEngine();
    const host = fakeGestureHost();
    const bootRig = await rig({ boot: { audio, audioGestureHost: host } });

    host.dispatch("pointerdown");
    await bootRig.settle();
    bootRig.pump(1);
    expect(audio.musicCalls).toEqual(["startMusicBed", "startAmbienceBed", "tickMusic"]);

    // The pump is the frame loop's, not a timer's: one `tickMusic` per rendered frame — and the start is never asked
    // for twice, which is exactly what a frame-driven start is at risk of.
    bootRig.pump(4);
    expect(audio.musicCalls.filter((call) => call.startsWith("start"))).toEqual([
      "startMusicBed",
      "startAmbienceBed",
    ]);
    expect(audio.musicCalls.filter((call) => call === "tickMusic")).toHaveLength(5);
    expect(bootRig.handle.music.snapshot()).toMatchObject({ bedsRequested: true });

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("says the tempo once, after the unlock fact, and drops the debug line when the beds stop", async () => {
    const audio = fakeMusicAudioEngine();
    const host = fakeGestureHost();
    const bootRig = await rig({ boot: { audio, audioGestureHost: host } });

    host.dispatch("pointerdown");
    await bootRig.settle();
    bootRig.pump(2);

    // The boot report: the beds' own line, after the fact that opened the gate, and only once however many frames ask.
    const messages = bootRig.handle.report.messages;
    expect(messages).toContain(UNLOCKED);
    expect(messages).toContain(MUSIC_LINE);
    expect(messages.indexOf(MUSIC_LINE)).toBeGreaterThan(messages.indexOf(UNLOCKED));
    bootRig.pump(6);
    expect(bootRig.handle.report.messages.filter((line) => line.startsWith("music: "))).toHaveLength(1);

    // The debug line, in the slot `docs/ws5/01_sequence.md:117-120` gives it: ahead of `audio:`, behind `content:`.
    const line = bootRig.panel();
    expect(line).toContain(MUSIC_LINE);
    expect(line.indexOf("content:")).toBeLessThan(line.indexOf("music:"));
    expect(line.indexOf("music:")).toBeLessThan(line.indexOf("audio:"));

    // Stop the beds and the slot goes away rather than holding a stale tempo — the suppression rule, from outside.
    bootRig.handle.music.stop();
    bootRig.pump(1);
    expect(bootRig.panel()).not.toContain("music:");
    expect(bootRig.panel()).toContain("audio: running @ 48000 Hz · missing 0");

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("pulls the bed down when the game says a prank landed", async () => {
    // The one assertion here that goes through `bus` rather than a direct call: the director is a listener, and a duck
    // only a director test can trigger is a duck that never happens in the game.
    const audio = fakeMusicAudioEngine();
    const host = fakeGestureHost();
    const bootRig = await rig({ boot: { audio, audioGestureHost: host } });

    host.dispatch("pointerdown");
    await bootRig.settle();
    bootRig.pump(1);
    const before = audio.musicCalls.length;

    bootRig.handle.bus.emit("prank.effect", {
      prankId: "prank.bull_horn",
      position: { x: 0, y: 0, z: 0 },
      noisePriority: 2,
    });

    expect(audio.musicCalls.slice(before)).toEqual(["duckMusic"]);
    expect(bootRig.handle.music.snapshot()).toMatchObject({
      ducks: 1,
      lastDuck: "prank.effect",
      duckGain: MUSIC_DIRECTOR_DUCKS["prank.effect"].gain,
    });

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("stops the beds before it hands the graph to the adapter", async () => {
    // UI-001's ordering rule, pointed at the new pair: the director writes into the engine it talks to, so its release
    // calls have to land before `audio.dispose()` takes the graph away.
    const audio = fakeMusicAudioEngine();
    const host = fakeGestureHost();
    const bootRig = await rig({ boot: { audio, audioGestureHost: host } });

    host.dispatch("pointerdown");
    await bootRig.settle();
    bootRig.pump(1);
    bootRig.stop();
    bootRig.handle.dispose();

    const calls = audio.calls;
    expect(calls).toContain("restoreMusic");
    expect(calls.lastIndexOf("stopMusicBed")).toBeLessThan(calls.lastIndexOf("dispose"));
    expect(calls.lastIndexOf("stopAmbienceBed")).toBeLessThan(calls.lastIndexOf("dispose"));
  });

  it("leaves a host with no music seam inert: no bed, no line, no complaint", async () => {
    // AUD-001 D5 at the seam that decides it. `fakeAudioEngine()` is the `IAudio`-only shape `?audio=mock` produces:
    // no bed members, so `boot()`'s probe declines to build a bed port and the director runs with nothing to speak to.
    // The probe itself (`isMusicBedControls`, `packages/audio/src/audio-adapter.ts:172`) is gated in the audio pack's
    // own test — an app test may not name `@rbr2/audio` — so from this side the claim is stated and tested as shape
    // plus behaviour: an engine with no beds is never asked for one.
    const audio = fakeAudioEngine();
    expect(Object.keys(audio)).not.toContain("startMusicBed");

    const host = fakeGestureHost();
    const bootRig = await rig({ boot: { audio, audioGestureHost: host } });
    host.dispatch("pointerdown");
    await bootRig.settle();
    bootRig.pump(4);

    expect(audio.calls).not.toContain("startMusicBed");
    expect(bootRig.handle.music.snapshot()).toEqual(NO_BEDS);
    expect(bootRig.handle.report.messages.filter((line) => line.startsWith("music: "))).toEqual([]);
    expect(bootRig.panel()).not.toContain("music:");
    // The gate still did its job — the inertness is the beds', not the engine's.
    expect(audio.calls).toContain("unlock");
    expect(bootRig.panel()).toContain("audio: running @ 48000 Hz · missing 0");

    bootRig.stop();
    bootRig.handle.dispose();
  });
});

// BARK-002: D-763's three trigger sources reaching the composition root. The director's own suite
// (`packages/game-core/src/audio-dispatch/bark-director.test.ts`) proves the table; these cases pin that
// *boot* wires it — CRWD-003's bump port answered, the `deps.contentBarks` seam reaching the director's
// index, the `barks:` overlay slot, the dev-only `KeyB` bind and its `import.meta.env.DEV` gate, and the
// dispose ordering that releases the director's listeners before the audio adapter it calls (UI-001).
describe("BARK-002 bark director wiring", () => {
  // One boot-priority student on a straight route through the origin — the pair the crowd's contact
  // resolve needs, authored the way `content/crowd/` will author it. `zone.hallway.main` is the id
  // `bootActiveZones` weights at 1 when the pack carries exactly one zone (WRLD-002).
  const barkZoneRecord = {
    id: "zone.hallway.main",
    crowd: {
      targetCount: 1,
      priority: "boot",
      arrivalWindowSeconds: 0,
      routes: [
        { x: 0, y: 0, z: 0 },
        { x: 30, y: 0, z: 0 },
      ],
    },
  };
  const apologizeBarkRecord = { id: "bark.student_apologize", speaker: "char.generic_student_a" };
  const panicBarkRecord = { id: "bark.student_panic", speaker: "char.generic_student_b" };

  const keydown = (target: EventTarget, code: string, extra: Record<string, unknown> = {}): void => {
    target.dispatchEvent(Object.assign(new Event("keydown"), { code, ...extra }));
  };

  it("a crowd bump through the boot-wired port plays the apology through the audio adapter", async () => {
    const audio = fakeAudioEngine();
    const physics = stubPhysics();
    // The stub "player" stands where the test says, so the contact resolve sees the walking student the
    // crowd spawned — the whole D-763 pair without a Rapier body. `y: 1.2` is the stub centre that puts
    // `characterFeetY` on the route's ground line.
    let standAt: Vector3 | null = null;
    physics.getTransform = () => ({
      position: { x: standAt?.x ?? 0, y: 1.2, z: standAt?.z ?? 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
    const bootRig = await rig({
      physics,
      boot: {
        audio,
        contentZones: [barkZoneRecord],
        contentBarks: [apologizeBarkRecord],
      },
    });
    bootRig.pump(2); // boot-priority arrival: the single student is live on the first ticks
    for (let i = 0; i < 60 && bootRig.handle.barks.stats().calls === 0; i += 1) {
      const member = bootRig.handle.crowd.snapshot().members[0];
      if (member !== undefined) {
        standAt = { x: member.position.x, y: 1.2, z: member.position.z };
      }
      bootRig.pump(1);
    }

    // One contact episode, one call — CRWD-003's D8 promise kept end to end, `crowd.onBump` answered by
    // the director, the director's one ask landing on the adapter. The speaker is the member's own id:
    // the bump said who got shouldered, and the overlay names the throat that actually answered.
    const stats = bootRig.handle.barks.stats();
    expect(stats.calls).toBe(1);
    expect(stats.last?.barkId).toBe("bark.student_apologize");
    expect(stats.last?.trigger).toBe("bump");
    expect(stats.last?.speaker).toBe(bootRig.handle.crowd.snapshot().members[0]?.id);
    expect(bootRig.handle.crowd.snapshot().bumpCount).toBe(1);
    expect(audio.calls.filter((name) => name === "playBark")).toHaveLength(1);

    bootRig.pump(5); // still shoulder to shoulder: the episode stays open, the apology does not repeat
    expect(bootRig.handle.barks.stats().calls).toBe(1);

    bootRig.pump(1);
    expect(bootRig.panel()).toContain("barks: 1 · last bark.student_apologize");

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("binds KeyB to the director's debugBark under import.meta.env.DEV, and releases it on dispose", async () => {
    const audio = fakeAudioEngine();
    const target = new EventTarget();
    const bootRig = await rig({
      boot: { audio, inputTarget: target, contentBarks: [panicBarkRecord] },
    });

    keydown(target, "KeyB");
    keydown(target, "KeyB", { repeat: true }); // autorepeat is swallowed — a held B is one bark
    keydown(target, "KeyW"); // every other key belongs to the input manager, not the director

    expect(audio.calls.filter((name) => name === "playBark")).toHaveLength(1);
    expect(bootRig.handle.barks.stats().last?.barkId).toBe("bark.student_panic");
    expect(bootRig.handle.barks.stats().last?.trigger).toBe("debug");
    expect(bootRig.handle.barks.stats().last?.speaker).toBe("char.generic_student_b");
    bootRig.pump(1);
    expect(bootRig.panel()).toContain("barks: 1 · last bark.student_panic");

    bootRig.stop();
    bootRig.handle.dispose();
    // `main.ts` re-boots on hot reload: the bind went with `dispose()`, so the dead mount's target
    // keeps no orphan listener that would double every bark of the next boot.
    keydown(target, "KeyB");
    expect(bootRig.handle.barks.stats().calls).toBe(1);
  });

  it("erases the KeyB bind when the dev-bark key is off, and keeps the director wired", async () => {
    // `devBarkKey: false` is what `import.meta.env.DEV === false` means to this file in a production
    // build — the option is the testable seam of that read (`vi.stubEnv` cannot flip vitest's own
    // SSR-transformed env object), and the gate is that the bind, not the director, is what dies.
    const audio = fakeAudioEngine();
    const target = new EventTarget();
    const bootRig = await rig({
      boot: { audio, inputTarget: target, devBarkKey: false, contentBarks: [panicBarkRecord] },
    });

    keydown(target, "KeyB");
    keydown(target, "KeyB");
    expect(audio.calls.filter((name) => name === "playBark")).toHaveLength(0);
    expect(bootRig.handle.barks.stats().calls).toBe(0);

    // Production erases the bind, not the director: the same call the key would have made still
    // plays, which is the proof the bump port and the `prank.effect` subscription came up anyway.
    expect(
      bootRig.handle.barks.debugBark("bark.student_panic", "char.generic_student_b"),
    ).toBe(true);
    expect(bootRig.handle.barks.stats().calls).toBe(1);

    bootRig.stop();
    bootRig.handle.dispose();
  });

});






/**
 * The source double, restated structurally rather than imported: an `apps/web` test may name `@rbr2/shared`,
 * `@rbr2/testing`, `@rbr2/game-core` and `@rbr2/ui` only (`eslint.config.js`), and the one field of the bundle boot
 * itself ever reads is whether the promise resolved to `null`.
 */
interface FakeCharacterAssetSource {
  /** The ids the shell asked for, in ask order — "the crowd is never asked" is checkable from here. */
  readonly asks: string[];
  fetchCharacter(assetId: string): Promise<{ glb: ArrayBuffer; binder: unknown } | null>;
}

/** What the source answers: the bytes, "not here", or "I could not tell you". */
type AssetAnswer = "served" | "absent" | "unknown";

function fakeCharacterAssetSource(answer: AssetAnswer): FakeCharacterAssetSource {
  const asks: string[] = [];
  return {
    asks,
    fetchCharacter(assetId: string): Promise<{ glb: ArrayBuffer; binder: unknown } | null> {
      asks.push(assetId);
      if (answer === "absent") return Promise.resolve(null);
      if (answer === "unknown") return Promise.reject(new Error(`${assetId}: the server answered 500`));
      return Promise.resolve({ glb: new ArrayBuffer(8), binder: {} });
    },
  };
}

/** The asset an entity draws, or `null` when it draws a built primitive instead. */
function drawnMeshId(entity: RenderEntity | undefined): string | null {
  return entity !== undefined && entity.primitive.kind === "mesh" ? entity.primitive.meshId : null;
}

/** Which route an entity landed on, as the renderer saw it. */
function drawnKind(entity: RenderEntity | undefined): string {
  return entity?.primitive.kind ?? "<no entity>";
}

/** Every `character-draw:` line the boot report carries. */
function drawFallbackLines(handle: GameHandle): string[] {
  return handle.report.messages.filter((message) => message.startsWith("character-draw:"));
}

/** The panel's `draws:` segment, or `null` when the panel prints none. */
function drawsSegment(panel: string): string | null {
  return panel.split("  ").find((segment) => segment.startsWith("draws:"))?.trim() ?? null;
}

/** The record the pack marks as the player; under P5-1 its own id is the asset it is bound to. */
const ROGER_RECORD: Record<string, unknown> = {
  id: "char.roger",
  displayName: "Roger Alvarez",
  playerCharacter: true,
};

/** A body the pack places but does not mark — enough cast for the binding stage to have spoken. */
const NPC_RECORD: Record<string, unknown> = {
  id: "char.generic_hall_monitor",
  displayName: "Hall Monitor",
  placement: { zoneId: "zone.hallway_north_1", position: { x: 1.25, y: 0, z: 22.5 }, yawRadians: -1.5708 },
};

/**
 * Serve-aware character drawing at the boot seam (VIS-001).
 *
 * `renderer-setup.test.ts` pins the sentence (`characterVisualLine`) and the builders that route a `null` asset to
 * the labelled capsule. What can only be proven here is the decision at the composition root: that the entity
 * `boot()` hands `IRenderer` is a mesh or a capsule because of what `characterAssetSource` answered, that the two
 * bodies asked about are the two the shell draws, and that the shell's own give-up reaches the degradation channel
 * on a key the renderer's report cannot occupy.
 *
 * Three answers, because a source can give three (`gltf-character.ts`: bytes, `null`, or a rejection), and the
 * third carries the trap. A rejection is not evidence that a `.glb` is absent — it is what a node test, an offline
 * dev server, or a 500 looks like — so an unanswered question keeps the body on the glTF route and stays off
 * `character-draw:`. Defaulting that case to a placeholder is how "the asset is served and the entity is still a
 * box" happens by accident, which is the regression this packet exists to prevent.
 */
describe("serve-aware character drawing at the boot seam (VIS-001)", () => {
  it("draws the bound player as its glTF body when the source serves the bytes", async () => {
    // The happy path, and the regression the packet names: an asset that *is* served must never land on the
    // placeholder. `meshId` is the proof the shell asked rather than assumed — `playerCharacterRenderEntity` is the
    // only builder that puts a `char.*` id in that field (PLY-005 decision P5-2).
    const source = fakeCharacterAssetSource("served");
    const bootRig = await rig({
      boot: { contentCharacters: [ROGER_RECORD, NPC_RECORD], characterAssetSource: source },
    });
    // The verdict is a promise, and nothing in boot waits for one; `settle` is the frame loop's own chance to see
    // it land, and the first painted frame is still the one the panel is read from.
    await bootRig.settle();
    bootRig.pump(2);

    const player = bootRig.renderers[0]!.entities.get(PLAYER_ENTITY_ID);
    expect(drawnKind(player)).toBe("mesh");
    expect(drawnMeshId(player)).toBe("char.roger");
    expect(drawFallbackLines(bootRig.handle)).toEqual([]);
    expect(drawsSegment(bootRig.panel())).toBe(`draws: ${PLAYER_ENTITY_ID} glTF`);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("draws the labelled capsule, and reports it, when the source says the bytes are not there", async () => {
    // `null` from the source is the only answer that means "absent" (`gltf-character.ts`'s own contract), and this
    // is gate 4's asset-not-served case end to end: the primitive the renderer is handed, the line on the
    // degradation channel, and the word on the panel all come from that one verdict.
    const source = fakeCharacterAssetSource("absent");
    const bootRig = await rig({
      boot: { contentCharacters: [ROGER_RECORD, NPC_RECORD], characterAssetSource: source },
    });
    await bootRig.settle();
    bootRig.pump(2);

    const player = bootRig.renderers[0]!.entities.get(PLAYER_ENTITY_ID);
    expect(drawnKind(player)).toBe("capsule");
    // One line, said once — the report is keyed per entity the way `character-visuals:` is keyed per asset, so a
    // standing fallback does not become a frame-rate ticker.
    const lines = drawFallbackLines(bootRig.handle);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`character-draw: ${PLAYER_ENTITY_ID} draws the labelled capsule placeholder`);
    expect(lines[0]).toContain("char.roger was asked of the character asset source and is not served by it");
    expect(drawsSegment(bootRig.panel())).toBe(
      `draws: ${PLAYER_ENTITY_ID} capsule (char.roger not served)`,
    );

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps the glTF route, and says nothing, when the source cannot answer", async () => {
    // The trap case. A rejection is what a node test, an offline dev server or a 500 looks like; it is not evidence
    // a `.glb` is missing. Routing it to the placeholder would let a broken deployment masquerade as an asset gap —
    // "the file is served and the entity is still a box" — and would report a deployment fault as a content one.
    const source = fakeCharacterAssetSource("unknown");
    const bootRig = await rig({
      boot: { contentCharacters: [ROGER_RECORD, NPC_RECORD], characterAssetSource: source },
    });
    await bootRig.settle();
    bootRig.pump(2);

    // The question was still asked, so the answer is a real "unknown" rather than an untried code path.
    expect(asksAssets(source)).toEqual(["char.roger"]);
    const player = bootRig.renderers[0]!.entities.get(PLAYER_ENTITY_ID);
    expect(drawnKind(player)).toBe("mesh");
    expect(drawnMeshId(player)).toBe("char.roger");
    expect(drawFallbackLines(bootRig.handle)).toEqual([]);
    // The panel says the route the body actually took, which for an unanswered question is still the glTF one.
    expect(drawsSegment(bootRig.panel())).toBe(`draws: ${PLAYER_ENTITY_ID} glTF`);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("keeps an unbound player on its physics capsule under a different sentence", async () => {
    // PLY-005's D-735 case and VIS-001's look identical on screen and are not the same fact. No record claims the
    // player, so there is no asset id to ask about: the source is never touched, `character-draw:` stays silent
    // (the `character-binding:` line already owns that entity), and the panel says `no character record`.
    const source = fakeCharacterAssetSource("served");
    const bootRig = await rig({
      boot: { contentCharacters: [NPC_RECORD], characterAssetSource: source },
    });
    await bootRig.settle();
    bootRig.pump(2);

    expect(source.asks).toEqual([]);
    expect(drawnKind(bootRig.renderers[0]!.entities.get(PLAYER_ENTITY_ID))).toBe("capsule");
    expect(
      bootRig.handle.report.messages.some((message) => message.startsWith("character-binding:")),
    ).toBe(true);
    expect(drawFallbackLines(bootRig.handle)).toEqual([]);
    expect(drawsSegment(bootRig.panel())).toBe(
      `draws: ${PLAYER_ENTITY_ID} capsule (no character record)`,
    );

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("asks the source about the two bodies the shell draws, and about nobody else", async () => {
    // The ask list *is* the scope rule. The shell picks two bodies' visuals — the player's and the boot zone's
    // authority's — so those are the two questions; the crowd wears a body `boot()` never chooses (CRWD-005), and a
    // statically placed NPC is drawn once at mount from the pack's own binding, so neither is asked about. A third
    // ask would mean the shell is deciding about bodies it does not draw, and paying two GETs per character for it.
    const source = fakeCharacterAssetSource("served");
    const pack = patrolStagePack();
    const bootRig = await rig({
      storage: stageStorage(),
      boot: {
        contentZones: pack.zones,
        contentProps: pack.props,
        contentCharacters: [ROGER_RECORD, NPC_RECORD, ...pack.characters],
        characterAssetSource: source,
      },
    });
    await bootRig.settle();
    bootRig.pump(2);

    expect(asksAssets(source)).toEqual([AUTHORITY_ENTITY_ID, "char.roger"]);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("changes only the primitive for the authority: same id, same place on the route, same count", async () => {
    // D-748's "exactly one authority entity" has to survive the deployment answer, so the pair runs the same pack,
    // the same zone and the same route and differs in one thing — what the source said. The fallback is allowed to
    // change what the monitor is drawn *from*; if it moves the body or adds a second one, this is the test.
    const served = await rigPatrolStage("served");
    const servedEntity = served.rig.renderers[0]!.entities.get(AUTHORITY_ENTITY_ID);
    const absent = await rigPatrolStage("absent");
    const absentEntity = absent.rig.renderers[0]!.entities.get(AUTHORITY_ENTITY_ID);

    expect(drawnKind(servedEntity)).toBe("mesh");
    expect(drawnMeshId(servedEntity)).toBe(AUTHORITY_ENTITY_ID);
    expect(drawnKind(absentEntity)).toBe("capsule");
    // Same id (both reads are keyed by it), the same ground point on the authored leg, and the same set of `char.*`
    // entities on the renderer — the capsule replaces the rig, it does not stand next to it.
    //
    // The raw transforms are deliberately *not* equal, and asserting them equal would pin RNDR-005's convention to
    // this packet: a glTF hangs its whole body below its transform (decision P5-3), so the route's ground point goes
    // in unchanged, while a built capsule is centred on its own transform and is stood on that same ground point by
    // lifting it `CHARACTER_FALLBACK_CAPSULE.height / 2` (`renderer-setup.ts:913-921`). So the honest reading of "same
    // place" is: the plan point the route owns is identical, and the two origins differ by exactly that lift.
    const servedPosition = servedEntity!.transform.position;
    const absentPosition = absentEntity!.transform.position;
    expect({ x: absentPosition.x, z: absentPosition.z }).toEqual({
      x: servedPosition.x,
      z: servedPosition.z,
    });
    expect(absentPosition.y - servedPosition.y).toBeCloseTo(
      CHARACTER_FALLBACK_CAPSULE.height / 2,
      12,
    );
    const characterIds = (bootRig: Rig): string[] =>
      [...bootRig.renderers[0]!.entities.keys()].filter((id) => id.startsWith("char.")).sort();
    expect(characterIds(absent.rig)).toEqual(characterIds(served.rig));
    expect(characterIds(served.rig)).toEqual([AUTHORITY_ENTITY_ID]);

    // The give-up is reported for the authority under its own key, and the renderer's `character-visuals:` channel
    // is a different subject — the two report halves stay separable.
    const lines = drawFallbackLines(absent.handle);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`character-draw: ${AUTHORITY_ENTITY_ID} draws the labelled capsule placeholder`);
    expect(
      absent.handle.report.messages.filter((message) => message.startsWith("character-visuals:")),
    ).toEqual([]);

    served.rig.stop();
    served.handle.dispose();
    absent.rig.stop();
    absent.handle.dispose();
  });

  it("leaves an authority whose probe was unanswered on its glTF body", async () => {
    // The same rule as the player's, on the second subject: the question was asked, the answer never came, so the
    // body keeps what the pack bound. `patrol.live` is true here, which is what makes the note and the draw exist
    // at all — an inert route leaves PLY-005's mount write standing and nothing to report.
    const stage = await rigPatrolStage("unknown");

    expect(asksAssets(stage.source)).toEqual([AUTHORITY_ENTITY_ID]);
    const authority = stage.rig.renderers[0]!.entities.get(AUTHORITY_ENTITY_ID);
    expect(drawnKind(authority)).toBe("mesh");
    expect(drawnMeshId(authority)).toBe(AUTHORITY_ENTITY_ID);
    expect(drawFallbackLines(stage.handle)).toEqual([]);
    // The stage pack carries the authority and nobody else, so the player is unbound here and his own note lands
    // beside the authority's. That is the claim worth pinning: the two subjects are reported independently, and a
    // missing player record does not pull an unanswered-but-served authority off its glTF.
    const stageNotes: CharacterVisualNote[] = [
      {
        entityId: PLAYER_ENTITY_ID,
        assetId: null,
        route: "capsule",
        fallback: "binding-missing",
      },
      { entityId: AUTHORITY_ENTITY_ID, assetId: AUTHORITY_ENTITY_ID, route: "gltf" },
    ];
    expect(drawsSegment(stage.rig.panel())).toBe(`draws: ${characterVisualLine(stageNotes)}`);

    stage.rig.stop();
    stage.handle.dispose();
  });

  it("prints one `draws:` line, built from the notes the report is built from, ahead of `audio:`", async () => {
    // The panel and `handle.report` must not be able to tell two stories: both are rendered from the single
    // `characterDrawNotes()` read, and the sentence is `characterVisualLine`'s, imported here so the wording this
    // file pins is the wording the shell prints. The ordering is INP-001's slice rule — that assertion reads its own
    // segment to the end of the line, so a segment the shell appends has to land in front of it.
    const source = fakeCharacterAssetSource("absent");
    const pack = patrolStagePack();
    const bootRig = await rig({
      storage: stageStorage(),
      boot: {
        contentZones: pack.zones,
        contentProps: pack.props,
        contentCharacters: [ROGER_RECORD, ...pack.characters],
        characterAssetSource: source,
      },
    });
    await bootRig.settle();
    bootRig.pump(2);

    const expectedNotes: CharacterVisualNote[] = [
      {
        entityId: PLAYER_ENTITY_ID,
        assetId: "char.roger",
        route: "capsule",
        fallback: "asset-not-served",
      },
      {
        entityId: AUTHORITY_ENTITY_ID,
        assetId: AUTHORITY_ENTITY_ID,
        route: "capsule",
        fallback: "asset-not-served",
      },
    ];
    const panel = bootRig.panel();
    expect(drawsSegment(panel)).toBe(`draws: ${characterVisualLine(expectedNotes)}`);
    expect(panel.indexOf("draws:")).toBeLessThan(panel.indexOf("audio:"));
    expect(panel.indexOf("draws:")).toBeLessThan(panel.indexOf("input:"));
    // Two subjects, two lines, and both are the shell's `character-draw:` key rather than the renderer's.
    expect(drawFallbackLines(bootRig.handle)).toHaveLength(2);

    bootRig.stop();
    bootRig.handle.dispose();
  });

  it("prints no `draws:` segment for a boot with no character subjects", async () => {
    // The content-less boot: nothing decided, nothing to say. An empty row would read as "this game has characters
    // and every one of them is a placeholder" — the opposite of the truth, and the reason `character-visuals:`
    // suppresses rather than printing zeroes. `chars:` below stays the renderer's own line.
    const bootRig = await rig();
    bootRig.pump(2);

    expect(drawsSegment(bootRig.panel())).toBeNull();
    expect(drawFallbackLines(bootRig.handle)).toEqual([]);

    bootRig.stop();
    bootRig.handle.dispose();
  });
});

/** The boot zone's patrol authority — the second body `boot()` asks the source about. */
const AUTHORITY_ENTITY_ID = "char.patrol_authority";

/** The zone that owns the route, named by {@link stageStorage} rather than duplicated in two places. */
const STAGE_ZONE_ID = "zone.patrol_stage";

/**
 * The fabricated patrol stage: a zone whose `patrol` block names a `char.*` record the pack also carries, in the
 * shape `test/patrol-boot-render.test.ts` authors one in. A short leg and no wait — these cases are here for which
 * primitive the authority is drawn from, not for the walking, and the walking is that file's.
 */
function patrolStagePack(): {
  readonly zones: Record<string, unknown>[];
  readonly props: Record<string, unknown>[];
  readonly characters: Record<string, unknown>[];
} {
  return {
    zones: [
      {
        schemaVersion: 1,
        id: STAGE_ZONE_ID,
        kind: "zone",
        name: "patrol stage",
        patrol: {
          authorityCharacterId: AUTHORITY_ENTITY_ID,
          waypoints: [
            { x: 0, y: 0, z: 0 },
            { x: 0, y: 0, z: 1.2 },
          ],
          speedMps: 1.2,
        },
      },
    ],
    props: [],
    characters: [
      {
        id: AUTHORITY_ENTITY_ID,
        displayName: "Hall Monitor",
        placement: { zoneId: STAGE_ZONE_ID, position: { x: 0, y: 0, z: 9 }, yawRadians: 0 },
      },
    ],
  };
}

/** A save naming the stage — the shell's only way to choose the boot zone a patrol is read from. */
function stageStorage(): FakeStorage {
  return fakeStorage({
    [SAVE_STORAGE_KEY]: savedEnvelope({
      progress: { currentZoneId: STAGE_ZONE_ID as SaveEnvelope["progress"]["currentZoneId"], flags: {} },
    }),
  });
}

/**
 * The assets the shell asked the source about, deduplicated and sorted. A bare `Set` would hide a repeated ask, and
 * "the shell asks only for the bodies it draws" is half about asking once.
 */
function asksAssets(source: FakeCharacterAssetSource): string[] {
  return [...new Set(source.asks)].sort();
}

/**
 * The stage booted with one answer from the source, frames already driven. One factory for the authority cases
 * because the pair *is* the assertion: same pack, same zone, same route, differing only in what the deployment
 * answered.
 */
async function rigPatrolStage(
  answer: AssetAnswer,
): Promise<{ rig: Rig; handle: GameHandle; source: FakeCharacterAssetSource }> {
  const source = fakeCharacterAssetSource(answer);
  const pack = patrolStagePack();
  const bootRig = await rig({
    storage: stageStorage(),
    boot: {
      contentZones: pack.zones,
      contentProps: pack.props,
      contentCharacters: pack.characters,
      characterAssetSource: source,
    },
  });
  await bootRig.settle();
  bootRig.pump(2);
  return { rig: bootRig, handle: bootRig.handle, source };
}
