# TASK PACKET: CONTENT-003 — the north entrance is outdoors: the facade carries the doors, the bus loop is outside them, and the pack gains its first green

## Packet ID

`CONTENT-003` — this file, `docs/packets/CONTENT-003.md`. **Not** a row of
[`../ws6/01_sequence.md`](../ws6/01_sequence.md): it was booked from `WRLD-006`'s smoke evidence after that
packet merged (PR #76, `d301bfb`), and carries an addendum row in [`../../PACKETS.md`](../../PACKETS.md)
rather than a place in the wave's six. `CONTENT-001` and `CONTENT-002` both hand work to "CONTENT-003+"
(`CONTENT-001.md:295`, `CONTENT-002.md:185,294`), so the ID is expected rather than invented.

## Workstream

**Content / Map**, paired with **Render** for the palette-and-dressing half of Part B. `packages/content/**`
is Content's and `packages/render-three/**` is Renderer's (`../ws6/02_change_requests.md:3-7`), so this row is
booked across both the way `CORE-003` is booked "Input + Architecture"; if the halves are to stay separate,
Part B's render half splits cleanly into a `RNDR-009` and this packet's records grey out in boxes until it lands.

## Status / wave position

**BOOKED — spec written at pickup, before any code. No branch of its own yet, no diff, and no gate has been
run for it; nothing below is measured on anything but `main` at `d301bfb`.** The grounding was measured on the
tree where the first frame is the north entrance for the first time — `WRLD-006`'s merge — which is the only
tree on which this defect is visible at boot.

It belongs beside **6C**: `RNDR-008` gives the *void* a name (backdrop + ground plate, **D-771**); this packet
gives the doorway's own side of the doors a reason to exist. Neither covers the other — TRUE-4 ("the outside has
an edge") passes with an empty forecourt, and a dressed forecourt with a void behind it reads as a stage set. It
blocks nothing, and nothing blocks it except the assignment question in Notes 1.

## Objective

`zone.north_entrance` is tagged `["entrance","exterior","morning_arrival"]` and owns the pack's only
`fresh_session` spawn, but its prop records build a **sealed 28 m × 34 m room**: five perimeter walls close all
four sides, four floor slabs tile the interior, the front doors stand free on the floor 16 m south of the north
wall, and the bus stop sits *inside* that wall. This packet re-authors the entrance so the north wall becomes a
facade with the doors in it, the bus loop and the arrival stream are outside those doors and inside the zone,
and — if the human assigns it — the pack gains its first planting, which today it does not contain in any form.

## Grounding — what the records actually say (measured 2026-12-28, `main` at `d301bfb`)

| # | Fact, at source | What it forces here |
| --- | --- | --- |
| 1 | `packages/content/json/zones/north_entrance.json:9-12` — bounds `x −14..14`, `y 0..4`, `z −24..10`; `:39` `tags: ["entrance","exterior","morning_arrival"]`. | The zone is 28 × 34 m of tagged *exterior* that the prop pack then walls in on four sides. Tags and records disagree; the records are what render. |
| 2 | `packages/content/json/props/north_entrance.json` — 15 records: 1 door, 1 bus stop, 2 PA speakers, 2 notice boards, 4 `floor`, **5 `wall`**. Perimeter: north `z −24.00..−23.80` × `x −13.80..13.80`; west/east `x ±13.80..14.00`; south in two leaves `x −14..−2` and `x 2..14` at `z 9.80..10.00`. | The north side is solid and the south side has a 4 m opening into `zone.hallway_north_1`: the building's front is its back. The south leaves are the pattern this packet copies north. |
| 3 | same file — `prop.door.north_entrance_main` at `z −8`; `prop.bus_stop.north_01` at `z −18`. | The doors open onto floor, not outside, and the bus stop is **6 m inside the north wall**. 05:58's card ("North entrance doors, bus stop") is authored — but not outdoors. |
| 4 | `packages/content/schemas/prop.schema.json` — `kind` is a closed fifteen-value enum (`door, bus_stop, notice_board, pa_speaker, locker, vehicle, food_source, world_sign, fire_alarm, safe_zone, bottle_rocket, roof_interaction, storage, stairwell, generic`), its description tied to **05:160 "Canon prop categories"**. | There is no plant, lawn or streetscape category to author, so "some green outside" is not a missing record — it is a missing **vocabulary**. Hence **CR-6-3**. |
| 6 | `docs/context/03_CORE_LOOP.md:33` — *"Canon rule: The north entrance must feel like a lived-in school morning arrival, not an empty lobby."* With `05:56-59`'s card and `05:382` ("North entrance blockout exists with bus stop context, student stream stub, and PA speaker hook"). | The canon rule is **false on the current tree**, and false because of content data, not code. That is this packet's licence. |
| 7 | `docs/context/05_CONTENT_AND_SCHOOL_MAP.md:14` (**D-508**) — "The outside world beyond the fence is planned as parking lot, road, sidewalk, grassy area, trees, sky, and clouds. It will be rendered later; **not required for v0.1**". `05:364` — "Do not render the outside world for v0.1 **unless assigned**". `01:64` / `01:268` — trees are **courtyard** canon. | Part A (facade, doors, forecourt, bus loop) needs no canon change: it *is* 05:58's card. Part B (planting) is deferred by **D-508** and may only ship under 05:364's `unless assigned`. The packet therefore has two halves and says which one needs a word from the human. |
| 8 | `docs/ws6/01_sequence.md:146` — `RNDR-008`'s explicit not-list: "no facade, sky texture, stars, weather, **trees**, time of day, parallax, and no diorama". | The booked exterior packet will not do this. A reviewer who expects TRUE-4 to bring greenery has read **D-771** more generously than it is written. |
| 9 | `e2e/visual-smoke.spec.ts:172,176,1090-1160` — `NORTH_WALL_ID = "prop.wall.north_entrance_perimeter_north"`, `WALK_START_Z = -18`, and the gate *"walking north stops at the north wall, measured against the wall's own numbers"*: the spawn must be **south of** `bounds.max.z` and a 5.5 m north walk must stop at `bounds.max.z + PLAYER_CAPSULE_RADIUS`. | The sealed north wall is **load-bearing for a containment gate**, and that walk starts at the bus shelter's own `z −18`. Opening the facade without naming a new northern blocker reddens the gate. This packet moves the blocker; it does not delete the measurement. |
| 10 | Prop arithmetic is pinned in four places: `packages/render-three/src/budgets.test.ts:157` (`SHIPPED_KIND_HISTOGRAM`, `bus_stop: 1`) and `:208` (`expect(propParts).toBe(178)`); `test/boot-content.test.ts:422-423` (`totals.props`, `totals.parts === 178`) and `:457` (`totals.geometries === 116`); the kind→tag table `packages/render-three/src/props/prop-visuals.test.ts:106`; the closed kind union `props/kind-palette.ts:38-44`. | New records and new kinds change **numbers three suites assert on**, and TypeScript refuses to compile the renderer's kind union until the new kinds are registered. Both are follow-on arithmetic, declared here on `ENVD-001`'s **DEV-2** precedent — recomputed, never relaxed. |

## Two halves, and only one of them is free

**Part A — the entrance stops being a lobby (no canon change, no schema change).** The north wall becomes the
facade: one record becomes two leaves with a 4 m opening at `x −2..2` (the south wall's own pattern), the main
door moves into that opening, and the 16 m strip north of the doors becomes the forecourt the entrance card
already claims — bus shelter, notice boards on the facade, arrival stream running straight through the building
on the `x 0` axis the crowd routes already use. This half is bounded by `05:58`, `05:382` and `03:33`, needs no
new vocabulary, and is the half that fixes what a person actually complained about: *a sealed room where the
school says the front door is.*

**Part B — the pack's first green (needs the human's word, `05:364`).** Six to eight planting records, three new
`kind` values, and the renderer entries that make them read as green rather than as grey boxes. **D-508** puts
"sidewalk, grassy area, trees" in the world *beyond the fence* and defers it past v0.1, and `05:364` allows it
"unless assigned". This packet asks for that assignment rather than assuming it, and asks for the narrow version:
**campus-side planting inside the entrance card** (two trees, three shrubs, one planter on the forecourt edges),
not the beyond-the-fence world, which stays `RNDR-008`'s placeholder. If the answer is no, Part A still ships and
this file records that the entrance is deliberately grey.

## Design — Part A: the facade, the forecourt, the bus loop

Numbers are blockout metrics under **D-501** (the same licence `CONTENT-001` used for this zone's bounds), and
all of them sit inside the zone's own `bounds` after the one bounds edit below. Convention is unchanged: `-Z` is
north, `+Z` is south into the school, `yawRadians 0` faces `+Z`.

1. **The facade replaces the north perimeter.** `prop.wall.north_entrance_perimeter_north` (`x −13.80..13.80` at
   `z −24.00..−23.80`) becomes two records — `prop.wall.north_entrance_facade_west` (`x −13.80..−2.00`) and
   `prop.wall.north_entrance_facade_east` (`x 2.00..13.80`), same `z`, same `y 0.20..3.00`, `semanticTag: "wall"`.
   The opening is `x −2..2`, deliberately equal to the south opening into the hallway, so the arrival axis runs
   doors → forecourt → lobby → hallway in a straight 4 m corridor at `x 0`.
2. **The doors move into the facade.** `prop.door.north_entrance_main` goes from `z −8` to the opening
   (`x −2..2`, `z −24.00..−23.80`), keeping `kind: "door"` and `semanticTag: "door"` — which is in the blockable
   set (`prop.schema.json`'s own description, **D-723/D-724**), so the closed doors are themselves a blocker
   until some later packet decides when they open (Notes 5).
3. **The zone gains the bus bay it needs to be a loop.** `bounds.min.z` moves `−24 → −34`, and
   `prop.floor.north_entrance_forecourt_north` (`x −14..14`, `z −34..−24`, `y 0..0.2`, `semanticTag: "floor"`)
   paves it, matching `WRLD-003`'s 0.2 m slab rule that `e2e/smoke.spec.ts:199,597` measures. A 4 m apron was
   considered and rejected: 05:58 names a *bus loop*, and a bus is not 4 m.
4. **Containment moves, it does not disappear.** A new `prop.rail.north_entrance_lot_edge_north`
   (`x −14..14`, `z −34.20..−34.00`, `y 0.20..1.40`, `semanticTag: "rail"` — blockable) closes the new north
   edge. That record is what `e2e/visual-smoke.spec.ts:172` re-anchors to: `NORTH_WALL_ID` names it, the spawn is
   still south of its face, and the north walk stops at its face plus the capsule radius. **`WALK_START_Z`** also
   moves off `z −18`, which is where the shelter stands, to a clear line inside the forecourt.
5. **The bus shelter goes outside.** `prop.bus_stop.north_01` moves from `z −18` to the bay edge (`z −27`, at
   `x 0` or offset to `x −5` to keep the crowd's `x 0` stream clear — the pack's choice, recorded in the diff),
   so a student arrives *at the shelter*, walks south, and passes **through** the doors rather than circling a
   bus stop inside a room.
6. **The notice boards mount on the facade.** `prop.notice_board.north_01/02` move from `z 2` to the facade
   leaves' inner faces (`z −23.70`, at `x ∓6`), keeping `kind: "notice_board"` and `semanticTag: "sign"`. They
   then greet the arriving stream instead of standing in the lobby they were supposed to be outside of.
7. **The arrival stream is authored, not simulated.** The zone's `crowd.routes` (`z −18, −8, 4`) extend north
   through the bay and the door (`z −30, −20, −8, 4`) so the students walk the new axis. `AUTH-001` established
   the rule this leans on: the route is content, the machine is not told how to walk it — **no game-core edit**.
8. **Untouched by Part A**: `anchor`, `spawnPoints` (including the `fresh_session` point at `z −6`, which is
   `PLY-008`'s and now sits in the *lobby*, south of the doors — correct, and worth a screenshot), the whole
   hallway pack, `connections`, and every `y` value.

## Design — Part B: three kinds, and the entries that make them green

1. `packages/content/schemas/prop.schema.json`: `kind` enum gains `tree`, `shrub`, `planter` — three values, not
   a streetscape vocabulary. Sidewalk and lawn stay out: they are `floor` records, and painting one green is a
   palette question, not a category (Notes 4).
2. `packages/render-three/src/props/kind-palette.ts`: green remaps for the three kinds' slots, and
   `packages/render-three/src/props/prop-dressing.ts`: dressing lists inside each record's authored AABB — the
   invariant `ENVD-001` owns and `prop-geometry.ts` asserts. Canopy + trunk for `tree`, a low cluster for
   `shrub`, a box with a planted top for `planter`. `prop-visuals.test.ts:106`'s kind→tag table and
   `kind-palette.ts:38-44`'s union are where the compiler forces registration; a kind that is registered nowhere
   shows up in the renderer's own unknown-kind gap report rather than silently greying.
3. Records: two trees and one planter on the forecourt's west strip, one tree and two shrubs east, all on
   `x |6..13|` so nothing sits in the `x 0` stream or within a capsule radius of a route waypoint. All
   `semanticTag: "decoration"` — non-blocking, per the schema's own rule that a mis-tagged prop must read as "no
   collider", never as an invisible wall (**D-211**).
4. The hexes are new. `06:207` gives the entrance "morning yellow-blue, black/yellow school banners" and no
   green, so Part B either authors blockout greens under **D-501** and flags them, or the human supplies a line
   in `06` (a CCR, since `docs/context/**` is read-only for agents). Flagged in Notes 4, not decided here.

## Owned files / paths

- `packages/content/json/zones/north_entrance.json` — bounds, `crowd.routes`, and nothing else.
- `packages/content/json/props/north_entrance.json` — the facade leaves, the door move, the shelter move, the
  notice-board move, the new forecourt slab, the new lot-edge rail, and Part B's planting records.
- `packages/content/schemas/prop.schema.json` — **Part B only**, and only the `kind` enum plus its description
  line. Filed as **CR-6-3**, because that enum's description is tied to a canon list.
- `packages/render-three/src/props/kind-palette.ts`, `packages/render-three/src/props/prop-dressing.ts` —
  **Part B only**, additive: new kinds in the union, new remaps, new dressing lists. No existing hex and no
  existing part changes (`ENVD-001`'s own stop condition).
- `packages/render-three/src/props/prop-visuals.test.ts` — the kind→tag table gains three rows.
- `docs/packets/CONTENT-003.md` (this file), `PACKETS.md`'s addendum row, this packet's `docs/packets/LOG.md`
  entry (AGENTS §3).

**Follow-on arithmetic, declared before the code rather than discovered by a red gate** (the `ENVD-001`
**DEV-2** precedent: recompute to measured numbers, never relax an inequality):
`packages/render-three/src/budgets.test.ts:157,208` (kind histogram, `propParts === 178`),
`test/boot-content.test.ts:422-423,457` (`totals.parts === 178`, `totals.geometries === 116`), and
`e2e/visual-smoke.spec.ts:172,176` with the gate at `:1090-1160` (the north-wall id and the walk's start line).
`e2e/smoke.spec.ts` needs no number change for Part A's prop edits, but may for the bounds edit if its zone-bounds
assertion is pixel-expressed — measured at pickup and declared as a deviation if it moves.

## No-touch files / paths

`docs/context/**` (read-only for agents, 08:417 — the `D-508` / `05:364` question is a request, not an edit),
`packages/shared/**`, `packages/physics-rapier/**`, `packages/game-core/**` (the crowd walks routes; it is not
told how), `packages/input/**`, and all of `apps/web/**` including `renderer-setup.ts` and `boot*.ts` —
`PLY-008` owns spawn placement and this packet moves no spawn point. Also
`packages/render-three/src/prop-geometry.ts` and `zone-roots.ts` (the silhouette grammar and the `ZoneStub`
lifecycle are not this packet's), `hallway-stub.ts`, `exterior.ts` if `RNDR-008` lands it first (Notes 3), every
other zone and prop pack, and `assets/**`: no textures, no models, primitives only, so the WebGL2 fallback path
stays the one being exercised.

## Content IDs touched

One zone: `zone.north_entrance` (bounds, routes). Props: `prop.wall.north_entrance_perimeter_north` retires into
two facade leaves (a rename, so the census moves by +1), plus position edits to `prop.door.north_entrance_main`,
`prop.bus_stop.north_01`, `prop.notice_board.north_01/02`. New: the two facade leaves,
`prop.floor.north_entrance_forecourt_north`, `prop.rail.north_entrance_lot_edge_north`, and Part B's six
`prop.tree.* / prop.shrub.* / prop.planter.*`. No character, prank, cue, bark or cutscene id moves.

## Contracts consumed / produced

Consumes the `prop.schema.json` / `zone.schema.json` shapes, `content:validate`, and the renderer's
`semanticTag`-driven silhouette grammar with `kind`-driven dressing (`WRLD-004` + `ENVD-001`). Produces three
`kind` values (Part B) and a set of authored records. **No** new interface, event or shared type; the only
observable string that changes is the prop census the browser gates read.

## Acceptance tests

- **Unit** (`packages/render-three`) — each new kind builds its declared parts, every part stays inside its
  record's AABB, the kind→tag table covers every shipped kind, and the existing part-count and budget assertions
  pass with recomputed numbers.
- **Integration** (`pnpm test:integration`) — `test/boot-content.test.ts` still places every record of the edited
  pack (props + unplaceable = record count, its `:397`), with new totals, and a boot reports zero unplaceable
  props for this zone.
- **Content validation** (`pnpm content:validate`) — green with the extended enum, plus one validator negative
  case proving an unlisted `kind` is still rejected: the enum is closed and stays closed.
- **Manual / smoke** — `pnpm dev` with no save: the first frame shows Roger in the lobby facing the facade and
  the doors, the doors visibly in the building's face, the shelter and the arrival stream on the far side of them,
  the notice boards on the facade; walking north goes through the doors into the bay and stops at the lot-edge
  rail. `pnpm test:e2e` green including the re-anchored north-walk gate. Two screenshots (high tier, low tier)
  named in the PR, with the attachment gap stated (08:178).

## Scope budget

Part A: 2–4 hours — all data, plus four test files' arithmetic. Part B: +2–3 hours — schema, palette, dressing,
six records, gap report. Splitting them is allowed and probably right: one story, two PRs, and Part A carries the
whole complaint on its own.

## Definition of done

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm build` green on the committed tree
- [ ] `pnpm vitest run packages/render-three` green, with part counts recomputed rather than relaxed
- [ ] `pnpm test:integration` green with new census totals and zero unplaceable props
- [ ] `pnpm content:validate` green, plus the negative case for an unlisted `kind`
- [ ] `pnpm test:e2e` green, including the north-walk gate re-anchored to the lot-edge rail
- [ ] Part B ships **only** with the human's assignment recorded in this file and in `PACKETS.md`
- [ ] No-touch paths untouched, and every arithmetic change declared as a deviation with its old and new number
- [ ] No new canon invented: **D-508**'s deferral either honoured or overridden by a written assignment
- [ ] Packet file, tracker row and `LOG.md` entry ship with the code (AGENTS §3)

## Notes / open questions (flagged, not decided — 08:388)

1. **The assignment.** `05:364` permits the outside world "unless assigned" and **D-508** defers sidewalk, grassy
   area and trees past v0.1. Does the human assign Part B for v0.1, in the narrow campus-side form above? "No,
   and the entrance stays grey" is a complete answer, and this file will say so.
2. **Forecourt or vestibule?** This packet reads the zone as a forecourt because its tags say `exterior`, its
   card says *bus loop*, and its crowd is an arrival stream. The other reading — the sealed room is a vestibule
   and the outdoors is its own streaming context — is the proximity-streaming question Wave 6 leaves open
   (`../ws6/README.md:125-126`) and would be a bigger packet: `zone.north_plaza` as a zone of its own.
3. **`RNDR-008` overlap.** Its ground plate goes "under the north facade and the lobby perimeter"
   (`../ws6/01_sequence.md:136-138`). If it lands first, this packet's forecourt slab sits on someone else's plate
   and one of the two is redundant; if this lands first, the plate hides under a ground that already exists.
   Whichever merges second reconciles and names the winner. Both, unmentioned, is the failure mode.
4. **The greens and the greys.** Are the three planting hexes blockout metrics under **D-501**, or does `06` owe
   them a line (a CCR)? And is a lawn a `floor` record painted green — which needs a `kind` the enum does not have
   — or a `generic` slab that can never be green?
5. **Do the doors open?** `door` is blockable, so closed north doors are honest physics and a locked front door at
   7:50 AM is not an arrival. This packet leaves them closed and lets the containment gate measure the rail rather
   than a door that might later stop existing mid-walk. Whether arrival means open doors is game-core's.
6. **The bounds edit.** `bounds.min.z −24 → −34` widens the zone by 280 m², which changes what "active zone"
   covers, what the debug overlay draws, and possibly a pixel-expressed bounds assertion. If the human prefers no
   bounds change, Part A-lite keeps a 4 m apron and the shelter stays at `z −20`: a smaller change and a weaker
   read — a bus loop that cannot fit a bus.

## Change requests this packet files

**`CR-6-3`** (Content, with a canon consequence) — extend the `kind` enum in
`packages/content/schemas/prop.schema.json` with `tree`, `shrub`, `planter`. Written up in
[`../ws6/02_change_requests.md`](../ws6/02_change_requests.md) §3. Non-blocking: Part A ships without it, and
Part B has no other consumer. It is asked rather than taken because that enum's own description ties its values
to `05:160`'s "Canon prop categories", which lists no planting — so the honest version of the ask is "add three
values to the schema **and** let the canon list stop being exhaustive for exterior dressing", which only the
owner of `docs/context/**` can grant.




| 5 | grep over `packages/content/json/**` for `tree / grass / lawn / sidewalk / shrub / hedge / planter / bench` — one hit, a hallway `displayName` ("Bulletin Board (east, mid)"). | Zero planting in the whole pack. The entrance's entire vocabulary is indoor school furniture, which is why a first frame at the doors reads as a lobby with notice boards. |
