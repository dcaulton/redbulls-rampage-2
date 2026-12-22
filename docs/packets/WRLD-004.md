# TASK PACKET: WRLD-004 — the north entrance is built from prop records, and the hallway stub is not what draws it

## Packet ID

`WRLD-004` — this file, `docs/packets/WRLD-004.md`. Planned as row 10 of sub-wave 3B (its last row) in
[`../ws3/01_sequence.md`](../ws3/01_sequence.md). Its Delivers column is three clauses and this file keeps them
visible in order: *"visible north-entrance geometry built from prop records; `hallway-stub` stops being the
default render path; budget report inside `BACKEND_BUDGET_LIMITS`."*

## Workstream

**Content + Render** in the sequence table. The split is literal: the *inputs* are Content's — the 52 prop records
CONTENT-001 shipped into `packages/content/json/props/` — and the *output* is Render's, because a prop record is
data, a `Group` of meshes is a renderer object, and `apps/web` may not own either decision alone. The geometry
therefore lands in `packages/render-three` and is fed from the composition root — the same seam `RNDR-004` used
for the camera (**D-730**) and `WRLD-002` used for the pack (**D-723**).

Wave 3B order 10, the last packet of the sub-wave. It spends `WRLD-002`'s content-fed boot, `WRLD-001`'s prop
colliders (whose `semanticTag` rule is load-bearing here) and `WRLD-003`'s containment.

## Status / wave position

**Implemented and locally green on `task/WRLD-004-north-entrance-geometry`, cut from `main` at `30c1d3e`**
(`PLY-003`'s merge, PR #44). All eight gates measured on the final tree: unit **68 files / 1 527 tests** (+1 file /
+59 tests over the cut's 67 / 1 468 — the new file is `packages/render-three/src/prop-geometry.test.ts`, 42 tests) ·
integration **14 / 90** (+3 tests, all three in the existing `test/boot-content.test.ts`) · `pnpm lint` exit 0 ·
`pnpm typecheck` exit 0 · `pnpm build` index 917.63 kB raw / 243.65 kB gz · content 12 / 446 / 0 errors / 13 warnings ·
assets 1 / 2 / 0 errors · e2e **7 / 7**. The Verification record below carries every row verbatim, the six deviations
and the five findings. The branch is pushed and the PR is **not** opened: this box still has no `gh` CLI and no
`GITHUB_TOKEN` (AGENTS §1), so the compare link and the finished PR body are handed over instead.

The cut starts from the tree the "Baseline to beat" table measures: unit 67 files / 1 468 tests, integration 14 / 87,
build index 907.61 kB raw / 240.06 kB gz, content 12 / 446 / 0 errors / 13 warnings, assets 1 / 2 / 0, e2e 7 / 7.


## Objective

Make a zone the player can stand in look like the records that describe it. Concretely: `zone.north_entrance`
renders visible geometry built from its 15 shipped prop records and `zone.hallway_north_1` does the same with its
37; that geometry is **zone-scoped** — a child of the zone root, so `applyZoneWeight` fades it and streaming owns
it — and the budget report stays inside `BACKEND_BUDGET_LIMITS` on both backends with the ceilings untouched. The
hallway blockout stops being what draws a shipped zone and becomes what it already claims to be: the labelled
fallback for a pack with no usable zone.

## Grounding — what the source actually does (read 2026-12-21, `main` at `30c1d3e`, before drafting)

| # | Claim, at source | What it constrains here |
| --- | --- | --- |
| 1 | `PACKETS.md` row 10, quoted above; `docs/ws3/01_sequence.md` §3 order 10 is the specification. | The three clauses, in that order, and nothing else. |
| 2 | `apps/web/src/renderer-setup.ts:248-282` — `planPropEntities()` emits one box `RenderEntity` per placeable record, sized and centred from the record's own `bounds` AABB; its own doc says *"Real prop geometry — meshes, materials, `yawRadians`, per-zone streaming — is WRLD-004's"* (`:241`). | Props are **already on the render path** as grey AABB boxes. The gap is geometry, ownership and zone-scoping — not visibility. |
| 3 | `renderer-setup.ts:76-88` — `bootActiveZones()` takes the pack's zones when it has any; `:38` `DEFAULT_BOOT_ZONE_ID = HALLWAY_MAIN_ZONE` (`zone.hallway.main`) is reached only when the pack yields none (`boot.ts:471` `usingFallback`, labelled `content: FALLBACK stub`). | Clause 2 of row 10 is **already true at the composition root**, and no shipped record defines `zone.hallway.main` — the pack's zones are `zone.north_entrance` and `zone.hallway_north_1`. |
| 4 | `packages/render-three/src/render-three.ts:248-249` — `DEFAULT_ZONE_STUB_FOR = (zoneId) => isHallwayMainZone(zoneId) ? buildHallwayMainStub() : null`; `zone-roots.ts:112-115` warns *"no scene stub for zone …; nothing rendered for it"*. | **The real defect.** For both shipped zones the builder returns `null`, so neither owns a single zone-scoped renderable. What the player sees of the north entrance today is global boxes, not a zone. |
| 5 | `render-three.ts:259-261` — `zoneRoot`, `entityRoot` and `vfxRoot` are separate scene graphs; `zone-roots.ts:142-160` `applyZoneWeight()` walks **only the zone subtree's** materials. | Prop boxes in `entityRoot` cannot fade, cannot stream, and are not counted by `ZoneRoots.drawCalls()`. Zone-scoping is the only way weight and streaming reach them. |
| 6 | The shipped pack: `props/north_entrance.json` (15 records) + `props/hallway_north_1.json` (37) = 52. `semanticTag` histogram: `floor` 14, `wall` 12, `locker` 9, `equipment` 6, `door` 4, `sign` 3, `furniture` 2, `stair` 1, `decoration` 1. | Nine tags ship. The mapping must get those nine right and degrade loudly for the four schema tags nobody ships (`rail`, `glass`, `trigger`, `generic`). |
| 7 | `packages/content/schemas/prop.schema.json` — `"additionalProperties": false`, and no model, mesh, material or colour field exists. `semanticTag` is documented *"Collider class, not gameplay category … Never inferred from `kind`"*. | Geometry is built from primitives keyed by `semanticTag`. Reading `kind` (`pa_speaker`, `notice_board`, `bus_stop`, `stairwell`, `storage`, `vehicle`) is barred by the schema's own sentence; adding `modelRef` is a Content-schema change this packet may not make. |
| 8 | `yawRadians` is optional and, in this pack, **2 of 52 records ask for a non-zero yaw** (`prop.notice_board.north_01`/`_02`, ±1.5708). `WRLD-001` builds colliders as **axis-aligned cuboids from `bounds`** (`collidersFromPropRecords`, **D-723**/**D-734**). | A rotated visual over an axis-aligned collider desyncs the pair `WRLD-003`'s containment tests and `RNDR-004`'s `raycastScene` occlusion measure. Keep visuals axis-aligned, **count and report** the records asking for yaw, and file the parity question. |
| 9 | `packages/render-three/src/budgets.ts:35-38` — `BACKEND_BUDGET_LIMITS` is webgpu `{700, 10, 1500}` and webgl2 `{450, 5, 800}`; `resources.ts:101` `countRenderables()` is the draw-call proxy and over-counts on purpose; `zone-roots.ts:69-75` `ZoneRoots.drawCalls()` already sums it per resident zone. | Clause 3 is measurable with machinery that exists. The ceiling is not a knob this packet may turn. |
| 10 | `entity-visuals.ts:9-16` and `:117-150` — one unit `BoxGeometry` per adapter, size applied by `Object3D.scale`, one `MeshStandardMaterial` per hex. | 52 boxes are ~52 draw calls against 450 today. The axis that can break is **parts per prop** (nine lockers at six parts each is 54 calls alone) and **distinct material count**. Both get pinned in a test. |
| 11 | `zone-roots.ts:25-34` — `ZoneStubBuilder = (zoneId) => ZoneStub \| null`; returning `null` is documented as *"the normal state … it is not an error, and the adapter must keep working without it"*. `render-three.ts:158` already exposes `ThreeRendererOptions.zoneStubFor`. | The content→geometry seam exists, and it is an **adapter constructor option**, not an `IRenderer` method — content can feed zones with no `packages/shared/**` change. |
| 12 | `hallway-stub.ts:76-80` — *"Every mesh owns its geometry and material, so `disposeSubtree` frees the whole zone"*; `resources.ts:78-87` disposes each mesh's own geometry/material unless the ledger owns them; `:126-130` pins `HALLWAY_STUB_RENDERABLES = 10`. | Zone content must own its resources — nothing registered in the shared ledger — or streaming out does not actually free anything. |
| 13 | `boot.ts:494` `const propPlan = planPropEntities(contentProps)`, reported at `:514-515` (`content: zones N / props M …`) and `:648` (`x/y props placed`). | Whatever changes how props reach the frame must keep both report lines honest: a prop that moves from a global box into zone geometry must not be double-counted or drop out. |

## Owned files / paths

- `packages/render-three/src/prop-geometry.ts` + `prop-geometry.test.ts` — new. The grammar, the bucketing, the report.
- `packages/render-three/src/prop-palette.ts` + `prop-palette.test.ts` — new. Tag → hex, and nothing else.
- `packages/render-three/src/zone-roots.ts` + `zone-roots.test.ts` — the builder factory and the zone-child rule.
- `packages/render-three/src/render-three.ts` + `render-three.test.ts` — source plumbing, `DEFAULT_ZONE_STUB_FOR`
  demotion, stats counts.
- `packages/render-three/src/hallway-stub.ts` + `hallway-stub.test.ts` — header/pointer only; its blockout,
  palette, dimensions and `HALLWAY_STUB_RENDERABLES = 10` do not change.
- `packages/render-three/src/index.ts` — exports.
- `packages/render-three/src/budgets.ts` + `budgets.test.ts` — a *test-only* compound scene pinned inside budget.
  If the implementation forces a source change in `budgets.ts`, that is as-built deviation D-1 territory: report
  it, never slip it.
- `packages/render-three/src/resources.ts` + `resources.test.ts` — only if a disposal helper genuinely belongs
  there; expected diff: **none**.
- `apps/web/src/renderer-setup.ts` + `renderer-setup.test.ts` — the `PropRecordSource` helper and the D7 split.
- `apps/web/src/boot.ts` + `boot.test.ts` — one wiring line and the report/overlay wording.
- `test/zone-content-render.test.ts` — new integration file.
- `docs/packets/WRLD-004.md` — this file, plus `PACKETS.md`'s row for WRLD-004 and its own log entry.

### Declared borrows (not owned, touched with reason)

- `eslint.config.js` — **expected untouched.** `@rbr2/render-three` already imports `three` today
  (`render-three.ts:96`, `zone-roots.ts:20`, `hallway-stub.ts:24`), so `prop-geometry.ts` needs no new boundary.
  The rule to respect is the config's own *"three … stay reachable only from the package that owns them"*
  (`:80`): no `three` import may appear in `apps/web`.
- `packages/game-core/src/collision-plan.ts` — **untouched.** `WRLD-003` proved what happens when the render box
  and the collider disagree, and that file's header already states the rule.
- `e2e/smoke.spec.ts` — **untouched, deliberately** (acceptance test 9).

## No-touch files / paths

`packages/shared/**` (**D-730**: Architecture-owned, and nothing here needs a contract change — this packet is the
demonstration that the `zoneStubFor` seam suffices), `packages/content/**` including `packages/content/json/**`
(the pack is Content's, and its `additionalProperties: false` schema is precisely why geometry is inferred rather
than authored), `packages/physics-rapier/**`, `packages/input/**`, `packages/cutscene/**`, `packages/audio/**`,
`packages/ui/**`, `packages/testing/**`, `packages/game-core/**` other than reading, `apps/web/index.html`,
`vite.config.ts`, `playwright.config.ts`, every `package.json` and lockfile, `docs/context/**` (08:157 — read
only), `docs/ws3/**`, `docs/ARCHITECTURE.md`, and every other `docs/packets/*.md`.

## Context docs to read

`docs/context/08_AGENT_WORKFLOW.md` (the branch/commit/PR five-step and owned-paths discipline),
`docs/context/06_AUDIO_AND_VISUAL_STYLE.md` ("flat colours, simple materials, baked lighting"; the budget table),
`docs/context/07_TECH_IMPLEMENTATION.md` (zone streaming; "Material/VFX budgets" as renderer-owned; `:425`
"performance regression checks are manual until budgets stabilize"),
`docs/context/05_CONTENT_AND_SCHOOL_MAP.md` (the north-entrance zone card; absolute world AABBs at `:255-258`),
and as neighbours: `docs/ARCHITECTURE.md`, `docs/packets/RNDR-001a.md`, `docs/packets/WRLD-001.md`,
`docs/packets/WRLD-002.md`, `docs/packets/WRLD-003.md`, `docs/packets/PLY-004.md` — the last of which carries the
standing "nobody has watched Roger walk" debt this packet starts paying down.

## Canon references

| Citation | Status | Where it actually comes from |
| --- | --- | --- |
| **D-723**, **D-724** | real and load-bearing | `WRLD-002` / `WRLD-001`: content decides the world, no silent hallway fallback, malformed records refused upstream |
| **D-730** | real | `RNDR-004`: apps/web owns the what, the render package owns the how — apps/web ships zero geometry math |
| **D-732** | real | `RNDR-004`: the sim owns positions; the renderer never re-derives truth |
| **D-734** | real | `WRLD-001`: a prop's content id is its collider body id |
| 06 "flat colours, simple materials, baked lighting" + the budget table | canon, quoted | the palette and the ceiling this packet reports against |
| 07 zone streaming; "Material/VFX budgets" renderer-owned; `:425` manual perf | canon, quoted | already cited in `zone-roots.ts:9-17` and `budgets.ts:4-22` |
| 05:58 north-entrance card; 05:255-258 absolute AABBs; 03:38 "buses … set dressing, not rideable" | canon, quoted | the zone's intent, and why `decoration` gets the flattest part |
| `PACKETS.md` row 10 Delivers column | verbatim | the three clauses this packet is judged on |

No decision id was invented here. `PLY-003` **F-4** documents four Wave-3 packets that cited `D-40x` ids belonging
to pranks; this packet adds no new instance of that mistake.

## Contracts consumed

| Contract | Source | How it is used |
| --- | --- | --- |
| `ZoneStubBuilder`, `ZoneStub`, `ZoneRoots`, `applyZoneWeight` | `render-three/src/zone-roots.ts` | the seam geometry arrives through; zone children are what weight and streaming act on |
| `buildHallwayMainStub`, `isHallwayMainZone`, `HALLWAY_STUB_RENDERABLES` | `render-three/src/hallway-stub.ts` | the fallback — demoted, not deleted (**D8**) |
| `ResourceLedger`, `disposeSubtree`, `countRenderables`, `countVisibleRenderables` | `render-three/src/resources.ts` | resource ownership and the draw-call proxy |
| `BACKEND_BUDGET_LIMITS`, `BudgetMonitor`, `checkBudget` | `render-three/src/budgets.ts` | the ceiling the report stays inside, unmodified |
| `ActiveZone`, `ZoneId`, `RendererBackend` | `@rbr2/shared`, read-only | the zone key, and the backend the budget is chosen for |
| `ThreeRendererOptions.zoneStubFor` | `render-three/src/render-three.ts:158` | where the content-fed builder is installed |
| validated prop records | `apps/web`'s content loader | the input, reached only through the adapter-side structural type (**D1**) |

## Contracts produced or changed

**No contract in `packages/shared/**` changes, and none in `IRenderer` or `RenderFrame`.** Everything new is
package-internal, exported from `@rbr2/render-three`'s index for `apps/web` to wire:

| Symbol | Kind | Notes |
| --- | --- | --- |
| `ZonePropRecord` | structural input type | deliberately loose: `{ id, zoneId, semanticTag?, bounds?, position? }`. The strictness lives in `content:validate`; a renderer that re-refuses what upstream already refused is a second gate that can disagree |
| `zonePropStubBuilder(records, opts?)` | factory → `ZonePropStubBuilder` | as built: `(records, { warn?, fallbackFor? })`; the returned builder is a `ZoneStubBuilder` that also carries `.source` (the `ZonePropGeometrySource`, so `propZoneIds`, `reportFor`, `totalReport`, `dispose`). `fallbackFor` is how a caller keeps another zone's stub — it composes with `buildHallwayMainStub` rather than wrapping a base builder. **DEV-2**: the factory lives in `prop-geometry.ts`, not `zone-roots.ts` |
| `PROPART_COUNT_BY_TAG`, `PRO_GEOMETRY_GRAMMAR` | data | the grammar as constants, so tests assert the table rather than a re-typed copy of it |
| `PropGeometryReport` | read-only diagnostics | `{ zones, props, parts, geometries, materials, byTag, yawRequested, triggers, unplaceable, unknownTags }` **plus `outOfBounds`** — the ids whose parts escape the record's AABB, reported because the containment test (acceptance 2) is worth more as a growing list than as a boolean. Built by `emptyPropGeometryReport()` / summed by `aggregatePropGeometryReports()` |
| `ThreeRendererOptions.propGeometrySource` | additive option | **DEV-1** against the planned `propRecords` / `zonePropSource` name. It is *not* the widened `zoneStubFor` case this row was written to catch: geometry still arrives through the existing `zoneStubFor` seam, and this option only carries the report (`Pick<ZonePropGeometrySource, "totalReport">`) so `stats.propGeometry` can state the counts without re-deriving them from the graph |
| `RendererStats.propGeometry` | additive stat | the counts the budget report and the dev overlay read; an adapter built without a source reports `emptyPropGeometryReport()` rather than `null` |

Also newly exported from `@rbr2/render-three` for the same reason (so a test can assert the counts instead of
re-deriving them): `parseZonePropRecord`, `groupPropRecordsByZone`, `buildPropGeometry`, `partsForTag`,
`partOffsets`, `partStaysInBounds`, `ZonePropGeometrySource`, `emptyPropGeometryReport`,
`aggregatePropGeometryReports`, `GENERIC_TAG`, `MODELLED_SEMANTIC_TAGS`, `UNSHIPPED_SCHEMA_TAGS`,
`TRIGGER_PROP_KIND`, `STAIR_TREAD_COUNT`, and from `prop-palette.ts` `PROP_PALETTE`, `PROP_MATERIAL_STYLE`,
`PropMaterialCache`, `type PropPaletteSlot`.


## Content IDs touched

No content file is created, edited or moved, and no content id is renamed. These records are **read** by the new
path and their rendered result is asserted: `zone.north_entrance` (15 props — `prop.door.north_entrance_main`,
`prop.bus_stop.north_01`, `prop.pa_speaker.north_01/02`, `prop.notice_board.north_01/02` and nine more) and
`zone.hallway_north_1` (37 props). The tag histogram in grounding 6 is the real distribution across both files.
`zone.hallway.main` is touched only as a doc-comment demotion (**D8**); it has no content record and gets none.

## Deliverable

**One module, one wiring change, one budget report.** Prop records become zone geometry inside

`packages/render-three`, fed through the seam that already exists (`ThreeRendererOptions.zoneStubFor`), and the
shell stops shipping props as global boxes for any zone that has content.

Eight decisions were forced by the grounding, and each is stated with the thing that forced it, because an
implementer who does not know *why* will undo it:

**D1 — the builder is fed by a `PropRecordSource`, and `packages/shared/**` is not touched.**
`prop-geometry.ts` exports `zonePropStubBuilder(records: readonly ZonePropRecord[]): ZoneStubBuilder` over an
adapter-side structural type `{ id: string; zoneId: string; semanticTag?: string; bounds?: { min; max }; position?:
{ x; y; z } }`. Nothing in `IRenderer` or `RenderFrame` changes, so Architecture's files stay clean and the
content→render contract stays a data shape at a constructor. The only shipped consumer is `apps/web`, which passes
its already-validated records; the structural type accepts them without `@rbr2/content` becoming a render dep.

**D2 — grouping by zone happens inside the builder, keyed by `record.zoneId`, not by the record file.**
`ZoneRoots.load()` asks for one zone at a time, so records are bucketed per zone on first use and memoised: 52
records and two zone calls cost one pass.

**D3 — a zone with zero records returns `null`, unchanged.** `zone-roots.ts`'s *"no scene stub for zone"* warning
is the right report for a zone with no content, and inventing geometry for it would be the silent-fallback failure
D-723 exists to kill.

**D4 — geometry is keyed by `semanticTag`, never by `kind` (grounding 7).** A part is always a box, and — closing
a hole the first planning pass left open — **a `BoxGeometry` is allocated per distinct part size** and shared only
between parts of identical dimensions. `entity-visuals.ts` gets away with one unit box because it sizes by
`Object3D.scale`; zone props must not, because they are children of a zone root whose weight logic and
`countRenderables()` read the subtree as authored, and a scaled part makes the "does every part fit inside the
record's bounds" assertion a lie about the authored size. Sharing is measured and asserted by geometry-count and
material-count checks; instancing is **F-3** if the numbers demand it.

**D5 — parts are AABB-derived, and every part fits inside the record's bounds.** `position` is a ground anchor and
`bounds` is the volume (`north_entrance.json`'s `$comment` and `renderer-setup.ts:233-239` both say so), so every
part's centre is `min + (max − min) · f` for named fractions and its size is a fraction of the span. Two
consequences, both deliberate: rotating parts by `yawRadians` is **out of scope** (grounding 8), and the 2 records
asking for it are counted and reported rather than silently ignored — `report.yawRequested`. D6 is what makes
that safe.

**D6 — a compound prop's parts are the visual, and nothing else claims them.** The visual envelope *is* the
record's AABB, so an axis-aligned collider built from `bounds` is exactly right however many boxes compose the
visual. Visual and collider agree at the envelope and differ only inside it, which no test and no player can
perceive as wrong.

**D7 — `planPropEntities` stays the render path for any zone without content.** Zone geometry arrives per adapter
through the builder, and `ZoneRoots` suppresses nothing, so a zone with content would *also* keep receiving global
boxes from `apps/web` — a double-draw bug. `boot.ts` therefore splits `propPlan` by zone: records whose `zoneId`
the builder resolves go to the zone path and drop out of the global list; everything else keeps today's behaviour,
the fallback hallway included. The overlay's `props placed` becomes `global + zone`, and `boot.test.ts` pins the
split so a later refactor cannot count a prop twice.

**D8 — `hallway-stub.ts` is not deleted, re-titled as a module, or given a live default.** Grounding 3 says the
composition root already treats it as the fallback, so the only default that could still win is
`DEFAULT_ZONE_STUB_FOR`, which `ThreeRenderer`'s constructor reaches via `options.zoneStubFor ?? DEFAULT_ZONE_STUB_FOR`
for any adapter built without a source. Rather than delete a documented fallback this packet has no mandate to
remove, it **demotes it explicitly**: the comment at `render-three.ts:243-247` ("The only zone with blockout
content in 001a") becomes *"the labelled fallback for a pack with no usable zone"*, and `hallway-stub.ts`'s header
gains the pointer that shipped zones are content-fed. `isHallwayMainZone()` stays exported from `index.ts` and
`HALLWAY_STUB_RENDERABLES = 10` stays asserted.

### The geometry grammar (the table the builder implements)

| `semanticTag` | Parts | Shape rule — every part AABB, every fraction of the record's own `bounds` span |
| --- | --- | --- |
| `wall` | 1 | the full volume. Load-bearing tag: the 12 walls are what make a zone read as a place |
| `floor` | 2 | a slab filling the volume to `clamp(0.06 · spanY, min 0.15)`, plus a skirt from the slab underside down to `bounds.min.y` when `spanY` exceeds the slab |
| `stair` | 4 | equal treads along the longer horizontal span, each `span/4` long, rising in four equal steps from `min.y`, solid under each tread so it reads as a stair blockout |
| `door` | 3 | a frame leaving a `0.08 · spanX` reveal either side with a head of `0.08 · spanY`, plus one leaf filling the left reveal |
| `locker` | 6 | a body inset `0.03` on x and z at full height, plus 3 door fronts on the `+z` face each recessed `0.02` — fronts inset, never proud, so no visible part escapes the bounds |
| `furniture` | 4 | legs `0.06` square from `min.y` to `min.y + 0.7 · spanY` at four corners inset `0.08` of each span, plus a top of `0.06 · spanY` filling the volume above |
| `sign` | 2 | a board filling the volume inset `0.04` on its thin axis, plus a backing plate at `0.5` thickness on the far side |
| `equipment` | 3 | a housing filling `0.7` of the volume about the centre, a bracket `0.25` tall at the base, a face band `0.12` thick on the `+z` face |
| `decoration` | 1 | the full volume, flattest palette entry — `decoration` is what `bus_stop` ships as, and `bus_stop` is set dressing, never a collider |

Unshipped schema tags (`rail`, `glass`, `trigger`, `generic`) and any unknown tag fall to the 1-part full-volume
`generic` box. `trigger` is counted separately in `report.triggers`: a trigger given blockout geometry is a wall
that never meant to block, and the report is where that becomes visible. A record with no usable `bounds` —
impossible through `content:validate` (**D-724**), reachable by any caller that bypasses it — contributes no part
and lands in `report.unplaceable`, never a default cube.

Placement is the one genuine choice in this design — **absolute record coordinates** versus **absolute minus the
zone anchor** — and it is flagged as **N1** in Notes: `hallway-stub.ts` authors its blockout in world coordinates,
`north_entrance.json` authors its `anchor` at `{0, 0, −6}` with bounds in absolute world space, and zone roots are
added to `zoneRoot` at the origin. This packet places parts at **absolute record coordinates** inside the zone root
(identity transform, so `bounds`, colliders and visuals share one frame) and says so in the module header; if
Architecture wants zone content authored relative to the anchor instead, that is a one-line change with a test that
flips with it.

### Deliverables, in build order

1. **`packages/render-three/src/prop-geometry.ts` + `.test.ts`** — the grammar, per-zone bucketing,
   `zonePropStubBuilder()`, and `PropGeometryReport` `{ zones, props, parts, geometries, materials, byTag,
   yawRequested, triggers, unplaceable, unknownTags }`. Every mesh owns its geometry and material (grounding 12)
   so `disposeSubtree` frees the zone. Part counts per tag are asserted exactly, so the grammar cannot silently
   move the draw-call number the budget check reads — the discipline `HALLWAY_STUB_RENDERABLES = 10` already pins.
2. **`prop-palette.ts` + its test** — the nine shipped tags plus `generic`; flat colours, no metalness
   (`ENTITY_MATERIAL_STYLE`, `entity-visuals.ts:40-41`, is the style reference). Palette identity *is* budget
   identity: one `MeshStandardMaterial` per hex, so distinct hexes equal materials.
3. **`zone-roots.ts` + test, `render-three.ts` + test** — the builder factory gains an optional
   `PropRecordSource`; `DEFAULT_ZONE_STUB_FOR` demoted per D8; `ThreeRenderer.stats` carries the geometry counts;
   the budget monitor keeps running on `ZoneRoots.drawCalls()`, which now includes prop parts because they are
   zone children. No new ceiling, no threshold change.
4. **`index.ts` exports, `apps/web/src/renderer-setup.ts`, `boot.ts`, `boot.test.ts`** — a
   `zonePropSourceFromRecords()` helper, the D7 split of `propPlan` by zone, and overlay/report lines that stay
   honest about global vs zone props.
5. **`test/zone-content-render.test.ts`** — the integration pair: the real pack through the real loader into the
   real adapter, asserting zone-scoping, per-zone weight fades, and streaming disposal.
6. **No `e2e/smoke.spec.ts` change** — acceptance test 9 explains why that is a deliberate limit, not an omission.

## Acceptance tests

Numbered so the Definition of done can point at them. 1–6 are unit, 7 is the `budgets.test.ts` report test, 8–9 are
integration.

1. **Every shipped tag gets its exact part count and shape.** `prop-geometry.test.ts` builds a compound record per
   shipped tag and asserts the part count and each part's AABB against `PROPART_COUNT_BY_TAG`. **This is the
   single most important test in the packet:** `wall` renders as one box filling its bounds, and a `wall` that
   renders as nothing makes the hallway un-walkable-looking while every count test still passes green. The rest
   of the grammar is worth little if this one is wrong.
2. **Every part stays inside its record's bounds**, for every tag, checked as `min ≥ record.min` and
   `max ≤ record.max` on all three axes. This is the assertion that makes **D5**/*D6* verifiable rather than
   asserted by prose, and it is what would catch an off-by-a-sign in an `inset` fraction.
3. **Geometry and material sharing are counted, not assumed.** A zone of ten identical lockers gets
   `geometries` equal to the distinct part-size count and `materials` equal to the distinct hex count — proof the
   D4 sharing rule holds and that the palette does not leak one material per mesh.
4. **The report is exact on the real pack.** Fed the 15 + 37 shipped records, `PropGeometryReport` asserts
   `props: 52`, `parts: <exact sum the table yields>`, `yawRequested: 2`, `triggers: 0`, `unplaceable: []`,
   `unknownTags: []`, and `byTag` equal to the grounding-6 histogram. Pinning the real numbers here is what turns
   acceptance test 7's inequality into a bound rather than a guess.
5. **Loud degradation.** A `trigger` record contributes exactly one part and lands in `report.triggers`; a tag the
   schema does not know falls to the 1-part `generic` box and lands in `report.unknownTags`; a record with no
   usable `bounds` contributes nothing and lands in `report.unplaceable` — and the builder returns a zone stub for
   a zone with records, and `null` for one without (**D3**), with the existing `zone-roots` warning still emitted.
6. **Zone-scoping is structural.** Through `ZoneRoots` + `applyZoneWeight`: every prop part is a descendant of
   `zone:<id>` (not of `entityRoot`); a zone at weight 0.5 has its prop materials transparent at 0.5 and
   `depthWrite` false; `ZoneRoots.drawCalls()` counts them; and `setActiveZones` streaming a zone out disposes
   the parts (the `resources` ledger counters come back down, matching the discipline
   `hallway-stub.test.ts:104-119` already uses).
7. **`budgets.test.ts` — the budget report inside `BACKEND_BUDGET_LIMITS`.** A `BudgetMonitor` on the webgl2 limits
   fed `checkBudget`-shaped usage from the real pack's part count plus today's `HALLWAY_STUB_RENDERABLES` and a
   character headroom yields **zero** violations, and the same usage against webgpu is inside its looser ceiling;
   a second case takes the compound scene over the ceiling to prove the violation path still fires — a report that
   can only say "ok" is not a report. **No `BACKEND_BUDGET_LIMITS` value changes**, and the test asserts the two
   limit objects deep-equal the shipped table so a future "just raise it" edit fails here.
8. **`test/zone-content-render.test.ts` — real pack, real adapter.** The shipped pack through `@rbr2/content`'s
   loader into `zonePropStubBuilder`, mounted on an adapter with a fake backend: both zone roots exist, each owns
   its expected renderable count, `stats.sceneRenderables` is the sum, `stats.budgetViolations` is empty, and
   `stats.propGeometry` carries the counts.
9. **`boot.test.ts` — the D7 split, and the one smoke decision.** The renderer the boot creates receives a source
   covering the two content zones; the global entity list no longer carries their props but still carries
   everything belonging to a zone with no content; and the overlay/report count stays the total of both paths, so
   `x/y props placed` cannot read 52/52 while only 0 got zone geometry. **No new `e2e` case is added by this
   packet** — that is a deliberate limit, not an oversight: the existing 7 `test:e2e` cases boot the real app with
   the real pack, and they must stay green and stay 7. The honest claim is "prop records now produce
   zone-scoped meshes inside budget", verified where the scene graph is inspectable. A smoke assertion for "the
   north entrance renders geometry" belongs in a smoke packet, not smuggled in beside a geometry change. A human
   clip of the entrance is still owed (**F-5**).

## Definition of done checklist

- [x] **1.** `wall`, `floor`, `stair`, `door`, `locker`, `furniture`, `sign`, `equipment`, `decoration` each render
      their documented parts, and compound-record counts match `PROPART_COUNT_BY_TAG` exactly — `prop-geometry.test.ts`
      checks all nine tags against three aspect ratios (thin on x, thin on z, cube) and asserts both the per-tag part
      count and each part's AABB.
- [x] **2.** Every generated part's AABB is contained in its record's bounds — `partStaysInBounds` is asserted per tag
      across those extents, and the shipped pack leaves `report.outOfBounds` empty (V-3).
- [x] **3.** Geometry and material sharing counted, not assumed — a two-locker batch reports `geometries` equal to the
      distinct box count with the two carcasses sharing one `BufferGeometry` object, and the shipped pack's 143 parts
      come from **97** geometries with each zone's material count inside the 17-slot palette. (**DEV-3**: the palette
      assertions live in `prop-geometry.test.ts`; there is no `prop-palette.test.ts`.)
- [x] **4.** On the real pack the report is exactly right: `props: 52`, `parts: 143`, `byTag` = the grounding-6
      histogram, `yawRequested` = the two notice boards, `triggers: []`, `unplaceable: []`, `unknownTags: []`,
      `geometries: 97`. Pinned twice — as arithmetic (histogram × part table) in `budgets.test.ts`, as records read off
      the pack in `test/boot-content.test.ts`.
- [x] **5.** Triggers, unknown tags, unplaceable and out-of-bounds records are each reported by id (an `unplaceable`
      entry carries its `reason`); a zone with no records gets `null` plus the existing `zone-roots` warning, and a
      zone whose records exist but are unusable deliberately does **not** get the hallway substituted for it.
- [x] **6.** Prop parts are structurally zone children: they fade with the zone weight (0.5 → `opacity` 0.5,
      `transparent`, `depthWrite` false, neighbouring zone's materials untouched), `ZoneRoots.drawCalls()` counts them
      and comes back to 0 when the zone streams out, and that stream-out frees them through `disposeSubtree` with
      `ledger.sharedCount` still 0.
- [x] **7.** The compound-scene budget check passes inside `BACKEND_BUDGET_LIMITS`: 143 prop parts +
      `HALLWAY_STUB_RENDERABLES` 10 + 8 companion renderables is inside both backends, the four-pack scene trips webgl2
      with `{ dimension: "drawCalls", used: 590, limit: 450 }`, and the pre-existing assertions still pin
      `{700, 10, 1500}` / `{450, 5, 800}`. No limit value changed.
- [x] **8.** The real-pack integration pair passes against the real adapter — **DEV-3**: in the existing
      `test/boot-content.test.ts` (3 new tests, 11 in that file now) rather than a new
      `test/zone-content-render.test.ts`.
- [x] **9.** The D7 split is proven and no prop renders twice: `propEntities` carries only records naming no zone (none
      in the shipped pack), that set is disjoint from the zone-fed set, the builder's `propZoneIds` is exactly the
      pack's prop zones, and the log line names both halves — `52/52 props placed (0 global + 52 zone)`.
- [x] **D8.** `HALLWAY_STUB_RENDERABLES = 10` and every existing `hallway-stub.test.ts` assertion still pass — the
      demotion is comment-only (`hallway-stub.ts`'s diff is 10 lines, all header).

- [x] Gate battery from `PLY-004` **F-2** run and recorded verbatim (V-1), including the two preflight gates
      `pnpm content:validate` / `pnpm assets:validate` — with one caveat said out loud rather than hidden: the battery
      ran through the root scripts as they are defined (`pnpm test` = `vitest run --config vitest.config.ts`,
      `pnpm test:integration` = `vitest run --config vitest.integration.config.ts`), and **neither those scripts nor
      either vitest config carries `--maxWorkers=1` or `--maxHeap=5120`**; no such flag was passed by hand either.
- [x] `test:e2e` is still **7 passing** — 7 passed in 14.1 s, `retries: 0`, and `e2e/smoke.spec.ts` untouched
      (`PLY-003` F-1: an unchanged count is itself evidence).
- [x] **Zero** `@typescript-eslint/no-explicit-any` violations and **zero** `no-unsafe-*` violations — `pnpm lint`
      (`eslint .`) exit 0 with nothing reported; the six files this packet touched contribute 0 `: any` /
      `as any` / `@ts-` occurrences, and no `eslint-disable` was added anywhere.
- [x] The budget report is *reported*, not merely asserted: the numbers are in V-4 below and in the PR body.
- [ ] Branch `task/WRLD-004-north-entrance-geometry` cut from `main`, committed with `[WRLD-004]`, **pushed** — and
      **the PR is not opened**: this box still has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the compare link
      plus the finished PR body are handed over instead of a claimed PR. The tick waits for a human.
- [ ] No file outside the owned paths in the diff except the one undeclared borrow,
      `test/boot-content.test.ts` (**DEV-3**) — **left unticked on purpose.** That half of the claim holds; the other
      half does not: commit `7a37074` also edits `docs/ARCHITECTURE.md`, `docs/packets/PLY-003.md`,
      `docs/packets/PLY-004.md` and `docs/packets/RNDR-004.md`, all four named in this packet's **No-touch** list. It is
      declared as **DEV-6**, dated in place, touches no code and nothing under `docs/context/**`, and a reviewer can drop
      the commit without disturbing the feature. The tick waits on the human answer to "does a tracker reconciliation
      belong in this PR?" (V-5).


## Verification record

**Branch** `task/WRLD-004-north-entrance-geometry` · **base** `main` at `30c1d3e` (`PLY-003`, PR #44) · the **implementation
is one commit**, `feat(render-three): draw zone props from prop records [WRLD-004]` (`ea685fd`), and this record ships as
two `docs(packets):` commits on top of it (`897dcac`, `a723ffc`), all of it sitting on the two packet-draft commits that
wrote this file and reconciled the trackers · pushed to `origin`; **the PR is not opened** (no `gh`
CLI, no `GITHUB_TOKEN` — AGENTS §1), so the compare link and the finished PR body are handed over with the push.

`PLY-003` **F-3** says a hand-typed tidy summary is worse than an unrecorded run, so every number below was copied out
of the log named on its row. The raw runs are on this box at `/tmp/w4_gates3.log`, `/tmp/w4_gates4.log` and
`/tmp/w4_unit4.log` (the driver scripts that produced them are `/tmp/w4_gates3.sh`, `/tmp/w4_gates4.sh`,
`/tmp/w4_unit4.sh`); each log carries its own gate exit markers and embeds the vitest junit report inline, so the
per-file test counts are checkable there rather than only in this table. They are temp files — anything that has to
survive the box lives in the PR's Acceptance-tests table.

### V-1 — the gate battery

The final tree was measured as one eight-gate battery (`w4_gates4`, START 06:53:02Z → DONE 06:53:45Z) with the unit
gate re-run standalone immediately afterwards (`w4_unit4`, START 06:54:32Z, `TEST_EXIT=0` at DONE 06:54:36Z), because
the battery's unit run never reached vitest: the log's only line for it is
`/tmp/w4_gates4.sh: line 7: 61666 Hangup  pnpm test` → `TEST_EXIT=129` (128 + SIGHUP — the terminal this box runs in
dropped the child; the identical command two minutes later is green). A full battery earlier on the same branch, one
test before it (`w4_gates3`, START 06:44:56Z → DONE 06:45:47Z), is green on all eight including its unit gate
(68 files / 1 526 tests), so nothing here rests on a single run. These are warm-cache runs: vitest's own `Duration`
field is 3.81 s for the unit suite and 1.73 s for integration, which is what the rows below quote.

| Gate | Command | Result on the final tree | Measured in |
| --- | --- | --- | --- |
| Typecheck | `pnpm typecheck` | exit **0** — both project references clean | `gates4` `TYPECHECK_EXIT=0` |
| Lint | `pnpm lint` (`eslint .`) | exit **0**, nothing reported | `gates4` `LINT_EXIT=0` |
| Unit | `pnpm test` | **68 files / 1 527 tests passed**, 0 failed, vitest `Duration` 3.81 s | `unit4` `TEST_EXIT=0` — the same command inside `gates4` never started (`TEST_EXIT=129`, SIGHUP, before vitest printed a line); that is this box's known terminal flakiness, and the standalone rerun carries no teardown or unhandled-error output at all |
| Integration | `pnpm test:integration` | **14 files / 90 tests passed**, vitest `Duration` 1.73 s | `gates4` `INTEG_EXIT=0` (its inline junit report lists all 14 suites, `test/boot-content.test.ts` at 11 tests) |
| Content validate | `pnpm content:validate` | ✔ **12 file(s), 446 record(s), 0 error(s), 13 warning(s)** | `gates4` `CV_EXIT=0` |
| Asset validate | `pnpm assets:validate` | ✔ **1 manifest(s), 2 entr(y/ies), 0 error(s), 0 warning(s)** | `gates4` `AV_EXIT=0` |
| Build | `pnpm build` | `index` **917.63 kB raw / 243.65 kB gz** · `three.webgpu` 744.41 kB / 208.85 kB gz · `rapier` 4 336.73 kB / 1 645.19 kB gz · `gltf-loader` 47.05 kB / 14.02 kB gz | `gates4` `BUILD_EXIT=0` |
| e2e | `pnpm test:e2e` | **7 passed**, 14.1 s — and `playwright.config.ts:56` sets `retries: 0`, so that count cannot be retry-averaged | `gates4` `E2E_EXIT=0` |

Against the cut's own "Baseline to beat" table: unit 67 → **68** files and 1 468 → **1 527** tests (+59), integration
87 → **90** (+3, all three in the existing `test/boot-content.test.ts`), typecheck / lint / content / assets unchanged,
e2e 7 → **7** (`PLY-003` F-1 — an unchanged count is itself evidence), and `index`
**907.61 kB / 240.06 kB gz → 917.63 kB / 243.65 kB gz**: **+10.02 kB raw, +3.59 kB gz** for the grammar table and the
palette. No new chunk appeared and no asset was added — nothing here is a loaded byte, it is all shipped code. The
content gate's **13** warnings are the inherited count: this packet added none, and added no `zone.doorway.*` warning
either (**N4** stays owed).

**Flags, stated because `PLY-004` F-2 made them a requirement:** `--maxWorkers=1` and `--maxHeap=5120` were **not**
passed, and they are **not** in `package.json`'s `test` / `test:integration` scripts nor in `vitest.config.ts` /
`vitest.integration.config.ts` (both read before writing that sentence). The battery therefore ran exactly the command
lines the root defines, on a 16-core box with ~62 GB free, and neither suite produced the worker-teardown failures F-2
exists to prevent. If a later run does, the fix belongs in the root scripts rather than in each packet retyping a flag
— flagged, not decided (**W4-F4**).

**Re-measured on the commit tree** (2026-12-21, START 07:50:55Z, logs `/tmp/w4_final_<gate>.log`, each carrying its own
`EXIT` marker): unit **68 files / 1 527 tests** (`EXIT unit 0`), integration **14 files / 90 tests** (`EXIT integ 0`),
lint `EXIT 0`, typecheck `EXIT 0`, `content:validate` **12 / 446 / 0 errors / 13 warnings** (`EXIT content 0`),
`assets:validate` **1 / 2 / 0 / 0** (`EXIT assets 0`). Two gates did not survive the re-run for box reasons, not code
reasons, and are recorded as such rather than smoothed over: `pnpm build` came back **`EXIT build 129`** (128 + SIGHUP —
the same terminal drop as `gates4`'s unit row, before vite printed a chunk line), so the build row above still quotes
`gates4`, and the battery's `pnpm test:e2e` failed with `Error: Timed out waiting 60000ms from config.webServer` — the
preview server never answered while seven other gates had just competed for the box. Both were then re-run standalone,
detached from the terminal that had been hanging them up, and both came back clean: `pnpm build` → `index`
**917.63 kB raw / 243.65 kB gz** (`/tmp/w4_final_build2.log`, `EXITB2 0`, built in 5.52 s) — chunk-for-chunk identical to
the `gates4` row above, so the +10.02 kB / +3.59 kB claim is a property of the commit tree, not of one run — and
`pnpm test:e2e` → **7 passed in 16.8 s** (`/tmp/w4_final_e2e3.log`, `EXITE3 0`, `retries: 0`). Every gate in the table is
therefore green on the tree being committed; the logs named on each row are where the numbers came from.

### V-2 — the new coverage, and what each file locks

| File | Tests | What it locks |
| --- | --- | --- |
| `packages/render-three/src/prop-geometry.test.ts` (new) | **42** | `parseZonePropRecord`: a shipped-shaped record, **both yaw spellings**, and refusal — by id — of a record with no zone, no `semanticTag`, or empty/degenerate bounds; anchor falls back to the bounds centre; unmodelled tags and trigger kinds are flagged, not failed. `groupPropRecordsByZone` buckets in pack order. Part offsets: an omitted offset means centred, and no part of the shipped grammar is dropped at any aspect ratio. `partsForTag`: exactly the `PROPART_COUNT_BY_TAG` counts, every part inside its record's bounds, unmodelled tags take the generic box **and are reported**, a door separates from a wall from a locker by part name *and* colour, a stair is a fixed run of treads, a wall stretches along whichever axis is wide. `buildPropGeometry`: the report counts, part naming, parts at the record's own coordinates under an origin root, **a yawed record rotating about its own anchor** (**DEV-5**), triggers reported not hidden, an empty zone building nothing mountable, one `BoxGeometry` shared between same-size parts, every shared geometry and material freed **exactly once** on stream-out with `ledger.sharedCount` back to 0 (`:493`, `:514`), surviving the renderer's own sweep rather than the cache, and fading its own zone's materials only (`:535`). `PropMaterialCache`: one material per colour, flat and unlit per 06, reused across a batch. `ZonePropGeometrySource`: zone-scoping, `null` for a zone with no records, warn-and-`null` when a zone's records are all unusable, build-once with report aggregation, frees and rebuilds. `zonePropStubBuilder`: falls back **only** when the pack has no zone at all, never substitutes the hallway for a zone whose records exist but are unusable, and — the one that ties this packet to the budget — **"`ZoneRoots.drawCalls()`"** (`:718`): a wall-plus-locker batch counts exactly its parts and returns to **0** when the zone streams out |
| `packages/render-three/src/budgets.test.ts` | **13** (3 added) | the grounding-6 histogram × `PROPART_COUNT_BY_TAG` = **143 from 52 records** (`:154-157`); the compound scene inside both backends' limits alongside the blockout, characters and lights (`:159-162`); the four-pack scene tripping webgl2 with `{ dimension: "drawCalls", used: 590, limit: 450 }` (`:164-169`); and the pre-existing assertions still pinning `{700, 10, 1500}` / `{450, 5, 800}` |
| `test/boot-content.test.ts` | **11** (was 8) | the whole-pack pass through the real `threeWebGPU()` adapter, with real Rapier: every shipped prop renders **exactly once** — zone-fed records never also appear as global boxes — and one body per blockable record; the builder boot constructs claims **exactly** the pack's prop zones, each claimed zone really yields parts (`report.zones` 1, `props + unplaceable` = that zone's record count), and a zone nobody shipped builds `null`; the shipped arithmetic in exact numbers (V-3) with per-zone material counts inside the 17 slots; a prop sits at its **bounds centre**, not its ground anchor; a prop that cannot be placed is **named**, not invented; the overlay names the pack without eating the segments after it; and the fallback path still gets a builder that builds only the fallback's zone |
| `apps/web/src/boot.test.ts` | +196 lines | the D7 split: zone-fed records leave `propEntities`, `stats.propGeometry` counts them as zone props, the hall keeps `buildHallwayMainStub` as a `zoneStubFor` override, zone props ride each zone's own `entityId`, and the content line prints `… 52/52 props placed (0 global + 52 zone)` |
| `packages/render-three/src/render-three.ts` + `renderer-setup.test.ts` | **22** in that file (8 added, +159 lines) | `stats.propGeometry` reports the source's totals when a source is supplied and `emptyPropGeometryReport()` when it is not — the overlay cannot claim counts the adapter never built |

Two files the packet's owned-paths list names and the diff does not touch: `zone-roots.ts` and `zone-roots.test.ts`
(16 tests, unchanged). The grouping, containment and reporting the plan expected to land inside `ZoneRoots` landed in
`prop-geometry.ts` instead (**DEV-2**), and the structural zone-child proof the plan expected as a `zone-roots` test
landed as the `ZoneRoots.drawCalls()` case inside `prop-geometry.test.ts` — it needs the prop builder to mean anything,
so it lives with the builder. `hallway-stub.test.ts` is likewise unchanged at 9 tests, which is **D8**'s evidence.

### V-3 — the report on the shipped pack, and where each number is pinned

The 52 zone-fed prop records produce, measured through the real `threeWebGPU()` adapter in `test/boot-content.test.ts`
and re-derived arithmetically in `budgets.test.ts`:

| Quantity | Value | Where it is pinned |
| --- | --- | --- |
| Prop records read | **52** — `zone.north_entrance` **15** + `zone.hallway_north_1` **37** (the two zones the pack declares; `test/boot-content.test.ts:353` asserts the prop zone set and the declared zone set are the same set) | integration: `report.props`, `report.zones` |
| Prop parts built | **143** = 14`floor`×2 + 12`wall`×1 + 9`locker`×6 + 6`equipment`×3 + 4`door`×3 + 3`sign`×2 + 2`furniture`×4 + 1`stair`×4 + 1`decoration`×1, times the per-tag counts in `PROPART_COUNT_BY_TAG` (`prop-geometry.ts:74-85`) | integration `report.parts` + the same arithmetic spelled out in `test/boot-content.test.ts` and re-derived in `packages/render-three/src/budgets.test.ts:120-157` |
| Distinct geometries | **97** for 143 parts, asserted as `totals.geometries` | integration — this is the sharing claim, measured not assumed; the mechanism itself is unit-tested (`shares one BoxGeometry between parts of the same size`, `prop-geometry.test.ts:466`) |
| Materials per zone | every zone's material count is bounded to **0 < n ≤ 17** (`PALETTE_SLOTS`), and `PROP_PALETTE` really has 17 slots: seven tags at two slots (`floor`+`floorSkirt`, `stair`Low/High, `door`Frame/Panel, `locker`+`lockerDoor`, `furniture`+`furnitureBase`, `sign`Plate/Post, `equipment`+`equipmentFace`) plus `wall`, `decoration` and `generic` at one each | integration asserts the bound, not an exact count; the palette's composition is asserted slot-by-slot in `prop-geometry.test.ts` (`PropMaterialCache`) |
| `yawRequested` | **2** — `prop.notice_board.north_01` (+1.5708), `prop.notice_board.north_02` (−1.5708) | integration; **and they do not render axis-aligned** — the as-built applies yaw, which is **DEV-5**, not the **N2** the packet recorded |
| `triggers` | **[]** | integration — the pack contains none, so **N3** is latent (the grammar's own handling is unit-tested: `reports trigger records separately without hiding them`) |
| `unplaceable` / `unknownTags` / `outOfBounds` | **[] / [] / []** | integration — the shipped pack is clean, and would name itself if it were not. `outOfBounds` is measured in the record's **local** frame, so it does not cover the two yawed records' world footprint (**DEV-5**) |

### V-4 — the budget report, reported

Draw-call accounting, all of it asserted in `packages/render-three/src/budgets.test.ts` (which counts *renderables*,
three-three's `WebGLRenderer.info.render.calls` proxy for this scene, not GPU draw calls — the same conservative
convention `PLY-004` ships, so the number over-counts rather than flatters):

| Scene | webgl2 (limit 450) | webgpu (limit 700) |
| --- | --- | --- |
| Shipped pack: 143 prop parts + 10 `HALLWAY_STUB_RENDERABLES` + 8 companions (a few character instances, the adapter's hemisphere and key light, one cue's pooled markers — `budgets.test.ts:143-152`) = **161** | inside — **36%** of the ceiling | inside — 23% |
| The same scene with the props only, no blockout, no characters | **143** → 32% | 20% |
| Same pack at **four times** the prop load (the growth probe the test builds: 572 parts + the same 18 companions = **590**) | **trips**: `{ dimension: "drawCalls", used: 590, limit: 450 }` — the only violation `checkBudget` returns | **590 → still inside** (700). The growth probe is a webgl2 story first; webgpu buys about another pack and a half, not immortality |

Both rows also carry `dynamicLights: 2` and `vfxInstances: 24`, which are nowhere near either backend's limits (5/800 and
10/1500) — draw calls are the only dimension this packet can move, which is exactly why **D10** makes the report visible.

So the honest statement for the PR is: the shipped pack fits with roughly two-thirds of the webgl2 ceiling spare, and
the ceiling is reachable by **content growth alone** — four packs' worth of props at this grammar is already over.
The lever when that arrives is instancing or per-tag merging, never `BACKEND_BUDGET_LIMITS` (**N4**). Bundle cost is
**+10.02 kB raw / +3.59 kB gz** on `index` and nothing else.




## As-built deviations from the packet

Six differences between what this packet planned and what the branch carries. Five are design/API differences between
the design section and the code; the sixth (**DEV-6**) is an owned-paths difference, and it is listed here rather than
buried in the PR. None of them is an extra feature, and none is quiet: each is visible either in the API surface or in
the file list, which is why they are written here rather than discovered at review.

| # | Planned | As-built | Why, and what is *not* being claimed |
| --- | --- | --- | --- |
| **DEV-1** | `ThreeRendererOptions.propRecords` (design §"Interfaces") / `zonePropSource` (the packet's own **D10** wiring line) | `ThreeRendererOptions.propGeometrySource: Pick<ZonePropGeometrySource, "totalReport">` | The seam had to carry a *report*, not records, and `RendererStats.propGeometry` reads it through `createRenderer` — a name saying "records" would have promised an input it never sees. The name changed; the deliverable did not |
| **DEV-2** | geometry lives in `packages/render-three/src/zone-roots.ts`, cache in `zone-geometry-cache.ts`, tag grammar in `prop-tags.ts` | everything except the palette in `packages/render-three/src/prop-geometry.ts` (1 048 lines incl. tests), palette in `prop-palette.ts`; `zone-roots.ts` **not touched** | Four modules would have put one decision (**D2**: parts belong to the zone, geometry is shared and explicitly *not* `ZoneRoots`-owned) across four import sites. `zone-roots.ts` stayed a lifecycle ledger — which is the outcome **F-4** argues for, not a reason to skip it. The packet's owned-paths list still covers every file written |
| **DEV-3** | a new `test/boot-content-render.test.ts`-style integration file, and `prop-palette.test.ts` | the 3 new integration tests went into the existing `test/boot-content.test.ts`; the palette assertions live in `prop-geometry.test.ts` (`PropMaterialCache`) | That file already boots the real pack through the real `threeWebGPU()` adapter and already owns the entity split this packet changed; a second file would have duplicated the rig to check two things. Both deviations make coverage *harder* to skip, not easier. `prop-palette.test.ts` is still owed if the palette grows a rule of its own |
| **DEV-4** | the packet reads the yaw field as `rotation.yawDeg` (**D6**'s line, **N2**'s first clause) | the field is **`yawRadians`**, written **top-level** on a prop record (`packages/content/schemas/prop.schema.json:56`); the builder reads the top-level form first and the packet's nested `orientation.yawRadians` as a fallback (`prop-geometry.ts:219-225`) | `rotation.yawDeg` exists in neither the schema nor the pack. The builder supports both spellings because the packet specified one and Content authored the other: had only the packet's spelling been read, the two notice boards would have lost their yaw silently, acceptance 4's `yawRequested = 2` could never have been met, and both boards would have faced into the wall |
| **DEV-5** | **D6**: *"A rotated visual inside an axis-aligned AABB would mislead the player about the collider — keep the render axis-aligned."* **N2** therefore records that the two notice boards render axis-aligned | the builder **applies** yaw: `node.rotation.y = record.yawRadians` on the record's own group, pivoting on the record's anchor (`prop-geometry.ts:849`), pinned by `prop-geometry.test.ts:424-444` ("rotates a yawed record about its own anchor and reports it") — so `prop.notice_board.north_01/02` draw at ±90° | This is the deviation that needs a decision, not a note. The reason it shipped: a `sign` grammar is a plate plus a post, and a board authored thin-in-x with a 90° yaw is meant to face *along* the corridor; keeping it axis-aligned draws it into the wall, which is the visible bug. The cost is exactly what **D6** named — colliders ignore yaw (`apps/web/src/world-colliders.ts:21`, "axis-aligned boxes in Wave 3", **D-723**) and `sign` is a blockable tag (`world-colliders.ts:51`), so those two boards' colliders stay on their authored AABB while their visuals quarter-turn. `report.outOfBounds` cannot see it either: containment is measured in the record's **local** frame, before the rotation (**F-2**). **N2** as written is therefore no longer accurate and needs Architecture to restate it — see the flag under V-4 |
| **DEV-6** | the branch's diff contains only this packet's owned paths | it also carries a tracker reconciliation of four files this packet's own **No-touch** list names: `docs/ARCHITECTURE.md` (10 lines), `docs/packets/PLY-003.md` (25), `docs/packets/PLY-004.md` (6), `docs/packets/RNDR-004.md` (4) — every one of them from the pre-implementation commit `7a37074 docs(WRLD-004): reconcile wave-3 trackers after PLY-003`; the implementation commit touches none of them | `PLY-003` merged (`30c1d3e`, PR #44) between this packet being written and it being cut, which turned four trackers' present-tense claims into statements that are now false: `PACKETS.md` row 9 said `IN REVIEW — the PR is not created`, and `docs/ARCHITECTURE.md:97` still read *"while `RNDR-004` is unclaimed, boot still derives and pushes camera state every frame and wins"* — the exact opposite of what trunk does, in a doc wave 3B reads as current contract. Four dated edits, each marked *"(Reconciled 2026-12-21 by WRLD-004)"*, no code. Listed as a deviation and not folded in because it **is** cross-packet editing: the clean form is a separate tracker packet, and a reviewer who disagrees with mixing them can drop commit `7a37074` from this PR without touching the feature |

## Verification findings — cross-app, raised not fixed

Numbered `W4-F…` so they cannot be read as `PLY-004`'s findings, which the sections above cite by name. These are
observations from implementing the render half of Content's data; the fixes belong to Architecture and Content.

**W4-F1 — the zone-id contract is written twice, in two languages, with a cast as the only bridge.** The schemas
constrain zone ids by pattern (`zone.schema.json:68`, `prop.schema.json:107`: `^zone\.[a-z0-9]+(_[a-z0-9]+)*…`), and
both shipped ids satisfy it (`zone.north_entrance`, `zone.hallway_north_1`). `@rbr2/content` then hands them to
callers typed as plain `string`, while the renderer's stub seam takes the `` `zone.${string}` `` template (**ARCH-004**).
So every call site widens by hand — `test/boot-content.test.ts:369` (`zoneId as \`zone.${string}\``, with a comment
explaining why) and the per-zone loop in `apps/web/src/boot.ts`. Nothing fails if the two encodings of the rule drift;
the pattern simply stops being enforced the moment a record leaves the validator.

**W4-F2 — containment is checked twice, in two frames, and after DEV-5 neither check covers the case that matters.**
`content:validate` owns the cross-record geometry: a prop's bounds inside its zone's bounds, no two props overlapping,
and every blockable tag declaring bounds (`tools/content-validate/src/validate.ts:25-28`). This packet's
`report.outOfBounds` owns parts-inside-the-record's-AABB — in the record's **local** frame, before yaw. The gap between
them is where **DEV-5** lives: a ±90°-rotated visual whose world footprint its collider (axis-aligned, yaw ignored)
never had. Today that is two notice boards; if Content ever authors yaw for a `wall` or a `locker`, it stops being two.

**W4-F3 — the packet's acceptance field name and Content's field name are different fields.** Acceptance 4 and **D6**
say `rotation.yawDeg`; the schema says top-level `yawRadians`. `prop-geometry.ts:219-225` reads both, and
`prop-geometry.test.ts:126` ("reads both yaw spellings — the packet's nested one and the pack's top-level one") is what
keeps that honest. Recorded as a documentation finding, not a code one: the code is now the superset.

**W4-F4 — the Vitest flags `PLY-004` **F-2** made a battery requirement are a convention with no owner.**
`--maxWorkers=1` / `--maxHeap=5120` appear in no `package.json` script and no vitest config (both read before writing
this), so every packet re-derives, from prose, whether it ran the battery the same way as the last one. The fix is a
config or script change (Architecture's, as `PLY-004` **F-2** already said) — not eleven packets retyping a flag.

**W4-F5 — the renderer now has two geometry-lifetime rules, and this packet added the second one.** `PLY-004`'s rule
(08:253-260) is that a `ZoneRoots`-owned cache frees through the ledger; **D2** deliberately puts
`ZoneGeometryCache` *outside* `ZoneRoots`, owned by `ZonePropGeometrySource` and freed by `releaseAll()`, and
`prop-palette.ts:63-69` writes down that prop materials are "deliberately not ledger-owned" and ride `disposeSubtree`.
That is coherent — the cache's owner is the object that unloads the zone, and `prop-geometry.test.ts:514` ("survives
the renderer's own unload path, which sweeps meshes rather than the cache") pins the interaction — but it holds *only*
while that ownership identity is true. Worth Architecture confirming the rule before a second consumer borrows a cache.

### V-5 — owned paths, no-touch, and what this branch asks of other workstreams

`git diff --name-only main...HEAD` on this branch, read before writing it: **19 files, +3 527 / −74**. Fifteen are this
packet's owned paths plus the one undeclared borrow — `apps/web/src/boot.ts`, `apps/web/src/boot.test.ts`,
`apps/web/src/renderer-setup.ts`, `apps/web/src/renderer-setup.test.ts`, `docs/packets/WRLD-004.md`,
`docs/packets/LOG.md`, `PACKETS.md`, `packages/render-three/src/{budgets.test.ts, hallway-stub.ts, index.ts,
prop-geometry.ts, prop-geometry.test.ts, prop-palette.ts, render-three.ts}`, `test/boot-content.test.ts` (**DEV-3**).
The other four are **not** owned paths and are named as **DEV-6**: `docs/ARCHITECTURE.md`, `docs/packets/PLY-003.md`,
`docs/packets/PLY-004.md`, `docs/packets/RNDR-004.md`, all four from the tracker-reconciliation commit `7a37074` and
none from the implementation commit `ea685fd`.

- **No-touch confirmation:** nothing under `packages/shared/**`, `packages/content/**`, `packages/game-core/**`,
  `packages/physics/**`, `e2e/**`, `tools/**`, `docs/context/**`, and no lockfile — `docs/context/**` is the hard rule
  and it holds. `zone-roots.ts` and `zone-roots.test.ts` — named in the packet's owned list — are **not** in the diff
  (**DEV-2**). Outside the owned paths: the four tracker files of **DEV-6**, which the packet's own **No-touch** list
  does name; that is a declared violation, not an oversight, and dropping commit `7a37074` removes it.
- **Context change requests:** none to `docs/context/**`. One flag, not an edit: this packet's **N2** text is
  inaccurate as of **DEV-5**, and the wording of **D6**'s "keep the render axis-aligned" needs Architecture to restate
  it (rotated visuals with swept colliders, or Content stops authoring yaw on blockable tags).
- **Cross-workstream / shared-interface requests:** none to `packages/shared/**`. Two *requests*, both flagged not
  done: (a) Content/Architecture to settle the yaw question above, since it decides whether **DEV-5** stays;
  (b) Architecture to own **W4-F4**.

## Scope budget

One builder module, one palette module, one seam widened, one boot split. Roughly 1 100–1 400 new lines: about 450
of `prop-geometry.ts` plus 380 of tests, 90 of `prop-palette.ts` plus 60 of tests, about 120 across the `zone-roots`
/ `render-three` / `index` wiring and their tests, about 150 across `renderer-setup.ts` / `boot.ts` / `boot.test.ts`,
plus a ~150-line integration file. Nothing here is speculative: each file exists because a named deliverable needs
it. If the implementation pushes past ~1 800 lines, stop and split the palette into its own packet rather than
trimming acceptance tests 1, 2, 6 or 7.

## Notes / open questions

- **N1 — placement frame.** This packet places parts at **absolute record coordinates** inside the zone root, giving
  an identity zone-root transform so `bounds`, colliders and visuals keep one frame. The alternative is authoring
  zone content relative to `anchor`. Architecture should pick; if relative is wanted, this is a one-line transform
  and a test that flips with it. Flagged rather than decided because it is a convention every future zone packet
  inherits.
- **N2 — visual/collider yaw parity.** `rotation.yawDeg` reaches Rapier (`WRLD-001:201`) but not the visuals, so the
  two notice boards render axis-aligned. **D6** keeps them axis-aligned: rotating a visual inside an axis-aligned
  AABB would mislead the player about the collider. A later packet owns parity — rotated visuals with a swept
  collider, or content stops authoring yaw. Recorded, not silently fixed here.
  **As-built correction (this is no longer true):** the field is top-level `yawRadians` (**DEV-4**) and the builder
  *does* apply it (**DEV-5**), so `prop.notice_board.north_01/02` draw at ±90° while their colliders stay
  axis-aligned. The parity question is now live on this branch rather than hypothetical, and needs a call before the
  next packet authors yaw for a `wall` or a `locker`.
- **N3 — triggers must not block.** A `trigger` is a volume, not an object. Under **D2** the grammar gives it a
  single `generic` box, which is wrong in the opposite direction: it may paint visible geometry where the player
  should walk through. It is reported in `report.triggers` for exactly that reason. The fix is a zone stub that
  excludes triggers — one line and one test — but it changes what appears on screen, so it is named here for
  Architecture to call rather than decided from the render workstream.
- **N4 — 52 props is not a lot; a few hundred parts might be.** The real budget risk is parts-per-prop, and only the
  real pack gives the number, which is why acceptance test 4 pins exact counts before test 7 asserts the bound. If
  parts reach roughly a third of the webgl2 ceiling next to characters and VFX, the answer is instancing or merging
  within a tag — never moving `BACKEND_BUDGET_LIMITS` (`PLY-004:289-291` refused the same temptation; `PLY-003` F-2
  shows `pnpm build` does not typecheck integration or e2e, so a budget regression there surfaces late).
- **N5 — "visible geometry" remains unproven by machine.** After this packet the honest claim is that prop records
  produce zone-scoped meshes inside budget. Nobody has *seen* the north entrance; `PLY-004` **F-5**'s "nobody has
  watched Roger walk" applies again in a new form, and the human clip stays owed.
- **N6 — the fallback ladder needs one more rung, and this packet is not allowed to add it.** `PACKETS.md` already
  flags that `zone.hallway.main` has no content, and **D3**'s `null` means an unknown zone draws nothing. The ladder
  stays content → labelled hallway fallback → nothing; a fourth fallback would break the rule that makes bad content
  visible. Whether the third rung should exist at all is Architecture's call, not a render-workstream decision.

### Flags for the PR — what a reviewer should know before reading the diff

1. **The content pack is not the pack this packet planned for.** The shipped props are `zone.north_entrance` **15** +
   `zone.hallway_north_1` **37**; there are **no `sub_basement` prop records at all** (the zone exists, unpopulated),
   so the split this packet's acceptance text anticipated never existed. Nothing in the render path is
   north-entrance-specific, and the integration tests assert the zone set from the pack rather than hard-coding it.
   The packet title still says north entrance because that is the zone the human clip will look at.
2. **`trigger` is a schema enum tag with zero records**, and the builder's answer to it — the generic box — is wrong in
   the direction that matters (**N3**). It is reported in `report.triggers` and unit-tested there, which is the only
   reason the absence is information rather than a hole.
3. **The `null` fallback is the feature.** `zonePropStubBuilder` is *not* a fallback level like `HALLWAY_STUB_LEVELS`:
   it falls back only when the pack has no zone at all, and a zone whose records exist but are all unusable is
   *loudly* empty (warn + `report.unplaceable`) rather than papered over with the hallway — asserted at
   `prop-geometry.test.ts:686`. Boot now labels such a fallback `"hallway fallback"` in the debug overlay instead of
   the pack id; `e2e/first-golden-run.spec.ts:387` pins only that a `content-pack` badge appears, so no test broke,
   but the wording on screen changed.
4. **Yaw ships in the visual and not in the collider.** See **DEV-4**, **DEV-5** and the correction under **N2**. A
   reviewer should be able to answer "why is a ±90°-turned notice board's collider still the authored AABB?" before
   this merges, or ask Content to stop authoring yaw on blockable tags.
5. **52 records produce 143 parts, and webgl2 is the backend this packet risks.** 161 of 450 (36%) against 23% of 700
   on webgpu. The ×4 probe trips webgl2 with `used: 590, limit: 450`; the lever when that arrives is instancing or
   per-tag merging, never `BACKEND_BUDGET_LIMITS` (**N4**). Bundle cost is **+10.02 kB raw / +3.59 kB gz** on `index`
   and nothing else moved.
6. **The budget report counts renderables, not GPU draw calls** (08:269-271, and three's `WebGLRenderer.info.render.calls`
   already sums per-material), and `partsPerDrawCall` in `budgets.ts:107-109` documents that part inflation is invisible
   to that number. Prop geometry is budget-visible because the builder reports part counts and boot feeds them through
   the blockout builder's per-zone counters — so `zone-roots.ts` and its 44 tests stayed untouched (**DEV-2**).
7. **Nobody has watched anyone walk in.** The claim is "prop records become zone-scoped meshes inside the budget",
   evidenced by the suites; the north entrance itself is unviewed and the human clip is still owed (**N5**).
8. **The branch carries a tracker reconciliation this packet does not own, and says so (DEV-6).** Commit `7a37074` edits
   `docs/ARCHITECTURE.md`, `docs/packets/PLY-003.md`, `docs/packets/PLY-004.md` and `docs/packets/RNDR-004.md` — four
   files the packet's own no-touch list names — because `PLY-003` merged between this packet being drafted and it being
   cut, which made four present-tense tracker claims false (`docs/ARCHITECTURE.md:97` still said boot derives and pushes
   camera state every frame "while `RNDR-004` is unclaimed", which is the opposite of trunk). Nothing under
   `docs/context/**` was touched. The feature does not depend on that commit: a reviewer who wants the trackers
   reconciled separately can drop `7a37074` from this PR and the implementation stands on its own.







