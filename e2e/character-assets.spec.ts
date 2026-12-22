import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * RNDR-005 — the committed character tree is reachable *through the app's own base url*, in a browser, and
 * the shell says out loud what it is drawing.
 *
 * WRLD-005 served the tree and closed with note N5 (`docs/packets/WRLD-005.md:371-373`): "Nothing here proves
 * the served bytes are reachable through the app's own base url in a browser … The first caller should re-run
 * the five-url check in-page with **F-3**'s byte-length oracle, rather than treating V-3 as a permanent
 * guarantee." This file is that caller. `test/character-assets-serve-consistency.test.ts` proves the committed
 * tree and the served tree are the same bytes in the same shapes; only a browser can prove the url the
 * renderer builds — `characterAssetPaths()` joined onto `CHARACTER_ASSET_BASE_URL` by
 * `apps/web/src/renderer-setup.ts` — actually resolves against the built app.
 *
 * **The oracle is byte length, never `response.ok()`** — WRLD-005 **F-3**. The preview server answers an
 * unknown path with `200` and the SPA shell, so `ok()` is true for a character asset that does not exist. What
 * separates a body from a shell is its size (and, below, its bytes), which is also why the expected values are
 * read from the committed root `assets/characters/` tree rather than hardcoded: the same files, both sides of
 * the sync `pnpm assets:sync` performs before `pnpm build`.
 *
 * The second case is R5-5's half: PAL-1's named risk is "removing the asset source, or the fallback engaging
 * silently", and the answer is the `chars:` segment on the debug overlay. `?renderer=webgl2&quality=low` is
 * D-736's/D-738's pinning — authoritative backend, off the default quality tier — and the assertions stay
 * structural: this gate runs the host's Chrome on software WebGL2 (`e2e/README.md`), and "Roger is visible" is
 * `RNDR-006`'s pixel claim, not this one's.
 *
 * The third case joins the two: it hands the live adapter a `char.roger` descriptor through `__rbr2__.renderer`
 * — the packet's manual step 2, which it allowed a dev-only helper for — and asserts the served bytes came back
 * as one rig instance with zero fallbacks, two requests, and the counts on the panel. Still no pixels: that is
 * `RNDR-006`'s, and it needs the entity-to-asset binding `PLY-005` owns.
 */

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
/** The committed source tree — the only copy an author edits (D-736), and the byte oracle for every url. */
const COMMITTED_ROOT = join(REPO_ROOT, "assets", "characters");
/** `CHARACTER_ASSET_BASE_URL` in `apps/web/src/renderer-setup.ts`, restated (see `assetPathsFor`). */
const SERVED_BASE_URL = "/assets/characters";

/** The slice of `assets/characters/manifest.json` this file needs. */
interface AssetManifest {
  readonly assets: readonly { readonly id: string; readonly path: string }[];
}

/**
 * `char.<name>` to `<name>/<name>_body_base.glb` and `<name>/<name>_binder.json`.
 *
 * Restated rather than imported for the same reason `test/character-assets-serve-consistency.test.ts:121`
 * restates it: `e2e/**` is not admitted past the composition root's boundary, so it may not reach
 * `characterAssetPaths` in `packages/render-three`. The drift this causes is the useful kind — change the
 * layout at source and the urls below stop matching the files, which is the red this gate wants.
 */
function assetPathsFor(assetId: string): { readonly glb: string; readonly binder: string } {
  const base = assetId.replace(/^char\./, "");
  return { glb: `${base}/${base}_body_base.glb`, binder: `${base}/${base}_binder.json` };
}

const manifest = JSON.parse(
  readFileSync(join(COMMITTED_ROOT, "manifest.json"), "utf8"),
) as AssetManifest;

/** One served url and the committed file it has to answer with, byte for byte. */
interface ServedAsset {
  readonly url: string;
  readonly committedPath: string;
  readonly bytes: Buffer;
}

/**
 * Every url a booted page's character loader can ask for, plus the manifest itself.
 *
 * Derived from the manifest, so a third asset joins the check without an edit here — and `manifest.assets`
 * being non-empty is asserted in the test rather than assumed, because an empty list would turn this file into
 * a gate that passes on nothing.
 */
function servedAssets(): ServedAsset[] {
  const entries: { url: string; committedPath: string }[] = [
    {
      url: `${SERVED_BASE_URL}/manifest.json`,
      committedPath: join(COMMITTED_ROOT, "manifest.json"),
    },
  ];
  for (const entry of manifest.assets) {
    const paths = assetPathsFor(entry.id);
    // The body is the url `httpCharacterAssetSource` asks for first and the binder second
    // (`fetchCharacter` in `gltf-character.ts`); a 404 on either answers `null` — the box fallback.
    entries.push(
      { url: `${SERVED_BASE_URL}/${paths.glb}`, committedPath: join(COMMITTED_ROOT, paths.glb) },
      {
        url: `${SERVED_BASE_URL}/${paths.binder}`,
        committedPath: join(COMMITTED_ROOT, paths.binder),
      },
    );
  }
  return entries.map((entry) => ({ ...entry, bytes: readFileSync(entry.committedPath) }));
}

/** The boot the overlay assertion runs against: authoritative WebGL2, pinned quality, panel on. */
async function bootPinned(page: Page): Promise<void> {
  await page.goto("/?renderer=webgl2&quality=low&debug=1", { waitUntil: "domcontentloaded" });
  // Same two-stage wait as `bootGame` in `smoke.spec.ts`: a fatal screen is named as one rather than left to
  // time out, and `__rbr2__` — not the panel — is the thing that says the app is up. An earlier revision of
  // this file waited on `#debug-root` alone and read `__rbr2__` as `undefined`: the panel is written from the
  // frame pump, which the loop can start before `main.ts` publishes the handle.
  await page.waitForFunction(
    () =>
      (globalThis as unknown as { __rbr2__?: unknown }).__rbr2__ !== undefined ||
      document.getElementById("error-screen")?.hidden === false,
    null,
    { timeout: 45_000 },
  );
  const fatal = await page.evaluate(
    () => document.getElementById("error-screen")?.hidden === false,
  );
  expect(fatal, "fatal boot screen at ?renderer=webgl2&quality=low&debug=1").toBe(false);
  // The panel is written per rendered frame, so text in it is also the proof that frames ran with the real
  // renderer mounted — which is what makes the segment below the adapter's answer rather than a DOM leftover.
  await page.waitForFunction(
    () => (document.getElementById("debug-root")?.textContent ?? "").length > 0,
    null,
    { timeout: 30_000 },
  );
}

test("every committed character file answers at the app's own base url, byte for byte", async ({
  page,
}) => {
  // A gate that walks an empty manifest proves nothing, so the tree under test is pinned to the known two.
  expect(manifest.assets.map((entry) => entry.id).sort()).toEqual([
    "char.generic_hall_monitor",
    "char.roger",
  ]);

  // One navigation puts the page on the origin every url below is resolved against; nothing is rendered.
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const checked: string[] = [];
  for (const asset of servedAssets()) {
    const response = await page.request.get(asset.url);
    const served = await response.body();
    // F-3: `ok()` is not the oracle — an unknown url answers 200 with the SPA shell. The packet's oracle is
    // length, asserted first so the failure names the url; the bytes are compared too, because a document of
    // the same length would otherwise pass and it costs nothing.
    expect(
      served.byteLength,
      `${asset.url} served ${String(served.byteLength)} bytes, not the committed ` +
        `${String(asset.bytes.byteLength)} of ${asset.committedPath.replace(REPO_ROOT, "")}`,
    ).toBe(asset.bytes.byteLength);
    expect(served.equals(asset.bytes), `${asset.url} is not the committed file`).toBe(true);
    // And the magic number is the belt to those braces: a `.glb` that came back as HTML is the shell even if a
    // future index.html happened to share a length with Roger's body.
    if (asset.url.endsWith(".glb")) {
      expect(served.subarray(0, 4).toString("ascii"), `${asset.url} is not a glTF binary`).toBe("glTF");
    }
    checked.push(asset.url);
  }
  // Five urls today — manifest, two bodies, two binders — the same five WRLD-005's V-3 counted by hand.
  expect(checked).toHaveLength(5);
  test.info().annotations.push({
    type: "note",
    description:
      `Fetched ${String(checked.length)} character-asset urls under ${SERVED_BASE_URL} and compared each ` +
      `against the committed root: ${checked.join(", ")}.`,
  });
});

test("a booted page names its character visuals on the debug overlay, at the pinned tier", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
  });

  await bootPinned(page);

  // The boot record's own answer rather than a guess: D-738 pins backend and quality tier, so this is not
  // measured against whatever the capability probe on this machine happens to satisfy.
  const report = await page.evaluate(
    () =>
      (
        globalThis as unknown as {
          __rbr2__?: { report: { reached: string; backend: string; qualityTier: string } };
        }
      ).__rbr2__?.report,
  );
  expect(report?.reached).toBe("loop-started");
  expect(report?.backend).toBe("webgl2");
  expect(report?.qualityTier).toBe("low");

  // R5-5: the segment is there, and the numbers in it are the renderer's — `characterVisualReport()` is the
  // only thing that writes them, and boot suppresses the segment when a renderer cannot answer (so a
  // `createMockRenderer`-shaped renderer never prints a confident zero). PLY-005, row 13, has not bound
  // `char.roger` to the player entity yet, so today's honest counts are zeros: the shape is the assertion, and
  // `RNDR-006` owns the pixel claim.
  const overlay = page.locator("#debug-root");
  await expect(overlay).toBeVisible();
  // Auto-retrying rather than a single read: the panel is rewritten every frame, and this is the segment
  // `characterOverlaySegment` appends last.
  await expect(overlay).toHaveText(/chars: \d+ rigs · \d+ instances/);
  const text = (await overlay.textContent()) ?? "";
  // No `char.*` entity has been sent, so nothing should be claiming a fallback. Red here with a name in it is
  // the named-fallback path working — read which asset, then whether it was served.
  expect(text).not.toContain("fallback");

  test.info().annotations.push({
    type: "note",
    description: `Overlay segment: ${(text.match(/chars:[^|]*/) ?? ["(none)"])[0]?.trim() ?? "(none)"}`,
  });

  expect(errors).toEqual([]);
});

/**
 * The live adapter, as the page holds it.
 *
 * `__rbr2__.renderer` is the `GameHandle` getter (`apps/web/src/boot.ts:1106`), which returns the *current*
 * adapter — the same one a D-714 rebuild would swap. `createOrUpdateEntity` is on `IRenderer`
 * (`packages/shared/src/renderer.ts:308`); `characterVisualReport` deliberately is not — it is a
 * `ThreeRenderer` accessor the shell reads structurally, exactly as boot's own character report does, so it is
 * optional here too and a renderer without one reads as `null` rather than as a failure.
 *
 * Read through a cast rather than `smoke.spec.ts`'s `declare global`: that declaration types the handle as the
 * slice *it* reads, and a second `var __rbr2__` in the same program would be a redeclaration, not a widening.
 */
interface CharacterRendererHandle {
  createOrUpdateEntity(entity: {
    readonly entityId: string;
    readonly primitive: { readonly kind: "mesh"; readonly meshId: string };
    readonly transform: {
      readonly position: { readonly x: number; readonly y: number; readonly z: number };
      readonly rotation: { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
    };
  }): void;
  characterVisualReport?(): {
    readonly source: boolean;
    readonly placement: string;
    readonly instances: number;
    readonly rigInstanceCount: number;
    readonly fallbacks: readonly {
      readonly entityId: string | null;
      readonly assetId: string;
      readonly reason: string;
      readonly detail: string;
    }[];
  };
}

test("a hand-sent char.roger becomes a rig instance built from the served bytes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
  });

  // The page's own requests under the character base url. `page.request` in the first case is a separate
  // context and never appears here, so this count is the app's loader and nothing else.
  const assetRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith(`${SERVED_BASE_URL}/`)) assetRequests.push(path.slice(SERVED_BASE_URL.length + 1));
  });

  await bootPinned(page);
  // Nothing asks for a character until something names one: the tree is served, not prefetched. This is also
  // the record that the counts below start at zero rather than at whatever a warm cache fetched earlier.
  expect(assetRequests).toEqual([]);

  // Manual step 2 of the packet, without a dev-only helper: the descriptor `characterAssetIdOf`
  // (`packages/render-three/src/entity-visuals.ts:112`) recognises as a character is a `mesh` primitive whose
  // `meshId` carries the `char.` prefix, so this is the whole of what the renderer needs — no content record,
  // and no standing on `PLY-005`'s row-13 job of binding the asset to the player entity.
  await page.evaluate(() => {
    const handle = (globalThis as unknown as { __rbr2__: { renderer: CharacterRendererHandle } }).__rbr2__;
    handle.renderer.createOrUpdateEntity({
      entityId: "char.roger",
      primitive: { kind: "mesh", meshId: "char.roger" },
      transform: { position: { x: 0, y: 1, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
    });
  });

  const readReport = () =>
    page.evaluate(
      () =>
        (globalThis as unknown as { __rbr2__: { renderer: CharacterRendererHandle } }).__rbr2__.renderer
          .characterVisualReport?.() ?? null,
    );


  // Polled, not slept: the load is two fetches plus a glTF parse on a software GL stack, and the number that
  // matters is the renderer's own. A timeout here means the bytes arrived (case one) and the loader or the rig
  // did something with them wrong, which is exactly what this case exists to catch.
  await expect
    .poll(async () => (await readReport())?.instances ?? 0, { timeout: 30_000 })
    .toBe(1);

  const report = await readReport();
  expect(report).not.toBeNull();
  // The two options `createRendererAdapter` is the only place in the repository that sets
  // (`apps/web/src/renderer-setup.ts:246-247`), seen from the other side of a real mount.
  expect(report?.source, "the game's default character asset source is configured").toBe(true);
  expect(report?.placement, "apps/web asks for camera-rig placement").toBe("camera-rig");
  expect(report?.rigInstanceCount, "the instance hangs off the rig anchor, not entityRoot").toBe(1);
  expect(report?.instances).toBe(1);
  expect(report?.fallbacks, JSON.stringify(report?.fallbacks ?? [])).toEqual([]);

  // Exactly the two files the asset is made of, in the layout the manifest names — the Network-panel half of
  // the packet's step 2, and the reason case one's byte check is not the whole story: that proves the urls
  // answer, this proves the loader is the thing that asked for them.
  expect([...new Set(assetRequests)].sort()).toEqual([
    "roger/roger_binder.json",
    "roger/roger_body_base.glb",
  ]);

  // The same counts on the panel a human reads, in the shell's own words (`characterOverlaySegment`,
  // `apps/web/src/boot.ts:1021`) — singular forms included, which is why this asserts the shell's string
  // rather than a looser pattern that would survive the shell's wording changing.
  await expect(page.locator("#debug-root")).toContainText("chars: 1 rig · 1 instance");

  test.info().annotations.push({
    type: "note",
    description:
      `Hand-sent char.roger through __rbr2__.renderer.createOrUpdateEntity: report ` +
      `${String(report?.rigInstanceCount)} rig instance of ${String(report?.instances)}, ` +
      `${String(report?.fallbacks.length ?? 0)} fallbacks; the page fetched ${assetRequests.join(", ")}.`,
  });

  expect(errors).toEqual([]);
});

