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
 * files, not from the app, since `e2e/**` stays outside the composition root's boundary.
 *
 * CRWD-002 (D-761, CR-5-5) changed what the answer *is*: three records — `char.generic_student_a|b|c` — where
 * CRWD-001 had one, each with its own committed bundle in `assets/characters/manifest.json`. That is the difference
 * between this set being the list of page characters that fall back (its **F-2**: one crowd record, no bytes) and
 * being the closed pool the live students are allowed to wear: here it is the second, and case three uses it as the
 * upper bound on what a booted page may fetch. `char.generic_student` deliberately carries no `crowd` tag — it keeps
 * the wide variation menu for menu/content callers and shares the authority body, so the renderer never binds it.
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
  // A gate that walks an empty manifest proves nothing, so the tree under test is pinned to the known five: the
  // player, the shared authority body, and the three crowd bodies CRWD-002 (D-761, CR-5-5) authored.
  const assetIds = manifest.assets.map((entry) => entry.id).sort();
  expect(assetIds).toEqual([
    "char.generic_hall_monitor",
    "char.generic_student_a",
    "char.generic_student_b",
    "char.generic_student_c",
    "char.roger",
  ]);
  // P5-8's claim, with CRWD-002's second term: the served tree covers every character boot binds — a placed record
  // with no committed asset is legal in the pack today (its Notes 4 reserve assetless records for the real pipeline)
  // and would draw a named fallback on the panel — and everything the tree carries *beyond* the bound set is a crowd
  // body. A sixth committed asset that is neither would be named here rather than discovered in a browser.
  const bound = boundCharacterIds();
  expect(assetIds.filter((id) => bound.includes(id)), "every character boot binds has a committed asset").toEqual(
    bound,
  );
  expect(
    assetIds.filter((id) => !bound.includes(id)),
    "the only committed assets boot does not bind are the crowd's bodies",
  ).toEqual(crowdTaggedCharacterIds());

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
  // Eleven urls today — the manifest plus a body and a binder for each of the five committed assets. WRLD-005's V-3
  // counted five by hand; the three crowd bodies CRWD-002 committed are what took it to eleven.
  expect(checked).toHaveLength(11);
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
  // `playerCharacter` and placed the one carrying a `placement`, and CRWD-002 (D-761, CR-5-5) added the third term:
  // the students on the route are renderer entities, each wearing one of `char.generic_student_a|b|c`, arriving
  // across D-749's window while this case runs. So the honest numbers are the bound count *plus whoever is walking*,
  // read off the page — `GameHandle.crowd` is published for exactly that (`apps/web/src/boot.ts:183-190`) — and they
  // are asserted in the shell's own words, because a looser pattern would survive the shell losing the counts, which
  // is the regression this line exists to catch.
  const boundAssets = boundCharacterIds();
  const crowdAssets = crowdTaggedCharacterIds();
  const overlay = page.locator("#debug-root");
  await expect(overlay).toBeVisible();
  // Auto-retrying rather than a single read: the panel is rewritten every frame, and this is the segment
  // `characterOverlaySegment` appends last. Panel, report and crowd are read in one tick — see
  // {@link readCharacterState} — so a student admitted mid-check moves all three together instead of looking like a
  // panel that miscounts.
  await expect
    .poll(async () => visualVerdict(await readCharacterState(page), boundAssets, crowdAssets), {
      timeout: 30_000,
    })
    .toBe(HEALTHY);
  const state = await readCharacterState(page);
  // The crowd is walking, and it is walking in the bodies CRWD-002 authored — not the shared authority body, and not
  // `char.generic_student`, which keeps the wide-menu role and is never bound by the renderer. The verdict above
  // required both clauses; these two lines are the version that names the bodies it actually saw.
  expect(state.bodies.length, `live crowd bodies: ${state.bodies.join(", ") || "(none)"}`).toBeGreaterThan(0);
  for (const body of state.bodies) {
    expect(crowdAssets, `the page is wearing a body outside the crowd pool: ${body}`).toContain(body);
  }
  // Every character this page holds has committed bytes behind it — case one is the half that makes that true — so a
  // healthy page names *nobody*. CRWD-001's sanctioned exception (its **F-2**: one crowd record, no bundle) is the
  // gap CRWD-002 closed, so a fallback anywhere in this list is a regression, whoever it names.
  expect(state.report?.fallbacks ?? [], JSON.stringify(state.report ?? {})).toEqual([]);

  test.info().annotations.push({
    type: "note",
    description:
      `Overlay segment: ${state.overlayChars || "(none)"} · live crowd bodies: ` +
      `${state.bodies.join(", ") || "(none)"}`,
  });

  expect(errors).toEqual([]);
});

/**
 * The character visuals the live adapter holds, as it reports them.
 *
 * `characterVisualReport` deliberately is not on `IRenderer` — it is a `ThreeRenderer` accessor the shell reads
 * structurally, exactly as boot's own character report does, so it is optional here too and a renderer without one
 * reads as `null` rather than as a failure.
 */
interface CharacterVisualReport {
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
}

/**
 * The page's own view of its characters: the live adapter, and the crowd.
 *
 * Both are on the `GameHandle` that `apps/web/src/boot.ts` publishes — the renderer is the *current* adapter, the
 * same one a D-714 rebuild would swap (`boot.ts:145` behind the getter at `:1851`), and `crowd` is the `CrowdSystem`
 * boot registers on the fixed loop (`boot.ts:190`), which is also the object the `crowd:` overlay is built from. Since
 * CRWD-002 the crowd is the reason the renderer's counts are not the pack's counts, so a page-character gate that
 * reads one without the other is reading a moving target. Only reads happen here: since PLY-005 row 13 the page names
 * its own characters, so no spec calls `createOrUpdateEntity` any more.
 *
 * The crowd is read through `snapshot()` rather than a per-entity lookup: `CrowdSystem` offers `snapshot()`,
 * `entityIds()` and `setActive()` (`packages/game-core/src/crowd/crowd-system.ts:153-160`), and the member record
 * carries the body the zone's seed dealt that student directly, as `bodyAssetId` (`:92`). The renderer's entity table
 * is not where the seed lives, and reading bodies off visuals would make this check agree with the thing it audits.
 *
 * Read through a cast rather than `smoke.spec.ts`'s `declare global`: that declaration types the handle as the
 * slice *it* reads, and a second `var __rbr2__` in the same program would be a redeclaration, not a widening.
 */
interface CharacterPageHandle {
  characterVisualReport?(): CharacterVisualReport | undefined;
  crowd?: {
    snapshot(): {
      readonly members: readonly { readonly id: string; readonly bodyAssetId: string | null }[];
    };
  };
}

/** What one tick of the page says about its characters. */
interface PageCharacterState {
  /** The adapter's own counts, or `null` when it cannot answer. */
  readonly report: CharacterVisualReport | null;
  /** The body every live crowd member is wearing, in member order — repeats kept, since they are the point. */
  readonly bodies: readonly string[];
  /** The `chars:` segment of the `?debug=1` overlay, trimmed. */
  readonly overlayChars: string;
}

/**
 * The panel, the adapter's report and the live crowd, read in one tick of the page.
 *
 * CRWD-002 made those three move together: students are admitted over D-749's window, so a case that read the
 * overlay in one call and the report in another was comparing two different crowds. One `evaluate` reads all three,
 * and the crowd half is `snapshot().members` — one entry per student currently walking, in member order, each
 * carrying the body the zone's seed dealt it (`crowd-system.ts:85-92`). Members whose body is `null` — a pack with
 * no crowd-tagged record — are dropped, since the shell renders those with the pack's head rather than a body.
 */
function readCharacterState(page: Page): Promise<PageCharacterState> {
  return page.evaluate(() => {
    const handle = (
      globalThis as unknown as {
        __rbr2__?: { renderer?: CharacterPageHandle; crowd?: CharacterPageHandle["crowd"] };
      }
    ).__rbr2__;
    const panel = document.querySelector("#debug-root")?.textContent ?? "";
    return {
      report: handle?.renderer?.characterVisualReport?.() ?? null,
      bodies: (handle?.crowd?.snapshot().members ?? [])
        .map((member) => member.bodyAssetId)
        .filter((bodyAssetId): bodyAssetId is string => typeof bodyAssetId === "string"),
      overlayChars: /chars:[^|]*/.exec(panel)?.[0]?.trim() ?? "",
    };
  });
}

/** What {@link visualVerdict} returns when the panel, the report and the crowd agree. */
const HEALTHY = "healthy";

/**
 * The character visuals a healthy page holds: one instance per bound record plus one per live student, and the same
 * number riding the camera rig.
 *
 * Two counts, not one, because the panel prints two (`characterOverlaySegment` in `apps/web/src/boot.ts` prints
 * `rigInstanceCount` as "rigs" and `instances` as "instances") even though both count *instances* — the first the ones
 * attached to the rig anchor, the second every character in the scene graph. Under the camera-rig placement this app
 * configures, which row 13's own case asserts from the report, every character is attached and the two agree.
 *
 * CRWD-002 (D-761, CR-5-5) is why the total is no longer the pack's own count of bound records: the crowd pool is
 * three bodies and students draw from it, but a shared body saves geometry and draw calls, not attachments. That is
 * why `crowdBodies` is one entry per live member here rather than a set, and why the distinct-asset claim belongs to
 * `characterAssetStats().assets` and to `crowd-variant-visuals.test.ts`, not to this count. The bound ids are asset
 * ids — no pack record overrides `assetId`, and case one pins the bound set to the manifest's ids, which is what makes
 * counting them as assets honest.
 */
function expectedVisualCounts(
  boundAssetIds: readonly string[],
  crowdBodies: readonly string[],
): { rigs: number; instances: number } {
  const characters = boundAssetIds.length + crowdBodies.length;
  return { rigs: characters, instances: characters };
}

/**
 * Whether one tick of the page tells a consistent story about its characters — `HEALTHY`, or the sentence naming
 * which of its authorities disagreed.
 *
 * A verdict string rather than a boolean, so a timing-out poll says *what* moved — the panel's counts, the adapter's
 * counts, a body outside the crowd pool, a crowd that never arrived, a fallback nobody was owed — rather than
 * printing two snapshots of a crowd that was never meant to be pinned as a fixed set.
 */
function visualVerdict(
  state: PageCharacterState,
  boundAssetIds: readonly string[],
  crowdAssetIds: readonly string[],
): string {
  if (state.report === null) {
    return "the renderer answered characterVisualReport() with nothing";
  }
  if (state.bodies.length === 0) {
    return "the crowd has admitted nobody yet, so nothing here has exercised the three bodies";
  }
  for (const body of state.bodies) {
    if (!crowdAssetIds.includes(body)) {
      return `the crowd is wearing ${body}, outside the pack's crowd pool of ${crowdAssetIds.join(", ")}`;
    }
  }
  const counts = expectedVisualCounts(boundAssetIds, state.bodies);
  const segment = `${String(counts.rigs)} rigs · ${String(counts.instances)} instances`;
  if (!state.overlayChars.includes(segment)) {
    return (
      `the panel says "${state.overlayChars}" where the pack and the live crowd say "chars: ${segment}" ` +
      `(live bodies: ${state.bodies.join(", ")})`
    );
  }
  if (state.report.rigInstanceCount !== counts.rigs || state.report.instances !== counts.instances) {
    return (
      `the renderer holds ${String(state.report.rigInstanceCount)} rigs · ${String(state.report.instances)} ` +
      `instances where the pack and the live crowd say ${segment} (live bodies: ${state.bodies.join(", ")})`
    );
  }
  if (state.report.fallbacks.length > 0) {
    return `a character fell back: ${state.report.fallbacks
      .map((entry) => `${entry.entityId ?? "(unbound)"} -> ${entry.assetId} (${entry.reason})`)
      .join(", ")}`;
  }
  return HEALTHY;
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

  // P5-8: this case used to open with `expect(assetRequests).toEqual([])` — "nothing asks for a character until
  // something names one" — which was only true while row 13 was undone, and continued by hand-sending a
  // `char.roger` descriptor through `__rbr2__.renderer`. Boot now names one entity per bound record
  // (`bootCharacters` in `apps/web/src/boot.ts`) and one per live student (CRWD-001, in the three bodies CRWD-002
  // authored), so what is asserted is the page's own entitlement: the `_body_base` glb and `_binder` sidecar of every
  // character it actually holds, and nothing outside the bound + crowd pool.
  //
  // That entitlement has a floor and a ceiling, and only the floor is knowable from the pack: the bound pairs are owed
  // whoever is walking, while a crowd body becomes owed the moment a student is wearing it — `char.generic_student_b`
  // is legitimately never fetched on a route whose seed draws the other two. So both are read from the page, and
  // `ceiling` (every path the manifest ships for a bound or crowd record) is what stops a manifest-wide fetch, or a
  // fourth body, from passing as "the page asked for it".
  const boundAssets = boundCharacterIds();
  const crowdAssets = crowdTaggedCharacterIds();
  const pathsFor = (assetIds: readonly string[]): string[] =>
    assetIds
      .flatMap((assetId) => {
        const paths = assetPathsFor(assetId);
        return [paths.glb, paths.binder];
      })
      .sort();
  const ceiling = pathsFor([...new Set([...boundAssets, ...crowdAssets])]);

  // Polled, not slept: two fetches per character plus a glTF parse each, on a software GL stack. A timeout here means
  // the bytes are served (case one) and the loader or the rig did something with them wrong — exactly what this case
  // exists to catch. Every clause is checked *inside* the poll, against the tick it read: students are admitted while
  // this runs, so a fetch list read after the poll could already owe a body the poll never saw.
  await expect
    .poll(
      async () => {
        const state = await readCharacterState(page);
        const asked = [...new Set(assetRequests)];
        const missing = pathsFor([...new Set([...boundAssets, ...state.bodies])]).filter(
          (path) => !asked.includes(path),
        );
        if (missing.length > 0) {
          return `the page has not fetched ${missing.join(", ")} yet (live bodies: ${state.bodies.join(", ")})`;
        }
        const stray = [...new Set(asked.filter((path) => !ceiling.includes(path)))].sort();
        if (stray.length > 0) {
          return `the page fetched outside the bound + crowd set: ${stray.join(", ")}`;
        }
        return visualVerdict(state, boundAssets, crowdAssets);
      },
      { timeout: 45_000 },
    )
    .toBe(HEALTHY);

  const state = await readCharacterState(page);
  const report = state.report;
  expect(report).not.toBeNull();
  // The two options `createRendererAdapter` is the only place in the repository that sets
  // (`createRendererAdapter` in `apps/web/src/renderer-setup.ts`), seen from the other side of a real mount.
  expect(report?.source, "the game's default character asset source is configured").toBe(true);
  expect(report?.placement, "apps/web asks for camera-rig placement").toBe("camera-rig");
  // One instance per character the page holds — one per bound record plus one per live student — and the same number
  // attached to the camera rig. CRWD-002 is why this is no longer the two the case pinned by hand: six students
  // walking is six more instances and six more rig attachments, whether they wear one body or three, because rig
  // sharing is a geometry and draw-call story, not a count of visuals.
  const counts = expectedVisualCounts(boundAssets, state.bodies);
  expect(report?.instances, `live crowd members: ${state.bodies.join(", ")}`).toBe(counts.instances);
  expect(report?.rigInstanceCount, "every character instance rides the camera rig").toBe(counts.rigs);
  // `toEqual([])`, at last: CRWD-001 had to tolerate its students falling back because the one crowd record it bound
  // shipped without a bundle (**F-2**). Every character this page holds now has committed bytes behind it (case one),
  // so a fallback here is a regression rather than a known gap — the verdict above already demanded an empty list.
  expect(report?.fallbacks ?? [], JSON.stringify(report ?? {})).toEqual([]);

  // Exactly the files the assets are made of, in the layout the manifest names — the Network-panel half of the
  // packet's step 2, and the reason case one's byte check is not the whole story: that proves the urls answer,
  // this proves the loader is the thing that asked for them. The poll bounded this list from both sides a tick ago;
  // these lines just name the files in a failure instead of leaving it to a diff.
  const asked = [...new Set(assetRequests)].sort();
  for (const path of pathsFor([...new Set([...boundAssets, ...state.bodies])])) {
    expect(asked, `the page never fetched ${path}`).toContain(path);
  }
  expect(asked.every((path) => ceiling.includes(path)), `the page fetched ${asked.join(", ")}`).toBe(true);

  // The panel's own `chars:` line — the counts a human reads, in the shell's exact words
  // (`characterOverlaySegment` in `apps/web/src/boot.ts`, plural forms included) — was asserted by that same verdict,
  // against the crowd the page held at that tick.

  test.info().annotations.push({
    type: "note",
    description:
      `Booted page, no hand-send: bound records ${boundAssets.join(", ")}; live crowd bodies ` +
      `${state.bodies.join(", ") || "(none)"}; report ${String(report?.rigInstanceCount)} rigs / ` +
      `${String(report?.instances)} instances / ${String(report?.fallbacks.length ?? 0)} fallbacks; the page fetched ` +
      `${asked.join(", ")}.`,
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

  // Distinct asset ids rather than one entry per fallback: several *entities* wear one record, so the claim asserted
  // is "every character the page holds is named". CRWD-002 made the crowd half of that set live rather than fixed —
  // which of the three bodies a route draws depends on who is walking, and the fourth case cannot know the pack's
  // whole pool is on screen. So the assertion is a floor and a ceiling: the bound records are always named, and
  // nothing outside bound ∪ crowd may be.
  const boundAssets = boundCharacterIds();
  const crowdAssets = crowdTaggedCharacterIds();
  await expect
    .poll(
      async () => {
        const seen = [
          ...new Set((await readCharacterState(page)).report?.fallbacks.map((entry) => entry.assetId) ?? []),
        ].sort();
        const missing = boundAssets.filter((id) => !seen.includes(id));
        if (missing.length > 0) {
          return `not named as a fallback yet: ${missing.join(", ")} (named: ${seen.join(", ") || "none"})`;
        }
        const stranger = seen.filter((id) => !boundAssets.includes(id) && !crowdAssets.includes(id));
        if (stranger.length > 0) {
          return `named a fallback outside the bound + crowd set: ${stranger.join(", ")}`;
        }
        return HEALTHY;
      },
      { timeout: 30_000 },
    )
    .toBe(HEALTHY);

  const state = await readCharacterState(page);
  const report = state.report;
  // Nothing was built: the box fallback draws the entity's descriptor, it does not produce rig instances.
  expect(report?.instances ?? 0, JSON.stringify(report ?? {})).toBe(0);
  // The crowd's share, from the same tick the crowd was read: every body a student is wearing is named. This is the
  // half CRWD-001 could not assert this way — its students all wore one asset-less record — and the half that would
  // have been wrong to pin to the whole pool: a body nobody drew stays un-named, correctly.
  const named = [...new Set(report?.fallbacks.map((entry) => entry.assetId) ?? [])];
  for (const body of state.bodies) {
    expect(named, `${body} is worn by a live student and was never named`).toContain(body);
  }
  for (const entry of report?.fallbacks ?? []) {
    // Named rather than swallowed. `reason` is the adapter's taxonomy and `detail` the sentence boot's
    // degradation line carries; which value a blocked url lands on is the deployment's business, being non-empty
    // is not.
    expect(entry.reason, JSON.stringify(entry)).not.toBe("");
    expect(entry.detail, JSON.stringify(entry)).not.toBe("");
  }

  // The panel says it too. The shell names the first fallback and counts the rest, so the arithmetic asserted here is
  // the segment's own: the count it prints, the name(s) it prints, and `+N more` for the remainder. The count's floor
  // is the bound records — with the crowd bound, the exact number is the bound records plus one per live student, and
  // students arrive and retire while this case runs, so the crowd's share is asserted where it can be named (above)
  // rather than counted here.
  //
  // DEV-001 CI fix (declared deviation, test-only — see the PR's no-touch section; no product change): the segment is
  // boot's *per-frame* write, since `renderOverlay` composes it inside the loop's `onFrame`
  // (`apps/web/src/boot.ts:2058-2243`), while the report read above is the adapter's answer at the moment of the read.
  // A character joins `report.fallbacks` the moment its fetch rejects, so between two frames the live list grows and
  // the written line has not caught up: reading the pair once can name fewer fallbacks than the report of the same
  // `evaluate`, with nothing broken. Measured against this gate's own Chrome args with
  // `Emulation.setCPUThrottlingRate` at 6x and 20x — on `main` and on this branch identically — the live report held
  // 5 asset ids / 14 fallback entries while the panel line still read `2 fallbacks` (`ticks 9`, `fps 4`). The runner
  // caught the same page one frame earlier, at `1 fallback` against a floor of 2. Polling the segment until *its own*
  // count has caught up with the tick it is judged against is what this block has always meant to assert; the single
  // read was the flake, and it predates DEV-001 by the same margin as `toBeGreaterThanOrEqual(boundAssets.length)`
  // (`32fdb9c`, CRWD-002) — DEV-001 changed which element the line is written into, never what it says or when.
  let panelTick = state;
  await expect
    .poll(
      async () => {
        panelTick = await readCharacterState(page);
        const printedYet = /· (\d+) fallbacks? \(/.exec(panelTick.overlayChars);
        if (printedYet === null) {
          return `the panel prints no fallback count yet: ${panelTick.overlayChars}`;
        }
        const countedYet = Number(printedYet[1]);
        const liveIds = new Set((panelTick.report?.fallbacks ?? []).map((entry) => entry.assetId)).size;
        if (countedYet < boundAssets.length) {
          return `the panel counts ${String(countedYet)}, the floor is ${String(boundAssets.length)} bound records`;
        }
        if (countedYet < liveIds) {
          return `the panel counts ${String(countedYet)} of the ${String(liveIds)} assets this tick names`;
        }
        return HEALTHY;
      },
      { timeout: 30_000 },
    )
    .toBe(HEALTHY);

  const segment = panelTick.overlayChars;
  // WRLD-006 test fix (declared DEV-4, no product change): the shell's own copy has two forms and this parse only
  // accepted one. `characterOverlaySegment` (`apps/web/src/boot.ts:1932-1933`) prints `counted(n, "fallback")` —
  // `1 fallback`, not `1 fallbacks` — and appends ` +N more` only `report.fallbacks.length > 1`. The census's floor
  // here is the bound records alone (that comment above), and with one bound record and no student on screen at the
  // sampled tick the segment is singular: full-suite runs landed there and this case failed on its own regex, at
  // `printed === null`, instead of on the shell. Both forms are the shell's, so both are parsed.
  const printed = /· (\d+) fallbacks? \(/.exec(segment);
  expect(printed, `panel segment: ${segment}`).not.toBeNull();
  const printedCount = Number(printed?.[1] ?? "0");
  expect(printedCount, `panel segment: ${segment}`).toBeGreaterThanOrEqual(boundAssets.length);
  // Both ticks' bodies are candidates, because the crowd turns over while this case runs: the claim is that the
  // overlay names a character the page has actually held, and which student that is belongs to the walk, not to here.
  const heldBodies = [...new Set([...state.bodies, ...panelTick.bodies])];
  const namedOnPanel = [...new Set([...boundAssets, ...heldBodies])].filter((id) => segment.includes(id));
  expect(
    namedOnPanel,
    `the overlay names none of ${[...boundAssets, ...heldBodies].join(", ")}: ${segment}`,
  ).not.toHaveLength(0);
  if (printedCount > 1) {
    expect(segment, `panel segment: ${segment}`).toContain(`+${String(printedCount - 1)} more`);
  } else {
    expect(segment, `panel segment: ${segment}`).not.toContain(" more");
  }

  expect(errors).toEqual([]);
});

