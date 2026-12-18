# TASK PACKET: RNDR-002 — renderer glTF character path

## Packet ID
RNDR-002

## Workstream
**Renderer** (`packages/render-three/**`) — not Characters/Models. Sequenced by WS2 because the pipeline needs it, but it must be filed and approved as a cross-workstream request under 08:82 before an agent starts.

## Objective
Make `{ kind: "mesh", meshId: "char.roger" }` draw a committed glb instead of `MESH_STUB_NOTE`'s unit box: one load per asset, one cheap hierarchy clone per entity, binder-driven slots, attachments and morph defaults, with the tier caps the budgets allow.

## Owned files / paths
- `packages/render-three/src/gltf-character.ts`, `packages/render-three/src/gltf-character.test.ts`
- `packages/render-three/src/entity-visuals.ts` — the `mesh` branch and the attachment/morph seams
- `packages/render-three/src/resources.ts` — asset cache entries
- `packages/render-three/src/render-three.ts` — stats fields
- `packages/render-three/package.json` only if the loader import changes the dependency set
- `docs/packets/RNDR-002.md`, `PACKETS.md`

## No-touch files / paths
- `packages/shared/**` (the state channel it wants is XWR-1, not this packet's to edit)
- `apps/**`, `tools/**`, `packages/content/**`, `packages/physics-rapier/**`
- `assets/**` (read only), `docs/context/**`, `tools/ci/**`

## Context docs to read
- Required: `07_TECH_ARCHITECTURE.md` (07:25 Three.js only here, 07:148 `player.*` events, 07:190 degradation visual only, 07:425 manual perf checks)
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:88 baked lighting, 06:195 readability, 06:375-400 budgets and 06:394 NPC caps)
- Required: `08_AGENT_WORKFLOW.md` (08:82 cross-workstream rule, 08:417 no context edits, 08:446 Playwright on WebGL2)
- Planning input: `docs/ws2/04_specs_app_runtime.md`, `docs/ws2/06_designer_converter.md`, `docs/ws2/00_decisions.md` (Q6, Q9)

## Canon references
- 07:190 — degradation is visual only; a missing asset falls back to a box, never to a broken frame
- 06:88 — baked lighting; the glb may not add shadow casters
- 06:394 — 24 / 16 skinned-NPC caps; one shared generic asset is how a crowd is affordable
- Q6 (decided) — generic variants are `variantIndex` on one record, not N records
- Q9 (decided) — keep the 16-node rig; report the draw calls rather than trim the rig in this packet

## Contracts consumed
- the binder sidecar (`slots`, `morphs`, `attachments`, `bounds`) from CHRP-001/CHRP-003
- `RenderEntity` / `RenderPrimitive` (`kind: "mesh"`, `meshId`) as they exist today in `packages/shared/src/renderer.ts`
- `BudgetMonitor` / `BACKEND_BUDGET_LIMITS` (`budgets.ts`) unchanged and still measuring the scene

## Contracts produced or changed
- **`loadCharacterAsset(assetId)` / `disposeCharacterAsset(assetId)`** — exported for DSGN-002 (XWR-3).
- New adapter stats: `characterAssets`, `characterInstances`, `characterDrawCalls`.
- **Documented behaviour change**: `RenderEntity.color` is ignored for glb entities in v1; per-slot tint needs XWR-1's `visualState`.
- No `packages/shared/**` write in this packet.

## Content IDs touched
- None. Reads `char.roger` / `char.generic_v1` by asset id; keys on content ids only (never `player.roger`).

## Deliverable
- Loader + cache + clone path, attachment visibility from the binder (cap + backpack on, apron off), morph influences initialised from the binder (undriven), missing-asset fallback with one loud warn, and the stats fields.
- Tests: bind→clone→dispose, attachment visibility, fallback, cache hit count.

## Acceptance tests
- **Unit.** A `meshId` matching a binder loads its glb + binder **once**; two entities share one geometry and one material set; cloning is a hierarchy clone, not a re-load; dispose through `ResourceLedger` returns counts to baseline; attachments follow `defaultVisible`; a missing asset yields the box plus exactly one warn; morph influences equal the binder's weights.
- **Integration.** Spawn two glb entities in a stub zone, step frames, dispose; assert no WebGL resource growth and `characterDrawCalls` matches 2 × the binder's node count.
- **Browser.** `pnpm test:e2e` stays green with no edits: `apps/web` still spawns no content characters.
- **Regression.** `lint`, typecheck, `pnpm test`, `pnpm build` — the app chunk grows by the loader's cost; record the new byte size rather than pretending it is unchanged.
- **Manual/smoke.** Screenshot of Roger (placeholder glb) drawn through the adapter with cap and backpack visible, apron hidden.

## Definition of done checklist
- [x] Lint passes — `eslint .` clean on this branch
- [x] Typecheck passes — every package plus `tsconfig.tests.json` clean
- [x] Unit tests added and passing — 46 files / 1050 tests, 44 of them in `gltf-character.test.ts`
- [ ] Integration tests added and passing — the six pre-existing specs (39 tests) still pass; this
      packet's own integration case (two glb entities in a stub zone, no WebGL resource growth,
      `characterDrawCalls` = 2 x the binder's node count) is **not written yet**
- [x] Content validation passes (unchanged) — the two warnings it prints are in content files this
      branch does not touch
- [x] Build passes — chunk sizes recorded, loader cost explained (delivery note at the bottom)
- [ ] Container build passes — n/a unless `deploy/**` changes
- [x] Playwright smoke passes (unchanged, no boot change) — 7/7 in `e2e/smoke.spec.ts`, no spec edits
- [ ] Debug labels preserved on glb entities
- [ ] Docs updated (packet + tracker; CCR-1 and XWR-1/XWR-3 in the body)
- [ ] Smoke screenshot/video attached to the PR
- [ ] No-touch paths untouched (`packages/shared/**`, `apps/**`, `assets/**`)
- [ ] No new canon invented — counts and caps cite 06:375-400

## Scope budget
2 h. Loader module, cache wiring, one `entity-visuals.ts` branch, stats, ~10 tests.

## Notes / open questions
- **Dependencies.** CHRP-003 (committed glb + binder) and CHAR-003. Batch E. Blocks CHRP-004.
- **XWR-1** — `RenderEntity.visualState` (`morphs`, `attachments`, `slots`, `variantIndex`) is **written as `ARCH-003` (W2-0)**;
  this packet pins the binder's initial weights and default attachment visibility so nothing is lost if the field lands late.
- **XWR-3** — export the loader for DSGN-002; confirm the `GLTFLoader` bundle cost against the 797.75 kB app chunk baseline before merge.
- Reachable debug stubs stay: an unknown `meshId` must still draw something visible, never an invisible entity.
- Do not open the door to a second glTF loader implementation: this module is the only importer in the repo, exactly as `charpipe` is the only exporter.

## Delivery note — unit tests as filed (branch `task/RNDR-002-renderer-gltf-character-path`)

`packages/render-three/src/gltf-character.test.ts` carries the **Unit** column of the acceptance tests
above in three places:

- **`parseGltfScene` + `CharacterAssetLibrary`** (module-owned): byte-for-byte hand-off to the loader,
  cache identity, in-flight join, one entry per asset id, sidecar rejected before the model is parsed,
  clones sharing geometry/materials, per-instance binder state, refcounted `releaseInstance`, `release`
  refusing while instances are live, `releaseIdle` trimming only idle entries, `dispose()` freeing under
  outstanding instances, and `disposeCharacterAsset` as the XWR-3 surface DSGN-002 calls.
- **`httpCharacterAssetSource`**: exactly two GETs per asset and nothing else, 404 → `null` (the box
  fallback), a non-404 status → throw (a broken deployment is not a missing asset).
- **`ThreeRenderer character entities`** (adapter-owned — this packet owns `render-three.ts`, and the
  box-first, swap-when-ready flow is adapter code): placeholder box then async glb swap, no loader
  constructed for a scene with no characters, box plus one warn per unavailable asset, box when no
  source is configured at all, the 06:394 cap warning with nothing culled, an asset staying resident
  until the last entity that wanted it is removed, and teardown freeing through the ledger.

`./gltf-loader` is stubbed with `vi.mock`. A real `GLTFLoader.parse` needs a browser-grade environment
and the unit gate runs under `node` (`vitest.config.ts`), so what these tests hold still is this
module's half of the seam: the tight-copied buffer it hands the loader, the name it gives the template,
and how it treats the scene the loader hands back.

**Gates run on this branch (node v24.22.1, pnpm 12.29.0):** `pnpm lint` clean; `pnpm typecheck` clean
(every package plus `tsconfig.tests.json`); `pnpm test` — 46 files / 1050 tests, 44 of them here;
`pnpm test:integration` — 6 files / 39 tests; `pnpm test:e2e` — 7/7 with no spec edits; `pnpm
content:validate` and `pnpm assets:validate` clean; `pnpm build` clean, 78 modules in 1.77 s. Two
mistakes in this file were caught by those gates rather than by reading the source: `renderer.stats` is a
getter, not a method, and `CharacterBinder["attachments"]` has to be cast to feed the parser a
deliberately wrong-typed value.

**Loader cost (XWR-3).** `parseGltfScene` reaches the loader through `await import("./gltf-loader")`, so
the bundler cuts `GLTFLoader` into its own lazy chunk: `dist/assets/gltf-loader-*.js` is 47.05 kB raw /
14.02 kB gzip, and a scene with no `char.*` entity never fetches it at all. The boot chunk is
`dist/assets/index-*.js` at 831.84 kB raw / 219.99 kB gzip. Against the 797.75 kB baseline this packet was
handed that reads as +34.09 kB, but that delta is not the loader — it is in the lazy chunk — so it is
this branch's adapter and character modules plus anything else that has landed since the baseline was
taken. Re-measure the baseline on `main` before attributing the number to RNDR-002.

**Still open:** this packet's own integration case (two glb entities in a stub zone, no WebGL resource
growth, `characterDrawCalls` at 2 × the binder's node count) — `test/` holds only the six pre-existing
specs; the debug-label-on-glb check; and the smoke screenshot for the PR.