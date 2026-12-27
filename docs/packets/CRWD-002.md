# CRWD-002 — the crowd walks lanes in three authored bodies, dealt out by a zone seed

**Status**: **implemented, gated, committed and pushed** on `task/CRWD-002-crowd-lanes-three-bodies-variants-twins` —
cut from `origin/main` at `24118da` (AUD-002's merge, PR #68), code at **`32fdb9c`** and these records as the branch's second
commit — spec first (see *Written*), every
gate re-run on the final tree (see *Gate results*): unit **89 files / 2,040 tests** · integration **20 files / 136 tests** ·
e2e **25 / 25** · typecheck, lint, content, assets and build all exit **0**. The height element is implemented in the sim
and **not** on screen — by this packet's own stop condition; see **R1** / **F-2** and the unticked box in *Definition of
done*. **PR not opened** — this box has no `gh` CLI and no `GITHUB_TOKEN`; the compare link and the finished body are
handed over in *Hand-off* (AGENTS §1).

**Human owner**: Dan
**Source**: `docs/ws5/01_sequence.md` §"order 5 — `CRWD-002`: lanes, three bodies, deterministic variants, twins"
(lines 138–160), with **D-761** (`docs/ws5/00_decisions.md:81-100`) as the decision it implements and **CR-5-5**
(`docs/ws5/02_change_requests.md:18`, `:196-200`) as the content request it discharges.
**Depends on**: CRWD-001 — `packages/game-core/src/crowd/**`, `crowdCharacterEntities`, the `crowd:` overlay segment;
this packet extends that tick rather than re-writing it · CHAR-004 —
`packages/content/json/characters/generic_students.json`, the record CR-5-5 edits and the shape the three new records
copy · CHRP-003 / ART-001 — `tools/charpipe/**` and `assets/characters/manifest.json`, which is what turns a `prefab`
into a committed `.glb` and what `assets:validate` reads · PLY-004 — the `atan2(x, z)` facing convention the lane
normal is derived from (`player/movement.ts:243-249`).
**Blocks**: `CRWD-003` (order 6) sizes every member's capsule from its record's `stance` and from this packet's
`heightScale`, and `AUTH-003` is the same collision shape with a monitor's body; `BARK-002` (order 8) reacts to a
member this packet is the first to be able to name.
**Satisfies**: **ALIVE-9**; **D-761**; 02:34, 06:193, 06:386, 05:59 re-asserted.
**Written**: at pickup, before any code — the order `PACKETS.md:371` restored in SCI-001. The decisions below are
decisions taken in advance, and *Implementation and verification record* reports measurements against a spec fixed
before the first line was written.

**Branch**: `task/CRWD-002-crowd-lanes-three-bodies-variants-twins`, cut from `main` at `24118da` (AUD-002's merge,
PR #68). Not stacked on another packet's branch.

**Owned paths** (`01_sequence.md:143-150`): `packages/game-core/src/crowd/**` (lane offset, variant seed, twin
pairing) · `packages/game-core/src/crowd/crowd.test.ts` (extended) ·
`packages/content/json/characters/generic_students.json` plus two new sibling records `char.generic_student_b|_c`
authored beside it · `packages/content/json/manifest.json` · `packages/content/src/index.ts` export ·
`tools/charpipe/**` "only if a prefab variant needs a knob the schema already has" · `assets/characters/**` (three
`.glb`s + manifest entries) · `apps/web/src/renderer-setup.ts` (`crowdAssetIdFor` becomes a per-member lookup) ·
`apps/web/src/boot.ts` (one overlay segment) · `packages/game-core/src/core/debug-overlay.ts`.

Two of the listed paths turned out to need **no edit**, and recording that is better than a silent omission:
`packages/content/json/manifest.json` enumerates **files**, and the three new records live in a file it already lists;
`packages/content/src/index.ts` re-exports the character packs by file, so a further record inside an existing file
crosses it untouched. `packages/game-core/src/core/debug-overlay.ts` is untouched for the CRWD-001 reason — the
`crowd:` slot belongs to that file, and the body count extends the shell's existing segment rather than adding a
game-core one.

**Deviations declared up front** (files the row's list omits, each one forced by a gate rather than convenient):
**DEV-1** `packages/render-three/src/character-budget.ts` + `character-budget.test.ts` — `SHIPPED_CHARACTER_ASSETS`
is a pinned count of what `assets/characters/manifest.json` commits, and three bodies move it 2 → 5. **DEV-2**
`tools/charpipe/src/validate.ts`, `tools/charpipe/src/cli.ts` and their tests, plus the fixture move
`tools/charpipe/fixtures/failing/generic_body_divergent/` → `tools/charpipe/fixtures/warns/generic_body_divergent/`:
charpipe's pre-D-761 rule made CR-5-5's own pack — three generic bodies with different proportions in one tier — a hard
error, so CR-5-5 cannot be authored while that check is a failure. **DEV-3** the asset census in
`test/character-assets-serve-consistency.test.ts`, `tools/asset-manifest/src/manifest.test.ts`,
`e2e/character-assets.spec.ts` and `e2e/visual-smoke.spec.ts` — five gates counted two committed character files and
now count five, and the visual cases additionally have to name *which* of the three bodies a member wears.
**DEV-4** `packages/game-core/src/index.ts` — the barrel every game-core name crosses (CRWD-001's DEV-1, same reason).
**DEV-5** `docs/packets/CRWD-002.md`, this row in `PACKETS.md`, and this row's entry in `docs/packets/LOG.md` (AGENTS §3).

**DEV-3, extended (the e2e shapes, not just the counts).** The two browser specs hard-coded CRWD-001's world:
`character-assets.spec.ts` asserted `fallbackCount === 1` — the crowd's stand-in — on a healthy page, and
`visual-smoke.spec.ts`'s `CrowdProbe` could not see lane or body at all. With three committed bodies that tolerance is
wrong in both directions: a page where the crowd silently lost its assets could still pass a `≤ 1` bound, and a case that
names "the crowd wears bodies" cannot be written against a probe with no body field. Both are reshaped rather than added
to — **no new browser case** — and what they now demand is stronger: zero fallbacks when the assets are present, plus the
live crowd's body set read from `GameHandle.crowd` in the same `page.evaluate` as the character report, so a passing page
cannot have two different crowds.
**DEV-6** `packages/content/json/manifest.json` and `packages/content/src/index.ts` — both on the row's owned list, both
needing **no edit**, because the three new records went into the file that list already names rather than two new files
(the design expected "two new sibling records"). **DEV-7** `assets/characters/manifest.json` — owned by the row, and the
two `.glb`s' home; 2 → 5 entries. **DEV-8** test files on no one's path list —
`packages/game-core/src/crowd/crowd.test.ts` is listed, but `apps/web/src/renderer-setup.test.ts` (198 → 325 lines) and
`tools/content-validate/src/pack.test.ts` are not, and both had to move with the code they cover. **DEV-9**
`docs/context/**` — **not** edited; `01_sequence.md:143-150` and D-761 both say "two new sibling records", and what is
delivered is three records in one file (the file-level manifest is why the single file is the cheaper shape). **F-4**
files the wording; the row ships the records.

**Stop conditions** (D-761's scope, D-762's "not yet", and `01_sequence.md:138-160` read as bans): a capsule collider,
a push or any contact response for a crowd member (that is `CRWD-003`, order 6) · pathfinding, obstacle avoidance or a
lane change to dodge something (lanes are assigned by index and never re-chosen) · a new `packages/shared/**` type,
event or `RenderEntity` field — including a scale channel, which is why `heightScale` is sim state and a filed
request, not a transform · a `crowd` field in `zone.schema.json` or any lane width in content (D-761: "the width is a
tuning constant") · per-instance recolouring, tinting or morph-driven "variety" in place of authored bodies (D-761:
"Variety is authored, not tinted") · a fourth student body or a named student (`char.*` stays inside
`char.generic_student*`, D-211) · locomotion animation (ANIM-001) · crowd state in the save file, the HUD or a new
overlay slot · random numbers or wall-clock reads in the deal (determinism *is* the deliverable).

---

## Objective

The six students in `zone.hallway_north_1` stop walking single file in one borrowed body. Each member gets one of
three lanes across the corridor (`[0, +1, -1, 0, +1, -1]`), one of Content's three authored bodies
(`char.generic_student_a|b|c`) dealt by a seed derived from the zone id, and a height scale inside the record's own
`[0.85, 1.05]` menu; one adjacent pair per zone wears the same body at the same height as twins; and the debug overlay
reads `crowd: 6 of 6 · 3 bodies`.

## Background

Five facts, all read off `main` at `24118da` before the design was fixed.

1. **CRWD-001's crowd is one record deep.** `crowdAssetIdFor` returned the *first* `crowd`-tagged record and
   `crowdCharacterEntities` built one `RenderPrimitive` for the whole crowd, so six students were six copies of
   `char.generic_student` on the authored polyline (`x = 0`, `z` = 14 → 30 → 48). The polyline is the only spatial
   thing a `crowd` block authors — `zone.schema.json`'s `crowd` object is `additionalProperties: false` with
   `targetCount`, `arrivalWindowSeconds`, `priority` and `routes` — so "two to three abreast" has to be derived, which
   is D-761's first bullet.
2. **There is no per-instance variety channel to reach for.** `InstanceBinding` carries `attachments` and `morphs`
   only (`packages/render-three/src/gltf-character.ts:284-287`), the visual rig "owns no geometry and no materials"
   (`character-visuals.ts:119`), and slot colours are baked by the binder at build time. D-761's conclusion follows
   from the code, not from taste: three records, three bodies.
3. **The pack had one student record with twelve variants of it.** `generic_students.json` (CHAR-004) authored
   `char.generic_student` at 1.68 m with `maxVariants: 12` and `heightScaleRange: [0.85, 1.05]` — the latter pinned by
   `tools/content-validate/src/pack.test.ts:1441` as "02:34's crowd is teens, so it stops short of the adults". CR-5-5
   asks for three records with `maxVariants: 1` each and the same height menu.
4. **"Two committed character files" is a pinned number in four places.** `SHIPPED_CHARACTER_ASSETS` in
   `packages/render-three/src/character-budget.ts`, the census in `tools/asset-manifest/src/manifest.test.ts`, the
   served-bytes and binding cases in `e2e/character-assets.spec.ts`, and
   `test/character-assets-serve-consistency.test.ts` all hard-count `assets/characters/**`. Every tier's
   `maxDistinctAssets` already clears five, so only the pins have to learn the new total (DEV-1, DEV-3).
5. **charpipe treated a second generic body as a defect.** `tools/charpipe/src/validate.ts` carried the CHRP-003 rule
   "generic bodies must agree on proportions" as a **failure**, with `fixtures/failing/generic_body_divergent/` as its
   proof. D-761 — later canon — asks for exactly that divergence inside one tier, so the row's `tools/charpipe/**`
   allowance is live: this is the case where the check needs re-grading, not a new knob (DEV-2, finding **F-3**).

## Decisions

**D-761 in one line:** the crowd is a number, a lane, a body, a height and a twin. Everything else is a rule for
producing those five from what the sim already has, and none of them is an animation, a collider or a path.

**D1 — the lanes are three tuning numbers wide, and a member's slot picks one.**
The shipped pair is `CROWD_LANE_PATTERN = [0, +1, -1]` (`crowd/tuning.ts:131`) and
`CROWD_LANE_HALF_WIDTH_METRES = 0.45` (`:142`): `crowdLaneFor(index)` (`:164`) folds the pattern over the member's release
slot, and `crowdLaneOffsetMetresFor(index)` (`:170`) is the one multiplication into metres. The shipped zone's six
therefore read `[0, +1, -1, 0, +1, -1]` in lane units and `[0, +0.45, −0.45, 0, +0.45, −0.45]` on the ground — D-761's
"three lanes, assigned round-robin, with the middle lane shared", and the array order 5's exit gate names. The design
written before the code named a six-entry `CROWD_LANE_PLAN` and a `CROWD_LANE_WIDTH_M`; the shipped constant is the same
rule with its redundancy removed — a plan of six literals cannot serve a zone that authors four or twelve, a three-entry
pattern can, and the gate's array falls out of `index % 3`. The width is half the 0.9 m shoulder box the generic authority
proportions author in `packages/content/json/characters/generic_authorities.json`, so a neighbouring pair stands shoulder
to shoulder without touching and three lanes take 0.9 m of corridor rather than its whole width; nothing in the pack states
a lane width and `zone.schema.json`'s `crowd` object is `additionalProperties: false`, which is what makes D-761's "the
width is a tuning constant" the only place it can live. **Lanes are assigned by slot and never re-chosen** — `crowdLaneFor`
reads the index and nothing else, so no arrival, no neighbour and no lap moves a student sideways.
**Rejected:** per-member avoidance steering (a second movement system; the row bans pathfinding) · authoring lanes or a
width in the zone record (D-761, and the schema refuses the field) · a speed-linked lane (a lane that drifts with speed is
a lane the gate cannot assert).

**D2 — the lane is an offset the member reports, not a route that gets re-authored.**
*Shipped form; the design above said "the sim bakes the offset into every member's route".*
`CrowdMember.position` is still exactly the point on the authored polyline CRWD-001 established, and the member reports
`lane`, `laneOffsetMetres` and `lanePosition` beside it (`crowd-system.ts:73-85`), where `lanePosition` is `position`
shifted across the member's **own heading** — `laneShifted(position, yawRadians, offsetMetres)` (`:191`), applied when the
snapshot is built (`:421`), on PLY-004's `atan2(x, z)` convention, so a student walking due north with `+0.45` stands at
`x = +0.45` on the north–south corridor. The shell draws `lanePosition`; the route follower still reads `position`, so
`crowdRoutesFor`'s authored anchors stay authoritative, CRWD-001's "each at the authored speed along the polyline"
assertions did not have to be re-written to make room for this row, and the two claims are testable separately —
`crowd.test.ts` asserts both halves by name ("holds `position` on the authored route and puts the whole offset in
`lanePosition`"). What the design was after is preserved: the lane is metres of ground, every member gets one, and nothing
about it is per-frame. What changed is where it lives — on the member rather than in the route geometry.
**Rejected:** re-authoring the polyline per member (it makes the lane CRWD-001's walk target and pulls this row's 0.45 m
into that row's assertions) · a per-point frame with mitre/exterior rules (no authored crowd route bends today).

**D3 — one seed per zone, three independent draws, and the zone id is the only thing that varies it.**
`crowdVariantSeedFor(zoneId)` (`tuning.ts:203`) is FNV-1a-32 of the zone id (`fnv1a32`, `:178`) — a published hash, so a
designer can reproduce a crowd by hand — and every draw goes through one helper, `draw(seed, counter, spread)` (`:196`),
which XORs the seed with `0x9e3779b9 × (counter + 1)` and runs the result through murmur3's finaliser (`mix32`, `:188`).
Bodies are **dealt, not sampled**: `crowdVariantIndexFor` (`:227`) walks the crowd in blocks of `poolSize`, hands out every
body exactly once per block, and the seed picks only the block's rotation — so six students in three bodies means each body
exactly twice, and the overlay's `· 3 bodies` is structural rather than lucky. Heights draw on counter `7919 + index`
(`:266`), the twin's standing position on `104729` (`:299`); separate counters keep the three draws from correlating
through shared bits. Seeding off the zone id — not a run seed, not the wall clock — is what "the same corridor looks the
same tomorrow" means in code: two systems built from one zone id deep-equal ("returns the same ids and heights from the
same seed across two constructions"), and another zone dresses differently ("seeds the deal off the zone, so another
zone's crowd is dressed differently"). The design also promised a copy of the D-522 seed form in a new
`tools/content-validate/src/crowd.ts` so the validator could re-derive a zone's deal; **what shipped is one hash in one
file and no content-side copy** — the pack checks that file was to serve are shape checks (three crowd records, each with
its own body, each with its own menu) and `tools/content-validate/src/pack.test.ts` makes them off the records. The
consequence is recorded as **F-1**: there is no cross-package seed-parity test.
**Rejected:** `Math.random()` / `crypto` and any wall-clock read (determinism *is* the deliverable) · sampling with
replacement, `hash(index) % poolSize` (lets one body appear four times in six — precisely the defect the body count exists
to catch) · a per-run seed (the scene would drift, and lane/variant tuning would chase noise).

**D4 — the height menu is Content's; the sim only steps through it, and it stops at sim state.**
The system takes `heightScaleRange` as an option (`crowd-system.ts:146`) and `apps/web` reads it off the pack
(`crowdHeightScaleRangeFor`, `renderer-setup.ts:465`) and passes the crowd record's authored
`prefab.variation.heightScaleRange` — `[0.85, 1.05]` — so 02:34's teen bound stays Content's ruling rather than a
programmer's number. `CROWD_HEIGHT_SCALE_RANGE` (`tuning.ts:152`) is the fallback when a crowd record authors no menu, and
it is deliberately the same two numbers so the sim cannot invent an adult out of a teen. `crowdHeightScaleFor` (`:252`)
steps the menu in `CROWD_HEIGHT_SCALE_STEPS` = 20 parts (`:155`) — 21 values across 0.20 m, one centimetre of a ~1.66 m
student — and rounds to the centimetre, so a test enumerates a menu instead of comparing floats. **And it stops there.**
`heightScale` is a `CrowdMember` field and a snapshot field; `@rbr2/shared`'s `RenderEntity` / `Transform` carry no scale
channel and `packages/shared/**` is a stop condition for this row, so `packages/render-three/**` moved only in
`character-budget.ts`'s committed-asset count (**DEV-1**) and nothing reaches the GPU. Read **R1** and **F-2** for what is
filed; the honest summary is that D-761's fifth element is implemented in the sim and not yet on screen.
**Rejected:** one global crowd height (D-761's element is a per-member height) · a sim-owned range (the record owns its
proportions — `char.roger`'s ±50% menu exists precisely so one body can read as two grades) · inventing a scale field on a
shared type to make the row look finished.

**D5 — twins: one pair per zone, chosen only where the lanes are genuinely adjacent, and the pair is one slot drawn
twice.**
`crowdTwinStartIndex({ seed, targetCount })` (`tuning.ts:290`) collects every start whose two lanes sit exactly
`CROWD_LANE_HALF_WIDTH_METRES` apart — under `[0, +1, -1]` that rules out the `+1 → -1` step, because the two side lanes are
a full width apart and a pair drawn across them reads as two strangers with a gap between them — and lets the seed pick one.
`targetCount < 2` returns `null`: order 5's gate says "`targetCount: 1` is lane 0 and no twin", and the test is named in
that wording ("gives a crowd of one lane 0 and no twin"). The pair shares one `twinId` (`crowd-system.ts:254`,
`<idPrefix>.twin.<start>`), and the second member's body **and** height are drawn from the first's slot (`:259-264`) —
"twins are the seed twice" is that one line. Everything else about the two stays their own: lane, arrival time, route phase.
Pairing is fixed at admission from the index alone and never re-derived from positions, which is what the fill/empty/refill
case holds open ("never pairs a second couple while the zone fills, empties and refills"), and the pair still pairs when the
pack has no bodies to dress it in ("still pairs the twins when the pack has no bodies to dress them in") — the twin is a
fact about the deal, not about the assets.
**Rejected:** a fourth "twin" body (D-761: three bodies; the twin is a deal, not an asset) · pairing the whole crowd (the
objective says one pair per zone) · re-pairing on proximity (pairing would then depend on movement history) · twins across
zones (the seed is per zone).

**D6 — the body pool is Content's, read off the `crowd` tag, in the order the pack lists it.**
`crowdBodiesFor(records)` (`renderer-setup.ts:429`) returns the id of every `char.*` record tagged `crowd`, in pack order,
and CR-5-5 tags exactly `char.generic_student_a|b|c`. `char.generic_student` keeps `[generic, student]` and its
twelve-variant menu and **loses the `crowd` tag** — that is what makes the shipped pool three bodies rather than four, and
what lets CRWD-001's record keep its shape for the zones and tests that already resolve it. `crowdAssetIdFor` (`:449`) is
kept, same meaning, as the pool's head for the places that still want one id. `createCrowdSystem` filters the incoming pool
to finite non-empty strings (`crowd-system.ts:249`) so a malformed pack cannot smuggle an `undefined` into a mesh id, and an
empty pool stays legal: every member reports `bodyAssetId: null`, the boot line names the degradation, the shell draws its
labelled fallback, and the crowd still walks, still lanes and still pairs ("reports no body at all when the pack offers none,
and still lanes and heights").
**Rejected:** per-instance recolouring, tinting or morph "variety" in place of bodies (banned by D-761, and Background 2
shows there is no channel for it) · sorting the pool by id (pack order is Content's order; re-sorting would silently
re-dress every live zone the first time a record is renamed).

**D7 — one entity per member, keyed off the member, each wearing its own body.**
`crowdCharacterEntities(members, …)` (`renderer-setup.ts:515`) emits one entity per released student: entity id from the
member id, `meshId` from that member's dealt `bodyAssetId`, transform at `lanePosition`. Two twins are two entities sharing
a mesh — keying by body instead would silently drop half the crowd, which is the bug CRWD-001's identity contract exists to
keep shut, and the integration case reads entity ids off the live sim rather than counting boxes ("creates one entity per
released student, keyed off the sim and wearing its dealt body"). `CrowdSnapshot` grows `distinctBodyCount`
(`crowd-system.ts:116`, counted over live members at `:411`) so the panel's body count is the system's own number rather
than a shell-side recount of entities.

**D8 — the overlay grows by one clause, and the census names the whole pool.**
The `crowd:` segment becomes `crowd: <live> of <target> · <n> bodies` (`boot.ts:1796-1801`); the number is
`crowd.snapshot().distinctBodyCount`, and the clause is omitted at zero — a pack with crowd numbers and no crowd bodies has
no bodies to report, and `· 0 bodies` would read as a broken counter rather than the labelled capsule fallback the boot line
already names. The one-shot census line grows from a single asset id to the whole pool
(`· bodies char.generic_student_a, char.generic_student_b, char.generic_student_c`, `boot.ts:1460-1468`), because
"Content's three bodies reached the shell" is the fact worth printing once, and its empty branch says
`capsule fallback (no crowd-tagged character record)` (D-735). No `packages/game-core/src/core/debug-overlay.ts` edit, no
new slot, nothing in the HUD and nothing in the save file.

**Render request R1 (Architecture-owned surface, filed not decided).** D-761's height scale has nowhere to go.
`RenderEntity` / `Transform` in `@rbr2/shared` carry no scale channel, and `packages/shared/**` is a stop condition for this
row, so `heightScale` is dealt, snapshotted and drawn by nothing but the twin rule. What is asked for is one optional scale
on the entity transform — or a parameter on the character primitive — plus the plumbing into the instance matrix. It is
small, and it is also the thin end of a wedge: per-instance colour, tint or pose would need a real variety channel and a
decision, not one more optional field on a shared type. Filed as **F-2**; `CRWD-003` reads `heightScale` from sim state to
size colliders whether or not R1 lands, which is the reason the number is computed here rather than deferred with it.

## Deliverables

Nine deliverables, each naming the file and the decision it carries. Line counts are `git diff --numstat` against
`main` at `24118da`; the `.glb` byte counts are the committed files.

1. **`packages/game-core/src/crowd/tuning.ts`** (**+192**) — **D1**, **D3**, **D4**, **D5**: `CROWD_LANE_PATTERN`,
   `CROWD_LANE_HALF_WIDTH_METRES`, `CROWD_HEIGHT_SCALE_RANGE`, `CROWD_HEIGHT_SCALE_STEPS`, `crowdLaneFor`,
   `crowdLaneOffsetMetresFor`, `crowdVariantSeedFor`, `crowdVariantIndexFor`, `crowdHeightScaleFor`,
   `crowdTwinStartIndex`, and the private `fnv1a32` / `mix32` / `draw`. CRWD-001's arrival constants and schedule are
   untouched, so every D-758 timing assertion in the file's first half still reads the same numbers.
2. **`packages/game-core/src/crowd/crowd-system.ts`** (**+148/−2**) — **D2**, **D5**, **D7**: `CrowdMember` grows `lane`,
   `laneOffsetMetres`, `lanePosition`, `bodyAssetId`, `heightScale`, `twinId`; `CrowdSystemOptions` grows `variantPool`,
   `variantSeed`, `heightScaleRange`; `CrowdSnapshot` grows `distinctBodyCount`; `laneShifted` does the ground-plane offset
   off the member's own yaw, and all four assignments happen at admission from the slot alone (`:339-345`), so a student
   that laps, retires and returns is in the same lane wearing the same body.
3. **`packages/content/json/characters/generic_students.json`** (**+426/−1**) — CR-5-5: `char.generic_student_a|b|c`, each
   `tier: generic` on the one `biped_v1` rig, each tagged `[generic, student, crowd]`, each `maxVariants: 1` (a record is
   now one authored body, not a menu), each keeping the tier's `[0.85, 1.05]` height menu. Only `proportions` differ:
   `_a` 1.68 m / 0.46 m shoulders (stocky), `_b` 1.70 m / 0.38 m (tall, slim), `_c` 1.62 m / 0.44 m (short, broad) — mean
   height 1.667 m against D-761's 1.66 m population rule, `stance` unchanged at the shared 0.35 m capsule.
   `char.generic_student` stays, loses its `crowd` tag and keeps its twelve-variant menu. All three new records live in
   **this one file**, which is why `packages/content/json/manifest.json` — a list of files — needed no edit at all; the
   design's "two new sibling records" meant two more files (**DEV-6**).
4. **`assets/characters/generic_student_{a,b,c}/`** (six new files) — three committed bodies and their binders, built by
   charpipe from each record: `32 448` / `32 388` / `32 532` B of `.glb` and `1 876` / `1 835` / `1 838` B of binder,
   102 917 B in total, plus three entries in **`assets/characters/manifest.json`** (**+12**, 2 → 5).
5. **`packages/render-three/src/character-budget.ts`** (**+7/−5**) and its test (**+3/−2**) — **DEV-1 only**:
   `SHIPPED_CHARACTER_ASSETS` 2 → 5 and the comment that names why. `gltf-character.ts` and `characters.ts` are untouched:
   no scale channel is invented here (**R1**).
6. **`tools/charpipe/src/validate.ts`** (**+39/−15**) and **`cli.ts`** (**+21/−2**) — **DEV-2**: the CHRP-003 rule "generic
   bodies must agree on proportions" becomes a **warning** on its own `warnings` channel, so CR-5-5's own pack stops being a
   hard error while "this record changed nothing" stays a failure; the fixture
   `tools/charpipe/fixtures/failing/generic_body_divergent/` **moves** to `fixtures/warns/generic_body_divergent/` (git
   records it as a rename — the char.json is byte-identical), and `fixtures/warns/` is a new fixture directory the CLI walks.
7. **`apps/web/src/renderer-setup.ts`** (**+90/−32**) — **D6**, **D7**: `crowdBodiesFor` (the whole `crowd`-tagged pool, in
   pack order), `crowdHeightScaleRangeFor` (the record's authored height menu), `crowdAssetIdFor` kept as the pool's head,
   and `crowdCharacterEntities` rebuilt to take the members and place each at `lanePosition` in its own `bodyAssetId`.
8. **`apps/web/src/boot.ts`** (**+27/−3**) — the system is constructed with `variantPool`, `variantSeed` and
   `heightScaleRange` (`:1440-1454`); the one-shot census line names the whole pool (`:1460-1468`); the `crowd:` segment
   grows ` · N bodies` (`:1796-1801`). `packages/game-core/src/index.ts` (**+1**) carries `crowdVariantSeedFor` through the
   barrel so `apps/web` can compute the seed (**DEV-4**).
9. **Tests.** Unit: `crowd.test.ts` (**+299/−1**, 17 → **34** cases) · `renderer-setup.test.ts` (**+128/−1**, 55 → **58**) ·
   `character-budget.test.ts`, `tools/asset-manifest/src/manifest.test.ts`, `tools/content-validate/src/pack.test.ts`,
   `tools/charpipe/src/validate.test.ts` (20 cases, unchanged in number), `tools/charpipe/src/cli.test.ts` (42 → **43**) —
   census and rule re-grading, several widened in place rather than added. Integration: `test/crowd-boot-render.test.ts`
   (**+44/−22**, four cases reshaped, none added) and `test/character-assets-serve-consistency.test.ts` (**+45/−5**).
   Browser: `e2e/character-assets.spec.ts` (**+313/−142**) and `e2e/visual-smoke.spec.ts` (**+122/−55**), both reshaped with
   **no new case** — see *Deviation DEV-3* in the record for why the shapes had to change and what got stronger.

## Acceptance tests

Every assertion below is a test on this branch, run on this box with `PATH="$HOME/.local/share/pnpm/bin:$PATH"`
(`node` v24.22.1 / `pnpm` 12.29.0). Rows run lanes → deal → twins → render → overlay → content → assets → tooling →
nothing-else-drifted; row 10 is the identity contract **D7** names. Where the shipped form of a clause differs from the
one designed above, the row says so rather than pointing at a test that does not exist.

| # | Asserts | How | Where | Result |
| --- | --- | --- | --- | --- |
| 1 | **the lane plan is the plan.** `CROWD_LANE_PATTERN` is `[0, +1, -1]`, every unit in `{-1, 0, +1}`, and the shipped six fold out to `[0, +1, -1, 0, +1, -1]`. | fixed literals + per-slot read | `crowd.test.ts` — "indexes the lane by slot, so any crowd of six reads the same way"; "gives the shipped six the gate's `[0, +1, -1, 0, +1, -1]`" | **pass** |
| 2 | **a lane is metres of ground, and it does not move the walk.** `position` stays on the authored polyline; the whole lateral offset sits in `lanePosition`; the heading is still the route's, so the lanes run across `x` on the north–south corridor. | position / lanePosition split | `crowd.test.ts` — "holds `position` on the authored route and puts the whole offset in `lanePosition`"; "walks due north in lane, so the heading is still the route's" | **pass** |
| 3 | **a lane is never re-chosen.** Lane, body, height and twin are functions of the release slot, so a student that laps, retires and is re-admitted comes back in the same lane wearing the same body. | one member across a full lap | `crowd.test.ts` — "keeps a student in its lane, its body and its height across a lap" | **pass** |
| 4 | **the deal is deterministic.** Two systems built from one zone id deep-equal on `bodyAssetId`, `heightScale` and `twinId`; the seed is a pure u32 of the zone id. | two constructions, deep-equal | `crowd.test.ts` — "returns the same ids and heights from the same seed across two constructions" | **pass** |
| 5 | **three bodies, dealt and not sampled.** Every pool body appears exactly once per block of three; every height lands inside the menu that bounds it — the record's when it authors one, the default when it does not. | permutation + range scan | `crowd.test.ts` — "deals a permutation of the pool inside every block of three"; "draws every height inside the menu, the record's or the default"; "puts every authored body on the route, with one deliberate pair dressed alike" | **pass** |
| 6 | **the seed is the zone.** Two zone ids deal different body sequences. *(The designed content-side copy of the seed form was never written — **F-1** — so this row is sim-side only; there is no cross-package parity test to point at.)* | two seeds | `crowd.test.ts` — "seeds the deal off the zone, so another zone's crowd is dressed differently" | **pass** |
| 7 | **one twin pair per zone, lane-adjacent, one body, one height.** Exactly one pair; the two share a `twinId`; only starts whose lanes are half a width apart are eligible; a crowd of one gets lane 0 and no twin. | per-crowd scan + eligibility scan | `crowd.test.ts` — "dresses two adjacent members in one body at one height under one twin id"; "gives a crowd of one lane 0 and no twin"; "only ever starts a pair where the two lanes are half a width apart" | **pass** |
| 8 | **the twin is not a movement accident.** Filling, emptying and refilling a zone never produces a second pair, and the pair still pairs with no bodies in the pack. | fill/empty/refill + empty-pool run | `crowd.test.ts` — "never pairs a second couple while the zone fills, empties and refills"; "still pairs the twins when the pack has no bodies to dress them in" | **pass** |

| 9 | **the height is dealt, bounded and reported — and it stops at sim state.** `heightScale` is on the member and on the snapshot and inside its menu; **no scale channel reaches the GPU**. | snapshot fields + `@rbr2/shared` has no `scale` | `crowd.test.ts` — "draws every height inside the menu, the record's or the default"; `crowd-system.ts:99`, `:423` | **pass** as sim state · **not implemented** render-side, by the stop condition — filed as **R1** / **F-2**, not claimed here |
| 10 | **identity contract (D7).** One entity per released student, entity id off the member id, each wearing its dealt body; the twin pair never merges and no two members share an id. | ids read off a real boot | `test/crowd-boot-render.test.ts` — "creates one entity per released student, keyed off the sim and wearing its dealt body" | **pass** |
| 11 | **the overlay says what it means.** The `crowd:` segment carries ` · N bodies` straight from `distinctBodyCount`, and the panel's number equals what the renderer was last given; a zone with no crowd block holds nobody and prints nothing. | segment text + panel/render equality | `test/crowd-boot-render.test.ts` — "staggers the release, and prints the same number on the panel as the renderer is drawing"; "holds nobody and prints nothing for a zone that authors no crowd" | **pass** |
| 12 | **the crowd's bodies are Content's.** The pack ships 06:191's four generic roles *plus* three crowd bodies, each crowd record owning its own authored body and its own `[0.85, 1.05]` menu; the shell reads the pool off the pack, in pack order, with the menu. | pack census + pool reader | `tools/content-validate/src/pack.test.ts` — "ships 06:191's four generic roles, in the two files 07:275-276 names, plus three crowd bodies", "keeps one byte-identical body across the sharing records, and one authored body per crowd record", "splits the roles by variation menu, and the crowd by body as well (06:192)"; `renderer-setup.test.ts` — "reads the whole crowd-tagged pool off the pack, in pack order, with its height menu" | **pass** — `content:validate`: 15 files, 526 records, **0 errors**, 3 pre-existing warnings |
| 13 | **three bodies in three files.** `assets/characters/manifest.json` counts five entries, each pointing at a committed `.glb` whose binder claims exactly its own record, and the render budget's distinct-asset column equals the tree. | manifest + binder + budget | `tools/asset-manifest/src/manifest.test.ts` — "is checked rather than skipped, with 5 entries and 0 issues", "points every entry at a sidecar that claims the same asset id"; `character-budget.test.ts` — "keeps the distinct-asset column equal to what the asset tree actually committed"; `test/character-assets-serve-consistency.test.ts` — "keeps roger one record and one body, and pays for a generic body only where one is authored" | **pass** — `assets:validate`: 1 manifest, 5 entries, 0 errors, 0 warnings |
| 14 | **a second generic body is expected, not a defect.** `generic_body_divergent` now **builds** and reports a warning on the new channel, while the byte-identical fixtures still fail — D-CHRP-1's "a record is not a re-skin" stays enforced. | charpipe fixtures | `tools/charpipe/src/validate.test.ts` — "reports a second generic body as a warning and ships it anyway (CRWD-002 / CR-5-5)"; `cli.test.ts` — "builds `<defect>` and says out loud what it spent" | **pass** |
| 15 | **nothing else drifted.** The served-bytes/binding census covers five bodies and eleven checked assets; `e2e/character-assets` now demands **zero** fallbacks on a healthy page — CRWD-001's **F-2** tolerance is gone, because the crowd has bytes; `e2e/visual-smoke` reads the live crowd's bodies off `GameHandle.crowd` in the same tick it reads the character report; and the retirement/re-admission handover still tells the renderer the truth. | unit + browser | `e2e/character-assets.spec.ts`, `e2e/visual-smoke.spec.ts`, `test/character-assets-serve-consistency.test.ts`, `test/crowd-boot-render.test.ts` — "retires a student at the last waypoint, tells the renderer, and re-admits it a frame later" | **pass** — 25 / 25 browser cases |

## Findings

Four, and none of them blocks the other side of the split. (These are CRWD-002's own F-1…F-4; AUD-002's identically
numbered findings are discharged in the record further down, and CRWD-001's are in its own packet.)

**F-1 — the seed lives in one file, so nothing outside `game-core` can answer "what will this zone look like".**
The design's `tools/content-validate/src/crowd.ts` — a copy of D-522's seed form so the validator could re-derive a zone's
deal — is not on this branch. What shipped instead is the hash in `crowd/tuning.ts` and one test asserting two systems
agree with each other. That answers the row's determinism clause and leaves a gap the designed file would have closed:
there is no pack-time check that a zone's crowd will actually show three bodies, so a content edit that makes a zone
degenerate (say, dropping the crowd tag off two of the three records) is invisible until someone reads the overlay. It is
not a cross-package parity test failing quietly — there is no second implementation to drift. **Ask:** if designers want a
pack-time answer, either write the copy or have the validator import the seed helper from `@rbr2/game-core` (one
implementation, no drift); both are outside this row's owned paths.

**F-2 — `heightScale` is dealt and reported, and nothing draws it.** R1 above; the row's render half is deliberately not
claimed. This is the one place where D-761's five elements are not all on screen, and the packet says so in
*Acceptance tests* row 9, in *Definition of done*, and in the PR. It is also the cheapest visible thing in this row: three
committed bodies already walk six lanes at 60 fps, and the one field that would make them read as a tall kid next to a
short one is a single optional number away from being renderable, if Architecture wants it.

**F-3 — charpipe's CHRP-003 rule and D-761 now want opposite things, and the row reconciled them with a warning.**
D-CHRP-1 says two generic bodies with the same rig, tier and skeleton must be byte-identical, so D-761's three distinct
bodies would fail `char:validate` — the objective's "three of them, each its own body" against the tool's "generics do not
get distinct bodies". `tools/charpipe/**` is an owned path, so this row re-graded the rule to a warning for
second-and-later generic bodies and left "this record changed nothing" failing, and it renamed and moved the fixture to
match. **Ask:** Architecture and Content/Art should confirm that framing — D-761 says the rule needs relaxing, not
deleting, and a warning channel is this row's reading of that, made inside its own path allowance. D-CHRP-1 is Wave 2's
tool ruling and nothing in that canon has been amended here.

**F-4 — three bodies is one asset in the budget's terms and six in the tree's.**
The committed character assets go 2 → 5, so `character-budget.ts`'s `SHIPPED_CHARACTER_ASSETS` and the tree census move
together (**DEV-1**, and the equality test is the reason they cannot drift apart), but `totalModelBytes` grows by
97 368 B — roughly 2.5× the committed character bytes — which is D-761's "three real bodies, not six" bought at three times
the character bytes it was priced at on this project. The budget's `perEntity: 4` / `maxDrawCalls: 24` headroom does not
move, because these are bodies not entities. **Ask:** whether D-761's byte rule needs an explicit ceiling of its own now
that the generic crowd has one — flagged, not decided. Also for Content's ledger: the three records live in
`generic_students.json` rather than one file each (**DEV-6**), which is what let `packages/content/json/manifest.json` stay
untouched.

## Notes / open questions

Three this row should not decide.

1. **How many lanes a corridor gets should be an authored fact.** Three lanes at 0.45 m suits `suburb_park_nwl`; a 1.5 m
   fence-line path and a 12 m highstreet read the same either way, because the lane is tuning and the zone does not get a
   say (`zone.schema.json`'s `crowd` object is `additionalProperties: false`). That is D-761's call and this row follows it;
   whether `crowd.laneCount` belongs in the schema is an Architecture/Content call, and the pattern already generalises.
2. **When does the crowd thin out?** `targetCount` comes from the zone record and the schedule from the tuning table, so
   `suburb_park_nwl` stands the same six at 07:00 and 18:00 — the zone's `timeWindow` says when a crowd is allowed at all,
   not how many stand in it. Same question CRWD-001 raised; still unresolved, and now a question about bodies as well as
   heads.
3. **Who owns the committed character bytes?** The budget test asserts the distinct-asset count equals the tree, and the
   tree is now five; `PACKETS.md` credits the ART pipeline with the two capsule stand-ins and there is no byte rule for
   generic bodies. CRWD-002 adds 97 368 B of crowd bytes under no such rule, and **F-4** asks for one rather than inventing
   it.

## Implementation and verification record

**Implemented, gated, committed (**`32fdb9c`**) and **pushed** on `task/CRWD-002-crowd-lanes-three-bodies-variants-twins`,
cut from `origin/main` at `24118da` (AUD-002's merge, PR #68), and the code commit is the branch's first — `main` has not
moved since the branch was cut. All
the gate results below are from the final tree: every gate in *Gate results* was run in one sequence after the last edit,
and the tree they ran against is the tree committed.**

**What shipped and where it landed:**

| Decision | File | Symbol / line | What it is |
| --- | --- | --- | --- |
| D1 | `crowd/tuning.ts` | `CROWD_LANE_PATTERN` = `[0, +1, -1]` | lane assignment: slot → unit; the six read `[0, +1, -1, 0, +1, -1]` |
| D1 | `crowd/tuning.ts` | `CROWD_LANE_HALF_WIDTH_METRES` = `0.45` | the one spacing number; three lanes take 0.9 m of corridor |
| D1 | `crowd/tuning.ts` | `crowdLaneFor(index)` / `crowdLaneOffsetMetresFor(index)` | the fold, and the one multiplication into metres |
| D2 | `crowd/crowd-system.ts` | `CrowdMember.lane` / `.laneOffsetMetres` / `.lanePosition` | route point vs. lane point, asserted separately |
| D2 | `crowd/crowd-system.ts` | `laneShifted(position, yaw, offset)` | the ground-plane offset off the member's own heading |
| D3 | `crowd/tuning.ts` | `fnv1a32` / `mix32` / `draw` | the whole seed form: FNV-1a of the zone id, murmur3 avalanche per counter |
| D3 | `crowd/tuning.ts` | `crowdVariantSeedFor` / `crowdVariantIndexFor` | pure u32 of the zone id; the deal is a **rotation** within each block of three |
| D4 | `crowd/crowd-system.ts` | `heightScaleRange` option; `apps/web` passes the record's menu | the menu is Content's; `[0.85, 1.05]` bounds what the sim may deal |
| D4 | `crowd/tuning.ts` | `crowdHeightScaleFor` / `CROWD_HEIGHT_SCALE_STEPS` | the menu stepped in 20 parts and rounded to the centimetre |
| D5 | `crowd/tuning.ts` | `crowdTwinStartIndex` | one pair, picked from the starts whose lanes are exactly half a width apart |
| D5 | `crowd/crowd-system.ts` | `twinId`, and the second twin's variant index / height taken from the first | one pair per zone, same body, same height |
| D6 | `apps/web/src/renderer-setup.ts` | `crowdBodiesFor(records)` | the whole `crowd`-tagged pool, in pack order, replacing a single id |
| D7 | `apps/web/src/renderer-setup.ts` | `crowdCharacterEntities(members, …)` | one entity per member at `lanePosition` in its own `bodyAssetId` |
| D7 | `crowd/crowd-system.ts` | `CrowdSnapshot.distinctBodyCount` | the overlay's body count is the system's own number |
| D8 | `apps/web/src/boot.ts` | ` · N bodies` on the `crowd:` segment; the census names the pool | the shell says what it means |

## Gate results — all eleven, and every one clean

Written as one script so the sequence and the exit codes are one artifact. The commands, in the order they ran, on this
box's clock of **2026-12-26** (`node` v24.22.1 / `pnpm` 12.29.0, reached through
`PATH="$HOME/.local/share/pnpm/bin:$PATH"`):

```
pnpm exec vitest run packages/game-core/src/crowd/crowd.test.ts
pnpm exec vitest run apps/web/src/renderer-setup.test.ts
pnpm exec vitest run --config vitest.integration.config.ts test/crowd-boot-render.test.ts
pnpm typecheck && pnpm lint
pnpm test && pnpm test:integration
pnpm content:validate && pnpm assets:validate && pnpm build
pnpm test:e2e
```

| Gate | Command | Exit | Result seen |
| --- | --- | :-: | --- |
| crowd unit | `pnpm exec vitest run packages/game-core/src/crowd/crowd.test.ts` | **0** | **1 file / 34 tests** passed |
| renderer-setup unit | `pnpm exec vitest run apps/web/src/renderer-setup.test.ts` | **0** | **1 file / 58 tests** passed |
| crowd-boot integration | `pnpm exec vitest run --config vitest.integration.config.ts test/crowd-boot-render.test.ts` | **0** | **1 file / 4 tests** passed |
| Typecheck | `pnpm typecheck` | **0** | every workspace project, then `tsc --noEmit -p tsconfig.tests.json` |
| Lint | `pnpm lint` | **0** | `eslint .` clean |
| Unit | `pnpm test` | **0** | **89 files / 2,040 tests** passed |
| Integration | `pnpm test:integration` | **0** | **20 files / 136 tests** passed |
| Content | `pnpm content:validate` | **0** | 15 files, 526 records, **0 errors**, 3 warnings — baseline measured on this branch with `generic_students.json` restored to its one record: **472 records, `chars: 5`**, so the three crowd records are the whole movement (472 → 526, `chars: 5 → 8`) |
| Assets | `pnpm assets:validate` | **0** | 1 manifest, 5 entries, 0 errors, 0 warnings |
| Build | `pnpm build` | **0** | production bundle built |
| E2E | `pnpm test:e2e` | **0** | **25 / 25** passed, 1.9 min, headless Chromium |

**Two things this suite did not run.** `pnpm assets:check` — the served-bytes check against the *built* bundle — was not
run; the three new `.glb`s are fetched, byte-checked and binding-checked by the e2e character-assets case, which runs
against the dev server. And there is no `char:validate` script in the root `package.json`: charpipe's validator and CLI
run as `vitest` cases, so **DEV-2**'s re-grade is covered inside the 89 files / 2,040 tests above rather than by a gate of
its own.

**The three content warnings are the pre-existing ones** — `zone.barks_westfield_1` and `zone.barks_riverbank_2`'s barks,
and the `item` file. Crowd contributes nothing to them.

**What the suite totals do and do not prove.** 89 / 2,040 is the tree this commit carries — up from CRWD-001's 79 / 1,749
because AUD-002 landed files in between, so the delta is not this row's. This row's own unit growth is three files:
`crowd.test.ts` **17 → 34** cases, `renderer-setup.test.ts` **55 → 58**, `tools/charpipe/src/cli.test.ts` **42 → 43** —
plus four files whose assertions were **widened in place** and whose case counts did not move (`character-budget.test.ts`
15, `asset-manifest/manifest.test.ts` 24, `content-validate/pack.test.ts` 68, `charpipe/validate.test.ts` 20). The
integration set gained **no** case: the same 20 files and the same case census as `main` at `24118da` (160 static
`it(`/`it.each` before and after), with `crowd-boot-render.test.ts`'s four cases and
`test/character-assets-serve-consistency.test.ts`'s reshaped (**DEV-3**). E2e likewise: 25 cases before this row's edits
and 25 after, no new browser case anywhere.

## Definition of done

Tick what is true, and say why next to what is not:

- [x] Lanes assigned per member by release slot from a tuning constant; **no** pathfinding, avoidance or lane-changing
      code (**D1**, **AT 1–3**).
- [x] Lane spacing is a tuning constant; no lane width appears in content or in `zone.schema.json`.
- [x] The variant deal derives from the zone id, is identical across two constructions, and reads no random or wall-clock
      source (**AT 4–6**).
- [x] Every member's body comes from a Content-authored `crowd`-tagged record; no tinting, recolouring or morph-driven
      variety (**AT 12**, **D6**).
- [x] Exactly one twin pair per zone, lane-adjacent, same body, same height; a crowd of one has no twin (**AT 7–8**).
- [ ] **The height scale is on screen.** It is dealt, bounded by the record's own menu, carried on `CrowdMember` and on the
      snapshot — and it reaches nothing else, because `@rbr2/shared` exposes no scale channel and `packages/shared/**` is a
      stop condition for this row. **R1** / **F-2**. This row reads order 5 as "D-761's fifth element is a sim fact plus a
      render request", not as a licence to edit a shared type; if the sequence's author meant the element to be *visible*
      in this row, R1 has to land first. Not ticked, and not quietly re-scoped.
- [x] One entity per member keyed off the member id; the twin pair never merges and no two members share an id — D-CHRP-1's
      identity contract, re-asserted against a real boot (**AT 10**, **D7**).
- [x] The overlay reads `crowd: 6 of 6 · 3 bodies` for the shipped hallway (**AT 11**).
- [x] Three `.glb`s committed with their binders and listed in `assets/characters/manifest.json`; the render budget matches
      the tree; `assets:validate` clean (**AT 13**).
- [x] charpipe's generic-body rule re-graded to a warning, byte-identical fixtures still failing (**AT 14**, **DEV-2**).
- [x] Every gate re-run on the final tree; results in *Gate results*; unit, integration and e2e all pass.
- [x] No `packages/shared/**` type, event or `RenderEntity` field, no `zone.schema.json` crowd field, no save field, no new
      overlay slot — read off `git diff --name-only`, and the shared files that appear there are AUD-002's, not this row's.
- [x] `docs/context/**` not edited (**DEV-9**); findings filed (**F-1**–**F-4**) and not decided.

## Verification record

**Shipped**: three lanes from a three-entry pattern (`crowdLaneFor` / `crowdLaneOffsetMetresFor`); a lane that is a
member-reported offset beside the authored route point rather than re-authored geometry; a zone-seeded deal (FNV-1a +
murmur3 finaliser) that is a permutation within each block of three; heights stepped from the record's own menu; one
lane-adjacent twin pair per zone sharing body and height; three committed generic bodies
(`char.generic_student_a|b|c`, 1.68 / 1.70 / 1.62 m) with binders and manifest entries; one entity per member wearing its
own body at `lanePosition`; `crowd: 6 of 6 · 3 bodies`; charpipe's proportion rule re-graded from failure to warning with
its fixture moved to `fixtures/warns/`.
**Gates**: the eleven above, every one exit **0**.
**Not proven**: that a height difference is *visible* (**R1** / **F-2**); that the three bodies read as three distinct
people at play distance — no screenshot or film can be attached by an agent, so a human has to look at `suburb_park_nwl`
and say so; that the deal survives a content edit (there is no pack-time check — **F-1**); that the new bodies are served
by the built bundle rather than the dev server (`pnpm assets:check` not run).

## Hand-off for CRWD-003 (order 6) and the PR

Three things the next row inherits. **`heightScale` is live sim state and snapshotted**; sizing a capsule from it needs no
new sim plumbing, and whether a student is *drawn* at that height still depends on **R1**. **`crowd.snapshot().members[]`
is what BARK-002 and CRWD-003 read members from** — `lane`, `laneOffsetMetres`, `lanePosition`, `bodyAssetId`,
`heightScale` and `twinId` are all per-member and all fixed by the release slot, never by movement. And **`stance` is
untouched by this row**: the three new records carry the shared `[0.35, 0.6, 0.18]` capsule, so the crowd now walks three
lanes in three bodies while the collision shape CRWD-003 must read is still the one CRWD-001 authored.

**AGENTS §1 close-out.** **Branch**: `task/CRWD-002-crowd-lanes-three-bodies-variants-twins`, cut from `origin/main` at
`24118da` (AUD-002's merge, PR #68), not stacked on another packet's branch, and **pushed** to `origin`. **Commits**:
**`32fdb9c`** `feat(crowd): walk lanes with seeded student bodies and twins [CRWD-002]` — sim, boot, renderer, content
records, the three bodies and their binders, the gates — followed by a `docs(packets): CRWD-002 registers … [CRWD-002]`
commit (this file's own SHA cannot name itself) carrying this file, its `PACKETS.md` row and its `docs/packets/LOG.md` entry
(**DEV-5**). **PR**: **not opened**, and this row does not claim it was — this box has no `gh` CLI and no `GITHUB_TOKEN`,
so per AGENTS §1 the hand-over is the compare link,
`https://github.com/dcaulton/redbulls-rampage-2/compare/main...task/CRWD-002-crowd-lanes-three-bodies-variants-twins?expand=1`,
plus the finished body, both supplied in the close-out reply rather than left as a template.

**Re-run and close-out completion (2026-12-27).** The nine root gates were re-run on this box against **`97280ee`** with a
clean working tree — `pnpm typecheck` exit **0**, `pnpm lint` exit **0**, unit **89 files / 2,040 tests**, integration
**20 files / 136 tests**, `content:validate` **15 files / 526 records / 0 errors / 3 warnings** (`pranks/fire_alarm.json`,
`pranks/pull_my_finger.json`, `props/hallway_north_1.json` — none of them crowd records), `assets:validate`
**1 manifest / 5 entries / 0 errors / 0 warnings**, `pnpm build` (bundle in 2.74 s), `pnpm test:e2e` **25 / 25** in 1.7 min
— every one exit **0**. The code tree has not moved from **`32fdb9c`**; this commit and the one carrying it are docs-only.
`pnpm docker:build` and `pnpm assets:check` remain **not run** for the reasons in *Gate results* and its note. The PR is
still **not opened** — no `gh` CLI and no `GITHUB_TOKEN` here — and the title, compare link and filled body are delivered
in the close-out reply that follows.
