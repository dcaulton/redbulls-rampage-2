# TASK PACKET: CHRP-001 — `tools/charpipe` core: prefab → rigid mesh → `.glb` + binder sidecar

## Packet ID
CHRP-001

## Workstream
Characters / Models (08:74) — owns `tools/charpipe/**`, a new tool directory added to the workstream row by CCR-4.

## Objective
Stand up the tool that is the **sole producer of `.glb`**: read a record's `prefab`, build a chunky low-poly rigid part hierarchy out of primitives, and write glTF 2.0 binary plus the binder sidecar the renderer needs. No other package in the repo may author a glb.

## Owned files / paths
- `tools/charpipe/**` — `package.json`, `tsconfig.json`, `src/{index,geometry,builder,gltf,binder,cli}.ts`, `src/*.test.ts`, `fixtures/**`
- root `package.json` script pair (`char:build`, `char:check`) **only if** the human approves XWR-5 inside the same PR
- `docs/packets/CHRP-001.md`, `PACKETS.md`

## No-touch files / paths
- `packages/content/**` beyond reading JSON; every schema; `packages/shared/**`
- `packages/render-three/**`, `apps/**`
- `tools/{content-validate,asset-manifest,ci,dev-fixtures}/**`
- `assets/**` (this packet writes to a temp dir only), `docs/context/**`

## Context docs to read
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:144-151 silhouettes, 06:195 readability test, 06:375-400 budgets, 06:419-470 model naming and glTF/GLB as the model format)
- Required: `07_TECH_ARCHITECTURE.md` (07:25 all Three.js lives in render-three; 07:269-276 character records)
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:90, 08:222)
- Planning input: `docs/ws2/06_designer_converter.md` (the contract this packet implements), `docs/ws2/05_parameter_schema.md`, `docs/ws2/00_decisions.md` (Q5, Q9)

## Canon references
- 06:419-470 — models are glTF/GLB; `roger_body_base.glb` is the naming shape
- 06:195 — chunky, flat-coloured, silhouette-first; the builder must not add detail that survives only as noise
- 06:375-400 — the renderer's budget table is what the triangle and node caps come from
- 07:25 — the tool must not import Three.js: it *writes* glTF, it does not render
- Q5 (decided) — rigid parts, no skinning, no animation clips in v1

## Contracts consumed
- `char.schema.json` → `definitions.prefab` (loaded off disk as the validator does; the tool must not keep a copy)
- `packages/content/src/index.ts` declared kind table (to find `char.*` records and their `characters` envelope key)
- the repo's `ajv` for schema validation

## Contracts produced or changed
- **The binder sidecar becomes a contract** consumed by `RNDR-002` and `DSGN-002`: `{ assetId, sourceRecords, rig, nodes[{name,part}], slots[{slot,materialIndex}], morphs[{part,target,index}], attachments[{piece,node,defaultVisible}], bounds{min,max}, triangles, sha256, generatedBy }`.
- **The node-name contract**: `root, hips, torso, head, arm_upper_{l,r}, arm_lower_{l,r}, hand_{l,r}, leg_upper_{l,r}, leg_lower_{l,r}, foot_{l,r}` (16) plus `attach_{cap,hair,apron,backpack}`.
- No `packages/shared/**` change; no content id change; nothing is committed to `assets/` (that is CHRP-003).

## Content IDs touched
- None new. Every `char.*` record with a `prefab` is read; output lives under `--out` (temp in this packet).

## Deliverable
- One new workspace package: builder, glTF writer, binder writer, CLI skeleton, and fixture tests.
- The glb contract: one scene, one root at y = 0, metres, Y-up, +Z forward, `pbrMetallicRoughness.baseColorFactor` per slot, no textures/animations/extensions/skins.
- The 4-morph contract: `torso[0]=squash`, `torso[1]=stretch`, `head[0]=blink`, `head[1]=mouth_open`, always emitted, index-stable at 0.
- No committed assets, no renderer work, no root scripts unless XWR-5 is granted in the same PR.

## Acceptance tests
- **Unit.** A minimal fixture prefab builds a 16-node tree (`root` at the feet, `hips`, `torso`, `head`, `arm_*`, `hand_*`, `leg_*`, `foot_*`) plus declared `attach_*` children; two morph-target meshes exist and their `count` is 4 at index 0; material count equals declared slots; the glb's JSON chunk round-trips through the package's own reader; the binder's `nodes[].name` list equals the emitted node names.
- **Determinism (smoke).** Two consecutive builds of the same fixture produce identical byte lengths (full hash equality is CHRP-002's).
- **Regression.** `eslint .`, typecheck (16 projects after this package), `pnpm test`, and `pnpm build` of `apps/web` unchanged — the tool is not in the web bundle.
- **Manual/smoke: none** — no glb is consumed yet.

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests — n/a (no external surface yet)
- [ ] Content validation passes (unchanged)
- [ ] Build passes (`apps/web` chunks unchanged)
- [ ] Container build passes — n/a
- [ ] Playwright smoke passes — n/a
- [ ] Debug labels added — n/a
- [ ] Docs updated (packet + tracker; CCR-4 in the body)
- [ ] Smoke screenshot/video — n/a
- [ ] No-touch paths untouched
- [ ] No new canon invented — the rig vocabulary is 06's silhouette priorities made geometric, and it is filed as CCR-2 rather than presented as lore

## Scope budget
2 h. One package, four modules, ~12 tests. If glTF writing swallows the budget, vendor a minimal writer and split the binder sidecar into CHRP-001b (08:222).

## Notes / open questions
- **Dependencies.** CHAR-002 (schema). Fixtures may be inline JSON; a real record is not required until CHRP-002. Blocks CHRP-002, CHRP-003 and DSGN-002.
- **CCR-4** (08:75 — add `tools/charpipe/**` and `apps/character-designer/**` to the Characters/Models row) and **XWR-5** go in the PR body.
- No Three.js (07:25): the tool writes glTF bytes; it never renders. A renderer check belongs to DSGN-002.
- The binder is not decoration: `RNDR-002` reads `slots`, `morphs` and `attachments` from it and must never re-derive them from node names.
