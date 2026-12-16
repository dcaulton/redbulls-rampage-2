# Mobile — runtime behaviour deck (post-v0.1)

Companion to `07_mobile_risks_crs.md`. Nothing here ships in v0.1 (09:14, D-908); this is the list later packets must
implement or stub, and the reason every WS2 asset stays reducible.

## Assets (already reducible by contract)

- Same `.glb` + `.binder.json` as desktop; **no separate mobile asset set**.
- One rigid rig, ≤ 9 material slots (the full closed vocabulary), exactly 4 morph targets, no textures, no skins, no animations.
- Generic tier: one `char.generic_v1` asset; variation is `heightScaleRange`, `girthRange`, `varySlots`,
  `attachSets`, bounded by `variation.maxVariants`.

## Runtime behaviours to stub or implement

| # | Behaviour | Detail | Owner |
| --- | --- | --- | --- |
| M1 | Touch controls | Left virtual stick → `move_forward` / `move_back` / `move_left` / `move_right`; right-half drag → camera orbit; on-screen buttons → `jump`, `interact`, `prank`, `vault`, `pause`. Touch emits the same **action state** as keyboard (`DEFAULT_BINDINGS`); no new verbs, no raw-key consumption downstream | `packages/input` (XWR-4) |
| M2 | Draw distance | `drawDistanceMetres` per tier (18 mobile / 32 WebGL2 / 40 WebGPU — proposal); zone blend weight multiplies the radius; named characters immune inside 25 m; generic culled first; no decimated LOD meshes in v1 | Renderer |
| M3 | NPC count | ≤ 8 live character instances per active zone (16 WebGL2 / 24 WebGPU per 06:394); ragdoll NPCs ≤ 1 (3/6 desktop); instance pool reused, never cloned per tick | Authorities + Renderer |
| M4 | Morphs | Disabled: influences pinned to 0; backends may drop morph attributes | Renderer |
| M5 | Attachments | `cap` / `hair` only; `apron`/`backpack` hidden regardless of outfit | Renderer (reads binder) |
| M6 | Resolution / lights | `cappedDevicePixelRatio("low", dpr)` = 1 (`quality.ts:8`); baked lighting only, zero shadow-casting lights (06:88) | Renderer |
| M7 | UI reachability | Pause and skip reachable without hover; debug labels opt-in; HUD contrast rule (06:104) unchanged | `packages/ui` |
| M8 | Audio | Unchanged: same buses, same autoplay gate; fewer simultaneous voices (06:394: 16 vs 24) selected by the audio tier | `packages/audio` |

## Non-goals

Separate mobile asset set, mobile designer, gesture combos, device-orientation camera, autorun, offline PWA work.
