import { expect, test as base, type Page } from "@playwright/test";

/**
 * SMOKE-001 — the vertical slice, in a real browser, on WebGL2 (08:446).
 *
 * Everything below is the first time this repo's real adapters run for real. The 803 unit and 39
 * integration tests that preceded this packet drive `MockRenderer` and `MockPhysics` under `node`
 * (07 "Testing" puts them there on purpose); Rapier's WASM has never built a world and a GL driver
 * has never compiled a shader until this file loaded the built `apps/web/dist` in Chrome. That is
 * the value here, and it is why every assertion goes through a surface the app already ships —
 * `__rbr2__` (`apps/web/src/main.ts:176`, the D-704 boot record's read seam), the DOM `index.html`
 * ships, and the HUD nodes `packages/ui` builds — instead of anything this test injects. There is
 * no second copy of the game in here.
 *
 * What this does *not* cover, and why, is in `docs/packets/SMOKE-001.md`. In short: this file never
 * presses a key or moves a mouse, so nothing here walks Roger or pulls a prank from the page. That is a
 * narrower gap than the one `SMOKE-001` recorded — `packages/input` is `INP-001`'s adapter now, and
 * `PLY-004` put the player's movement on the fixed loop ahead of the physics step, so the page really can
 * be driven; it is this file that declines to drive it. Where the packet's original wording says "move"
 * and "trigger a prank", the closest true thing is asserted instead and the gap is annotated on the run,
 * so it shows up in the report rather than being absent from it.
 */

/** `BootReport` (`apps/web/src/boot.ts`) structurally — e2e is not admitted past the composition root's boundary, so nothing is imported from apps/web. */
interface BootReport {
  readonly reached: string;
  readonly backend: string;
  readonly qualityTier: string;
  readonly physicsWasmLoaded: boolean;
  readonly messages: readonly string[];
}

/** `PhysicsStatus` (`packages/shared/src/physics.ts`). */
interface PhysicsStatus {
  readonly initialised: boolean;
  readonly wasmLoaded: boolean;
  readonly bodyCount: number;
  readonly stepHz: number;
}

/** `FixedLoopStats` (`packages/game-core/src/core/fixed-loop.ts`). */
interface LoopStats {
  readonly ticks: number;
  readonly frames: number;
  readonly lastFrameMs: number;
  readonly backlogDrops: number;
  readonly droppedTicks: number;
}

/** The slice of `GameHandle` this file reads. Structural on purpose; see the note above. */
interface Rbr2Handle {
  readonly report: BootReport;
  readonly physics: {
    readonly backend: string;
    readonly world: {
      status(): PhysicsStatus;
      getTransform(id: string): { position: { x: number; y: number; z: number } };
      /**
       * The Rapier adapter's linear-velocity read-back (`RapierPhysics.getVelocity`, which the tick
       * loop itself uses to clear landing speed). Read structurally like everything else here.
       */
      getVelocity(id: string): { x: number; y: number; z: number };
      /**
       * `IPhysics.createBody` (`packages/shared/src/physics.ts:86`) — the same call `boot` makes for the
       * prop colliders. This file uses it once: WRLD-003 gave the contained zones floors, so the
       * free-fall arithmetic needs a body that is not standing on one (see `createProbe`).
       */
      createBody(
        id: string,
        desc: {
          kind: string;
          transform: {
            position: { x: number; y: number; z: number };
            rotation: { x: number; y: number; z: number; w: number };
          };
          collider: {
            kind: string;
            radius?: number;
            halfExtents?: { x: number; y: number; z: number };
          };
          semanticTag?: string;
        },
      ): void;
      /**
       * `IPhysics.setTransform` — teleports a body and zeroes its linear velocity (`RapierPhysics.setTransform`,
       * the same seam the tick loop uses to clear landing speed). This file uses it once: to re-arm the
       * probe partway through the cutscene case, whose windows need more fall than one drop pays for
       * (see `PROBE_REARM_Y`).
       */
      setTransform(
        id: string,
        transform: {
          position: { x: number; y: number; z: number };
          rotation: { x: number; y: number; z: number; w: number };
        },
      ): void;
    };
  };
  readonly heat: { readonly level: number; addHeat(delta: number, reason: string): void };
  readonly loop: { readonly stats: LoopStats } | null;
  readonly hud: { renderCount(): number } | null;
  readonly cutscene: {
    readonly simulationPaused: boolean;
    readonly stepIndex: number;
    request(cutsceneId: string): void;
    skip(): void;
  };
  readonly bus: { on(name: string, listener: (payload: never) => void): () => void };
  /**
   * `GameHandle.save` (`apps/web/src/boot.ts`) and `ISaveStore.current()` (`packages/shared/src/save.ts:13`)
   * — the loaded envelope, read structurally like everything else here. CORE-003 reads one field of it: the
   * panel going hidden is not the claim that the setting was written, and only the second of those two
   * survives a reload.
   */
  readonly save: {
    current(): { readonly settings: { readonly showDebugOverlay?: boolean } };
  };
}

declare global {
  var __rbr2__: Rbr2Handle | undefined;
  var __smokeEvents: string[];
}

const PLAYER_ENTITY_ID = "player.roger";
const SHIPPED_CUTSCENE_ID = "cutscene.class_bored";

/**
 * The three numbers every fall assertion in this file is derived from. They are restated here — not
 * imported — because `e2e/**` is not admitted past the composition root's boundary (see `Rbr2Handle`
 * below). That has a payoff: change one of them at source and the arithmetic below stops matching,
 * which is the failure this gate wants rather than a silently re-tuned threshold.
 */
/** `DEFAULT_GRAVITY.y` — `packages/shared/src/physics.ts`. */
const GRAVITY_Y = -24;
/** `1 / DEFAULT_FIXED_STEP_HZ` — the delta every `FixedLoopSystem` is ticked at (D-708). */
const FIXED_STEP_S = 1 / 60;
/**
 * `createFixedLoop`'s `maxStepsPerFrame` default (`packages/game-core/src/core/fixed-loop.ts`,
 * 03_CORE_LOOP.md "max ~5 steps per frame"), which `apps/web/src/boot.ts` does not override. This is
 * why a slow machine simulates in slow motion instead of catching up: a frame is granted at most this
 * many steps and the rest of the backlog is dropped (`stats.droppedTicks`).
 */
const MAX_STEPS_PER_FRAME = 5;
/** Fixed steps a fall assertion waits for — half a second of simulation. See `advanceTicks`. */
const FALL_TICKS = 30;
/** Fixed steps the loop-budget window waits for — one second of simulation. See the loop test. */
const WINDOW_TICKS = 60;

/**
 * The probe body WRLD-003 made necessary.
 *
 * Until the contained zones had floors, the player capsule *was* this file's free-fall oracle: nothing
 * in the pack could catch it, which is what let `expectFell` read gravity off Roger directly (finding
 * F-1). Now every contained zone has a slab, so the arithmetic moved onto a ball this file drops down
 * the plaza through the same `createBody` seam boot uses — and the player's own assertion became the
 * containment claim instead. Adding a body from a test rather than editing content to make a physics
 * claim follows `test/boot-rapier-physics.test.ts`, which has done it since GRND-001b.
 */
const PROBE_ENTITY_ID = "smoke001.probe";
/**
 * Over the plaza's main floor. Thirty ticks of fall spends 3.10 m of the 12 by `fallDistance`'s arithmetic,
 * and the 12 m of clearance below it is 59 steps — every window this file runs is 30.
 */
const PROBE_START_Y = 12;
/**
 * Where the probe goes when a case needs a second drop.
 *
 * The cutscene case cannot work off the 12 m drop it starts with: its probe has to still be hanging in the
 * air when the freeze oracle reads it, and a probe that reaches the entrance slab partway through makes
 * `expectFell` compare a contact with the closed form of a free fall. 40 m is 39.6 m of clearance, which
 * `fallDistance` prices at 109 steps — 1.8 s of fall — and both windows this case measures after the
 * teleport re-arm to it immediately before sampling (see `OUTSIDE_WINDOW_SLACK_TICKS`).
 */
const PROBE_REARM_Y = 40;

/**
 * The probe's drop column, offset +x from the player's.
 *
 * The probe used to fall down `x = z = 0`, which was exactly the column `boot` stood Roger's capsule in
 * (`PLAYER_CAPSULE`'s pose at tick 0; the containment pair below read him at x≈0, z≈0 until PLY-008 moved
 * him to the authored spawn at x≈0, z≈−6). Pre-PLY-002 that
 * was harmless: his pose was written by the game every tick, so a 0.2 m ball raining through him changed
 * nothing. PLY-002 made him a Rapier kinematic character whose pose is the *output* of contact resolution,
 * so a foreign collider in his column is now an obstacle — measured through the shipped pack at 1/60 in
 * node, his rest pose is bit-identical from tick 3 onward on his own (`y 1.151899457`, drift exactly 0),
 * but with the probe dropped down his own column he is displaced to `1.147828341` at tick 120 and
 * re-settles 0.6 mm low at `1.151296973`: a 3.5e-3 m drift whose exact size depends on which tick
 * `waitForTicks` happens to land on. Same-build runs measured 1.17e-3 m (CI) and 1.21e-3 m (this box)
 * against the unchanged 1e-3 m bound below — the machine-dependent pair this file already railed against
 * once for the settle window (see `CONTAINMENT_SETTLE_TICKS`), re-imported by a body the harness owns.
 *
 * Every probe assertion here reads `y` or `vy`, so the column is a free parameter. 2 m keeps the ball
 * clear of the capsule — contact would need 0.35 + 0.2 = 0.55 m — and stays on the same authored slab:
 * (0,0), (0.8,0), (1.2,0), (2,0), (3,0), (0,3), (0,-3) and (2,3) were each measured to fall identically
 * (y 8.770832, vy −12.4000 at tick 33) and to come to rest on the slab's top face at y 0.399830, so this
 * changes what the probe lands on by nothing at all, and what the containment pair measures by a lot.
 */
const PROBE_DROP_X = 2;

/**
 * The capsule's own proportions, restated for the same reason `GRAVITY_Y` is (`Rbr2Handle` above):
 * `e2e/**` is not admitted past the composition root, so it cannot import `PLAYER_CAPSULE`.
 */
const CAPSULE_RADIUS = 0.35;
const CAPSULE_HALF_HEIGHT = 0.6;
/**
 * The walking surface of the authored north-entrance floors: content authors its slabs standing on the
 * zone's bottom plane (`bounds.min.y` is 0, so a slab spans y 0..0.2 rather than hanging below the
 * datum — see `FOOTPRINT_PROBE_INSET_M` in `tools/content-validate/src/validate.ts`, whose floor probes
 * sit 0.1 m up inside that slab). A capsule held on the top face has its centre at
 * `+0.2 + halfHeight + radius`, which is what the containment assertion below expects.
 */
const AUTHORED_FLOOR_TOP_Y = 0.2;
const PLAYER_REST_Y = AUTHORED_FLOOR_TOP_Y + CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS;

/**
 * The authored arrival: the boot zone's `fresh_session` spawn point in
 * `packages/content/json/zones/north_entrance.json` — `north_doors`, at plan `(0, -6)`. Restated here for
 * the same reason as `PLAYER_REST_Y`: `e2e/**` sits outside the composition root and cannot import the
 * pack. PLY-008 puts Roger there before the loop's first tick, which retires the pose `boot` used to
 * write at tick 0 — the capsule centre on the `y = 0` datum, at the middle of the map.
 */
const AUTHORED_SPAWN_X = 0;
const AUTHORED_SPAWN_Z = -6;

/**
 * `describeSpawnPlacement`'s number format, restated for the same reason the constants above are: the boot
 * report is a string, and quoting a pose means printing a number the way the printer does — three decimals,
 * trailing zeros trimmed.
 */
const printed = (value: number): string => String(Number(value.toFixed(3)));

/**
 * Fixed steps, counted from the loop's first tick, that the containment pair waits out before it samples
 * the capsule.
 *
 * The spawn convention WRLD-003 flagged (finding 2) costs this case a settle window. Every spawn point in
 * this pack is authored on the zone's bottom plane and the slabs stand 0.2 m tall *on* that plane, so the
 * capsule's first pose buries its lower 0.2 m in the slab and Rapier spends the first 44 fixed steps
 * pushing it back out. Measured step by step over the shipped pack at the same 1/60 delta, through the
 * same `boot` the browser runs: y 0.950000 at tick 0 → 1.104877 at tick 5 → 1.149206 at tick 20 →
 * 1.149914 at tick 44, where the body goes to sleep and its transform stops changing.
 *
 * Sampling across that curve measures the depenetration rather than the contact, and *which slice* of the
 * curve a run measured was a property of the machine: `waitForTicks` polls at 100 ms and lands on whatever
 * tick the runner happens to be on. So the pair below drifted 1.79e-3 m on one box and 1.35e-3 m on this
 * one — the same commit of the same build, green where the window happened to open near tick 20, red where
 * it opened near tick 17, against the 1e-3 m bound that is asserted unchanged.
 *
 * Anchoring the window to a step count instead of to "whenever the page got there" is the SMOKE-002 rule
 * applied to the window's start rather than its length: the same simulation on a 60 fps laptop and on a
 * loaded runner. 120 is the figure `test/zone-containment-physics.test.ts` already settles for, so node and
 * browser now ask for the same 2 s of simulation and both sample ~3× past the transient. The bound itself
 * is untouched, because past tick 44 the residual is ~1e-6 m per step and 1e-3 m of drift is ~300× margin.
 */
const CONTAINMENT_SETTLE_TICKS = 120;

interface SmokeFixtures {
  /** What the browser complained about during this test; asserted empty at teardown. */
  readonly consoleErrors: string[];
}

const test = base.extend<SmokeFixtures>({
  // A page that boots and then throws is a red gate, not a green one with a note: three.js and
  // Rapier both report GL/WASM trouble as uncaught errors well before the app's own overlay does.
  // Console *warnings* are not collected — Chrome prints honest SwiftShader notices.
  consoleErrors: async ({ page }, use, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
    });
    await use(errors);
    expect(errors, `browser errors during "${testInfo.title}"\n${errors.join("\n")}`).toEqual([]);
  },
});

/**
 * Boot the real app and refuse to continue past a fatal screen.
 *
 * `?renderer=webgl2` is not cosmetic. `dev-flags.ts` treats it as authoritative and makes boot fail
 * rather than quietly substitute another backend, which is what turns "this machine has no WebGL2"
 * into a loud red gate instead of a green run that silently tested something nobody asked for
 * (08:446 names the WebGL2 fallback as the thing to pass).
 */
async function bootGame(page: Page, search = "?renderer=webgl2&debug=1"): Promise<void> {
  await page.goto(`/${search}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      globalThis.__rbr2__ !== undefined ||
      document.getElementById("error-screen")?.hidden === false,
    null,
    { timeout: 45_000 },
  );
  const fatal = await page.evaluate(() => ({
    shown: document.getElementById("error-screen")?.hidden === false,
    detail: document.getElementById("error-detail")?.textContent ?? "",
    diags: [...document.querySelectorAll("#error-diags li")].map((li) => li.textContent ?? ""),
  }));
  expect(fatal.shown, `fatal boot screen: ${fatal.detail} ${fatal.diags.join(" | ")}`).toBe(false);
  await page.waitForFunction(() => globalThis.__rbr2__ !== undefined, null, { timeout: 10_000 });
}

const readReport = (page: Page) => () => page.evaluate(() => globalThis.__rbr2__!.report);
const readPhysics = (page: Page) => () => page.evaluate(() => globalThis.__rbr2__!.physics.world.status());
/**
 * The loop's counters plus a wall-clock stamp, read in one `evaluate` so they cannot straddle a frame.
 *
 * SMOKE-002 replaced this file's `waitForTimeout`-shaped simulation windows with windows measured in
 * fixed steps. The reason is a red CI run, not tidiness: `fixed-loop.ts` grants a frame at most
 * `MAX_STEPS_PER_FRAME` steps and drops the rest of the backlog, so ticks per second is
 * `min(60, MAX_STEPS_PER_FRAME × fps)` — a runner drawing 7 fps with SwiftShader gets ~35 ticks from
 * a second of wall clock, and "300 ms of sleep must have fallen 0.5 m" is a claim about the machine's
 * frame rate, not about Rapier. Waiting on `stats.ticks` makes the window the same *simulation* on a
 * 60 fps laptop and on a loaded runner.
 */
interface LoopClock {
  readonly ticks: number;
  readonly frames: number;
  readonly lastFrameMs: number;
  readonly backlogDrops: number;
  readonly droppedTicks: number;
  /** `performance.now()` — read to *report* the sim rate (finding F-1); never to size a window or set a bound. */
  readonly wallMs: number;
}

/** The player's fall state, read alongside the clock that produced it. */
interface PlayerSample extends LoopClock {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vy: number;
}

const readClock = (page: Page): Promise<LoopClock> =>
  page.evaluate(() => ({ ...globalThis.__rbr2__!.loop!.stats, wallMs: performance.now() }));

/** Pose and clock in one read, so a sample never pairs a position from one tick with a count from another. */
const readPlayer = (page: Page, entity = PLAYER_ENTITY_ID): Promise<PlayerSample> =>
  page.evaluate((id) => {
    const handle = globalThis.__rbr2__!;
    const { x, y, z } = handle.physics.world.getTransform(id).position;
    return {
      ...handle.loop!.stats,
      wallMs: performance.now(),
      x,
      y,
      z,
      vy: handle.physics.world.getVelocity(id).y,
    };
  }, entity);

/** The wait every simulation window is built on: the loop's own tick counter, never wall clock. */
function waitForTicks(page: Page, target: number): Promise<unknown> {
  return page.waitForFunction(
    (wanted) => globalThis.__rbr2__!.loop!.stats.ticks >= wanted,
    target,
    // Poll on a timer rather than on requestAnimationFrame: on a runner whose frames cost 700 ms, an
    // rAF-polled wait can barely see the ticks it is waiting for.
    { timeout: 60_000, polling: 100 },
  );
}

/** Run at least `minTicks` fixed steps, sampling either side of them. */
async function advanceTicks(
  page: Page,
  minTicks: number,
  entity = PLAYER_ENTITY_ID,
): Promise<{ from: PlayerSample; to: PlayerSample }> {
  const from = await readPlayer(page, entity);
  await waitForTicks(page, from.ticks + minTicks);
  return { from, to: await readPlayer(page, entity) };
}

/** Drop the free-fall probe into the live world at `PROBE_DROP_X` (see `PROBE_ENTITY_ID`). */
function createProbe(page: Page): Promise<unknown> {
  return page.evaluate(
    ({ id, startX, startY }) =>
      globalThis.__rbr2__!.physics.world.createBody(id, {
        kind: "dynamic",
        transform: { position: { x: startX, y: startY, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
        collider: { kind: "ball", radius: 0.2 },
        semanticTag: "prop",
      }),
    { id: PROBE_ENTITY_ID, startX: PROBE_DROP_X, startY: PROBE_START_Y },
  );
}

/**
 * Teleport the probe back to height and zero its velocity, so the next window is a clean drop.
 *
 * `setTransform` is the adapter's own teleport and it clears linear velocity on the way through, which is
 * what makes the re-armed probe start from rest rather than carrying the ~20 m/s it had accumulated.
 */
function rearmProbe(page: Page): Promise<unknown> {
  return page.evaluate(
    ({ id, startX, rearmedY }) =>
      globalThis.__rbr2__!.physics.world.setTransform(id, {
        position: { x: startX, y: rearmedY, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      }),
    { id: PROBE_ENTITY_ID, startX: PROBE_DROP_X, rearmedY: PROBE_REARM_Y },
  );
}

/** m/s gravity adds over `n` fixed steps — semi-implicit Euler adds `gravity * dt` once per step. */
const velocityGain = (n: number): number => GRAVITY_Y * FIXED_STEP_S * n;

/**
 * Metres fallen over `n` fixed steps starting at vertical velocity `startVy`, summed step by step the
 * way Rapier sums them (`y += (vy + k·g·dt)·dt` for k = 1..n). The continuous `½gt²` is *not* used:
 * it is half a step's motion out per step-count, which at 30 steps is 0.1 m of invented error.
 */
const fallDistance = (n: number, startVy: number): number =>
  -(n * startVy * FIXED_STEP_S + (GRAVITY_Y * FIXED_STEP_S * FIXED_STEP_S * n * (n + 1)) / 2);

/**
 * Fixed steps of work outside a fall window that a free-fall precondition is allowed to have spent.
 *
 * The window's own 30 steps are not the risk — `expectFell` reads the real step count off the loop and
 * prices it exactly. The risk is everything Playwright does between the skip click and the window's first
 * sample: two locator assertions, a `waitForFunction` and an `evaluate`, each a round trip during which
 * the loop keeps stepping a body that started from rest at the re-arm. 60 steps is a full second of
 * simulation, twice the window, and ~1.5× the worst slip measured on this box before the anchor below.
 */
const OUTSIDE_WINDOW_SLACK_TICKS = 60;

/**
 * The altitude the probe must still hold at the end of a free-fall window, priced rather than guessed.
 *
 * `fallDistance` says how far `FALL_TICKS + OUTSIDE_WINDOW_SLACK_TICKS` steps from rest carry a body under
 * this world's gravity (−24 m/s², not 9.81 — see `GRAVITY_Y`), and the guard is what is left above the drop
 * the run is allowed to have spent. A probe that reached the entrance slab sits at `y 0.4` and misses this
 * by 12 m, so the failure message keeps its meaning; a window that slips a few ticks does not.
 *
 * It used to read `PROBE_REARM_Y - 5`, priced back when the drop started at 12 m and never re-priced. At
 * −24 m/s² the window's own 30 steps already spend 3.10 m of it, so 5 m of margin bought about 8 more
 * steps: red on any runner whose click-to-sample round trips cost more than ~130 ms. That is how this case
 * went red on the second of three consecutive e2e runs at `y 34.36` — a 5.64 m drop, 40.6 steps of fall,
 * ~10 of them spent outside the window. The bound was never the point of the assertion; airborne is.
 */
const MIN_AIRBORNE_Y = PROBE_REARM_Y - fallDistance(FALL_TICKS + OUTSIDE_WINDOW_SLACK_TICKS, 0);

/**
 * Assert the capsule fell, over a window whose step count is known, by what the fixed step says it
 * should — and return the steps that actually ran.
 */
function expectFell(from: PlayerSample, to: PlayerSample, minTicks: number): number {
  const steps = to.ticks - from.ticks;
  expect(steps).toBeGreaterThanOrEqual(minTicks);

  const fell = from.y - to.y;
  const expected = fallDistance(steps, from.vy);
  expect(fell).toBeGreaterThan(0);
  // One step of slack either side: a sample taken between two frames can sit on either side of the
  // step that moved the body, and `|vy| · dt` is the whole of that ambiguity. Measured on CPU-throttled
  // runs (SMOKE-002), the closed form was within 0.05 m of the truth at every frame rate tried.
  const slack = Math.abs(to.vy) * FIXED_STEP_S;
  expect(Math.abs(fell - expected)).toBeLessThanOrEqual(slack);
  return steps;
}

test("boots to a WebGL2 frame backed by a real Rapier world", async ({ page, consoleErrors }) => {
  await bootGame(page);

  const report = await readReport(page)();
  expect(report.reached).toBe("loop-started");
  expect(report.backend).toBe("webgl2");
  expect(["high", "medium", "low"]).toContain(report.qualityTier);
  expect(report.physicsWasmLoaded).toBe(true);

  // WRLD-006 (**D-769**): the boot report names the zone the game came up in, and on a fresh profile — which
  // is what every e2e context is, no save in it — that is the zone the pack says a new session starts in,
  // not the corridor the pack happens to list first. `test/boot-zone-resolution.test.ts` proves the same
  // through the seam; this is the claim through the real bundle, where Vite carries the pack and `main.ts`
  // does the handing over.
  const bootZoneLines = report.messages.filter((line) => line.startsWith("boot-zone:"));
  expect(bootZoneLines).toHaveLength(1);
  expect(bootZoneLines[0]).toContain("boot-zone: zone.north_entrance (fresh_session spawn)");

  // PLY-008: the report then says where Roger was put — the same zone's authored arrival, the pose applied,
  // and the floor whose top the height was derived from rather than the spawn point's authored `y`. The
  // strings are restated (`AUTHORED_SPAWN_X` above says why); `test/boot-spawn-placement.test.ts` proves the
  // same line off content in node, so a pack that moves the door turns that case red first.
  const spawnLines = report.messages.filter((line) => line.startsWith("spawn: "));
  expect(spawnLines).toHaveLength(1);
  expect(spawnLines[0]).toContain("spawn: zone.north_entrance north_doors");
  expect(spawnLines[0]).toContain("the zone's fresh_session spawn");
  expect(spawnLines[0]).toContain("floor prop.floor.north_entrance_slab_south top 0.2");
  expect(spawnLines[0]).toContain(
    `(${printed(AUTHORED_SPAWN_X)}, ${printed(PLAYER_REST_Y)}, ${printed(AUTHORED_SPAWN_Z)}) yaw 0`,
  );

  // `initialised` + `wasmLoaded` are the whole point of this gate: the bundled base64 WASM
  // (boot.ts's `wasmSource: "bundled"`) has to survive Vite's production bundling and
  // minification, which no `node` test can prove.
  expect(await readPhysics(page)()).toEqual({
    initialised: true,
    wasmLoaded: true,
    // One body per blockable prop plus the player capsule. WRLD-001 put the shipped pack's colliders
    // into this world and WRLD-003 grew the pack to 52 records (48 of them in the two built zones),
    // 51 of which are blockable (`prop.bus_stop.north_01` is `decoration`), so 52 bodies is the whole
    // world at boot. The number is pinned from the pack by `test/prop-collider-physics.test.ts`; this
    // line is the same claim through the real bundle. It used to read `bodyCount: 1` ("no colliders
    // yet", SMOKE-001 F-1).
    bodyCount: 52,
    stepHz: 60,
  });

  // The shell's promises: the boot screen is gone, the 07:399 screen is not, and the banner that
  // used to announce "this canvas paints nothing" stays hidden (RNDR-001b retired it, D-816 note 5).
  await expect(page.locator("#boot-screen")).toBeHidden();
  await expect(page.locator("#error-screen")).toBeHidden();
  await expect(page.locator("#stub-notice")).toBeHidden();

  // A canvas with a backing store is the weakest claim about a frame that is not a pixel diff, and
  // a pixel diff against a software GL driver is a flake factory. three.js sizes the drawing buffer
  // from the mount, so this at least proves the renderer really mounted.
  const buffer = await page.evaluate(() => {
    const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
    return { width: canvas?.width ?? 0, height: canvas?.height ?? 0 };
  });
  expect(buffer.width).toBeGreaterThan(0);
  expect(buffer.height).toBeGreaterThan(0);

  // DoD wants smoke evidence on the PR, so the artifact comes from the gate that proves it rather
  // than from a screenshot somebody took by hand.
  await test.info().attach("smoke-boot.png", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });

  expect(consoleErrors).toEqual([]);
});

test("the fixed loop drives simulation ticks and render frames separately", async ({ page }) => {
  await bootGame(page);

  // A window of exactly WINDOW_TICKS fixed steps, asked for from the loop's own counter. The
  // wall-clock window this replaces (`waitForTimeout(1_000)`, then assert on what the counters show)
  // is the same mistake the fall assertions made: tick throughput is what a machine can afford, so the
  // count over a second of wall clock is a fact about the runner. Measured over that old window on
  // this box: 59 ticks unloaded, 50 with the page rasterised at 3840×2160, and 42 / 35 / 20 across
  // three runs of the *same code* pinned to one core. Every floor drawn under the ceiling eventually
  // polices the machine — the old flat `> 30`, then `0.8 × min(60·s, 5·frames)` (failed at 42 against
  // 43), then `20 × seconds` (failed at 20 against 21). So the window asks the loop for sixty steps and
  // spends whatever seconds the hardware needs; `seconds` is reported below and never asserted.
  const before = await readClock(page);
  await waitForTicks(page, before.ticks + WINDOW_TICKS);
  const after = await readClock(page);

  const ticks = after.ticks - before.ticks;
  const frames = after.frames - before.frames;
  const seconds = (after.wallMs - before.wallMs) / 1000;

  // D-708's two halves, both exact. (1) Ticks and frames are separate counters: sixty fixed steps went
  // through, and at least one frame rendered alongside them. (2) The step cap: `fixed-loop.ts` grants a
  // frame at most MAX_STEPS_PER_FRAME steps and drops the rest of the backlog, so sixty steps cannot
  // arrive in fewer than twelve frames. Both counters come from single in-page reads that cannot
  // straddle a frame, and ticks only advance inside a frame callback, so this is a property of the loop
  // rather than of the machine — which is also why it is the half of the old `> 30` assertion that was
  // missing: nothing in the old test could catch a loop that accumulated without bound or stepped more
  // than its budget in one frame.
  expect(ticks).toBeGreaterThanOrEqual(WINDOW_TICKS);
  expect(frames).toBeGreaterThan(0);
  expect(ticks).toBeLessThanOrEqual(MAX_STEPS_PER_FRAME * frames);
  expect(after.lastFrameMs).toBeGreaterThan(0);
  expect((await readPhysics(page)()).stepHz).toBe(60);
  // Sim rate, reported rather than policed (finding F-1): a runner that spends four seconds on one
  // second of simulation is a perf question this gate does not own, and printing it keeps that question
  // visible instead of letting it hide inside a passing test. `console.warn` because the repo's lint
  // allows only warn/error on the console.
  console.warn(
    `Loop window: ${ticks} fixed steps over ${frames} frames in ${seconds.toFixed(2)} s — ` +
      `${(ticks / seconds).toFixed(1)} ticks/s, ${(seconds / (ticks * FIXED_STEP_S)).toFixed(2)}× slow motion`,
  );
});

test("Roger is simulated by real Rapier: gravity integrates on the fixed step, and the authored floor holds him", async ({ page }) => {
  await bootGame(page);

  // A window of FALL_TICKS fixed steps, so the assertion is the same simulation on a 60 fps box and
  // on a runner drawing 7 fps. What this replaced slept for 300 ms and demanded 0.5 m of fall, and
  // that is what turned CI red while Rapier was integrating correctly: the loop's backlog cap granted
  // the runner ~10 steps (0.32 m of fall) where an unloaded box delivers ~18 (1.10 m).
  //
  // The window runs on the probe rather than on Roger: WRLD-003 gave the plaza a floor, so the capsule
  // is no longer a falling body, and this half of the case is only about Rapier integrating a fixed step.
  await createProbe(page);
  const { from, to } = await advanceTicks(page, FALL_TICKS, PROBE_ENTITY_ID);
  const steps = expectFell(from, to, FALL_TICKS);

  // The exact oracle. Velocity is written once per fixed step and never interpolated, so n steps must
  // move vy by exactly gravity × dt × n — no frame rate in the expression, and no dependence on when
  // the window opened. Verified against CPU-throttled Chrome: −8.00001 m/s measured against −8.00000
  // for 20 steps at throttle rates 1×, 4×, 8× and 16×, the 8× one drawing 1.4 fps (SMOKE-002).
  const gain = velocityGain(steps);
  expect(Math.abs(to.vy - from.vy - gain)).toBeLessThanOrEqual(Math.abs(gain) * 0.01);

  // The metres are asserted alongside it, because a velocity-only oracle would pass a world whose body
  // integrates speed and never moves. Both numbers are reported, and so is the loop's dropped-tick
  // counter: on a slow runner it is what distinguishes a slow gate from a broken one.
  test.info().annotations.push({
    type: "note",
    description:
      `Gravity window: ${steps} fixed steps, ${(from.y - to.y).toFixed(3)} m of fall, ` +
      `vy ${from.vy.toFixed(2)} → ${to.vy.toFixed(2)} m/s, ` +
      `${to.droppedTicks} tick(s) dropped by the loop's backlog guard up to this point.`,
  });

  // WRLD-003 closes SMOKE-001 F-1: the north entrance has an authored floor slab, so what this case can
  // claim about Roger is the claim 08:435 makes — he spawns in that zone and something real holds him up.
  // Two reads FALL_TICKS apart: the second must sit at the capsule's resting height on the slab's top
  // face, and the first must already agree with it. That pair is what separates a contact from a body
  // that is merely moving slowly, and neither number depends on the frame rate — provided both reads land
  // after the capsule has stopped being pushed out of the slab it spawns inside, which is what the settle
  // anchor below is for (see `CONTAINMENT_SETTLE_TICKS`).
  await waitForTicks(page, CONTAINMENT_SETTLE_TICKS);
  const rest = await readPlayer(page);
  // The settle is a precondition of the window rather than a hope, so the case asserts it: `waitForTicks`
  // returns only at or after the anchor, and if that ever stops being true the pair must fail here, naming
  // the anchor, rather than as an unexplained drift against the bound below.
  expect(rest.ticks).toBeGreaterThanOrEqual(CONTAINMENT_SETTLE_TICKS);
  await waitForTicks(page, rest.ticks + FALL_TICKS);
  const resting = await readPlayer(page);

  expect(resting.y).toBeCloseTo(PLAYER_REST_Y, 2);
  expect(Math.abs(resting.vy)).toBeLessThan(0.05);
  expect(Math.abs(resting.y - rest.y)).toBeLessThan(1e-3);

  // The half the numbers above cannot express: he is held at the *authored* arrival, not merely held. Until
  // PLY-008 `boot` wrote the capsule centre at the middle of the map on tick 0 — six metres off this plan
  // coordinate — so a placement that resolved but never reached physics would still rest at the right
  // height on the right slab and fail here.
  expect(resting.x).toBeCloseTo(AUTHORED_SPAWN_X, 2);
  expect(resting.z).toBeCloseTo(AUTHORED_SPAWN_Z, 2);

  test.info().annotations.push({
    type: "note",
    description:
      `Containment: the capsule rests at (${resting.x.toFixed(6)}, y=${resting.y.toFixed(6)}, ` +
      `z=${resting.z.toFixed(6)}) on the authored north-entrance slab ` +
      `(expected y ${PLAYER_REST_Y.toFixed(3)} at authored spawn x/z ` +
      `${AUTHORED_SPAWN_X.toFixed(1)}/${AUTHORED_SPAWN_Z.toFixed(1)}), vy=${resting.vy.toFixed(6)} m/s; drift ` +
      `${Math.abs(resting.y - rest.y).toExponential(2)} m between tick ${rest.ticks} and tick ${resting.ticks}, ` +
      `both sampled after the ${CONTAINMENT_SETTLE_TICKS}-step settle.`,
  });

  // Flagged, not decided: every spawn point in this pack is authored on the y = 0 plane, which is also
  // each zone's `bounds.min.y`, while the floors stand 0.2 m tall *on* that plane (validate.ts's floor
  // probes sample 0.1 m up inside the slab for exactly that reason). So the capsule's first pose has its
  // bottom 0.2 m inside the slab, and Rapier's depenetration lifts it onto the surface — the measured
  // rest above is the resolved height, not the authored one. Whether the walking plane belongs to floor
  // authoring or to the spawn convention (spawn y = floor top) is Architecture's call, and is raised as an
  // open question on this PR rather than settled here.
});

test("the HUD is real DOM and mirrors simulation state off the bus", async ({ page }) => {
  await bootGame(page);

  // 07:435 puts the HUD in `#ui-root`, and `createDomSurface` is the only route packages/ui has to
  // the DOM — so this is the boundary holding in a browser, not just in a node test.
  await expect(page.locator("#ui-root .rbr2-hud")).toHaveCount(1);

  const heat = page.locator(".rbr2-hud__heat");
  await expect(heat).toHaveAttribute("data-heat", "0");
  await expect(page.locator(".rbr2-hud__pip.is-filled")).toHaveCount(0);
  const idleLabel = await heat.getAttribute("aria-label");

  // Heat enters through the system, never through the widget: the HUD may only display what came
  // off the bus (UI-001 Verification 1), so this also proves the bus is game-core's real one.
  await page.evaluate(() => globalThis.__rbr2__!.heat.addHeat(2, "smoke-001"));
  await expect(heat).toHaveAttribute("data-heat", "2");
  await expect(page.locator(".rbr2-hud__pip.is-filled")).toHaveCount(2);

  // Heat is never colour-only (06:140), so the words move with the pips. Asserted as a change rather
  // than against fixed copy, because the copy is hud-copy.ts's unit-test business.
  expect(await heat.getAttribute("aria-label")).not.toEqual(idleLabel);

  // `hud-mount.ts` patches rather than rebuilds, so a heat change must have gone through the
  // patcher more than once, on a tree that was never torn down.
  expect(await page.evaluate(() => globalThis.__rbr2__!.hud?.renderCount() ?? 0)).toBeGreaterThan(1);

  test.info().annotations.push({
    type: "note",
    description:
      "Score stays 0: no score system exists, so the widget has nothing true to display. PRNK-001 " +
      "XWR-1 owns points.base; 08:440 is half-covered until that lands.",
  });
});

test("the debug overlay carries backend and quality identity when asked for", async ({ page }) => {
  await bootGame(page, "?renderer=webgl2&debug=1");

  const overlay = page.locator("#debug-root");
  await expect(overlay).toBeVisible();
  const text = (await overlay.textContent()) ?? "";

  // 07:389's identity fields, printed by game-core's own `formatDebugOverlay`. On a machine with no
  // GPU this line is the acceptance record for which backend and which tier actually came up.
  expect(text).toMatch(/webgl2\/(high|medium|low)/);
  expect(text).toContain("physics: rapier");
  // `bodies` was 1 ("no colliders yet") until WRLD-001 built a fixed body for every blockable prop
  // record; `colliders:` is that packet's own segment. The first number is the physics world's — one
  // capsule plus the 51 blockable records — and the second pair is the pack's. VIS-003 moves the pack from
  // 52 records to 61 and the world not at all: its nine courtyard records are all `decoration`, so dressing
  // never becomes an obstacle (D-A02) and `bodies 52` is exactly where WRLD-001 left it.
  expect(text).toContain("bodies 52");
  expect(text).toContain("colliders: 51 of 61 props");
  expect(text).toMatch(/ticks \d+/);
});

test("the debug overlay can be switched off, and is on without being asked", async ({ page }) => {
  // `parseDevFlags` (apps/web/src/dev-flags.ts) defaults `showDebugDefault` to true — the panel is
  // the dev page's instrument, so it appears unless told otherwise. `?debug=0` is the off switch; a
  // save that recorded `settings.showDebugOverlay` would outrank the flag (07:131 step 4), and there
  // is no save in a fresh browser profile, which is what makes this deterministic here.
  await bootGame(page, "?renderer=webgl2&debug=0");

  await expect(page.locator("#debug-root")).toBeHidden();
  // Off means off, not empty: the boot record says the app came up, and the loop keeps ticking behind
  // a panel that stopped painting. `ticks` is polled rather than read once — `bootGame` returns the
  // moment `__rbr2__` exists, which on a loaded box is before the loop's first tick. A single read of
  // it lost that race on this test's third run, and a smoke gate with retries off cannot carry one.
  expect((await readReport(page)()).reached).toBe("loop-started");
  await expect
    .poll(() => page.evaluate(() => globalThis.__rbr2__!.loop!.stats.ticks), { timeout: 10_000 })
    .toBeGreaterThan(0);

  // The other direction, in the same test so the pair cannot drift apart: omitting the flag is not
  // the same as asking for off.
  await bootGame(page, "?renderer=webgl2");
  await expect(page.locator("#debug-root")).toBeVisible();
});

test("backquote toggles the debug panel, and the next page load obeys the save, not the flag", async ({
  page,
}) => {
  // CORE-003 / D-772, and TRUE-5 walked in a browser rather than asserted in a rig: press the key, the
  // panel goes away, reload, it stays away, and `?debug=1` no longer brings it back. `?renderer=webgl2`
  // with no `debug=` is the only honest starting point — the panel is up because the build defaulted it,
  // and the save has recorded nothing yet, which is the state the flag is allowed to decide.
  await bootGame(page, "?renderer=webgl2");

  const overlay = page.locator("#debug-root");
  await expect(overlay).toBeVisible();
  // `on` from a default and `on` from a setting are the same pixels, so the line names its source. Polled
  // because `bootGame` returns when `__rbr2__` exists, which is before the loop's first painted frame.
  await expect.poll(() => overlay.textContent()).toContain("debug: on (?debug=, unrecorded)");

  // Held and released across a tick boundary rather than `keyboard.press`: `pressed()` is
  // `current && !previous` (`packages/input/src/keyboard-mouse.ts:296`), so a key that goes down and up
  // between two `beginTick()`s was never held at a boundary and reports no edge at all. A real tap is
  // 50–150 ms against a 16.7 ms fixed step and cannot lose that race; `press()` sends down and up
  // back-to-back and loses it under a loaded runner — which is how this line was written.
  await page.keyboard.down("Backquote");
  await expect(overlay).toBeHidden();
  // Hidden, not blank: the panel keeps painting behind the `hidden` attribute, and one press has now
  // written the setting, which is what turns the bracketed word from the flag into the save.
  await expect.poll(() => overlay.textContent()).toContain("debug: off (save)");
  await expect
    .poll(() => page.evaluate(() => globalThis.__rbr2__!.save.current().settings.showDebugOverlay))
    .toBe(false);
  await page.keyboard.up("Backquote");

  // The reload is the claim: the envelope in storage, not the URL and not the in-memory flag, decides.
  // `main.ts:205`'s `beforeunload` runs the localStorage `setItem` synchronously, so the write has landed
  // by the time the navigation starts.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => globalThis.__rbr2__ !== undefined, null, { timeout: 45_000 });
  await expect(overlay).toBeHidden();
  await expect.poll(() => overlay.textContent()).toContain("debug: off (save)");

  // And the flag loses in the direction that used to win: a recorded `false` outranks `?debug=1`.
  await bootGame(page, "?renderer=webgl2&debug=1");
  await expect(overlay).toBeHidden();
  await expect.poll(() => overlay.textContent()).toContain("debug: off (save)");
});

test("a cutscene freezes the simulation, and a real click on the HUD skip button resumes it", async ({
  page,
}) => {
  await bootGame(page);

  // The event record is collected inside the page, off the real bus, so the sequence is not
  // inferred from DOM timing.
  await page.evaluate(() => {
    globalThis.__smokeEvents = [];
    for (const name of [
      "cutscene.requested",
      "cutscene.started",
      "cutscene.skipped",
      "cutscene.finished",
    ]) {
      globalThis.__rbr2__!.bus.on(name, () => globalThis.__smokeEvents.push(name));
    }
  });

  // The probe is falling before the cutscene, which makes its Y a freeze oracle that needs no
  // cooperation from the render layer: while the simulation is gated, Rapier cannot be stepped. Measured
  // in fixed steps rather than in a 250 ms sleep — see `advanceTicks`. (It is the probe and not Roger for
  // the same reason the gravity case uses it: WRLD-003's floors mean the capsule is no longer falling.)
  await createProbe(page);
  const falling = await advanceTicks(page, FALL_TICKS, PROBE_ENTITY_ID);
  expectFell(falling.from, falling.to, FALL_TICKS);

  // No in-game trigger exists for this beat — canon leaves the classroom trigger open (CUT-001
  // Note 6, XWR-4) — so the smoke requests it the only supported way left: `request()`, which lands
  // as `cutscene.requested` on the bus exactly as a trigger's emit would.
  await page.evaluate((id) => globalThis.__rbr2__!.cutscene.request(id), SHIPPED_CUTSCENE_ID);

  await expect(page.locator(".rbr2-hud")).toHaveAttribute("data-cutscene", SHIPPED_CUTSCENE_ID);
  await expect(page.locator(".rbr2-hud__skip")).toBeVisible();
  await page.waitForFunction(() => globalThis.__rbr2__!.cutscene.simulationPaused === true);

  // Re-arm before the freeze rather than after it: the teleport is not a gated system, so it lands while
  // the simulation is held, and the probe hangs at 40 m for the whole freeze. Hanging is the point — a
  // capsule asleep on the entrance slab would also hold its y through a freeze, and the equality below
  // would then prove nothing about the gate. (See `PROBE_REARM_Y` for why the original 12 m drop is not
  // enough to reach this point still falling.) The window measured after the skip re-arms again below.
  await rearmProbe(page);
  const frozenStart = await readPlayer(page, PROBE_ENTITY_ID);
  // The loop must demonstrably keep running while the simulation is gated — that is the only reason
  // the skip button is clickable mid-beat, since boot wraps the simulation entries and not the frame
  // (`apps/web/src/boot.ts`'s `createSimulationGate`). Waiting for ticks is what makes that proof real
  // instead of accidental: on a slow runner, the 500 ms sleep this replaced could straddle zero
  // frames, and "nothing moved" would then have proved nothing at all.
  await waitForTicks(page, frozenStart.ticks + FALL_TICKS);
  const frozenEnd = await readPlayer(page, PROBE_ENTITY_ID);

  expect(frozenEnd.ticks).toBeGreaterThan(frozenStart.ticks);
  // 07:238 "the game is paused (sim time frozen) while it plays". Asserted exactly, because a gated
  // system is never stepped at all — there is no interpolation to be lenient about.
  expect(Math.abs(frozenEnd.y - frozenStart.y)).toBeLessThan(1e-6);

  // A user click on the widget packages/ui built and wired at creation (hud-mount.ts →
  // state.requestSkip()), not a call into the manager. Playwright's own actionability check is part
  // of the assertion here: the button has to be visible and enabled to receive it.
  await page.locator(".rbr2-hud__button--skip").click();

  await expect(page.locator(".rbr2-hud__skip")).toBeHidden();
  await expect(page.locator(".rbr2-hud")).toHaveAttribute("data-cutscene", "");
  await page.waitForFunction(() => globalThis.__rbr2__!.cutscene.simulationPaused === false);

  expect(await page.evaluate(() => globalThis.__smokeEvents)).toEqual([
    "cutscene.requested",
    "cutscene.started",
    "cutscene.skipped",
  ]);

  // 08:441 "skips immediately": the world is running again on the other side of the click, and the
  // fall resumes on the fixed step — same probe, same oracle as the gravity case.
  //
  // Re-armed again, instead of spending the altitude the freeze left behind, because everything between
  // the click and this window is Playwright's own work — two locator assertions, a `waitForFunction`, an
  // `evaluate` — and it is measured in round trips while the loop keeps stepping a body from rest. Taking
  // the anchor immediately before the first sample is the SMOKE-002 rule applied to the window's start
  // rather than its length, the same correction `CONTAINMENT_SETTLE_TICKS` records on the containment
  // case. Nothing is given away: a simulation still gated after the skip would leave this teleport sitting
  // at 40 m, and `expectFell` goes red on a body that did not move.
  await rearmProbe(page);
  const resumed = await advanceTicks(page, FALL_TICKS, PROBE_ENTITY_ID);
  // A fall window only measures a fall while the body is in the air. Naming that precondition here turns
  // the next arithmetic mismatch into "the probe reached something", which is what it would mean.
  expect(resumed.to.y, `probe reached y=${resumed.to.y.toFixed(2)} mid-window — it found the floor`).toBeGreaterThan(
    MIN_AIRBORNE_Y,
  );
  expectFell(resumed.from, resumed.to, FALL_TICKS);
});
