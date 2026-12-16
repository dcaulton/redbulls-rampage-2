# 07 — Mobile notes, risks, and every request to file

## Mobile reduced-functionality notes

**Scope statement first.** 09:14 (D-908) excludes mobile from v0.1, while the WS2 metainstruction says "mobile is
reduced functionality only". Those reconcile as **D7**: v0.1 ships *constraints and constants*, not a mobile
runtime; nothing in this plan implements device detection, touch input or culling behaviour.

**Rules every packet in this plan must respect now (no code, just shape).**
- Assets are **reducible**: one rigid rig, ≤ 9 slots, 4 morph targets, no textures, no skins, no animations. Any
  of those can be dropped at runtime without authoring new files.
- No separate mobile asset set, ever. A future split must be *generated* by `charpipe`, not hand-made.
- Generic tier stays one glb (`char.generic_v1`) + variation toggles → a smaller cast costs nothing on disk.
- Material clones are bounded by `variation.maxVariants` so a mobile spawn budget cannot explode draw calls.

**Behaviours later packets must implement or stub (post-v0.1).**

| Behaviour | Contract | Owning packet |
| --- | --- | --- |
| Touch controls | left virtual stick → `move_forward/back/left/right`; right-half drag → camera orbit; on-screen buttons `jump`, `interact`, `prank`, `vault`, `pause`. Touch maps into the **same action ids** as `DEFAULT_BINDINGS` (`packages/input/src/index.ts`) — systems consume actions, never raw keys (07) | Input packet (XWR-4) |
| Draw distance | cull by `drawDistanceMetres` (18 mobile / 32 WebGL2 / 40 WebGPU, proposal); zone weight multiplies it; named characters are never culled inside 25 m; generic culled first | Renderer (`CHRP-004` table + RNDR culling) |
| NPC count | ≤ 8 live character instances per active zone (vs 16 WebGL2 / 24 WebGPU from 06:394); ragdoll NPCs ≤ 1; instance pool reused, not cloned per tick | Authorities + Renderer |
| Morphs | off — influences stay 0, attributes skipped where the backend allows it | Renderer |
| Attachments | cap / hair only; apron and backpack hidden | Renderer (uses `binder.attachments`) |
| DPR / lights | `cappedDevicePixelRatio("low", dpr)` = 1 (`quality.ts`); baked lighting only, no shadow-casting lights | Renderer |
| Touch UI | pause and skip remain reachable without hover; debug labels become opt-in | UI (later) |

**Explicit non-goals.** Separate mobile asset set, mobile designer, gesture combos, device-orientation camera,
autorun.

---

## Open questions / risks (pinned log — status in `00_decisions.md`)

**Every item below is decided.** Q1, Q2, Q4 by the human; Q3 by precedent; Q5–Q13 are the accepted defaults in
`00_decisions.md`. This table stays as the *why* behind each decision, and as the place a future packet points at when
it re-opens one.

| ID | Question | Blocks | Decision |
| --- | --- | --- | --- |
| Q1 | Which "four confirmed basics"? | `DSGN-001` | Proportions / colour-material / morphs / outfits |
| Q2 | `prefab` field vs new content kind? | `CHAR-002` | Nested `prefab` field; no new prefix |
| Q3 | Sign-off for borrowing `char.schema.json` from WS7? | `CHAR-002` | Granted by precedent (CHAR-001, PR #12) |
| Q4 | glb location? | `CHRP-003` | `assets/characters/<name>/<name>_body_base.glb` |
| Q5 | Accept a rigid rig for v1? | `CHRP-001` | Yes; skeletal animation is post-v0.1 |
| Q6 | Generic identity model? | `CHAR-004`, `RNDR-002` | One record per role + runtime `variantIndex` |
| Q7 | Mobile scope? | `CHRP-004` | Post-v0.1; mobile column is a proposal |
| Q8 | Commit binaries? | `CHRP-003` | Yes — determinism makes it safe |
| Q9 | 16-node rig draw cost? | `CHRP-001` | Keep the rig; merge cosmetic parts later if measured hot |
| Q10 | Silhouette test owner? | `CHAR-003` | Designer SVG for v1; no pack rule yet |
| Q11 | `modelStage` promotion? | `RNDR-002` close-out | Own small packet after the first approved glb |
| Q12 | Root scripts + CI job? | `CHRP-001`/`CHRP-002` | XWR-5; human wires them |
| Q13 | `assets:validate` SKIP removal? | `CHRP-003` | XWR-2, never an agent "fix" |

**Known risks (accepted, documented).**
- *Determinism drift*: a `three`/Node upgrade changing float formatting breaks `char:check`. Mitigation: quantization
  to 1e-4 and a fixture-hash test in the tool.
- *Grey-box look*: procedural primitives may read as placeholders longer than expected. That is on-style for
  `modelStage: "placeholder"` and is what the designer/silhouette loop exists to iterate.
- *Layer confusion*: `player.roger` (engine) vs `char.roger` (content) is CHAR-001's XWR-3 and is still open; the
  asset id `char.roger` inherits the ambiguity, so `RNDR-002` must key on content ids only.

---

## Context change requests (CCR — filed in PR bodies, never edited directly; D-807)

| ID | Doc | Ask | Why | Blocks |
| --- | --- | --- | --- | --- |
| CCR-1 | `07_TECH_ARCHITECTURE.md` | (a) Record that a character record may carry an optional `prefab` block, validated by the existing `char` schema. (b) Record the tool `tools/charpipe` with `char:build` / `char:check`, the output path `assets/characters/<name>/<name>_body_base.glb`, and that determinism is a gate. (c) Note that the renderer ignores `RenderEntity.color` for glb entities. | 07's structure list names `characters/*.json` but not prefab, the tool, or the asset path | CHAR-002, CHRP-002, RNDR-002 |
| CCR-2 | `06_AUDIO_AND_VISUAL_STYLE.md` | Add a "Character rig vocabulary" block: the closed part list, the 9 slot names, the 4 morph names, and the named/generic style rule. Map `06:429`'s `art/characters/...` naming to `assets/characters/...`. Add the mobile column (proposal) beside the perf table. | The vocabularies must have a canonical home before a second consumer mints its own | CHAR-002..004, CHRP-004 |
| CCR-3 | `02_CHARACTERS.md` | Add a `Prefab tier` column (named / generic) beside `Model stage` in the roster and the acceptance list. | `modelStage` says placeholder/approved; tier is what decides glb sharing | CHAR-003, CHAR-004 |
| CCR-4 | `08_AGENT_WORKFLOW.md` | Extend the Characters/Models row (08:74) with `apps/character-designer/**`, `tools/charpipe/**`, `assets/characters/**`, and note that `char.schema.json` borrows under WS7. | The row today names only the two json dirs and "character prefab data"; the designer and tool have no declared home | all |

## Cross-workstream / shared-interface requests (XWR — human approval required; 08:82, 08:417)

| ID | Target | Ask | Blocking? |
| --- | --- | --- | --- |
| XWR-1 | Architecture — `packages/shared/src/renderer.ts` | Add an optional `visualState` to `RenderEntity`: `{ morphs?: Partial<Record<"squash"\|"stretch"\|"blink"\|"mouth_open", number>>; attachments?: readonly ("cap"\|"hair"\|"apron"\|"backpack")[]; slots?: Partial<Record<SlotName, number>>; variantIndex?: number }`, and a matching `CharacterSlotName` type. | **Yes** for morph driving, per-slot tint and outfit switching; **no** for RNDR-002's load path |
| XWR-2 | Tooling — `tools/asset-manifest/src/manifest.ts` + CI | Extend `ID_PATTERN` to accept `char.` (asset ids reuse the character id), add 3 tests, and remove `assets:validate` from `tools/ci/skip-gate.mjs` once `assets/characters/manifest.json` exists. | **Yes** for CHRP-003 |
| XWR-3 | Renderer — `packages/render-three` | Export `loadCharacterAsset(assetId)` / `disposeCharacterAsset(assetId)` for the designer's preview, and confirm the `three/examples/jsm/loaders/GLTFLoader` import's bundle cost against the current 797 kB app chunk. | **Yes** for DSGN-002 |
| XWR-4 | Architecture + Input — `packages/input` (currently an unowned two-const stub) | Assign the package an owner for post-v0.1; add touch → action-id mapping per `DEFAULT_BINDINGS` and an `isMobile` capability flag consumed by `CHARACTER_TIER_BUDGET`. | No (post-v0.1) |
| XWR-5 | Architecture — root `package.json` + `tools/ci` | Add `char:build` / `char:check` scripts and a CI job running both (`char:build` into a temp dir, `char:check` against committed assets). | **Yes** for CHRP-002/003 |

Non-blocking, informational: CHAR-001's XWR-1 (physics/boot should read `stance` from the record) and XWR-3
(`player.roger` vs `char.roger`) are both still open and touched by `RNDR-002`'s id keying; they are not re-filed
here.

