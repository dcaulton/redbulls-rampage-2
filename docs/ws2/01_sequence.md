# 01 — Packet sequence

| # | Packet | Title | Workstream | Depends on | Truly blocks |
| --- | --- | --- | --- | --- | --- |
| 0 | `ARCH-003` | `RenderEntity.visualState`: shared presentation channel for character look | Architecture / App Boot | — | — |
| 1 | `CHAR-002` | Prefab parameter schema v1 + `prefab` block on the char record | Characters / Models | — | 2,3,4,5,6 |
| 2 | `CHAR-003` | Roger named-tier prefab | Characters / Models | CHAR-002 | 5, 8 |
| 3 | `CHAR-004` | Generic tier: shared base + variation slots | Characters / Models | CHAR-002 | 5, 8 |
| 4 | `CHRP-001` | `tools/charpipe` core: prefab → rigid mesh → `.glb` + binder sidecar | Characters / Models | CHAR-002 (schema; fixtures fine) | 5, 7, 8 |
| 5 | `CHRP-002` | Converter strictness, determinism, `char:build` / `char:check` CLI | Characters / Models | CHRP-001 + (CHAR-003 or CHAR-004) | 7, 8 |
| 6 | `DSGN-001` | Designer v1a: edit + load/save/validate + silhouette preview | Characters / Models | CHAR-002 | 7 |
| 7 | `DSGN-002` | Designer v1b: live glTF preview + morph/attachment/outfit controls | Characters / Models | DSGN-001, CHRP-002 | — |
| 8 | `CHRP-003` | Committed assets: `assets/characters/**` + manifest + real `assets:validate` | Characters / Models | CHRP-002 | 9 |
| 9 | `RNDR-002` | Renderer glTF path: mesh → glb, slot tint, morph/attachment state, tier caps | Renderer | CHRP-003, CHAR-003 | 10 |
| 10 | `CHRP-004` | Mobile-readiness constants + deck of post-v0.1 runtime stubs | Characters / Models | RNDR-002 | — |

## Execution batches

- **Batch A (serial, foundation):** `CHAR-002`. Nothing else can start: every other packet validates against
  the shape it fixes, and the designer UI is derived from it.
- **Batch B (four agents in parallel, no shared files):** `CHAR-003` (roger.json), `CHAR-004`
  (generic_*.json), `CHRP-001` (`tools/charpipe/**`), `DSGN-001` (`apps/character-designer/**`).
- **Batch C (serial):** `CHRP-002` — needs one real prefab and the core builder.
- **Batch D (parallel, after C):** `CHRP-003` (assets + manifest + tooling CRs) and `DSGN-002` (preview, which needs the built glb path but writes no tool).
- **Batch E:** `RNDR-002` — Renderer-owned, gated on the ARCH-003 shared-interface field (`RenderEntity.visualState`,
  W2-0) and on at least one committed glb.
- **Batch F (post-v0.1):** `CHRP-004`.

## Critical path

`CHAR-002 → CHAR-003 → CHRP-001 → CHRP-002 → CHRP-003 → RNDR-002 → CHRP-004`

Everything else is a side branch that merges into that path without sharing files.

## Deliberately not in this sequence

- **P0 cast records** (Mario, Beulah, Fat/Crazy Freddy, Fortuna) — 06:142-196 gives their silhouettes, so they are
  writable with `CHAR-002`'s schema, but no packet in v0.1 needs them and CHAR-001's note ("the packet that needs
  an NPC writes it") still applies. File one record per character when a prank, cutscene or authority packet
  consumes it.
- **Skeletal animation / clip assets** — `char.roger.animationClips` is a name-keyed table with no asset path, and
  no animation source exists. v1 motion is procedural (bob/lean/step) on a rigid rig.
- **LOD generation** — mobile is post-v0.1 (09:14); `CHRP-004` only fixes constants.
- **`json/barks/**`** — WS8 owns it, but 05:280-285 gives no bark ids; inventing them is the CONTENT-001 note-6 error.

## Size sanity (08:90, 1-2 h typical)

| Packet | Estimate | Why |
| --- | --- | --- |
| CHAR-002 | 2 h | one schema definition + 14-20 schema tests |
| CHAR-003 | 1 h | pure data, one file |
| CHAR-004 | 1.5 h | two files + variation rules |
| CHRP-001 | 2 h | builder + writer + fixture tests |
| CHRP-002 | 1.5 h | validation + CLI + determinism test |
| DSGN-001 | 2 h | app shell + forms + silhouette SVG |
| DSGN-002 | 2 h | preview integration |
| CHRP-003 | 1.5 h | generated binaries + manifest + gate |
| RNDR-002 | 2 h | loader + cache + caps |
| CHRP-004 | 1 h | constants + docs |

Anything that overruns splits rather than merging a partial no-touch violation (08:222).
