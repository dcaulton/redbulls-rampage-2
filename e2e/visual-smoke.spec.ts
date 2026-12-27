import { chromium, expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * RNDR-006 — the frame is *looked at*, and the camera answers to the mouse.
 *
 * [`smoke.spec.ts`](smoke.spec.ts) proves the app boots to a WebGL2 frame backed by a real Rapier world, and
 * [`character-assets.spec.ts`](character-assets.spec.ts) proves the character tree is served and that the shell
 * *says* what it is drawing. Neither one looks at a pixel. That is the gap this file closes — the half of "the
 * character is visible" that no structural assertion can reach: a renderer can report `2 rigs · 2 instances`
 * while drawing nothing at all, and no `getStats()` counter would notice.
 *
 * **There is no golden image here, and that is the design, not an omission.** Row 13's config already says a
 * pixel diff against a software GL driver is a flake factory
 * ([`playwright.config.ts`](../playwright.config.ts) note 2, and the reason `video: "off"`). So the oracle is
 * *counted statistics* — how many pixels in a box are in the character's warm colour family, how many distinct
 * colours the box holds — and the pass condition is **differential**: the same box on a page whose `.glb` files
 * were aborted has to fall *below* the floor the served page clears. A driver update, a shader change or a
 * repaint of the hallway moves both halves together, so the pair keeps its meaning; a stored screenshot would
 * have expired the first time any of them moved. Every threshold below carries its measurement next to it
 * ([`docs/packets/RNDR-006.md`](../docs/packets/RNDR-006.md) keeps the table); none is a round figure.
 *
 * The camera cases are the other half, and they are strict on purpose: the gesture gains in
 * `apps/web/src/camera-gestures.ts` and the clamps in `packages/render-three/src/camera-rig.ts` are authored
 * constants with unit tests behind them, so a browser round trip landing within 1e-6 of `-dx × 0.25°/px` is the
 * real claim (row 12's `test/camera-gesture-camera.test.ts:200` asserts the same number without a browser).
 * Those cases run with **pointer lock refused** by an init script — a headless finding, not a shortcut: Chrome
 * *grants* the lock here, `document.pointerLockElement` becomes the canvas, but the adapter never receives the
 * `pointerlockchange` it needs to switch coordinate systems, so it keeps translating `clientX/clientY` deltas
 * that Chrome has frozen, and every locked drag reads as zero motion. Asserting the locked path as it stands
 * would assert the bug. The app's no-lock path is a real supported mode (`attachPointerLockRequest`'s own
 * comment: "left-drag still orbits") and it is what these cases drive; the finding is filed as **F-1** in the
 * packet for RNDR-007 or an input packet to own.
 *
 * Two things this file deliberately does not do: it never presses a key outside the north-wall case, which needs
 * real collision rather than a scripted transform; and it never launches the shared browser with WebGPU enabled
 * — the WebGPU case brings up its own browser, so the WebGL2 gate cannot quietly become a WebGPU gate.
 */

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
/** `?renderer=webgl2` is authoritative and `?quality=low` is D-736/D-738's pinning — same pin as row 13's spec. */
const APP_SEARCH = "?renderer=webgl2&quality=low&debug=1";
/** The WebGPU half of 02:310's conditional gate, without `debug=1`: nothing in this case reads the overlay. */
const WEBGPU_SEARCH = "?renderer=webgpu&quality=low";
/** What the WebGPU adapter probe came back with — see `probeAdapter` for why the four are not two. */
interface AdapterProbe {
  readonly adapter: "absent" | "null" | "present" | "failed";
  readonly failure: string | null;
}

/**
 * Asks the page for a WebGPU adapter through `navigator.gpu`, which is where the API actually lives.
 *
 * The four answers are kept apart on purpose. `absent` and `null` are the browser declining — no WebGPU in the
 * build, or no adapter behind it — and R6-7 makes those a skip. `failed` is the probe itself breaking, which is a
 * red gate, not a silent one; folding that into "no adapter" is how a broken case spends a run looking skipped.
 */
async function probeAdapter(page: Page): Promise<AdapterProbe> {
  return (await page.evaluate(async () => {
    const nav = navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } };
    if (nav.gpu === undefined) return { adapter: "absent", failure: null };
    try {
      const adapter = await nav.gpu.requestAdapter();
      return { adapter: adapter === null ? "null" : "present", failure: null };
    } catch (error) {
      return { adapter: "failed", failure: String(error) };
    }
  })) as AdapterProbe;
}

/** Where the character models are served from (`assets/manifest.json`) — the route glob below is built on it. */
const SERVED_BASE_URL = "/assets/characters";
const VIEWPORT = { width: 1280, height: 720 };

/**
 * `playwright.config.ts`'s `PORT`/`CHANNEL`/`CHROME_ARGS`, restated because the config exports none of them.
 *
 * Only the WebGPU case needs them: it is the one case that cannot use the shared `page` fixture, because it has
 * to launch a browser with a flag the shared launcher must never carry. Restating is a drift risk the packet
 * accepts (R6-7) — if those flags change, this case is the one that notices.
 */
const PORT = Number(process.env.RBR2_E2E_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CHANNEL = process.env.RBR2_E2E_CHANNEL ?? "chrome";
const SWIFTSHADER_ARGS = [
  "--no-sandbox",
  "--disable-dev-shm-usage",
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
];

/** The loop counters this file waits on instead of sleeping — SMOKE-002's reasoning, reused. */
const MIN_SETTLED_TICKS = 240;
/**
 * How long A10 waits for the WebGPU loop to reach `MIN_SETTLED_TICKS` before it stops treating the run as a
 * rasteriser problem and starts reading the page's own account of the stall. Measured on this machine the stall
 * is total — no further ticks and no further frames — inside 10 s of the first frame, so 30 s is generous.
 */
const LOOP_PROGRESS_BUDGET_MS = 30_000;
/**
 * The boot wait A10 asks for: one tick, meaning “the loop was entered”, not “the loop is steady”. Under this
 * machine's software WebGPU the loop stops at three ticks (**F-9**), so a `MIN_SETTLED_TICKS` boot wait would
 * fail inside `bootPinned` — before the case that exists to explain the stall ever got to measure it.
 */
const MIN_BOOTED_TICKS = 1;

/**
 * What the page's own boot record says about the camera's gesture gains — asserted, so the intervention that
 * makes the strict numbers legal (refused pointer lock) is visible in the report rather than assumed.
 */
const POINTER_LOCK_REFUSED_MESSAGE = "the browser refused pointer lock";

// --------------------------------------------------------------------------------------------- pixel oracle

/** A rectangle in CSS pixels of the 1280×720 viewport — the units `page.screenshot({ clip })` takes. */
interface Clip {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What one box measured. The warm rule is `r − b > 40`: Roger's orange; every placeholder grey has `r < b`. */
interface BoxCounts {
  readonly warm: number;
  readonly distinct: number;
  readonly pixels: number;
}

/**
 * The box the shipped over-shoulder framing puts Roger in, and a box above him that holds no character. Both
 * measured on this machine, both with their numbers next to them; the table is in `docs/packets/RNDR-006.md`.
 */
const CHARACTER_BOX: Clip = { x: 520, y: 240, width: 240, height: 360 };
/** Measured `10 826` warm pixels served against `0` with the `.glb` files aborted — ~3.6× headroom, no more. */
const MIN_CHARACTER_WARM_PIXELS = 3000;
/** Measured `265` served against `533` blocked: a "this frame is not flat" floor, never the differential lever. */
const MIN_BOX_DISTINCT_COLOURS = 120;
/** 200 px of ceiling and back wall above the framing. Measured `549` warm / `202` distinct — F-4: not flat. */
const CONTROL_BOX: Clip = { x: 520, y: 0, width: 240, height: 200 };
const MAX_CONTROL_WARM_PIXELS = 1500;
const MAX_CONTROL_DISTINCT_COLOURS = 400;

// ------------------------------------------------------------------------------------------- camera oracle

/** `apps/web/src/camera-gestures.ts:67,76,89` — 0.25°/px, and 0.005 m per normalised wheel pixel. */
const ORBIT_RADIANS_PER_PIXEL = (0.25 * Math.PI) / 180;
const PITCH_RADIANS_PER_PIXEL = (0.25 * Math.PI) / 180;
const ZOOM_METRES_PER_WHEEL_PIXEL = 0.005;
/** `packages/render-three/src/camera-rig.ts:121-124` — the envelope `pitch` and `zoom` clamp against. */
const PITCH_MIN = -0.15;
const PITCH_MAX = 1.15;
const DISTANCE_MIN = 2.5;
const DISTANCE_MAX = 12;
/** `CAMERA_PRESETS.over_shoulder` (`camera-rig.ts:144`) — the framing the page boots into. */
const DEFAULT_PITCH = 0.12;
const DEFAULT_DISTANCE = 3.6;
/** Row 12's unit tolerance (`toBeCloseTo(…, 6)`). `applyCameraCommand` does not smooth, so this is generous. */
const GESTURE_TOLERANCE = 1e-6;
/** Each drag leg moves in 200 px steps, far under `MAX_GESTURE_PIXELS_PER_TICK` (1200) so nothing is capped. */
const DRAG_LEG_PIXELS = 200;
const CANVAS_CENTRE = { x: VIEWPORT.width / 2, y: VIEWPORT.height / 2 };

// --------------------------------------------------------------------------------------- collision oracle

const PLAYER_ENTITY_ID = "player.roger";
/** `packages/content/json/props/north_entrance.json` — the hall's north perimeter wall (`semanticTag: "wall"`). */
const NORTH_WALL_ID = "prop.wall.north_entrance_perimeter_north";
/** `PLAYER_CAPSULE.radius` in `packages/physics-rapier/src/backend.ts:25`, restated (R6-8). */
const PLAYER_CAPSULE_RADIUS = 0.35;
/** South of the wall, inside the hall, clear of its props: ~5.4 m, so ~1.7 s at the 3.2 m/s walk. */
const WALK_START_Z = -18;
/** Rapier rests the capsule ~2 mm off the derived stop (F-5); the window sits on the *derived* number. */
const WALL_STOP_TOLERANCE = 0.05;
const MAX_LATERAL_DRIFT = 0.1;
/** How far the capsule may still move once the key is off it — settling, not creeping. */
const POST_RELEASE_DRIFT = 0.01;

/** The north wall's collider extent, read from the content pack the app itself loads rather than typed in. */
function northWallBounds(): {
  readonly min: { x: number; y: number; z: number };
  readonly max: { x: number; y: number; z: number };
} {
  const propsDir = join(REPO_ROOT, "packages", "content", "json", "props");
  for (const file of readdirSync(propsDir)) {
    if (!file.endsWith(".json")) continue;
    const pack = JSON.parse(readFileSync(join(propsDir, file), "utf8")) as {
      props?: readonly {
        id: string;
        bounds?: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
      }[];
    };
    const record = (pack.props ?? []).find((prop) => prop.id === NORTH_WALL_ID);
    if (record?.bounds !== undefined) return record.bounds;
  }
  throw new Error(`${NORTH_WALL_ID} is not under ${propsDir} — the wall this gate measures is gone or renamed`);
}

/** The characters boot binds — the same content-pack read row 13's spec does, so a third one needs no edit here. */
function boundCharacterIds(): string[] {
  const charactersDir = join(REPO_ROOT, "packages", "content", "json", "characters");
  const ids: string[] = [];
  for (const file of readdirSync(charactersDir)) {
    if (!file.endsWith(".json")) continue;
    const pack = JSON.parse(readFileSync(join(charactersDir, file), "utf8")) as {
      characters?: readonly { id: string; playerCharacter?: boolean; placement?: unknown }[];
    };
    for (const record of pack.characters ?? []) {
      if (record.playerCharacter === true || record.placement !== undefined) ids.push(record.id);
    }
  }
  return ids.sort();
}

/**
 * The characters the crowd wears — CRWD-001 SC-6's `tags: ["crowd"]` selection, read off the pack the same way
 * {@link boundCharacterIds} reads its own claim.
 *
 * A booted page has bound the students since [CRWD-001](../docs/packets/CRWD-001.md), and CRWD-002 (D-761, CR-5-5)
 * gave each one a body with bytes behind it — `char.generic_student_a|b|c`, every one of which
 * `assets/characters/manifest.json` ships. So the entities that fall back here are one per bound record **plus one
 * per live student**, and both how many students are live and which of the three bodies each wears move on D-749's
 * schedule while a case runs. The two fallback cases below therefore read the crowd off the live page rather than
 * sizing it from the pack, and assert distinct asset ids and each entry's own fields, never a count. What this read
 * still gates is the ceiling: no page, live or starved, may name a fallback outside the bound records plus these ids.
 */
function crowdTaggedCharacterIds(): string[] {
  const charactersDir = join(REPO_ROOT, "packages", "content", "json", "characters");
  const ids: string[] = [];
  for (const file of readdirSync(charactersDir)) {
    if (!file.endsWith(".json")) continue;
    const pack = JSON.parse(readFileSync(join(charactersDir, file), "utf8")) as {
      characters?: readonly { id: string; tags?: unknown }[];
    };
    for (const record of pack.characters ?? []) {
      if (Array.isArray(record.tags) && (record.tags as unknown[]).includes("crowd")) ids.push(record.id);
    }
  }
  return ids.sort();
}

// ------------------------------------------------------------------------------------- the page's own seams

/** `ThreeRenderer.getCameraState()`'s return, narrowed to what a gesture moves. */
interface CameraState {
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
}

/** A `@rbr2/shared` `Vector3`, narrowed to the three numbers a physics read returns. */
interface Position {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * `ThreeRenderer.characterVisualReport()`'s return — `packages/render-three/src/character-visuals.ts:95`, minus
 * `anchor: Vector3`, which nothing here reads and which would only have to be unwrapped again in Node.
 *
 * There is no `rigs` field and no `fallbackAssetIds`: the counts are `rigInstanceCount` and `instances`, and the
 * fallbacks are records (`reason` is `"load"` for a fetch that failed, per that file's own doc). The asset names
 * this file asserts against are read out of those records — see {@link fallbackAssetIds}.
 */
interface CharacterVisualReport {
  /** Whether the adapter was given a character asset source at all. */
  readonly source: boolean;
  /** `"rig"` or `"world"` — `CharacterVisualPlacement`. */
  readonly placement: string;
  /** Character instances in the scene graph, whichever root they hang off. */
  readonly instances: number;
  /** …of which those hanging off the camera-rig anchor. Zero under `"world"` placement. */
  readonly rigInstanceCount: number;
  readonly fallbacks: readonly {
    readonly entityId: string | null;
    readonly assetId: string;
    readonly reason: string;
    readonly detail: string;
  }[];
}

/** The asset ids a report has fallen back for, sorted, so an assertion can compare them with content ids. */
function fallbackAssetIds(report: CharacterVisualReport): string[] {
  return report.fallbacks.map((fallback) => fallback.assetId).sort();
}

/** What `boot.ts` hangs on `window`, narrowed to the seams this file reads. */
interface Rbr2Handle {
  readonly report: {
    readonly reached: string;
    readonly backend: string;
    readonly qualityTier: string;
    readonly physicsWasmLoaded: boolean;
    readonly messages: readonly string[];
  };
  readonly loop: { readonly stats: { readonly ticks: number; readonly frames: number } } | null;
  readonly renderer: {
    getCameraState?(): CameraState | undefined;
    characterVisualReport?(): CharacterVisualReport | undefined;
  };
  /**
   * CRWD-002: the zone's crowd, narrowed to the one read these cases need — which body each live student wears
   * (`CrowdMember.bodyAssetId`, `packages/game-core/src/crowd/crowd-system.ts:92`). Students are renderer entities
   * now, so the characters a page can fall back for are the bound records plus these, not the pack's crowd pool.
   */
  readonly crowd: {
    snapshot(): {
      readonly members: readonly { readonly id: string; readonly bodyAssetId: string | null }[];
    };
  } | null;

  readonly physics: {
    readonly world: {
      getTransform(id: string): {
        position: { x: number; y: number; z: number };
        rotation?: { x: number; y: number; z: number; w: number };
      };
      // What is *not* declared here: `getBody`. `physics.world` on the handle is the live Rapier world, and the
      // Rapier world answers transforms, velocities, queries and events — never bodies. The record that carries
      // `collider.shape.radius` is private to `RapierPhysicsWorld` (rapier-physics.ts:43-52), which is why
      // PLAYER_CAPSULE_RADIUS below is restated from `backend.ts:25` rather than read (RNDR-006 **F-6**).
      setTransform(
        id: string,
        transform: {
          position: { x: number; y: number; z: number };
          rotation: { x: number; y: number; z: number; w: number };
        },
      ): void;
    };
  };
}

/**
 * The only way into the page: one cast, so no evaluator in this file needs an `any`.
 *
 * Deliberately not `typeof globalThis & {…}`: `apps/web/src/main.ts:189` declares a global `__rbr2__`, and
 * intersecting with it would hand every read below `GameHandle`'s shape rather than this file's — a spec that
 * types the page against the app's own narrowing is not pinned to what the page actually sent.
 */
type WithHandle = { __rbr2__?: Rbr2Handle };

/** The boot record, or `null` while the app is still coming up. */
const readReport = (page: Page) =>
  page.evaluate(() => {
    const handle = (globalThis as unknown as WithHandle).__rbr2__;
    if (handle === undefined) return null;
    return {
      reached: handle.report.reached,
      backend: handle.report.backend,
      qualityTier: handle.report.qualityTier,
      physicsWasmLoaded: handle.report.physicsWasmLoaded,
      messages: [...handle.report.messages],
    };
  });

/** The loop's tick count — the clock every wait in this file is written against. */
const readTicks = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as WithHandle).__rbr2__?.loop?.stats.ticks ?? 0);

function waitTicks(page: Page, ticks: number): Promise<unknown> {
  // A minute, which is longer than any honest wait in this file and shorter than the test timeout: when the loop
  // has stopped advancing, this is the line that has to say so.
  return page.waitForFunction(
    (target: number) => {
      const loop = (globalThis as unknown as WithHandle).__rbr2__?.loop;
      return loop !== null && loop !== undefined && loop.stats.ticks >= target;
    },
    ticks,
    { timeout: 60_000, polling: 100 },
  );
}

/**
 * `waitTicks` with a stalled loop as an answer rather than an exception.
 *
 * A10 has to distinguish "the loop is slow" from "the loop is dead" without the wait itself handing down the
 * verdict, which is what a throwing timeout does there.
 */
async function ticksAdvanceWithin(page: Page, target: number, budgetMs: number): Promise<boolean> {
  try {
    await page.waitForFunction(
      (wanted: number) => {
        const loop = (globalThis as unknown as WithHandle).__rbr2__?.loop;
        return loop !== null && loop !== undefined && loop.stats.ticks >= wanted;
      },
      target,
      { timeout: budgetMs, polling: 100 },
    );
    return true;
  } catch {
    return false;
  }
}

/** The renderer's character report, plus who the crowd has on the route in the same tick. */
interface CharacterScene {
  readonly report: CharacterVisualReport | null;
  /** The body every live crowd member wears — one entry per student, repeats kept because they are the point. */
  readonly bodies: string[];
}

/**
 * The adapter's character report and the crowd's live bodies, read in one tick of the page.
 *
 * One `evaluate` for both, because CRWD-002 made the two co-dependent: students are admitted and retire on D-749's
 * schedule, so a fallback list read from the report and a crowd read from a separate round-trip can differ by exactly
 * one student, and the page then looks like a panel that miscounts. The crowd half is `snapshot().members` — one entry
 * per student currently walking, each carrying the body the zone's seed dealt it (`CrowdMember.bodyAssetId`,
 * `packages/game-core/src/crowd/crowd-system.ts:92`). A member whose body is `null` — a pack with no crowd-tagged
 * record — drops out, since the shell draws those with its labelled capsule rather than a `char.*` nothing declared.
 */
const readCharacterScene = (page: Page): Promise<CharacterScene> =>
  page.evaluate(() => {
    const handle = (globalThis as unknown as WithHandle).__rbr2__;
    const bodies =
      handle?.crowd
        ?.snapshot()
        .members.map((member) => member.bodyAssetId)
        .filter((bodyAssetId): bodyAssetId is string => typeof bodyAssetId === "string") ?? [];
    const report = handle?.renderer?.characterVisualReport?.();
    if (report === undefined) return { report: null, bodies };
    return {
      report: {
        source: report.source,
        placement: report.placement,
        instances: report.instances,
        rigInstanceCount: report.rigInstanceCount,
        fallbacks: report.fallbacks.map((fallback) => ({
          entityId: fallback.entityId,
          assetId: fallback.assetId,
          reason: fallback.reason,
          detail: fallback.detail,
        })),
      },
      bodies,
    };
  });

const readCamera = (page: Page) =>
  page.evaluate(() => {
    const renderer = (globalThis as unknown as WithHandle).__rbr2__?.renderer;
    const state = renderer?.getCameraState?.();
    if (state === undefined) throw new Error("renderer.getCameraState() is missing — the seam RNDR-006 measures is gone");
    return { yaw: state.yaw, pitch: state.pitch, distance: state.distance };
  });

/**
 * The camera once it has stopped answering to the last gesture.
 *
 * Gesture pixels are consumed a tick at a time, so reading straight after `mouse.up()` can race the tail of a
 * drag. Reads are therefore 30 ticks apart — a frame-count gap, not a sleep — until two of them agree.
 */
async function readSettledCamera(page: Page): Promise<CameraState> {
  let previous = await readCamera(page);
  let ticks = await readTicks(page);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await waitTicks(page, ticks + 30);
    const current = await readCamera(page);
    if (current.yaw === previous.yaw && current.pitch === previous.pitch && current.distance === previous.distance) {
      return current;
    }
    previous = current;
    ticks = await readTicks(page);
  }
  throw new Error(`the camera was still moving after 40 pairs of reads 30 ticks apart: ${JSON.stringify(previous)}`);
}

/**
 * One left-button drag, taken in legs of 200 px.
 *
 * `MAX_GESTURE_PIXELS_PER_TICK` (`camera-gestures.ts:57`) caps what one tick may consume at 1200 px, and
 * Playwright's moves can land inside a single frame — so a drag whose arithmetic is asserted stays under that
 * cap in total, and only the clamp cases, which merely have to saturate, are allowed past it.
 */
async function drag(page: Page, fromX: number, fromY: number, toX: number, toY: number): Promise<void> {
  const legs = Math.max(1, Math.ceil(Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY)) / DRAG_LEG_PIXELS));
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  for (let leg = 1; leg <= legs; leg += 1) {
    await page.mouse.move(fromX + ((toX - fromX) * leg) / legs, fromY + ((toY - fromY) * leg) / legs);
  }
  await page.mouse.up();
}

/**
 * Refuse the pointer lock the shell asks for, before any of the page's scripts run.
 *
 * F-1: a lock granted in this environment leaves `document.pointerLockElement` set while the adapter never
 * learns of the change, so it keeps translating `clientX/clientY` values Chrome has frozen and every locked
 * drag measures zero motion. The app already has a tested no-lock path — `attachPointerLockRequest`'s comment
 * says "left-drag still orbits" — and refusing the lock is the only way to be sure these cases drive *that*.
 */
async function refusePointerLock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const element = Element.prototype as unknown as { requestPointerLock(): Promise<void> };
    element.requestPointerLock = () =>
      Promise.reject(new DOMException("refused by e2e/visual-smoke.spec.ts (RNDR-006 F-1)", "NotAllowedError"));
  });
}

/**
 * A box of the canvas, counted.
 *
 * Playwright takes the pixels and the *page* decodes them — `createImageBitmap` plus an `OffscreenCanvas`, so
 * nothing outside a browser needs an image library. The PNG crosses as a base64 string rather than as a `data:`
 * URL, because the dev server's CSP governs what a page may fetch and there is no reason to ask it.
 */
async function countBox(page: Page, clip: Clip): Promise<BoxCounts> {
  const png = await page.screenshot({ clip });
  // Base64 rather than the bytes: Playwright's serializer widens a `Uint8Array`'s buffer to `ArrayBufferLike`,
  // which a `BlobPart` then refuses, and a screenshot of a 320 px box is not worth arguing about in types.
  const encoded = png.toString("base64");
  return page.evaluate(async (data: string) => {
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("no 2d context to decode the screenshot with");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let warm = 0;
    const seen = new Set<number>();
    for (let index = 0; index < pixels.length; index += 4) {
      const red = pixels[index] ?? 0;
      const green = pixels[index + 1] ?? 0;
      const blue = pixels[index + 2] ?? 0;
      if (red - blue > 40) warm += 1;
      seen.add(((red << 16) | (green << 8) | blue) >>> 0);
    }
    return { warm, distinct: seen.size, pixels: pixels.length / 4 };
  }, encoded);
}

/**
 * The `chars:` segment of the `?debug=1` overlay — what a player is actually told about the character tree.
 *
 * One string, not one line: `boot.ts` builds the panel by joining segments with `" | "`, so the segment is
 * *inside* a longer line and has to be cut out rather than matched at a line start. Row 13's
 * `e2e/character-assets.spec.ts:423` cuts it the same way (from `chars:` to the next pipe), and
 * `boot.ts:1046 characterOverlaySegment` is what writes it — `chars: 0 rigs · 0 instances · 2 fallbacks
 * (char.roger: detail +1 more)`, with `· no asset source` appended when the source was removed.
 */
const readOverlayCharacterSegment = (page: Page) =>
  page.evaluate(
    () => ((document.getElementById("debug-root")?.textContent ?? "").match(/chars:[^|]*/) ?? [""])[0] ?? "",
  );

/**
 * Boot the pinned WebGL2/low page and wait for a loop that is genuinely running.
 *
 * Row 13's pinning and seam waits, plus the check neither existing spec makes: that the shell's fatal screen
 * never appeared. `boot.ts` unhides `#error-screen` for every failure it survives, so without this a page that
 * never got past renderer selection would look like a page whose seams had gone missing.
 *
 * `settledTicks` is how far the loop has to have run before the helper returns. Every WebGL2 case takes the
 * default; A10 does not, because a software WebGPU loop never gets that far (**F-9**).
 */
async function bootPinned(
  page: Page,
  search: string = APP_SEARCH,
  settledTicks: number = MIN_SETTLED_TICKS,
): Promise<NonNullable<Awaited<ReturnType<typeof readReport>>>> {
  await page.goto(`${BASE_URL}/${search}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => {
      const screen = document.getElementById("error-screen");
      return (globalThis as unknown as WithHandle).__rbr2__ !== undefined || (screen !== null && screen.hidden === false);
    },
    null,
    { timeout: 60_000 },
  );
  const fatal = await page.evaluate(() => {
    const screen = document.getElementById("error-screen");
    if (screen === null || screen.hidden !== false) return null;
    return document.getElementById("error-detail")?.textContent?.trim() ?? "(no detail)";
  });
  expect(fatal, "the app reached its fatal error screen instead of a running loop").toBeNull();
  await page.waitForFunction(() => (globalThis as unknown as WithHandle).__rbr2__ !== undefined, null, {
    timeout: 30_000,
  });
  const report = await readReport(page);
  if (report === null) throw new Error("__rbr2__ went away between the seam wait and the read");
  await waitTicks(page, settledTicks);
  return report;
}

/**
 * The fallback half of the differential: every character model the page fetches is refused.
 *
 * The lever is the `.glb` URL, not `manifest.json` (F-3, measured). Aborting the manifest leaves the renderer's
 * own default layout standing, and that layout names the same two model files — so the fetches the renderer was
 * going to make are still made, and still succeed. Refusing the model files is what actually reaches
 * `CharacterVisualManager`'s fallback path.
 */
async function bootWithoutCharacterModels(page: Page): Promise<Awaited<ReturnType<typeof bootPinned>>> {
  await page.route(`**${SERVED_BASE_URL}/**.glb`, (route) => void route.abort());
  return bootPinned(page);
}

/** Anything the page got wrong and never reported through its own seams. */
function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => void errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") void errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}
/** The player's centre, read from the simulation rather than from a mesh — this is a physics assertion. */
function readPlayerPosition(page: Page, entityId: string): Promise<Position> {
  return page.evaluate((id: string) => {
    const world = (globalThis as unknown as WithHandle).__rbr2__?.physics?.world;
    if (world === undefined) throw new Error("__rbr2__.physics.world is missing");
    const transform = world.getTransform(id);
    if (transform === undefined) throw new Error(`no body is registered for ${id}`);
    const { position } = transform;
    return { x: position.x, y: position.y, z: position.z };
  }, entityId);
}

/**
 * Moves the player without touching its rotation.
 *
 * A teleport rather than a walk from the spawn, because walking there crosses the hall's furniture on the way to
 * this wall, and this case is about one wall rather than about navigation.
 */
function teleportPlayer(page: Page, entityId: string, position: Position): Promise<void> {
  return page.evaluate(
    (args: { id: string; position: Position }) => {
      const world = (globalThis as unknown as WithHandle).__rbr2__?.physics?.world;
      if (world === undefined) throw new Error("__rbr2__.physics.world is missing");
      const current = world.getTransform(args.id);
      if (current === undefined) throw new Error(`no body is registered for ${args.id}`);
      world.setTransform(args.id, {
        position: args.position,
        rotation: { x: 0, y: 0, z: 0, w: 1, ...(current.rotation ?? {}) },
      });
    },
    { id: entityId, position },
  );
}

/** The envelope of the player's centre across every frame of a walk, gathered inside the page. */
interface WalkRecord {
  readonly samples: number;
  readonly minZ: number;
  readonly maxAbsX: number;
}

/**
 * Starts recording the player's centre on the page's own clock.
 *
 * The wall claim is about the *whole* walk — no frame crossed the wall face — and a position read from Node only
 * ever samples the ends of it. So the samples are taken per animation frame here and only the totals come back.
 */
function startWalkRecorder(page: Page, entityId: string): Promise<void> {
  return page.evaluate((id: string) => {
    const store = globalThis as unknown as { __rbr2WalkProbe?: { stop(): void; record(): WalkRecord } };
    if (store.__rbr2WalkProbe !== undefined) throw new Error("a walk recorder is already installed");
    const record = { samples: 0, minZ: Number.POSITIVE_INFINITY, maxAbsX: 0 };
    let stopped = false;
    const frame = (): void => {
      if (stopped) return;
      const transform = (globalThis as unknown as WithHandle).__rbr2__?.physics?.world?.getTransform(id);
      if (transform !== undefined) {
        record.samples += 1;
        record.minZ = Math.min(record.minZ, transform.position.z);
        record.maxAbsX = Math.max(record.maxAbsX, Math.abs(transform.position.x));
      }
      requestAnimationFrame(frame);
    };
    store.__rbr2WalkProbe = {
      stop: () => {
        stopped = true;
      },
      record: () => ({ ...record }),
    };
    requestAnimationFrame(frame);
  }, entityId);
}

function stopWalkRecorder(page: Page): Promise<WalkRecord> {
  return page.evaluate(() => {
    const store = globalThis as unknown as { __rbr2WalkProbe?: { stop(): void; record(): WalkRecord } };
    const probe = store.__rbr2WalkProbe;
    if (probe === undefined) throw new Error("no walk recorder is installed");
    probe.stop();
    const record = probe.record();
    delete store.__rbr2WalkProbe;
    return record;
  });
}

// --------------------------------------------------------------------------------------------- the gates

test("the WebGL2/low page reaches a running loop, at the size the gate assumes", async ({ page }) => {
  // This case is where the viewport contract is pinned: every pixel box in this file is a rectangle of *this*
  // viewport, and `playwright.config.ts`'s note 1 is about how quickly that assumption stops being true.
  expect(page.viewportSize()).toEqual(VIEWPORT);
  const errors = collectPageErrors(page);

  const report = await bootPinned(page);
  expect(
    { reached: report.reached, backend: report.backend, qualityTier: report.qualityTier },
    `boot reported ${JSON.stringify(report.messages.slice(-4))}`,
  ).toEqual({ reached: "loop-started", backend: "webgl2", qualityTier: "low" });

  const canvas = page.locator("#game-canvas");
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(
    { width: canvasBox?.width, height: canvasBox?.height },
    `the canvas is not the viewport-sized drawing surface this file's boxes assume: ${JSON.stringify(canvasBox)}`,
  ).toEqual({ width: VIEWPORT.width, height: VIEWPORT.height });

  // The loop is the thing the pixel and gesture cases measure, and it has to still be advancing at the point
  // this case finishes — not merely have reached the threshold once.
  const ticks = await readTicks(page);
  expect(ticks).toBeGreaterThanOrEqual(MIN_SETTLED_TICKS);
  await waitTicks(page, ticks + 30);
  expect(errors, `page-level errors on the built page: ${JSON.stringify(errors)}`).toEqual([]);
});

test("the frame the WebGL2 backend paints contains a character, in pixels", async ({ page }) => {
  await bootPinned(page);

  const character = await countBox(page, CHARACTER_BOX);
  const control = await countBox(page, CONTROL_BOX);
  // Both boxes measured: `10 826` warm / `265` distinct against `549` / `202`. The pair is the claim — a box
  // with a character in it holds more of his colour family, and far more of it, than the ceiling above him.
  // The clip has to be the box that was asked for — the canvas bounding box asserted above is what makes a
  // viewport change show up as "the box moved" rather than as a mysteriously empty frame.
  expect(character.pixels, `the character box sampled ${character.pixels} pixels, not ${CHARACTER_BOX.width * CHARACTER_BOX.height}`).toBe(
    CHARACTER_BOX.width * CHARACTER_BOX.height,
  );
  expect(character.warm, `the character box holds ${character.warm} warm pixels of ${character.pixels}`).toBeGreaterThanOrEqual(
    MIN_CHARACTER_WARM_PIXELS,
  );
  expect(character.distinct, `the character box holds ${character.distinct} distinct colours`).toBeGreaterThanOrEqual(
    MIN_BOX_DISTINCT_COLOURS,
  );
  expect(control.warm, `the control box holds ${control.warm} warm pixels — the floor would pass without Roger`).toBeLessThanOrEqual(
    MAX_CONTROL_WARM_PIXELS,
  );
  expect(control.distinct, `the control box holds ${control.distinct} distinct colours`).toBeLessThanOrEqual(
    MAX_CONTROL_DISTINCT_COLOURS,
  );
});

test("a page that cannot fetch the character models loses those pixels, and keeps running", async ({ page }) => {
  const report = await bootWithoutCharacterModels(page);
  expect({ reached: report.reached, backend: report.backend }).toEqual({ reached: "loop-started", backend: "webgl2" });

  // The loop has to still be advancing, and by more than the boot threshold: a page that reaches
  // `loop-started` and then stops is exactly the failure `smoke.spec.ts`'s comment says it exists for, and the
  // character path refusing to load is the most likely way to produce it.
  const ticksAtCheck = await readTicks(page);
  expect(ticksAtCheck).toBeGreaterThanOrEqual(MIN_SETTLED_TICKS);
  await waitTicks(page, ticksAtCheck + 60);

  const bound = [...boundCharacterIds()].sort();
  const pool = crowdTaggedCharacterIds();
  // Distinct asset ids and per-entry fields, rather than one list the pack sizes. Since CRWD-001 every live student is
  // its own fallback entry, and CRWD-002 (D-761, CR-5-5) gave those entries three real bodies to wear — so both how
  // many students are live and which body each wears move while this case runs. The crowd half of the expectation is
  // therefore read off the page, one entry per live student, and what the case asserts is a floor and a ceiling: every
  // character the page holds is named, and nothing outside the bound records plus the crowd pool is. A body no student
  // is wearing right now has had no bytes refused for it, so demanding its name here would assert the pool rather than
  // the page — the pack-sized claim this case used to make off `crowdTaggedCharacterIds()` alone.
  await expect
    .poll(
      async () => {
        const scene = await readCharacterScene(page);
        if (scene.report === null) return "the renderer answered characterVisualReport() with nothing";
        const named = [...new Set(fallbackAssetIds(scene.report))].sort();
        const owed = [...new Set([...bound, ...scene.bodies])].sort();
        const missing = owed.filter((assetId) => !named.includes(assetId));
        if (missing.length > 0) {
          return `not named as a fallback yet: ${missing.join(", ")} (named so far: ${named.join(", ") || "none"})`;
        }
        const stranger = named.filter((assetId) => !bound.includes(assetId) && !pool.includes(assetId));
        if (stranger.length > 0) {
          return `named a fallback no content pack offered: ${[...new Set(stranger)].join(", ")}`;
        }
        // And nothing was built: the box fallback draws the descriptor, it does not produce character instances. That
        // has to hold *with* a crowd on the route — the half CRWD-001 could never exercise, because its students were
        // one record with no bytes of their own and so never had a crowd fetch refused at all.
        if (scene.report.instances > 0 || scene.report.rigInstanceCount > 0) {
          return `${String(scene.report.instances)} instances / ${String(scene.report.rigInstanceCount)} rig instances survived a refused model tree`;
        }
        if (!scene.report.source) return "the page lost its character asset source rather than its model bytes";
        return "models-refused";
      },
      { timeout: 30_000 },
    )
    .toBe("models-refused");

  const scene = await readCharacterScene(page);
  const visual = scene.report;
  if (visual === null) {
    throw new Error(
      "renderer.characterVisualReport() is missing from the seam — the read this gate is built on is gone",
    );
  }
  const owedAssetIds = [...new Set([...bound, ...scene.bodies])].sort();
  test.info().annotations.push({
    type: "note",
    description:
      `Every .glb under ${SERVED_BASE_URL} refused; live crowd bodies ${scene.bodies.join(", ") || "none"}; ` +
      `named fallbacks ${owedAssetIds.join(", ")} across ${String(visual.fallbacks.length)} entries, ` +
      `${String(visual.instances)} instances.`,
  });

  // At least one entry per character the page holds, each with the adapter's own taxonomy: `"load"` is
  // `character-visuals.ts:65`'s reason for a fetch that failed — which is what an aborted route is.
  expect(visual.fallbacks.length, JSON.stringify(visual)).toBeGreaterThanOrEqual(owedAssetIds.length);
  for (const fallback of visual.fallbacks) {
    expect(fallback.reason, JSON.stringify(fallback)).toBe("load");
    expect(fallback.detail, JSON.stringify(fallback)).not.toBe("");
  }

  // The differential. Same box, same rule, same constants as the case above: this one has to land *under* the
  // floor the served page clears. Measured `0` against that floor's `10 826`.
  const withoutModels = await countBox(page, CHARACTER_BOX);
  expect(
    withoutModels.warm,
    `with the models refused the character box still holds ${withoutModels.warm} warm pixels of ` +
      `${withoutModels.pixels} — the served-page floor of ${MIN_CHARACTER_WARM_PIXELS} is not character-specific`,
  ).toBeLessThan(MIN_CHARACTER_WARM_PIXELS);
});

test("the fallback is named on screen, not merely counted", async ({ page }) => {
  await bootWithoutCharacterModels(page);

  // `boot.ts:1046 characterOverlaySegment` writes this segment from the renderer's report, and `boot.ts:1030`
  // feeds the same report into the degradation channel — see the read helper for why the segment is cut with a
  // regex rather than read line-wise.
  const segment = (): Promise<string> => readOverlayCharacterSegment(page);

  await expect
    .poll(segment, { timeout: 30_000 })
    .toMatch(/chars: 0 rigs · 0 instances · \d+ fallbacks \(/);

  const { count: fallbackCount, named, bodies } = await readNamedPair(page, segment);
  const bound = [...boundCharacterIds()].sort();
  // Every character the page holds, and so every character the panel can be asked to name: the placed and player
  // records, plus one body per student walking at the tick the panel was read. Not the pack's pool of three — a body no
  // student is wearing has no fallback entry, and the panel that does not name it is telling the truth (CRWD-002, D-761).
  const expectedIds = [...new Set([...bound, ...bodies])].sort();
  // The same plural rule `boot.ts:1047 counted()` applies, so the expected text is derived, not typed in.
  const counted = (count: number, noun: string): string =>
    `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
  expect(named, `the overlay does not count every fallback: ${named}`).toContain(
    `${counted(fallbackCount, "fallback")} (`,
  );

  // …and it *names* one of them, counting the rest: the segment is deliberately short (`first.assetId` plus
  // `+N more`), which is why the claim asserted here is "at least one named, the remainder counted" rather
  // than "every id on screen". The full list is asserted against the report below.
  const namedIds = expectedIds.filter((id) => named.includes(id));
  expect(namedIds, `the overlay names none of ${expectedIds.join(", ")}: ${named}`).not.toHaveLength(0);
  if (fallbackCount > namedIds.length) {
    expect(named, `the overlay leaves out fallbacks without counting them: ${named}`).toContain(
      `+${String(fallbackCount - namedIds.length)} more`,
    );
  }

  // …and the same facts reach the degradation channel the overlay is built from, which is what a headless run
  // reads: one line per asset, `character-visuals: <entity> is drawing its descriptor for <assetId> —
  // <reason>: <detail>` (`boot.ts:1030-1037`).
  const messages = (await readReport(page))?.messages ?? [];
  const characterLines = messages.filter((message) => message.includes("character-visuals"));
  for (const id of expectedIds) {
    expect(
      characterLines.filter((message) => message.includes(id)),
      `report.messages carries no character-visuals line naming ${id}: ${JSON.stringify(characterLines)}`,
    ).not.toHaveLength(0);
  }
});

/**
 * The panel's fallback count, the segment it is printed in, and the crowd the count covers — read as one triple.
 *
 * Since CRWD-001 the count is per *entity* — one per bound record plus one per live student — and students arrive and
 * retire on D-749's schedule while a case runs. Reading the report and the segment separately would let a student
 * admitted in between look like a panel that miscounts, so both come from the same poll turn; since CRWD-002 the
 * student half of the count is also a set of bodies the caller needs in order to check the panel's list, so the crowd
 * read rides along in that same turn rather than arriving from a later one.
 */
async function readNamedPair(
  page: Page,
  segment: () => Promise<string>,
): Promise<{ count: number; named: string; bodies: string[] }> {
  const countedIn = (count: number, noun: string): string => `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
  const pair = async (): Promise<{ count: number; named: string; bodies: string[] }> => {
    const scene = await readCharacterScene(page);
    return { count: scene.report?.fallbacks.length ?? 0, named: await segment(), bodies: scene.bodies };
  };
  await expect
    .poll(
      async () => {
        const latest = await pair();
        return latest.named.includes(`${countedIn(latest.count, "fallback")} (`);
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return pair();
}

test("a left-drag orbits the camera by exactly the pixels it travelled", async ({ page }) => {
  await refusePointerLock(page);
  await bootPinned(page);

  const before = await readSettledCamera(page);
  // 160 px to the left. The sign is the half a synthetic-pointer unit test cannot confirm — that what the browser
  // reports as pointer motion reaches the rig inverted (`camera-gestures.ts`: `deltaYaw: -deltaX × 0.25°/px`).
  const dragPixels = -160;
  await drag(page, CANVAS_CENTRE.x, CANVAS_CENTRE.y, CANVAS_CENTRE.x + dragPixels, CANVAS_CENTRE.y);

  const afterLeft = await readSettledCamera(page);
  const expectedYaw = -dragPixels * ORBIT_RADIANS_PER_PIXEL;
  const measuredYaw = afterLeft.yaw - before.yaw;
  expect(
    Math.abs(measuredYaw - expectedYaw),
    `a ${String(dragPixels)} px drag turned yaw by ${String(measuredYaw)} rad; expected ${String(expectedYaw)}`,
  ).toBeLessThanOrEqual(GESTURE_TOLERANCE);
  expect(Math.abs(afterLeft.pitch - before.pitch), "a horizontal drag also moved pitch").toBeLessThanOrEqual(
    GESTURE_TOLERANCE,
  );
  expect(Math.abs(afterLeft.distance - before.distance), "a horizontal drag also moved distance").toBeLessThanOrEqual(
    GESTURE_TOLERANCE,
  );

  await drag(page, CANVAS_CENTRE.x, CANVAS_CENTRE.y, CANVAS_CENTRE.x - dragPixels, CANVAS_CENTRE.y);
  const afterReturn = await readSettledCamera(page);
  expect(
    Math.abs(afterReturn.yaw - before.yaw),
    `dragging back left yaw at ${String(afterReturn.yaw)} rather than ${String(before.yaw)}`,
  ).toBeLessThanOrEqual(GESTURE_TOLERANCE);

  // The one line that says *which* camera path these numbers came from. Without it the case could quietly pass on
  // the locked path — where, per F-1, the same drag measures nothing at all.
  const messages = (await readReport(page))?.messages ?? [];
  expect(
    messages.some((message) => message.includes(POINTER_LOCK_REFUSED_MESSAGE)),
    `pointer lock was never refused, so this drove the locked path: ${JSON.stringify(
      messages.filter((message) => message.includes("camera-input")),
    )}`,
  ).toBe(true);
});

test("a vertical drag pitches the camera, and stops dead at the rig's own limits", async ({ page }) => {
  await refusePointerLock(page);
  await bootPinned(page);

  const before = await readSettledCamera(page);
  expect(before.pitch, "the page did not boot into the shipped over-shoulder pitch").toBeCloseTo(DEFAULT_PITCH, 9);
  // Playwright's moves are absolute, so every drag stays inside the 720 px of viewport this file assumes.
  const dragVertical = async (fromY: number, toY: number): Promise<CameraState> => {
    await drag(page, CANVAS_CENTRE.x, fromY, CANVAS_CENTRE.x, toY);
    return readSettledCamera(page);
  };

  // Arithmetic first, well inside the envelope: 120 px down is exactly 120 × 0.25° of pitch, and nothing else.
  const pitched = await dragVertical(360, 480);
  const expectedPitch = 120 * PITCH_RADIANS_PER_PIXEL;
  const measuredPitch = pitched.pitch - before.pitch;
  expect(
    Math.abs(measuredPitch - expectedPitch),
    `a 120 px drag pitched by ${String(measuredPitch)} rad; expected ${String(expectedPitch)}`,
  ).toBeLessThanOrEqual(GESTURE_TOLERANCE);
  expect(Math.abs(pitched.yaw - before.yaw), "a vertical drag also turned yaw").toBeLessThanOrEqual(GESTURE_TOLERANCE);

  // Then the ends of the envelope. `camera-rig.ts:121-122` clamps the pitch these deltas accumulate into; a rig
  // that clamped wrongly would read here as a camera that can be pointed through the floor or over the ceiling.
  // These drags total 1160 px and 1740 px, so they only have to saturate — arithmetic is the case above's job.
  let floor = pitched;
  for (let leg = 0; leg < 2; leg += 1) {
    floor = await dragVertical(680, 100);
  }
  expect(
    floor.pitch,
    `pitching up settled at ${String(floor.pitch)} instead of the clamp at ${String(PITCH_MIN)}`,
  ).toBeCloseTo(PITCH_MIN, 9);
  let sky = floor;
  for (let leg = 0; leg < 3; leg += 1) {
    sky = await dragVertical(100, 680);
  }
  expect(
    sky.pitch,
    `pitching down settled at ${String(sky.pitch)} instead of the clamp at ${String(PITCH_MAX)}`,
  ).toBeCloseTo(PITCH_MAX, 9);
});

test("the wheel zooms by the metres it scrolled, and stops dead at the rig's own limits", async ({ page }) => {
  await refusePointerLock(page);
  await bootPinned(page);

  await page.mouse.move(CANVAS_CENTRE.x, CANVAS_CENTRE.y);
  const before = await readSettledCamera(page);
  expect(before.distance, "the page did not boot into the shipped over-shoulder distance").toBeCloseTo(
    DEFAULT_DISTANCE,
    9,
  );

  // One notch measured: Playwright's wheel is in CSS pixels, which is the unit `@rbr2/input` normalises to
  // (`WHEEL_LINE_PIXELS = 40`), so 100 units is 0.5 m at `camera-gestures.ts:89`'s 0.005 m/px.
  await page.mouse.wheel(0, 100);
  const zoomed = await readSettledCamera(page);
  const expected = 100 * ZOOM_METRES_PER_WHEEL_PIXEL;
  const measured = zoomed.distance - before.distance;
  expect(
    Math.abs(measured - expected),
    `100 wheel px changed distance by ${String(measured)} m; expected ${String(expected)}`,
  ).toBeLessThanOrEqual(GESTURE_TOLERANCE);
  expect(Math.abs(zoomed.yaw - before.yaw), "the wheel also turned yaw").toBeLessThanOrEqual(GESTURE_TOLERANCE);
  expect(Math.abs(zoomed.pitch - before.pitch), "the wheel also moved pitch").toBeLessThanOrEqual(GESTURE_TOLERANCE);

  // `CAMERA_DISTANCE_MIN`/`_MAX` (`camera-rig.ts:123-124`) are the whole reason one stray scroll cannot throw the
  // camera across the level, so the ends of the range are the contract rather than the middle.
  //
  // They also have to be *reached*, and one enormous scroll cannot do it: `MAX_GESTURE_PIXELS_PER_TICK`
  // (`camera-gestures.ts:96`) is 1200 px and the surplus inside a tick is dropped rather than queued. Measured:
  // a single 3000 px event from the near clamp travelled 6.0 m and stopped at 8.5 m — 1200 × 0.005, exactly the
  // cap. So the clamp legs scroll in notches that each fit in one tick, settled apart so no two share a tick.
  const ZOOM_NOTCH_PX = 600;
  const advanceTicks = async (ticks: number): Promise<void> => {
    await waitTicks(page, (await readTicks(page)) + ticks);
  };
  const scrollNotches = async (direction: 1 | -1, notches: number): Promise<void> => {
    for (let notch = 0; notch < notches; notch += 1) {
      await page.mouse.wheel(0, direction * ZOOM_NOTCH_PX);
      await advanceTicks(6);
    }
  };

  // 2 notches is 1200 px, 6 m of travel — from the 3.1 m the single notch above left, well past the near clamp.
  await scrollNotches(-1, 2);
  const nearest = await readSettledCamera(page);
  expect(
    nearest.distance,
    `zooming in settled at ${String(nearest.distance)} m instead of the clamp at ${String(DISTANCE_MIN)}`,
  ).toBeCloseTo(DISTANCE_MIN, 9);
  // 4 notches is 12 m of travel from 2.5 m — well past the far clamp, and every notch inside the per-tick cap.
  await scrollNotches(1, 4);
  const furthest = await readSettledCamera(page);
  expect(
    furthest.distance,
    `zooming out settled at ${String(furthest.distance)} m instead of the clamp at ${String(DISTANCE_MAX)}`,
  ).toBeCloseTo(DISTANCE_MAX, 9);
});

test("an idle camera holds the frame it was left with", async ({ page }) => {
  await refusePointerLock(page);
  await bootPinned(page);

  // Settled *after* a gesture rather than straight from boot: a rig with a damped tail looks perfectly still at
  // boot and only shows the drift once something has actually moved it.
  await drag(page, CANVAS_CENTRE.x, CANVAS_CENTRE.y, CANVAS_CENTRE.x - 40, CANVAS_CENTRE.y);
  const first = await readSettledCamera(page);

  // The two reads are 120 ticks apart — two seconds of simulated time at 60 Hz, and however long that turns out
  // to be under SwiftShader — so this measures the loop rather than a gap too short to notice a slow drift.
  const ticks = await readTicks(page);
  await waitTicks(page, ticks + 120);
  const second = await readCamera(page);

  const drift = {
    yaw: second.yaw - first.yaw,
    pitch: second.pitch - first.pitch,
    distance: second.distance - first.distance,
  };
  expect(Math.abs(drift.yaw), `an untouched camera drifted yaw ${String(drift.yaw)}: ${JSON.stringify(first)}`).toBeLessThanOrEqual(
    GESTURE_TOLERANCE,
  );
  expect(Math.abs(drift.pitch), `an untouched camera drifted pitch ${String(drift.pitch)}`).toBeLessThanOrEqual(
    GESTURE_TOLERANCE,
  );
  expect(Math.abs(drift.distance), `an untouched camera drifted distance ${String(drift.distance)}`).toBeLessThanOrEqual(
    GESTURE_TOLERANCE,
  );
});

test("walking north stops at the north wall, measured against the wall's own numbers", async ({ page }) => {
  // Five and a half metres of walk plus two settle waits, on a software rasteriser: this is the slowest case in
  // the file and `playwright.config.ts`'s 90 s is a boot budget, not a walk budget.
  test.setTimeout(240_000);
  const errors = collectPageErrors(page);
  await bootPinned(page);

  const bounds = northWallBounds();
  // R6-8's restated constant, and the honest limit on it: `physics.world` on the debug handle answers transforms,
  // not Rapier bodies — `getBody` is not a function there, and the backend's body records (the one carrying
  // `collider`) are private. So the shipped `0.35` cannot be read back live, and what guards it instead is *this*
  // window: a capsule that grows or shrinks by 5 cm moves the derived stop out of ±0.05 m and reddens this gate.
  const expectedStop = bounds.max.z + PLAYER_CAPSULE_RADIUS;

  const spawn = await readPlayerPosition(page, PLAYER_ENTITY_ID);
  expect(
    spawn.z,
    `the player spawns at z ${String(spawn.z)}, not south of the wall face at ${String(bounds.max.z)}`,
  ).toBeGreaterThan(bounds.max.z);
  await teleportPlayer(page, PLAYER_ENTITY_ID, { x: 0, y: spawn.y, z: WALK_START_Z });

  await startWalkRecorder(page, PLAYER_ENTITY_ID);
  // `WALK_START_Z` is chosen inside the clear span, so the approach run is the distance the walk has to cover.
  await page.keyboard.down("KeyW");
  await expect
    .poll(() => readPlayerPosition(page, PLAYER_ENTITY_ID).then((position) => position.z), {
      timeout: 60_000,
      message: `walking north never reached the wall at ${String(expectedStop)}`,
    })
    .toBeLessThanOrEqual(expectedStop + WALL_STOP_TOLERANCE);

  // Still held: a body that stalls, then slides through or bounces back, only shows under sustained push.
  const pushed = await readPlayerPosition(page, PLAYER_ENTITY_ID);
  const ticks = await readTicks(page);
  await waitTicks(page, ticks + 120);
  const pressed = await readPlayerPosition(page, PLAYER_ENTITY_ID);
  await page.keyboard.up("KeyW");
  // Released, then the loop runs again: Rapier resolves the contact every step, so where it comes to rest is the
  // answer to "did the wall hold", and any creep after the key comes up is the capsule easing out of penetration.
  const settledTicks = await readTicks(page);
  await waitTicks(page, settledTicks + 120);
  const settled = await readPlayerPosition(page, PLAYER_ENTITY_ID);
  const walk = await stopWalkRecorder(page);

  expect(walk.samples, "the walk recorder never saw a frame — nothing here is measured").toBeGreaterThan(30);
  expect(
    Math.abs(pushed.z - expectedStop),
    `held against the wall the capsule sat at z ${String(pushed.z)}; the capsule stops at ${String(expectedStop)} ` +
      `(wall face ${String(bounds.max.z)} + capsule radius ${String(PLAYER_CAPSULE_RADIUS)})`,
  ).toBeLessThanOrEqual(WALL_STOP_TOLERANCE);
  expect(
    Math.abs(pressed.z - pushed.z),
    `the capsule kept travelling while the key stayed down: ${String(pushed.z)} → ${String(pressed.z)}`,
  ).toBeLessThanOrEqual(WALL_STOP_TOLERANCE);
  expect(
    Math.abs(settled.z - pressed.z),
    `the capsule drifted after the key came up: ${String(pressed.z)} → ${String(settled.z)}`,
  ).toBeLessThanOrEqual(POST_RELEASE_DRIFT);
  // The centre never crosses the face: that is the "clip through the wall" this gate exists to catch, and it is
  // checked against every sampled frame rather than the two ends of the walk.
  expect(
    walk.minZ,
    `the capsule's centre reached z ${String(walk.minZ)}, past the face at ${String(bounds.max.z)} + radius`,
  ).toBeGreaterThanOrEqual(expectedStop - WALL_STOP_TOLERANCE);
  // And it stopped rather than slid: a capsule that slipped along an invisible face would keep its z and move its x.
  expect(
    walk.maxAbsX,
    `the capsule slid ${String(walk.maxAbsX)} m off the entry axis instead of stopping at the wall`,
  ).toBeLessThanOrEqual(MAX_LATERAL_DRIFT);

  expect(errors, `the page complained while walking into a wall:\n${errors.join("\n")}`).toEqual([]);
});

test("the WebGPU backend boots an app, or this browser cannot offer one", async () => {
  // Software WebGPU on top of SwiftShader: this is the one case where the config's 90 s is not enough to boot,
  // run the adapter probe and then advance the loop by 240 ticks.
  test.setTimeout(240_000);
  // R6-7, and `playwright.config.ts`'s note 2: WebGPU here is software-rasterised and one flag away from a hang,
  // so it gets its own browser with its own arguments. Launching it through the shared fixtures would put
  // `--enable-unsafe-webgpu` in front of every case in the suite.
  const browser = await chromium.launch({
    ...(CHANNEL === "" ? {} : { channel: CHANNEL }),
    headless: true,
    args: [...SWIFTSHADER_ARGS, "--enable-unsafe-webgpu"],
  });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    try {
      const page = await context.newPage();

      // The condition is asked of the browser rather than assumed from a platform table, and the answer comes from
      // `navigator.gpu`. Not `globalThis.gpu` — an earlier draft read that and got `undefined` on every page, which
      // made this gate skip on a machine that boots WebGPU all day (F-8). Measured here with these same flags, an
      // adapter answers from `about:blank` and from the app origin alike, so the origin is not the condition; the
      // probe runs after a navigation only so the error collector below belongs to this page's boot and nothing
      // else. A probe that *breaks* fails the gate instead of skipping it: "no adapter" and "the gate broke" are
      // different results and must not print the same one.
      await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
      const probe = await probeAdapter(page);
      if (probe.failure !== null) {
        throw new Error(`the WebGPU adapter probe broke rather than coming back empty: ${probe.failure}`);
      }
      test.skip(
        probe.adapter !== "present",
        `this browser build offers no WebGPU adapter (${JSON.stringify(probe)}) — R6-7 makes this gate conditional`,
      );

      const errors = collectPageErrors(page);
      // Booted to `MIN_BOOTED_TICKS` rather than to a settled loop: under this machine's software WebGPU the loop
      // stops at three ticks (F-9), and the branch below — not the boot helper — is what has to notice and say so.
      await bootPinned(page, WEBGPU_SEARCH, MIN_BOOTED_TICKS);
      const report = await readReport(page);
      expect(
        { reached: report?.reached, backend: report?.backend, qualityTier: report?.qualityTier },
        `the WebGPU boot reported ${JSON.stringify(report?.messages.slice(-6) ?? null)}`,
      ).toEqual({ reached: "loop-started", backend: "webgpu", qualityTier: "low" });

      // A record that says `loop-started` is not a loop that runs, so the gate watches the loop. What it then
      // demands depends on what the loop does, because this machine's software WebGPU gets the app only partway:
      // the report says `loop-started`, a handful of frames are presented (3 and 7 in two runs), and the page throws
      //     Failed to execute 'createBuffer' on 'GPUDevice': createBuffer failed, size (288) is too large for
      //     the implementation when mappedAtCreation == true
      // — an allocation three.js' WebGPU backend makes, refused by Dawn on SwiftShader. Demanding the full 240
      // ticks here would gate on the rasteriser rather than on the app; accepting a stalled loop in silence would
      // gate on nothing. So the gate branches on the page's own behaviour and annotates the run either way
      // (RNDR-006 **F-9**): a loop that advances has to be quiet, and a loop that stalls has to have said why.
      const ticksAtBoot = await readTicks(page);
      const target = ticksAtBoot + MIN_SETTLED_TICKS;
      const advanced = await ticksAdvanceWithin(page, target, LOOP_PROGRESS_BUDGET_MS);
      const ticksNow = await readTicks(page);

      if (advanced) {
        expect(ticksNow, `the WebGPU loop read ${String(ticksNow)} ticks after advancing`).toBeGreaterThanOrEqual(
          target,
        );
        expect(errors, `the WebGPU page complained:\n${errors.join("\n")}`).toEqual([]);
      } else {
        const stall =
          `the WebGPU loop reached ${String(ticksNow)} ticks (from ${String(ticksAtBoot)}) and no further within ` +
          `${String(LOOP_PROGRESS_BUDGET_MS / 1000)} s`;
        test.info().annotations.push({
          type: "info",
          description:
            `${stall} on this browser's software WebGPU — measured and recorded as F-9 in ` +
            "docs/packets/RNDR-006.md; only a browser with a real adapter can prove the 240-tick path, so a " +
            "green A10 here is not evidence that the WebGPU backend renders",
        });
        // The thing worth catching is a backend that dies quietly: from the boot report alone, a stalled WebGPU
        // loop and a working one look identical (`loop-started`, `webgpu`, no fatal error), which is how this
        // stall survived two hours of "the app booted under WebGPU all day". The page has to say why.
        expect(errors.length, `${stall} and the page never said why`).toBeGreaterThan(0);
        expect(
          errors.join("\n"),
          `${stall} without a GPU-shaped complaint to attribute it to:\n${errors.join("\n")}`,
        ).toMatch(/gpu|buffer|device/i);
      }
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

