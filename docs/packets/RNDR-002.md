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
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests added and passing
- [ ] Content validation passes (unchanged)
- [ ] Build passes — chunk sizes recorded, loader cost explained
- [ ] Container build passes — n/a unless `deploy/**` changes
- [ ] Playwright smoke passes (unchanged, no boot change)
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

**Gates not yet run:** `pnpm --filter @rbr2/render-three typecheck`, `pnpm test`, `pnpm lint`,
`pnpm build`. The shell these tests were written in has no `node`/`pnpm` binary, so no Definition-of-done
box is checked here and no claim is made that they pass. They are static-checked only: balanced
delimiters, no unused imports or locals against `noUnusedLocals`, and every assertion traced back to the
production line it pins (placeholder name `entity:<id>`, `userData.entityId`, `<assetId>:instance`,
`characterAssets`/`characterInstances`/`characterDrawCalls`, and the three warn strings).