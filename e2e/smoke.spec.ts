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
 * What this does *not* cover, and why, is in `docs/packets/SMOKE-001.md`. In short: Roger cannot be
 * walked and no prank can be pulled from the page, because `packages/input` is a two-const stub and
 * boot's loop registers only physics and heat (`apps/web/src/boot.ts:547`). Where the packet's
 * original wording says "move" and "trigger a prank", the closest true thing is asserted instead
 * and the gap is annotated on the run, so it shows up in the report rather than being absent from it.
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
}

declare global {
  var __rbr2__: Rbr2Handle | undefined;
  var __smokeEvents: string[];
}

const PLAYER_ENTITY_ID = "player.roger";
const SHIPPED_CUTSCENE_ID = "cutscene.class_bored";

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
const readStats = (page: Page) => () =>
  page.evaluate(() => ({ ...globalThis.__rbr2__!.loop!.stats }));
const readPlayerY = (page: Page) => () =>
  page.evaluate((id) => globalThis.__rbr2__!.physics.world.getTransform(id).position.y, PLAYER_ENTITY_ID);

test("boots to a WebGL2 frame backed by a real Rapier world", async ({ page, consoleErrors }) => {
  await bootGame(page);

  const report = await readReport(page)();
  expect(report.reached).toBe("loop-started");
  expect(report.backend).toBe("webgl2");
  expect(["high", "medium", "low"]).toContain(report.qualityTier);
  expect(report.physicsWasmLoaded).toBe(true);

  // `initialised` + `wasmLoaded` are the whole point of this gate: the bundled base64 WASM
  // (boot.ts's `wasmSource: "bundled"`) has to survive Vite's production bundling and
  // minification, which no `node` test can prove.
  expect(await readPhysics(page)()).toEqual({
    initialised: true,
    wasmLoaded: true,
    // One body, and it is the player capsule. Reported as F-1 in the packet rather than papered
    // over: the zone blockout ships no colliders yet.
    bodyCount: 1,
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

  const stats = readStats(page);
  const before = await stats();
  await page.waitForTimeout(1_000);
  const after = await stats();

  // D-708: 60 fixed ticks per simulated second while render frames are whatever the machine draws.
  // One second of wall clock must therefore produce ~60 ticks; 30 tolerates a loaded CI box without
  // admitting a loop that ticks at frame rate.
  expect(after.ticks - before.ticks).toBeGreaterThan(30);
  expect(after.frames).toBeGreaterThan(before.frames);
  expect(after.lastFrameMs).toBeGreaterThan(0);
  expect((await readPhysics(page)()).stepHz).toBe(60);
});

test("Roger is simulated by real Rapier: gravity integrates on the fixed step", async ({ page }) => {
  await bootGame(page);

  const playerY = readPlayerY(page);
  const startY = await playerY();
  await page.waitForTimeout(300);
  const laterY = await playerY();

  // Gravity is DEFAULT_GRAVITY { x: 0, y: -24, z: 0 } (packages/shared/src/physics.ts), so 300 ms of
  // free fall is metres, not float noise. This is the first time anything in this repo has checked
  // that Rapier actually integrates — every earlier test read a mock's recorded call.
  expect(laterY).toBeLessThan(startY - 0.5);

  // Asserted as a finding, not encoded as correct: nothing in apps/web or the shipped content gives
  // the hallway blockout colliders, so the world holds exactly one body and the capsule falls
  // forever. docs/packets/SMOKE-001.md finding F-1 owes that to Map/Content (08:436).
  test.info().annotations.push({
    type: "issue",
    description:
      "The zone blockout carries no physics colliders (bodyCount 1 = the player capsule), so the " +
      "player free-falls through the floor indefinitely. 08:435-436 ('Roger spawns at north " +
      "entrance', 'one hallway zone streams') is not met by the real world yet. See SMOKE-001 F-1.",
  });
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
  expect(text).toContain("bodies 1");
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

  // The player is falling (previous test), which makes its Y a freeze oracle that needs no
  // cooperation from the render layer: while the simulation is gated, Rapier cannot be stepped.
  const playerY = readPlayerY(page);
  const fallingFrom = await playerY();
  await page.waitForTimeout(250);
  expect(await playerY()).toBeLessThan(fallingFrom - 0.2);

  // No in-game trigger exists for this beat — canon leaves the classroom trigger open (CUT-001
  // Note 6, XWR-4) — so the smoke requests it the only supported way left: `request()`, which lands
  // as `cutscene.requested` on the bus exactly as a trigger's emit would.
  await page.evaluate((id) => globalThis.__rbr2__!.cutscene.request(id), SHIPPED_CUTSCENE_ID);

  await expect(page.locator(".rbr2-hud")).toHaveAttribute("data-cutscene", SHIPPED_CUTSCENE_ID);
  await expect(page.locator(".rbr2-hud__skip")).toBeVisible();
  await page.waitForFunction(() => globalThis.__rbr2__!.cutscene.simulationPaused === true);

  const frozenStart = await playerY();
  const ticksAtFreeze = (await readStats(page)()).ticks;
  await page.waitForTimeout(500);
  const frozenEnd = await playerY();
  const ticksAfterFreeze = (await readStats(page)()).ticks;

  // 07:238 "the game is paused (sim time frozen) while it plays". Asserted exactly, because a gated
  // system is never stepped at all — there is no interpolation to be lenient about.
  expect(Math.abs(frozenEnd - frozenStart)).toBeLessThan(1e-6);
  // ...while the loop, the render path and the HUD stay live, which is the only reason the skip
  // button is clickable mid-beat: boot wraps the simulation entries, not the frame
  // (`apps/web/src/boot.ts`'s `createSimulationGate`).
  expect(ticksAfterFreeze).toBeGreaterThan(ticksAtFreeze);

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

  // 08:441 "skips immediately": the world is running again on the other side of the click.
  const resumedFrom = await playerY();
  await page.waitForTimeout(250);
  expect(await playerY()).toBeLessThan(resumedFrom - 0.2);
});
