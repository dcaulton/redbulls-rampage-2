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
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests added and passing
- [ ] Content validation passes (unchanged)
- [ ] Build passes (`apps/web` unchanged)
- [ ] Container build passes — n/a
- [ ] Playwright smoke passes — n/a; the web app is untouched
- [ ] Debug labels added — n/a (tool)
- [ ] Docs updated (packet + tracker; XWR-3 in the body)
- [ ] Smoke screenshot/video attached to the PR
- [ ] No-touch paths untouched (`packages/render-three/**`, `tools/charpipe/**`)
- [ ] No new canon invented

## Scope budget
2 h. One preview module, one test file, a small `main.ts` edit.

## Notes / open questions
- **Dependencies.** DSGN-001, CHRP-002, and **RNDR-002's loader signature only** — the XWR-3 export can be agreed and stubbed before the loader lands, so this packet can start once the signature is fixed.
- **XWR-3** — renderer exports `loadCharacterAsset` / `disposeCharacterAsset`, plus a note on what the `GLTFLoader` import costs against the current app chunk.
- If the loader export is not granted, this packet **stops** rather than importing Three.js into the designer: 07:25 is a hard line, not a preference.
- Keep the preview read-only over committed state: it never writes content and never regenerates committed assets.