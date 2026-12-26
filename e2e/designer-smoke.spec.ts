import { expect, test, type Page } from "@playwright/test";
import { DESIGNER_URL } from "../playwright.config";

/**
 * DSGN-003 / ALIVE-6 — **the designer paints, and says so with numbers.**
 *
 * D-766 (`docs/ws5/00_decisions.md`): a blank designer page has no cause an agent can guess at — a
 * thrown import, a rejected record fetch, a refused WebGL context and a canvas nobody ever attached
 * all look identical. So this gate does not look at pixels; it reads the page's own evidence, the same
 * four readings a human sees under the canvas:
 *
 *  - `__designer.diagnostics.frames > 0` — the one number D-766 says makes ALIVE-6 a gate instead of a
 *    habit. `window.__designer` is written on every painted frame and nowhere else, so waiting for it
 *    is waiting for a frame that actually reached the screen.
 *  - `schema` / `record` / `binder` — each `ok` only after the page (or the preview mount) *saw* that
 *    stage succeed: the schema compiled, the record came from the pack, charpipe built a model and the
 *    adapter loaded it. A stage that has not been reached prints `pending`; that is evidence too.
 *  - the turntable's degree readout, its reset and its ±15° steps, in degrees, against the wrap rule
 *    `preview.ts` pins.
 *  - a walk/run/crouch pose that survives frames and releases when clicked again.
 *
 * **The server is `vite dev`, and that is not a shortcut.** The page paints by POSTing its prefab to
 * `/__rbr2__/character-preview/build` (DSGN-002), a route charpipe can only be loaded into through the
 * dev server's `ssrLoadModule`; Vite 6's `PreviewServer` has none. See the second `webServer` entry in
 * [playwright.config.ts](../playwright.config.ts). The designer is dev-only, so the gate drives the
 * server its own witness (ALIVE-6's `pnpm dev` sitting) drives.
 *
 * The controls are found by `data-*` hooks rather than by label: `−15°` is spelled with U+2212, and a
 * selector a human cannot retype is a selector that rots (see `buildPreviewControls` in `main.ts`).
 * Those attributes exist for this file.
 */

/** The panel a stage prints. Mirrors `DiagnosticReading` (`src/diagnostics.ts`). */
interface DesignerReading {
  readonly stage: string;
  readonly state: "pending" | "ok" | "failed";
  readonly detail: string;
}

/** `window.__designer` as this gate reads it; mirrors `DesignerGlobal` in `src/main.ts`. */
interface DesignerHandle {
  readonly diagnostics: {
    readonly schema: DesignerReading;
    readonly record: DesignerReading;
    readonly binder: DesignerReading;
    readonly frames: number;
  };
  readonly turntable: { readonly yawDegrees: number; readonly spinning: boolean };
  readonly pose: { readonly id: string | null; readonly applied: boolean };
}

/** A boot that has not painted in this long is red, not slow: `charpipe` builds one small body. */
const FIRST_FRAME_MS = 45_000;

test.use({ baseURL: DESIGNER_URL });

/** The handle, or `null` before the preview has mounted — never a `page.evaluate` that throws. */
function readHandle(page: Page): Promise<DesignerHandle | null> {
  return page.evaluate(
    () => (window as unknown as { __designer?: DesignerHandle }).__designer ?? null,
  );
}

/**
 * Wait for a painted frame, then hand back the snapshot that frame wrote.
 *
 * `frames > 0` is ALIVE-6's proxy. A page whose canvas never got a context, whose record fetch 404'd
 * or whose import threw has no `__designer` at all, so this times out rather than passing on a `null`.
 */
async function paintedHandle(page: Page): Promise<DesignerHandle> {
  await page.waitForFunction(
    () => {
      const handle = (window as unknown as { __designer?: DesignerHandle }).__designer;
      return handle !== undefined && handle.diagnostics.frames > 0;
    },
    undefined,
    { timeout: FIRST_FRAME_MS },
  );
  const handle = await readHandle(page);
  if (handle === null) throw new Error("window.__designer disappeared between frames");
  return handle;
}

/** The degrees the turntable is showing: the readout under the canvas, as a person reads it. */
async function shownDegrees(page: Page): Promise<number> {
  const printed = (await page.locator(".tt-degrees").innerText()).trim();
  expect(printed).toMatch(/^\d+°$/);
  return Number(printed.slice(0, -1));
}


test("the designer paints a frame and every stage reports what it actually saw", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");
  const handle = await paintedHandle(page);

  // ALIVE-6, in one line: a frame reached the screen.
  expect(handle.diagnostics.frames).toBeGreaterThan(0);

  // The canvas is real, attached and sized — a zero-size canvas paints nothing.
  const size = await page.locator(".preview-canvas").evaluate((canvas: HTMLCanvasElement) => ({
    clientWidth: canvas.clientWidth,
    clientHeight: canvas.clientHeight,
    width: canvas.width,
    height: canvas.height,
  }));
  expect(size.clientWidth).toBeGreaterThan(0);
  expect(size.clientHeight).toBeGreaterThan(0);

  // `binder` is the stage that waits for the model: charpipe builds it, the adapter loads it, and only
  // then does the panel say `ok`. No stage on a healthy page is left `pending` or arrives `failed`.
  await expect
    .poll(async () => (await readHandle(page))?.diagnostics.binder.state, { timeout: FIRST_FRAME_MS })
    .toBe("ok");
  const painted = await paintedHandle(page);
  expect([
    painted.diagnostics.schema.state,
    painted.diagnostics.record.state,
    painted.diagnostics.binder.state,
  ]).toEqual(["ok", "ok", "ok"]);

  // The readings carry the facts they were earned with, not a mood: the schema names the compiled
  // document, and the record names the pack file it came from.
  expect(painted.diagnostics.schema.detail).toContain("char.schema.json compiled");
  expect(painted.diagnostics.record.detail).toContain(".json");

  // The panel and the status bar print those same readings — one authority, three readouts.
  const rows = await page.locator(".diagnostics li").allInnerTexts();
  expect(rows).toHaveLength(4);
  expect(rows[0]).toMatch(/^schema — ok · char\.schema\.json compiled/);
  expect(rows[1]).toMatch(/^record — ok · .+\.json/);
  expect(rows[2]).toMatch(/^binder — ok · charpipe built and the adapter loaded /);
  expect(rows[3]).toMatch(/^frames — ok · \d+ frame\(s\) painted$/);
  await expect(page.locator(".statusbar .evidence")).toHaveText(
    /^schema ok · record ok · binder ok · frames \d+$/,
  );

  // A thrown import is the first cause the panel exists to name, and it is the one a `frames` count
  // alone cannot distinguish from a slow start.
  expect(pageErrors).toEqual([]);

  // Evidence for a visible change (08:178): the panel a human would look at, attached to the run.
  await test.info().attach("designer panel", { body: await page.screenshot(), contentType: "image/png" });
});

test("the turntable resets to 0° and its ±15° steps land on exact, wrapped degrees", async ({ page }) => {
  await page.goto("/");
  const opened = await paintedHandle(page);

  // DSGN-002's idle spin is on at mount, which is why any explicit move pauses it: a readout that
  // keeps moving cannot be read, and two poses compared at 17° would not be compared at all.
  expect(opened.turntable.spinning).toBe(true);

  await page.locator(".preview-controls button[data-reset]").click();
  await expect.poll(async () => (await readHandle(page))?.turntable.yawDegrees, { timeout: 15_000 }).toBe(0);
  // The readout repaints inside the frame loop, not inside the click handler, so it is polled too.
  await expect.poll(async () => shownDegrees(page), { timeout: 15_000 }).toBe(0);
  // `spinning` is published in the same `onFrame` pass as the angle, so a read taken the instant the
  // click returns is still describing the frame painted *before* it. CI caught exactly that: the read
  // was `false` on a page that had resumed spinning one frame later.
  await expect
    .poll(async () => (await readHandle(page))?.turntable.spinning, { timeout: 15_000 })
    .toBe(false);

  const forward = page.locator('.preview-controls button[data-step="1"]');
  await forward.click();
  await expect.poll(async () => shownDegrees(page), { timeout: 15_000 }).toBe(15);
  await forward.click();
  await expect.poll(async () => shownDegrees(page), { timeout: 15_000 }).toBe(30);

  const back = page.locator('.preview-controls button[data-step="-1"]');
  await back.click();
  await expect.poll(async () => shownDegrees(page), { timeout: 15_000 }).toBe(15);
  await back.click();
  await expect.poll(async () => shownDegrees(page), { timeout: 15_000 }).toBe(0);

  // One more click the other way proves the wrap the readout promises rather than a clamp at zero:
  // 0 − 15 is 345°, not −15° and not 0°. `yawDegrees` is the same number the frame loop published.
  await back.click();
  await expect.poll(async () => shownDegrees(page), { timeout: 15_000 }).toBe(345);
  expect((await readHandle(page))?.turntable.yawDegrees).toBeCloseTo(345, 6);

  // The button that restarts the idle spin still works, and it is the only thing that does start it.
  // Both halves are polled for the reason finding 3 gives: `spinning` is `onFrame`'s reading, and the
  // angle it resumed from has to start moving rather than staying at the last chosen 345° — a button
  // that only relabelled itself would pass a flag assertion and leave the readout dead still.
  await page.locator(".preview-controls button[data-spin]").click();
  await expect
    .poll(async () => (await readHandle(page))?.turntable.spinning, { timeout: 15_000 })
    .toBe(true);
  await expect
    .poll(async () => (await readHandle(page))?.turntable.yawDegrees, { timeout: 15_000 })
    .not.toBe(345);
});

test("a held pose survives frames, and clicking its chip again releases it", async ({ page }) => {
  await page.goto("/");
  const opened = await paintedHandle(page);
  // Nothing is held until a chip is pressed.
  expect(opened.pose).toEqual({ id: null, applied: false });
  await expect(page.locator(".poses button[data-pose]")).toHaveCount(3);

  const run = page.locator('.poses button[data-pose="run"]');
  await run.click();
  // `applied` is the observation that matters: the rig actually took the pose, not merely that the
  // chip is lit. A model that never loaded leaves the id set and `applied` false — the distinction
  // `preview.ts`'s stats exist to keep, and the one a chip-only assertion would miss.
  await expect
    .poll(async () => (await readHandle(page))?.pose.applied, { timeout: FIRST_FRAME_MS })
    .toBe(true);
  expect((await readHandle(page))?.pose.id).toBe("run");
  await expect(run).toHaveAttribute("aria-pressed", "true");

  // Still held after more frames: a pose applied once and dropped on the next rebuild is the bug this
  // case is for, and the frame loop republishing `__designer` is what makes the second read a frame.
  const before = (await readHandle(page))?.diagnostics.frames ?? 0;
  await page.waitForFunction(
    (count) => {
      const handle = (window as unknown as { __designer?: DesignerHandle }).__designer;
      return handle !== undefined && handle.diagnostics.frames > count;
    },
    before,
    { timeout: 15_000 },
  );
  expect((await readHandle(page))?.pose).toEqual({ id: "run", applied: true });

  // A chip is a toggle: the only way out of a hold is the same chip.
  await run.click();
  await expect.poll(async () => (await readHandle(page))?.pose.id, { timeout: 15_000 }).toBeNull();
  expect((await readHandle(page))?.pose.applied).toBe(false);
  await expect(run).toHaveAttribute("aria-pressed", "false");
});
