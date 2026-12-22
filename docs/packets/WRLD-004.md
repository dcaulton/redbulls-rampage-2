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

**In progress — drafted 2026-12-21 on `task/WRLD-004-north-entrance-geometry`, cut from `main` at `30c1d3e`**
(`PLY-003`'s merge, PR #44). That cut is the newest commit on `main`, so the packet starts from the tree the
"Baseline to beat" table now measures: unit 67 files / 1,468 tests, integration 14 / 87, build index 907.61 kB
raw / 240.06 kB gz, content 12 / 446 / 0 errors / 13 warnings, assets 1 / 2 / 0, e2e 7 / 7.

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
| `zonePropStubBuilder(opts)` | factory → `ZoneStubBuilder` | composes with a base builder so a caller can keep another zone's stub |
| `PROPART_COUNT_BY_TAG`, `PRO_GEOMETRY_GRAMMAR` | data | the grammar as constants, so tests assert the table rather than a re-typed copy of it |
| `PropGeometryReport` | read-only diagnostics | `{ zones, props, parts, geometries, materials, byTag, yawRequested, triggers, unplaceable, unknownTags }` |
| `ThreeRendererOptions.propRecords` *(or `zonePropSource`)* | additive option | if instead this lands as a widened `zoneStubFor`, that is as-built deviation **D-1** and must be reported as one |
| `RendererStats.propGeometry` | additive stat | the counts the budget report and the dev overlay read |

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

- [ ] **1.** `wall`, `floor`, `stair`, `door`, `locker`, `furniture`, `sign`, `equipment`, `decoration` each render
      their documented parts, and compound-record counts match `PROPART_COUNT_BY_TAG` exactly.
- [ ] **2.** Every generated part's AABB is contained in its record's bounds.
- [ ] **3.** Geometry and material sharing counted, not assumed; no per-mesh material leak.
- [ ] **4.** On the real pack the report is exactly right: 52 props, the exact part total, `yawRequested: 2`,
      `triggers: 0`, `unplaceable: []`, `unknownTags: []`.
- [ ] **5.** Triggers, unknown tags and unplaceable records are each reported by id; a zone with no records gets
      `null` and the existing warning.
- [ ] **6.** Prop parts are structurally zone children: they fade with zone weight, they are counted by
      `ZoneRoots.drawCalls()`, and streaming a zone out disposes them.
- [ ] **7.** The compound-scene budget check passes inside `BACKEND_BUDGET_LIMITS`, the violation path still fires,
      and the test pins the shipped limit values.
- [ ] **8.** The real-pack integration file passes against the real adapter.
- [ ] **9.** The D7 split is proven and no prop renders twice; overlay/report counts stay honest.
- [ ] **D8.** `HALLWAY_STUB_RENDERABLES = 10` and every existing `hallway-stub.test.ts` assertion still pass — the
      demotion is comment-only.
- [ ] Gate battery from `PLY-004` **F-2** run and recorded verbatim, including `--maxWorkers=1` and `--maxHeap=5120`
      on web tests and the two preflight gates `pnpm content:validate` / `pnpm assets:validate`.
- [ ] `test:e2e` is still **7 passing** (`PLY-003` F-1: that count has drifted in every direction; an unchanged
      count is itself evidence).
- [ ] **Zero** `@typescript-eslint/no-explicit-any` violations and **zero** `no-unsafe-*` violations at `warn` —
      `WRLD-002` shipped with 162; this packet's files must not add to that.
- [ ] The budget report is *reported*, not merely asserted: the numbers appear in the PR body.
- [ ] Branch `task/WRLD-004-*` from `main`, committed with `[WRLD-004]`, pushed, PR opened against `main` with the
      template filled — **no `gh` CLI and no `GITHUB_TOKEN` exist on this box**, so the agent pushes and hands over
      the compare link plus the finished PR body rather than claiming a PR was opened.
- [ ] No file outside the owned paths in the diff; `git diff --name-only main...HEAD` read before writing the PR.

## Verification record

To be filled by the implementation agent with the command, the exact observed output and the exit code —
`PLY-003` **F-3** is the standing warning that a hand-typed tidy summary is worse than an unrecorded run.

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







