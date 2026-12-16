# WS2 — Character Visual Pipeline: packet plan

**Status: ratified plan, wired into the harness.** Decisions are recorded in `00_decisions.md`; the ten packets exist as
template-conformant skeletons in `docs/packets/` and as **QUEUED** rows in `PACKETS.md` (Wave 2). Each packet below is
the planning source of truth; the packet file is what an agent executes. Nothing is claimed until a `task/*` branch is
opened for that packet (08:415), and re-sequencing is the human's (08:410).

## Grounding (what already exists, and where)

| Fact | Source |
| --- | --- |
| `char.roger` = 19 fields, 33 clips, schema-covered | `packages/content/json/characters/roger.json`, `schemas/char.schema.json` |
| kind `character` / prefix `char` / recordKey `characters` / schema `char.schema.json` | `packages/content/src/index.ts:75-95` |
| content-ID prefixes are Architecture-owned; `char.` exists | `packages/shared/src/ids.ts:42-55` |
| no `assets/`; asset-manifest gate loud-skips; `ID_PATTERN` admits only `vfx|cue|bark|prop|item` | `tools/asset-manifest/src/manifest.ts:44` |
| `mesh` primitive renders as a unit **box**; no glTF loader | `packages/render-three/src/entity-visuals.ts:92-100,167-169` |
| renderer has shared geo/material caches, `PoseBuffer`, `ResourceLedger`, zone roots | `packages/render-three/src/*` |
| budgets: draw calls 700/450; skinned-NPC caps 24/16 only in the deferred section | `budgets.ts`, `06:375-400` |
| canon model naming `art/characters/roger/roger_body_base.glb`; models = glTF/GLB | `06:419-470` |
| named cast silhouettes + "generic … shared skeletons"; silhouette test is named-only | `06:142-196` |
| WS8 owns `json/characters/**`, `json/barks/**`, **character prefab data**; Renderer owns `render-three/**`; `shared/**` is Architecture's | `08:63-90, 412-420` |
| mobile excluded from v0.1 | `09:14` (D-908) |
| perf regressions manual; renderer may degrade visuals only | `07:425`, `07:190` |

## Planning decisions (proposals — all routed as CRs, none are canon)

| ID | Decision | Why | Route |
| --- | --- | --- | --- |
| D1 | Prefab parameters live as an optional **`prefab` block inside the character record**, not a new content kind/prefix. | 07:269-276 gives one file per character; 08:74 already calls prefab data WS8's. Avoids a `packages/shared` prefix change. | CCR-1, CCR-3 |
| D2 | Geometry is **procedural from parameters**; `charpipe` is the only `.glb` producer. No Blender, no imported art. | Agents emit JSON only; repo has no art source; "chunky low-poly, readability first". | CCR-1 |
| D3 | v1 = **rigid part hierarchy**, no skinning, closed 4-morph set. | No clip assets exist (`animationClips` are name-keyed metadata); "morph targets simplest possible". | CCR-2 |
| D4 | Colour comes from **named material slots** in the glb; runtime may tint per instance. | Generic tier = one shared base; designer's "colour blocks". | CCR-2, `ARCH-003` |
| D5 | Generic tier = **one base glb** + scale/palette/attachment toggles. No per-NPC glb. | 06:189 "shared skeletons, low-cost reactions"; draw-call budget. | CCR-2 |
| D6 | Output path `assets/characters/<name>/<name>_body_base.glb`; asset id = character id. | 06:429 naming; makes `charId → assetId` identity. Needs `assets/**` (ART-001) + manifest pattern. | XWR-2 |
| D7 | "Mobile" ships **constraints + constants only** in v0.1; runtime behaviour is post-v0.1. | 09:14 excludes mobile; metainstruction is a reducibility rule, not a v0.1 feature. | CCR-2, XWR-4 |
| D8 | Designer preview is **silhouette SVG first**, 3D preview only through `@rbr2/render-three`. | 07:25 "all Three.js code lives in render-three"; silhouette preview also serves 06:195. | XWR-3 |

## Files here

- `00_decisions.md` — Q1–Q13 as decided (Q1/Q2/Q4 by the human, Q3 by precedent, Q5–Q13 defaults)
- `01_sequence.md` — the numbered sequence + parallel batches + critical path
- `02_specs_foundation.md` — CHAR-002, CHAR-003, CHAR-004
- `03_specs_pipeline.md` — CHRP-001, CHRP-002, CHRP-003
- `04_specs_app_runtime.md` — DSGN-001, DSGN-002, RNDR-002, CHRP-004
- `05_parameter_schema.md` — `prefab` field list, named vs generic requirements
- `06_designer_converter.md` — designer v1 scope + `charpipe` contract
- `07_mobile_risks_crs.md` — mobile notes, open questions, every CCR/XWR to file
- `mobile.md` — the post-v0.1 runtime deck (touch, draw distance, NPC counts) each later packet must honour
