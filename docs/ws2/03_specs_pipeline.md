# 03 — Pipeline tool specs

## `CHRP-001` — `tools/charpipe` core: prefab → rigid mesh → `.glb` + binder sidecar

**Objective.** Stand up the tool that is the **sole producer of `.glb`**: read a record's `prefab`, build a chunky
low-poly rigid part hierarchy from primitives, write glTF 2.0 binary plus the binder sidecar the renderer needs.

**Owned paths.** `tools/charpipe/**` (package.json, tsconfig.json, `src/{index,geometry,builder,gltf,binder,cli}.ts`,
`src/*.test.ts`, `fixtures/**`), `docs/packets/CHRP-001.md`, `PACKETS.md`, and the root `package.json` script pair
(`char:build`, `char:check`) **only** if the human approves XWR-5 in the same PR.

**No-touch paths.** `packages/content/**` beyond reading JSON, `packages/shared/**`, `packages/render-three/**`,
`apps/**`, `tools/{content-validate,asset-manifest,ci,dev-fixtures}/**`, `assets/**`, `docs/context/**`.

**Acceptance.**
- Deterministic `biped_v1` tree from `proportions` alone: `root` at the feet, then `hips`, `torso`, `head`,
  `arm_upper_{l,r}`, `arm_lower_{l,r}`, `hand_{l,r}`, `leg_upper_{l,r}`, `leg_lower_{l,r}`, `foot_{l,r}` (16 nodes),
  plus up to four `attach_{cap,hair,apron,backpack}` children when declared.
- Emits `<name>_body_base.glb`: glTF 2.0, `pbrMetallicRoughness.baseColorFactor` only — **no textures, no
  animations, no extensions**; metres, Y-up, +Z forward, origin between the feet.
- Emits `<name>_binder.json`: `{ nodes:[{name,part}], slots:[{slot,materialIndex}], morphs:[{part,target,index}],
  attachments:[{piece,node,defaultVisible}], bounds, triangles, sha256 }`.
- Morphs are emitted **always**, index-stable even at 0: `squash`,`stretch` on `torso`; `blink`,`mouth_open` on
  `head`.
- Fixture tests: minimal prefab → 16-node rig + 4 `attach_*` children (20 total), 2 morph-target meshes, 1..9 materials, glb JSON chunk round-trips
  through the package's own reader.
- No Three.js anywhere in the tool (07:25); deps limited to `node` + a small glb writer (+ the repo's `ajv`).
- `lint`, `typecheck` (16 projects after this package), `test` pass; `pnpm build` of `apps/web` unchanged.

**Dependencies.** `CHAR-002`. Blocks `CHRP-002`, `CHRP-003`, `DSGN-002`.

**Requests.** CCR-4 (08: add `tools/charpipe/**` + `apps/character-designer/**` to the Characters/Models row),
XWR-5 (`char:build`/`char:check` scripts + CI job).

---

## `CHRP-002` — Converter strictness, determinism and the `char:build` CLI contract

**Objective.** Make the tool CI-trustworthy: strict validation, byte-identical output, and two commands.

**Owned paths.** `tools/charpipe/src/{validate,diff,cli}.ts`, `tools/charpipe/src/*.test.ts`,
`tools/charpipe/fixtures/failing/**`, `docs/packets/CHRP-002.md`, `PACKETS.md`.

**No-touch paths.** as `CHRP-001`, plus `packages/content/json/**` (read-only inputs).

**Acceptance — `char:build`.** `pnpm char:build [--record char.roger] [--out assets/characters] [--json]`
1. loads records via `@rbr2/content`'s declared kind table,
2. validates every `prefab` with AJV against the schema definition,
3. emits exactly one glb + binder per **distinct `rig` + base proportions**; `named` records get their own file,
4. exit 0 with `{ built, skipped, triangles, bytes }`; exit 1 printing `file:path: message` per failure.

**Acceptance — `char:check`.** Rebuilds into a temp dir and sha256-compares against committed assets; any drift is a
failure naming the record. Same input ⇒ byte-identical glb (no timestamps, fixed generator string, sorted JSON
keys).

**Acceptance — budgets (errors, not warnings).** named ≤ 1,500 triangles / generic ≤ 1,000; ≤ 24 nodes; ≤ 9 slots
(the whole vocabulary, so no legal record can be rejected); exactly 4 morph targets; 0 textures; 0 animations;
`heightMetres` ∈ [0.6, 2.4].

**Rejections.** Missing `prefab`; `tier`/`rig` mismatch; node name outside the closed list; duplicate slot; colour
parse failure; any `prefab` key not in the schema.

**Dependencies.** `CHRP-001` + (`CHAR-003` **or** `CHAR-004`).

**Requests.** XWR-5, CCR-1 (07 tooling list gains the two commands).

---

## `CHRP-003` — Committed assets, manifest, and a real `assets:validate`

**Objective.** Ship the produced glb files, make them discoverable, and stop the gate loud-skipping.

**Owned paths.** `assets/characters/**` (new; ART-001's tree, but on the explicit path list per 08:82),
`assets/characters/manifest.json`, `tools/asset-manifest/src/{manifest.ts,manifest.test.ts}` (borrowed),
`docs/packets/CHRP-003.md`, `PACKETS.md`.

**No-touch paths.** `tools/ci/skip-gate.mjs` (skip entry removal only with human approval — XWR-2),
`packages/content/**`, `packages/render-three/**`, `apps/**`, `docs/context/**`.

**Acceptance.**
- Layout: `assets/characters/roger/roger_body_base.glb` + `.binder.json`;
  `assets/characters/generic/generic_v1_body_base.glb` + `.binder.json`.
- Manifest: `{ "assets": [ { "id": "char.roger", "path": "roger/roger_body_base.glb" },
  { "id": "char.generic_v1", "path": "generic/generic_v1_body_base.glb" } ] }`.
- `tools/asset-manifest` `ID_PATTERN` gains `char` (+3 tests: accepts `char.roger`, rejects `char.Roger`, rejects
  `character.roger`).
- `pnpm assets:validate` → exit 0, **checked**, 2 entries, 0 issues (the loud SKIP is gone).
- Binaries and binders are committed — small, deterministic artifacts, like CONTENT-002's blockouts.
- Nothing consumes them at runtime yet.

**Dependencies.** `CHRP-002`.

**Requests.** XWR-2 (asset id namespace `char.`, skip-gate removal), CCR-1/CCR-2 (06 naming → `assets/characters/`).
