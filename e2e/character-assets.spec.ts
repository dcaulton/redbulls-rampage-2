import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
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
 * The last two cases are about the page's own characters, which [PLY-005](../docs/packets/PLY-005.md) row 13
 * created: boot now hands the adapter one entity per bound character record, so the bound set is read from the
 * content pack here (`boundCharacterIds`) rather than hard-coded, and the served tree has to cover every one of
 * them. Case three asserts what the booted page fetches and builds for itself — the packet's manual step 2
 * without a hand-sent descriptor or a dev-only helper. Case four is its pair: with the character tree blocked,
 * every bound character is named in the report and on the panel, which is the half that lets case three assert
 * zero fallbacks at all (PAL-1's named risk is the fallback engaging silently). Still no pixels: that is
 * `RNDR-006`'s.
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

/**
 * The characters the booted page binds: the content pack's `playerCharacter` claim plus every record carrying a
 * `placement`, read from the same pack files the app reads.
 *
 * [PLY-005](../docs/packets/PLY-005.md) row 13 is what makes this derivable: boot's character entities now come
 * from the pack (`bootCharacters` in `apps/web/src/boot.ts`) rather than from a test hand-sending one
 * descriptor, so the spec reads the pack instead of hard-coding `char.roger` and guessing how many characters a
 * page load is entitled to fetch. It is a file read, not an app import — `e2e/**` stays outside the boundary.
 */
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
 * The characters the crowd wears: every record the pack tags `crowd`.
 *
 * [CRWD-001](../docs/packets/CRWD-001.md) SC-6 put this selection in `apps/web` (`crowdAssetIdFor` in
 * `renderer-setup.ts`), and this is its mirror read the same way the file reads `boundCharacterIds` — from the pack
 * files, not from the app, since `e2e/**` stays outside the composition root's boundary. It is needed here because a
 * booted page now *binds* the crowd-tagged record as well as the placed and player ones, and
 * `assets/characters/manifest.json` ships two bundles, not three: `char.generic_student` has no bytes
 * (`docs/packets/CRWD-001.md` **F-2**), so the students land on the named box fallback by design. Assertions about a
 * healthy page therefore allow crowd fallbacks and forbid anyone else's.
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
  const assetIds = manifest.assets.map((entry) => entry.id).sort();
  expect(assetIds).toEqual([
    "char.generic_hall_monitor",
    "char.roger",
  ]);
  // P5-8: the served tree and the bound set are the two halves of one claim. A placed record with no committed
  // asset is legal in the pack today (its Notes 4 reserve assetless records for the real pipeline) and would
  // draw a named fallback on the panel; this is the loud version of that. If it fires, either the pack gained a
  // character boot will bind or WRLD-005's committed asset set shrank.
  expect(assetIds, "every character boot binds has a committed asset").toEqual(boundCharacterIds());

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
  // `createMockRenderer`-shaped renderer never prints a confident zero).
  //
  // R5-5 measured `0 rigs · 0 instances` and pinned only the shape, because row 13 was open and the numbers
  // were expected to move. [PLY-005](../docs/packets/PLY-005.md) row 13 has now bound the record marked
  // `playerCharacter` and placed the one carrying a `placement`, so the honest numbers are the pack's bound
  // count, and they are asserted in the shell's own words — a looser pattern would survive the shell losing the
  // counts, which is the regression this line exists to catch. The count is both numbers because the two bound
  // records wear two distinct assets; case three pins that distinction.
  const bound = boundCharacterIds().length;
  const overlay = page.locator("#debug-root");
  await expect(overlay).toBeVisible();
  // Auto-retrying rather than a single read: the panel is rewritten every frame, and this is the segment
  // `characterOverlaySegment` appends last.
  await expect(overlay).toHaveText(
    new RegExp(`chars: ${String(bound)} rigs · ${String(bound)} instances`),
  );
  const text = (await overlay.textContent()) ?? "";
  // Every bound character's asset is committed and served — case one is the half that makes that true — so no
  // *bound* character should be claiming a fallback. CRWD-001 changed what "nothing" means: the hallway's students
  // wear the crowd-tagged record, whose bundle has never been produced (`docs/packets/CRWD-001.md` **F-2**), and the
  // packet's stop conditions sanction the named box fallback rather than a substitute body. So the exception is named
  // here instead of the list being assumed empty — red with a stranger's name in it is this line doing its job.
  const crowdAssets = crowdTaggedCharacterIds();
  const readFallbacks = () =>
    page.evaluate(
      () =>
        (
          (globalThis as unknown as { __rbr2__: { renderer: CharacterRendererHandle } }).__rbr2__.renderer
            .characterVisualReport?.()?.fallbacks ?? []
        ).map((entry) => ({ entityId: entry.entityId ?? "", assetId: entry.assetId })),
    );
  await expect
    .poll(async () => [...new Set((await readFallbacks()).map((entry) => entry.assetId))].sort(), {
      timeout: 30_000,
    })
    .toEqual(crowdAssets);
  for (const entry of await readFallbacks()) {
    // …and each one is a student, not a placed or player record that lost its bytes.
    expect(entry.entityId, JSON.stringify(entry)).toMatch(/^crowd\./);
  }

  test.info().annotations.push({
    type: "note",
    description: `Overlay segment: ${(text.match(/chars:[^|]*/) ?? ["(none)"])[0]?.trim() ?? "(none)"}`,
  });

  expect(errors).toEqual([]);
});

/**
 * The live adapter, as the page holds it.
 *
 * `__rbr2__.renderer` is the `GameHandle` getter in `apps/web/src/boot.ts`, which returns the *current* adapter
 * — the same one a D-714 rebuild would swap. Only the report is read here: since PLY-005 row 13 the page names
 * its own characters, so no spec calls `createOrUpdateEntity` any more. `characterVisualReport` deliberately is
 * not on `IRenderer` — it is a `ThreeRenderer` accessor the shell reads structurally, exactly as boot's own
 * character report does, so it is optional here too and a renderer without one reads as `null` rather than as a
 * failure.
 *
 * Read through a cast rather than `smoke.spec.ts`'s `declare global`: that declaration types the handle as the
 * slice *it* reads, and a second `var __rbr2__` in the same program would be a redeclaration, not a widening.
 */
interface CharacterRendererHandle {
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

test("a booted page fetches its own characters and builds every one from the served bytes", async ({
  page,
}) => {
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

  const readReport = () =>
    page.evaluate(
      () =>
        (globalThis as unknown as { __rbr2__: { renderer: CharacterRendererHandle } }).__rbr2__.renderer
          .characterVisualReport?.() ?? null,
    );

  // P5-8: this case used to open with `expect(assetRequests).toEqual([])` — "nothing asks for a character until
  // something names one" — which was only true while row 13 was undone, and continued by hand-sending a
  // `char.roger` descriptor through `__rbr2__.renderer`. Boot now names one entity per bound record
  // (`bootCharacters` in `apps/web/src/boot.ts`), so what is asserted is the page's own entitlement: each bound
  // character's `_body_base` glb and its `_binder` sidecar, and nothing else.
  // Each bound character's `_body_base` glb and its `_binder` sidecar, and nothing else — plus the crowd-tagged
  // record, which CRWD-001 binds for the students. `assets/characters/manifest.json` ships no bundle for it
  // (`docs/packets/CRWD-001.md` **F-2**), so those two urls answer with the SPA shell: the *request* is still the
  // page's own and belongs in this list, and the failed build is asserted as a named fallback below.
  const wanted = [...new Set([...boundCharacterIds(), ...crowdTaggedCharacterIds()])]
    .flatMap((assetId) => {
      const paths = assetPathsFor(assetId);
      return [paths.glb, paths.binder];
    })
    .sort();
  const bound = boundCharacterIds().length;

  // Polled, not slept: two fetches per character plus a glTF parse each, on a software GL stack. A timeout here
  // means the bytes are served (case one) and the loader or the rig did something with them wrong — exactly what
  // this case exists to catch.
  await expect
    .poll(() => [...new Set(assetRequests)].sort().join(","), { timeout: 30_000 })
    .toBe(wanted.join(","));

  await expect
    .poll(async () => (await readReport())?.instances ?? 0, { timeout: 30_000 })
    .toBe(bound);

  const report = await readReport();
  expect(report).not.toBeNull();
  // The two options `createRendererAdapter` is the only place in the repository that sets
  // (`createRendererAdapter` in `apps/web/src/renderer-setup.ts`), seen from the other side of a real mount.
  expect(report?.source, "the game's default character asset source is configured").toBe(true);
  expect(report?.placement, "apps/web asks for camera-rig placement").toBe("camera-rig");
  // One rig per bound character, because the two bound records wear two distinct assets. A third record wearing
  // an asset already in use would read here as fewer rigs than instances — the distinction the panel prints.
  expect(report?.rigInstanceCount, "one rig per distinct bound asset").toBe(bound);
  expect(report?.instances).toBe(bound);
  // Not `toEqual([])`: the students are bound too, and the bundle they were given has no bytes (**F-2**), so they
  // land on the named box fallback. What stays true, and what this line exists to catch, is that *nobody else* does.
  const crowdAssets = crowdTaggedCharacterIds();
  expect([...new Set((report?.fallbacks ?? []).map((entry) => entry.assetId))].sort()).toEqual(crowdAssets);
  for (const entry of report?.fallbacks ?? []) {
    expect(entry.entityId ?? "", JSON.stringify(entry)).toMatch(/^crowd\./);
  }

  // Exactly the files the assets are made of, in the layout the manifest names — the Network-panel half of the
  // packet's step 2, and the reason case one's byte check is not the whole story: that proves the urls answer,
  // this proves the loader is the thing that asked for them.
  expect([...new Set(assetRequests)].sort()).toEqual(wanted);

  // The same counts on the panel a human reads, in the shell's own words (`characterOverlaySegment` in
  // `apps/web/src/boot.ts`) — plural forms included, which is why this asserts the shell's string rather than a
  // looser pattern that would survive the shell's wording changing.
  await expect(page.locator("#debug-root")).toContainText(
    `chars: ${String(bound)} rigs · ${String(bound)} instances`,
  );

  test.info().annotations.push({
    type: "note",
    description:
      `Booted page, no hand-send: bound records ${boundCharacterIds().join(", ")}; report ` +
      `${String(report?.rigInstanceCount)} rigs / ${String(report?.instances)} instances / ` +
      `${String(report?.fallbacks.length ?? 0)} fallbacks; the page fetched ` +
      `${[...new Set(assetRequests)].sort().join(", ")}.`,
  });

  expect(errors).toEqual([]);
});

test("an unreachable character tree names every bound character instead of falling back silently", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    // The blocked requests are the intervention, not a regression. Chromium logs each aborted fetch as
    // "Failed to load resource: net::ERR_FAILED" with the url in the message's *location*, not its text, so the
    // filter reads the location. Everything else about this boot still has to be clean.
    if (message.type() === "error" && !message.location().url.includes(`${SERVED_BASE_URL}/`)) {
      errors.push(`console.error: ${message.text()} @ ${message.location().url}`);
    }
  });

  // The other half of why the case above may assert zero fallbacks at all: this is the load that produces them
  // (P5-8). PAL-1's named risk is the box fallback engaging *silently*, so the gate is that a page which cannot
  // reach the tree says so on the panel and in the report — naming the characters — while still booting to a
  // real frame.
  await page.route("**/assets/characters/**", (route) => void route.abort());

  await bootPinned(page);

  const readReport = () =>
    page.evaluate(
      () =>
        (globalThis as unknown as { __rbr2__: { renderer: CharacterRendererHandle } }).__rbr2__.renderer
          .characterVisualReport?.() ?? null,
    );

  // Distinct asset ids rather than one entry per fallback: with the crowd bound, several *entities* wear one record,
  // so the claim asserted is "every character the page binds is named" — the placed and player records plus the
  // crowd-tagged one (**F-2** is why the students are the ones with nothing to load).
  const namedAssets = [...new Set([...boundCharacterIds(), ...crowdTaggedCharacterIds()])].sort();
  await expect
    .poll(
      async () =>
        [...new Set((await readReport())?.fallbacks.map((entry) => entry.assetId) ?? [])].sort(),
      {
        timeout: 30_000,
      },
    )
    .toEqual(namedAssets);

  const report = await readReport();
  // Nothing was built: the box fallback draws the entity's descriptor, it does not produce rig instances.
  expect(report?.instances ?? 0, JSON.stringify(report ?? {})).toBe(0);
  for (const entry of report?.fallbacks ?? []) {
    // Named rather than swallowed. `reason` is the adapter's taxonomy and `detail` the sentence boot's
    // degradation line carries; which value a blocked url lands on is the deployment's business, being non-empty
    // is not.
    expect(entry.reason, JSON.stringify(entry)).not.toBe("");
    expect(entry.detail, JSON.stringify(entry)).not.toBe("");
  }

  // The panel says it too. The shell names the first fallback and counts the rest, so the arithmetic asserted here is
  // the segment's own: the count it prints, the one name it prints, and `+N more` for the remainder. It is *not*
  // `boundCharacterIds().length` any more, because with the crowd bound the number of entities that fell back is the
  // bound records plus one per live student — and students arrive and retire while this case runs.
  const segment =
    (((await page.locator("#debug-root").textContent()) ?? "").match(/chars:[^|]*/) ?? [""])[0] ?? "";
  const printed = /· (\d+) fallbacks \(/.exec(segment);
  expect(printed, `panel segment: ${segment}`).not.toBeNull();
  const printedCount = Number(printed?.[1] ?? "0");
  expect(printedCount, `panel segment: ${segment}`).toBeGreaterThanOrEqual(namedAssets.length);
  const namedOnPanel = namedAssets.filter((id) => segment.includes(id));
  expect(namedOnPanel, `the overlay names none of ${namedAssets.join(", ")}: ${segment}`).not.toHaveLength(0);
  expect(segment, `panel segment: ${segment}`).toContain(`+${String(printedCount - 1)} more`);

  expect(errors).toEqual([]);
});

