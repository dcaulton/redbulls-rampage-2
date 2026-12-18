# TASK PACKET: DSGN-002 — designer v1b: live glTF preview through the renderer

## Packet ID
DSGN-002

## Workstream
Characters / Models (08:74) — `apps/character-designer/**`.

## Objective
Add real 3D preview without putting Three.js in the designer: rebuild the current prefab through `charpipe` in-process and render the resulting glb through the Renderer's own loader (RNDR-002's exported API). The preview becomes the visual half of the design loop; the silhouette (DSGN-001) stays the readability half.

## Owned files / paths
- `apps/character-designer/src/{preview.ts,preview.test.ts}`
- `apps/character-designer/src/main.ts` — the preview mount only
- `docs/packets/DSGN-002.md`, `PACKETS.md`

## No-touch files / paths
- `packages/render-three/**` (consumed, never written; the loader export is XWR-3)
- `tools/charpipe/**` (consumed)
- `apps/web/**`, `packages/content/**`, `assets/**`, `docs/context/**`

## Context docs to read
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:144-151, 06:195, 06:419-470)
- Required: `07_TECH_ARCHITECTURE.md` (07:25 all Three.js in render-three; 07:190 degradation is visual only)
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:90)
- Planning input: `docs/ws2/06_designer_converter.md`, `docs/ws2/04_specs_app_runtime.md`

## Canon references
- 07:25 — "all Three.js code lives in render-three"; the designer therefore renders through that package or not at all
- 07:190 — rendering may degrade visually, so a preview without WebGPU must still work (the CI browser is WebGL2)
- 06:195 — the preview is the model; the silhouette test is still DSGN-001's SVG output

## Contracts consumed
- `@rbr2/render-three` `loadCharacterAsset(assetId)` / `disposeCharacterAsset(assetId)` (XWR-3 — signature agreed before this packet starts)
- `charpipe`'s in-process build API (CHRP-001)
- the binder sidecar for slots, morphs and attachment defaults

## Contracts produced or changed
- **Preview dispose contract**: every rebuild releases the previous asset through `ResourceLedger`; leaking a second glb on the third edit is the failure this packet must not ship.
- No change to `packages/shared/**`, no content id, no schema.

## Content IDs touched
- None. The preview renders a generated, in-memory asset id (`preview.<charId>`), never a committed one.

## Deliverable
- A preview panel with a turntable orbit, one key light and a flat background; slot tints, the four morph sliders and attachment/outfit visibility update it live (one rebuild per edit, debounced).
- A malformed prefab renders the validation error in place of the canvas.
- Tests for build→load→dispose and for the debounce.

## Acceptance tests
- **Unit.** Building twice disposes the first asset (ledger count returns to baseline); a schema-invalid document never reaches the loader; the debounce coalesces three rapid edits into one build.
- **Integration.** Edit → rebuild → render, three times in a row, with no growth in renderer resource counts.
- **Browser.** The preview runs on the WebGL2 fallback path — the same backend `pnpm test:e2e` uses; it must not require WebGPU.
- **Regression.** `eslint .`, typecheck, `pnpm test`, and `pnpm build` of `apps/web` unchanged.
- **Manual/smoke.** Screenshot of Roger in the preview; video of a morph slider and an attachment toggle.

## Definition of done checklist
- [x] Lint passes — `eslint .` clean, package-boundary rule included
- [x] Typecheck passes — 16 workspace projects + root `tsconfig.tests.json`
- [x] Unit tests added and passing — `preview.test.ts` (17) + `dev-route.test.ts` (12), suite 52 files / 1122 tests
- [ ] Integration tests added and passing — **not added**; the leak rule is asserted over a
  `PreviewRendererApi` fake, never through a real `ThreeRenderer` (see *Not done*)
- [x] Content validation passes (unchanged) — 12 files, 316 records, 0 errors, 13 warnings
- [x] Build passes (`apps/web` unchanged) — chunks byte-identical to the ARCH-003 row
- [ ] Container build passes — **not run**; no docker daemon on this box (`deploy/**` untouched)
- [x] Playwright smoke passes — 7/7, unchanged; **it does not cover this app**, so it is not the
  packet's Browser acceptance bullet (that one is unticked below)
- [ ] **Browser acceptance — the preview on the WebGL2 fallback path — NOT VERIFIED.** No browser has
  painted this panel in the session that built it
- [x] Debug labels added — the preview entity carries `debugLabel` = its asset id (`previewEntity`)
- [x] Docs updated — this packet and the `PACKETS.md` row; XWR-3 note in the PR body
- [ ] Smoke screenshot/video attached to the PR — **not attached** (no browser run)
- [x] No-touch paths untouched (`packages/render-three/**`, `tools/charpipe/**`) — consumed, never
  written. Owned-path deviations are declared in *Deviations from the packet's letter*
- [x] No new canon invented

## Scope budget
2 h. One preview module, one test file, a small `main.ts` edit.

## Notes / open questions
- **Dependencies.** DSGN-001, CHRP-002, and **RNDR-002's loader signature only** — the XWR-3 export can be agreed and stubbed before the loader lands, so this packet can start once the signature is fixed.
- **XWR-3** — renderer exports `loadCharacterAsset` / `disposeCharacterAsset`, plus a note on what the `GLTFLoader` import costs against the current app chunk.
- If the loader export is not granted, this packet **stops** rather than importing Three.js into the designer: 07:25 is a hard line, not a preference.
- Keep the preview read-only over committed state: it never writes content and never regenerates committed assets.

## What landed (on `task/DSGN-002-live-gltf-preview`, stacked on DSGN-001's head `a3ec149`)

- **`src/preview.ts`** — two halves, deliberately. `createPreviewController()` is DOM-free and owns the
  150 ms debounce, the one-document-at-a-time drain, and the swap order: `remove entity → release old
  asset → file new bytes → load → create entity`. That order is load-bearing — an asset with a live
  instance cannot be released, and `disposeCharacterAsset` drops the cache entry even while a parse is
  reading it, so the drain is strictly sequential and `create entity` comes last.
  `mountCharacterPreview()` owns the canvas, the WebGPU/WebGL2 choice, the frame loop and the
  drag-to-orbit turntable, and holds nothing worth a unit test. The module imports `createThreeRenderer`
  from `@rbr2/render-three` and never imports `three` (07:25).
- **`vite.config.ts`** — `rbr2CharacterPreviewBuild()` owns `POST /__rbr2__/character-preview/build`. It
  loads charpipe through the dev server's `ssrLoadModule` (untyped, so the handler checks that every
  export it is about to call is a function), builds the prefab into a `.glb` plus the v1 sidecar under
  `node_modules/.character-preview/`, and answers base64 with `no-store`. `GET` is 405 with `Allow: POST`,
  malformed JSON is 400, an id outside `char.preview_*` is 400, a charpipe refusal is 422 carrying its
  own problem list. The DSGN-001 pack middleware now declines `character-preview/` explicitly (F-2).
- **`src/preview.test.ts`** — 17 tests, all on the controller, over fakes typed against
  `PreviewRendererApi` rather than against `@rbr2/render-three` (the package-boundary rule): id
  derivation, the fetch client's four failure paths, one resident asset across three rebuilds, burst
  coalescing, off-schema → a message instead of a stale body, charpipe's own wording on refusal, a load
  failure that leaves nothing resident, idempotent `clear()`, and `abort()` dropping the queue without
  touching the scene graph.
- **`src/dev-route.test.ts`** — 12 tests, and the only ones in the repo that boot a real Vite dev server:
  the route pin against `src/preview.ts`, charpipe through the SSR loader, a real build of the committed
  record whose `.glb` and sidecar agree, the four refusal paths, and four over-the-wire checks (200 +
  no-store, GET 405, non-JSON 400, pack routes still served).
- **`src/main.ts`** — the panel mounts lazily into `div.preview3d` on the first derived render; a mount
  failure is caught, reported in the third column, and the page keeps working. `renderDerived()` hands
  the panel the same `prefabToJson` the save path writes plus the schema verdict, and paints
  `div.preview-stats` (backend, model, builds, loads, resident assets, instances).
- **`index.html`** — `.preview3d` is `position: relative` with `aspect-ratio: 3/4`, the canvas is
  `position: absolute; inset: 0`, and the refusal message replaces it in the same box, so an invalid
  prefab never resizes the column.
- **`package.json` / `pnpm-lock.yaml`** — `@rbr2/render-three` becomes a dependency (it is the point of
  the packet) and `@rbr2/charpipe` a devDependency (nothing in the browser bundle may reach it).

## Deviations from the packet's letter

1. **The build is not in-process in the page.** The Objective says "rebuild the current prefab through
   `charpipe` in-process". `tools/charpipe/src/builder.ts` imports `node:fs` at module scope, so the page
   cannot import it and no bundle setting fixes that. The bytes are built by a dev-server route and come
   back base64; the route exists only under `vite dev`, and charpipe never reaches the browser.
2. **Owned paths exceeded.** The packet names `src/{preview.ts,preview.test.ts}`, `src/main.ts` (the
   mount) and the two docs. Shipped too: `vite.config.ts` (the route), `index.html` (panel CSS),
   `src/dev-route.test.ts` (new), `package.json`, `pnpm-lock.yaml`. All five sit inside
   `apps/character-designer/**` and none belongs to another workstream, but four of them are DSGN-001's
   paths — declared here rather than folded in.
3. **The asset id is `char.preview_<record>`, not `preview.<charId>`.** RNDR-002's `characterAssetIdOf`
   admits only the `char.` prefix, so a preview id without it is refused before it reaches the loader. It
   still cannot collide with a committed asset: `char.roger` ≠ `char.preview_roger`.
4. **XWR-3 was consumed wider than the two loader calls.** Agreed: `loadCharacterAsset` /
   `disposeCharacterAsset`. Used as well: `createThreeRenderer` with a `characterSource` — an adapter
   built without a source answers every `char.*` load with the placeholder box, and `bootRenderer()` is
   `apps/web`'s path, not this one — plus `characterAssetStats`, which is what makes "resident assets
   stays at 1" assertable instead of aspirational. See *Cross-workstream requests*.
5. **The preview entity carries no `visualState`.** With none, RNDR-002 keeps the binder's authored
   defaults (morph weights, per-slot colour, attachment visibility), which is the honest reading of "what
   this pipeline produced from this prefab": the tool edits a prefab, not a look.

## Findings

- **F-1 — the packet's own asset-id spelling does not survive the renderer.** `preview.<charId>`, the
  form in *Content IDs touched*, is rejected by RNDR-002's `characterAssetIdOf` before the loader sees
  it. Recorded because that line reads as though the preview namespace were the designer's to invent; it
  is the renderer's.
- **F-2 — two routes shared one prefix and the wrong one answered first.** DSGN-001's pack middleware
  owns `/__rbr2__/` and answers any unknown path beneath it with a 400 shape error, so a `GET` on the
  preview route looked like a malformed request rather than a method refusal. `readPackRoute` now
  declines `character-preview/` so the build route's own 405 applies. Pinned **over the wire**: a unit
  test of either handler in isolation cannot see the collision.
- **F-3 — `ssrLoadModule` is untyped, and charpipe's barrel re-exports more than it looks like.** The
  only thing between a renamed charpipe export and `TypeError: charpipe.finishAsset is not a function`
  is the handler's own check that each export it is about to call is a function (the `PreviewCharpipe`
  pick in `vite.config.ts`). The route tests cover what it reports when that check fails.
- **F-4 — a debounce test has to actually debounce.** With `debounceMs: 0` the controller starts work
  synchronously, so `abort()` has nothing queued and the test passes while asserting nothing. The abort
  case uses the real 150 ms and asserts against the queue.
- **F-5 — Three.js is now in this app's own bundle.** The designer's build went from 156 modules / one
  181.52 kB chunk to 180 modules: `three.webgpu-*.js` 744.41 kB, `gltf-loader-*.js` 47.05 kB,
  `index-*.js` 966.15 kB. That is the intended price of 07:25 (render through `render-three` or not at
  all) and it is dev-only: root `pnpm build` is `--filter @rbr2/web`, whose chunks are byte-identical to
  the ARCH-003 / RNDR-002 / DSGN-001 rows. See CCR-5.

## Verification (measured on this branch, after the final edit)

| Gate | Command | Result |
| --- | --- | --- |
| Install | `pnpm install --frozen-lockfile` | pass — the committed lockfile matches the manifests, including the two new workspace links |
| Lint | `pnpm lint` | pass — `eslint .` clean, package-boundary rule included |
| Typecheck | `pnpm typecheck` | pass — 16 workspace projects + root `tsconfig.tests.json` |
| Unit | `pnpm test` | pass — 52 files / 1122 tests; this app 5 files / 55 tests (`preview` 17 and `dev-route` 12 are new) |
| Integration | `pnpm test:integration` | pass — 6 files / 39 tests, unchanged; nothing new added here, see *Not done* |
| Build | `pnpm build` | pass — `rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js` 47.05 kB, css 1.21 kB: ARCH-003's row unchanged |
| Designer build | `pnpm --filter @rbr2/character-designer build` | pass — 180 modules; `three.webgpu` and `gltf-loader` split out, `index-Cq36baFl.js` 966.15 kB (F-5) |
| Content | `pnpm content:validate` | pass — 12 files, 316 records, 0 errors, 13 warnings (the same ledgered 13) |
| Assets | `pnpm assets:validate` | pass — 1 manifest, 2 entries |
| Container | `pnpm docker:build` | **not run** — no docker daemon on this box; `deploy/**`, `Dockerfile`, `.dockerignore` untouched |
| Browser smoke | `pnpm test:e2e` | pass — 7/7, unchanged. **It does not cover this app**, so it is not the packet's Browser bullet |
| Route smoke | `vite --port 5199` + `curl` against the route | pass — 200 with a valid base64 `.glb` plus sidecar and bounds/stats, 405 with `Allow: POST`, 400 malformed JSON, 400 non-preview `assetId`, 422 charpipe refusal with its reason, 422 empty slots, and the pack routes served normally |

Smoke evidence for a visible change (08:178): **not attached.** No browser was driven against this panel,
so there is no screenshot of the turntable, no video of a morph slider or an attachment toggle, and — the
part that matters — no measurement of the WebGL2 path the packet's Browser acceptance bullet asks for.
Reviewers need either to run it in a browser or to accept the gap knowingly.

## Not done (acceptance this packet did not meet)

- **Browser acceptance is unverified.** "The preview runs on the WebGL2 fallback path — the same backend
  `pnpm test:e2e` uses; it must not require WebGPU" is not proven. `pickPreviewBackend` and
  `browserHasWebGpu` are unit-tested as pure functions, and the readout reports the adapter's own
  `backend` rather than what the page asked for, but nothing has painted this panel in a browser.
- **No permanent browser test for the designer.** DSGN-001's *Deliberately not done* hands this to
  DSGN-002 as "its first job". It did not happen: a real test needs a second `webServer` entry in the root
  `playwright.config.ts`, and neither `e2e/**` nor that config is an owned path of either designer packet.
  That needs its own packet, not a wider scope smuggled into this one.
- **No integration test through a real adapter.** The packet asked for "edit → rebuild → render, three
  times in a row, with no growth in renderer resource counts". What ships is that rule asserted through
  `PreviewRendererApi` fakes (`characterAssetStats().assets` never above 1 across three rebuilds). The
  real `ThreeRenderer` + `ResourceLedger` counters are asserted only inside `packages/render-three/**`,
  never from this app's side, so a regression in how the two packages meet would not be caught here.
- **No smoke screenshot/video.** See *Verification*.

## Context change requests (filed here and in the PR body; `docs/context/**` untouched)

- **CCR-5 · `07_TECH_ARCHITECTURE.md` (07:25), extending DSGN-001's CCR-1.** State that a dev-only app may
  depend on `@rbr2/render-three` and therefore carry Three.js in **its own** bundle, provided it stays out
  of `apps/web`'s import graph. *Why:* 07:25 is honoured in the letter — no `three` import outside
  `render-three` — but a reader looking at this app's build output sees 744 kB of `three.webgpu` with
  nothing in the corpus to judge it against (F-5).

## Cross-workstream requests

- **XWR-3, consumed wider than agreed** (Deviation 4). Renderer-owned question: if `bootRenderer()` is
  meant to be the only public composition path, this app is out of contract and needs telling; if not,
  this is a request to keep `createThreeRenderer`'s `characterSource` option and
  `characterAssetStats()` public, since `preview.test.ts` now pins their shapes from outside the package.