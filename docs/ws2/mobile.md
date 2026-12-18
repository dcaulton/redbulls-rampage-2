# Mobile — runtime behaviour deck (post-v0.1)

Companion to `07_mobile_risks_crs.md`. **Nothing here ships in v0.1.** 09:14 (D-908) excludes mobile from the
milestone, and Q7 (`00_decisions.md:15`) settled what this workstream may ship in its place: the constraints and the
constants, never a mobile runtime. `CHRP-004` delivered precisely that — `packages/render-three/src/character-budget.ts`
plus this deck. No code reads the table, and `character-budget.test.ts` guards the claim from both ends: nothing under
`apps/**` may mention the module, and it is not re-exported from the package root.

**Every mobile number below is a proposal (Q7).** It is not canon, has never been playtested, and must not be cited as
though it were. CCR-2 (`07_mobile_risks_crs.md:70`) is the standing request to give 06's performance table a mobile
column; until a human approves it, this file and the constants module are its only home.

## `CHARACTER_TIER_BUDGET` — the table `CHRP-004` landed

Keyed by the tier key `QUALITY_DPR_CAP` already uses (`quality.ts:8`), so `high | medium | low` is exhaustive by
construction: widen the DPR table and the budget table stops compiling. `high` carries 06:394's WebGPU column,
`medium` its WebGL2 fallback column, `low` is the mobile row.

| Field | `high` (WebGPU) | `medium` (WebGL2) | `low` (mobile — **proposal**) | Where the number comes from |
| --- | --- | --- | --- | --- |
| `maxCharacterInstancesPerZone` | 24 | 16 | 8 | 06:394 "animated skinned NPCs per zone"; mobile from `07_mobile_risks_crs.md:22` |
| `maxDistinctAssets` | 2 | 2 | 2 | What CHRP-003 actually committed; the generic tier leaves nothing to cut (`07_mobile_risks_crs.md:13`) |
| `drawDistanceMetres` | 40 | 32 | 18 | `07_mobile_risks_crs.md:21` — a proposal at **every** tier; no 06 line names a draw distance |
| `morphTargets` | `true` | `true` | `false` | M4 |
| `attachmentPieces` | all four | all four | `cap`, `hair` | M5, filtered out of `CHARACTER_ATTACHMENT_PIECES` (`@rbr2/shared`) |
| `updateHz` | 60 | 60 | 30 | Render-side recompute rate only; the simulation tick stays 60 Hz fixed on every tier (06:394) |

Two things the table deliberately does **not** do:

- **It does not restate its neighbours.** Pixel ratio stays in `QUALITY_DPR_CAP` — M6 *is*
  `cappedDevicePixelRatio("low", dpr)` returning 1, not a DPR value copied here — and draw calls, dynamic lights and
  VFX instances stay in `BACKEND_BUDGET_LIMITS` (`budgets.ts:35`).
- **`low` on a desktop is not the mobile row.** `characterTierBudget(tier, capability)` reaches the mobile row only
  when the capability object says `isMobile: true`. A desktop player who picks Low keeps 06:394's fallback cast of 16,
  because 07:190 forbids quality-tier degradation from changing what the player has to dodge — `QUALITY_DPR_CAP.low`
  already means "pixel ratio 1", which is a legitimate desktop choice. `isMobile` does not exist yet: `packages/input`
  is an unowned two-const stub, which is XWR-4.

## Assets (already reducible by contract)

- Same `.glb` + `.binder.json` as desktop; **no separate mobile asset set**. A future split is *generated* by
  `charpipe`, never hand-made.
- One rigid rig, ≤ 9 material slots (the full closed vocabulary), exactly 4 morph targets, no textures, no skins, no
  animations. Any of those can be dropped at runtime without authoring new files.
- Generic tier: one `char.generic_hall_monitor` asset; variation is `heightScaleRange`, `girthRange`, `varySlots`,
  `attachSets`, bounded by `variation.maxVariants` — so a smaller cast costs nothing on disk.

## Runtime behaviours to stub or implement

None of these exist. The last column is what `CHRP-004` changed for each one: not a behaviour, the number's address,
so the packet that builds M2 does not have to decide how far a phone can see by inventing one.

| # | Behaviour | Detail | Owner | Table field |
| --- | --- | --- | --- | --- |
| M1 | Touch controls | Left virtual stick → `move_forward` / `move_back` / `move_left` / `move_right`; right-half drag → camera orbit; on-screen buttons → `jump`, `interact`, `prank`, `vault`, `pause`. Touch emits the same **action state** as keyboard (`DEFAULT_BINDINGS`); no new verbs, no raw-key consumption downstream | `packages/input` (XWR-4) | — |
| M2 | Draw distance | Cull by `drawDistanceMetres`; zone blend weight multiplies the radius; named characters immune inside 25 m; generic culled first; no decimated LOD meshes in v1 | Renderer | `drawDistanceMetres` |
| M3 | NPC count | Live character instances per active zone; ragdoll NPCs ≤ 1 (3/6 desktop); instance pool reused, never cloned per tick | Authorities + Renderer | `maxCharacterInstancesPerZone` |
| M4 | Morphs | Disabled: influences pinned to 0; backends may drop morph attributes | Renderer | `morphTargets` |
| M5 | Attachments | `cap` / `hair` only; `apron` / `backpack` hidden regardless of outfit | Renderer (reads binder) | `attachmentPieces` |
| M6 | Resolution / lights | `cappedDevicePixelRatio("low", dpr)` = 1 (`quality.ts:15`); baked lighting only, zero shadow-casting lights (06:88) | Renderer | — (stays in `QUALITY_DPR_CAP`) |
| M7 | UI reachability | Pause and skip reachable without hover; debug labels opt-in; HUD contrast rule (06:104) unchanged | `packages/ui` | — |
| M8 | Audio | Unchanged: same buses, same autoplay gate; fewer simultaneous voices (06:394: 16 vs 24) selected by the audio tier | `packages/audio` | — (audio tier, not this table) |

`updateHz` has no row above: it is a new field this packet named, and the nearest thing in the corpus is 06:394's
"physics update — 60 Hz fixed / 60 Hz fixed or 30 Hz fallback". It is **not** the simulation tick.

## Open before any of it is built

Written up as findings F-1…F-4 in `docs/packets/CHRP-004.md`; summarised here because whoever implements M2-M6 is the
one who has to resolve them.

1. **M3 is not visual-only degradation.** Hiding an apron changes nothing the player can act on; capping how many
   authorities exist changes what the player can be seen by, which 07:190 puts off-limits to the renderer. That is why
   `character-budget.ts` exports data and no enforcement. Somebody has to decide cast density on the simulation side,
   and it is not this module.
2. **`CHARACTER_INSTANCE_CEILING` (`gltf-character.ts:47`) is now half of this table.** Its own header says it is the
   minimum needed to keep the budget loud until `character-budget.ts` existed. Retiring or re-keying it is a Renderer
   call — the test pins the two together so neither can drift silently in the meantime.
3. **The plan's own M2 numbers contradict.** `07_mobile_risks_crs.md:21` wants named characters never culled inside
   25 m *and* an 18 m mobile draw distance. Both cannot hold. The table keeps the 18 m proposal and the test names the
   clash rather than quietly fixing one side of it.
4. **`updateHz` has no canon line.** It is a proposal at all three tiers, not just the mobile one, and needs either a
   06 row (CCR-2) or deletion by whoever implements it.

## What would have to be true first

`isMobile` from an owned `packages/input` (XWR-4), a playtested mobile column replacing this proposal (Q7), and a
device to playtest on. Until then the table's job is to stop the next packet from minting its own numbers.

## Non-goals

Separate mobile asset set, mobile designer, gesture combos, device-orientation camera, autorun, offline PWA work.
