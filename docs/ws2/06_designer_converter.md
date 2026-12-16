# 06 — Designer v1 scope and JSON→glTF tool contract

## Designer app v1 (`apps/character-designer`)

**Tech.** Vanilla TypeScript + Vite, plain DOM, matching UI-001's approach (this repo has no UI framework). Reads
the pack through `@rbr2/content`'s declared kind table and validates with the repo's `ajv`. Three.js is **never
imported here**: the 3D preview (v1b) goes through `@rbr2/render-three`.

**Layout.** Left: character list (records with and without `prefab`). Centre: silhouette (v1a) → glTF viewport
(v1b). Right: inspector tabs `Proportions | Slots | Morphs | Attachments | Outfits | Variation`. Bottom: status bar
(validation state, triangle estimate, tier).

**The four confirmed controls** (each maps 1:1 to a schema block; ratification is Q1):

| # | Block | Controls | Rules |
| --- | --- | --- | --- |
| 1 | Proportions | one range slider per key + numeric box, total-height readout | min/max/step from the schema; live warning when the consistency window fails |
| 2 | Colour / material blocks | one row per slot: closed-select name, `<input type="color">`, optional roughness/metalness, delete | add-slot offers only unused names; rename and free text are impossible |
| 3 | Morphs | four fixed sliders 0..1 + "reset" | no add/remove; hidden for `generic` (shared defaults) |
| 4 | Outfit pieces | attachment table (piece / part / socket / slot / visible) and outfit table (name, `wornWhen`, piece set) | for `generic` the visibility column becomes the attach *catalog*; add/remove only from closed vocabularies |

**Required plumbing for expansion.**
- Tier selector (`named`/`generic`) that shows/hides `variation` and the outfit block.
- Load: file picker + dev flag `?record=char.roger`. Save: download the record with the updated `prefab`;
  "Copy JSON" for PR paste.
- Validate button → AJV messages with JSON-pointer paths, rendered beside the offending control.
- Presets: `named_starter.json` and `generic_base.json`, so nobody starts from an empty object.
- Deterministic silhouette renderer (SVG) carrying 06:195's intent: arms, cap, jersey block, limbs.
- Preview (v1b): orbit turntable; slots/morphs/attachments update live; dispose through `ResourceLedger`; must run
  on the WebGL2 fallback path, because that is the CI browser.
- One pure `PrefabState` reducer behind all controls, so unit tests never need the DOM.

**Deliberately deferred.**

| Not in v1 | Why |
| --- | --- |
---

## `charpipe` — JSON→glTF contract

**Command surface.**
`pnpm char:build [--record <charId>] [--out assets/characters] [--json]` → build.
`pnpm char:check [--out assets/characters]` → regenerate to a temp dir and sha256-compare with what is committed.

**Inputs.**
1. Every `char.*` record under `packages/content/json/characters/` (read-only) that carries a `prefab`.
2. `packages/content/schemas/char.schema.json`, read off disk the way the validator already does.
3. The output root (`--out`). No other configuration.

**Outputs, per distinct asset.**

| Asset id | Source | File |
| --- | --- | --- |
| `char.<name>` | one `named` record | `<out>/<name>/<name>_body_base.glb` (`--out` defaults to `assets/characters`) |
| `char.generic_v1` | the shared `generic` base (`rig` + identical base proportions) | `<out>/generic/generic_v1_body_base.glb` |

- `<name>_body_base.glb` — glTF 2.0 binary: one scene, one root, rigid hierarchy, no skins, no animations, no
  extensions, no textures; `pbrMetallicRoughness.baseColorFactor` per slot only.
- `<name>_binder.json` — `{ assetId, sourceRecords, rig, nodes[{name,part}], slots[{slot,materialIndex}],
  morphs[{part,target,index}], attachments[{piece,node,defaultVisible}], bounds{min,max}, triangles, sha256,
  generatedBy }`. The hash lives here, so `char:check` compares one file per asset.

**Geometry rules.**
- Parts, closed set, emitted in fixed order: `root`, `hips`, `torso`, `head`, `arm_upper_l/r`, `arm_lower_l/r`,
  `hand_l/r`, `leg_upper_l/r`, `leg_lower_l/r`, `foot_l/r`; attachments `attach_cap/hair/apron/backpack`.
- Primitives only: box (torso, some limb segments), capsule (limbs), sphere (head, hands). Chunky, flat-coloured,
  one material per slot.
- Y-up, metres, +Z forward, origin between the feet at y = 0; `root` sits at y = 0.
- `attach_*` nodes always authored; visibility is runtime state and is never baked away.

**Morph-target rules (v1, simplest possible).**
- Exactly four targets, always emitted and index-stable at zero:
  `torso.morphTargetInfluences[0] = squash`, `[1] = stretch`; `head[0] = blink`, `[1] = mouth_open`.
- Initial `weights` come from `prefab.morphs` (named) or the shared defaults (generic).
- Vertex offsets only — no normal/tangent targets in v1 (Q5 documents the v2 trade-off).
- The tool rejects influences outside [0,1]; the runtime clamps.

**Validation rules — all are errors.**
1. Schema: AJV against `definitions.prefab` (unknown keys, enum misses, `#RRGGBB` failures, tier/variation conflicts).
2. Tier: `named` without `attachments` or `outfits.default`; `generic` with `morphs` or `outfits`; generic records
   whose `proportions`/`slots` differ from the shared base (one glb serves all of them).
3. Geometry: `heightMetres` ∈ [0.6, 2.4] and inside the consistency window; every primitive dimension > 0.01 m; no
   NaN; non-degenerate bounds; every attachment's `part`/`socket` resolves.
4. Budgets: named ≤ 1,500 triangles, generic ≤ 1,000; ≤ 24 nodes; ≤ 9 slots (the full closed vocabulary); exactly
   4 morph targets; 0 textures; 0 animations.
5. Uniqueness: slots, node names, attachment pieces, outfit names.
6. Determinism: no timestamps; fixed `asset.generator`; closed-vocabulary insertion order; floats quantised to 1e-4;
   sorted JSON keys; same input ⇒ same sha256.

**Exit codes.** `0` success (`{built, skipped, triangles, bytes}` with `--json`); `1` validation/budget error
(`file:path: message` per failure); `2` `char:check` drift (names the record and both hashes).

**Consumers.** `RNDR-002` (runtime), `DSGN-002` (preview), `CHRP-003` (manifest/gate). No other package may author
`.glb` — that is the whole point of "the standard tool is the sole producer".

| Undo/redo, multi-character compare | nothing blocks on it; adds state machinery |
| Animation/clip preview | no clip assets exist (`animationClips` is metadata) |
| Texture painting, UV tools | v1 glbs are untextured by contract |
| Importing external glTF / `.blend` | agents emit JSON only; the tool is the sole producer |
| Node-level mesh editing, gizmos | rigid primitive rig only |
| Free-form part/morph names | closed vocabularies are the point |
| Writing into `packages/content/json/**` | the pack is committed content, not a scratchpad |
| Mobile/touch layout | post-v0.1 (09:14) |
