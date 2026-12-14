# TASK PACKET: CONTENT-002 — Hallway blockout data: select lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker

## Packet ID

CONTENT-002

## Workstream

Content / Map (08:73 — owns `packages/content/**`, `tools/content-validate/**`,
`tools/asset-manifest/**`; scope 'JSON content, schemas, zone blockouts data, prop/prank
placement, cross-reference validation').

## Objective

Land the pack's second zone — `zone.hallway_north_1` with the five interactables 08:402 names
(select lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker) plus the connective
blockout a hallway needs (visual locker banks, classroom doors, a stairwell, a janitor closet) —
so 05:383's second first-map acceptance line ('At least one hallway blockout includes select
interactable lockers, one fire alarm, one bottle-rocket locker, and a placed mop bucket') is met
in data. This retires CONTENT-001's one allowed pack warning: the pending `toZoneId` edge in
`zones/north_entrance.json` gets the record it points at, and the boot zone's route becomes a
two-leg primary route for the D-502 density rule.

## Owned files / paths

- `packages/content/json/zones/hallway_north_1.json`,
  `packages/content/json/props/hallway_north_1.json` — the new zone and prop files (07:243 names
  this exact zone file; props are grouped by zone, see Notes 5).
- `packages/content/json/manifest.json` — gains the `hallway` pack (07:310 lists pack names
  'core, hallway, cafeteria, basement, courtyard, roof').
- `packages/content/schemas/prop.schema.json` — one `kind` enum member added (`stairwell`), the
  same class of addition CONTENT-001 made for `door` / `bus_stop` / `notice_board`.
- `tools/content-validate/src/**` — the cross-reference pass stops reading `hooks`, and three
  blockout-geometry rules are added (Notes 6). No CLI contract, flag, exit code or `--json` field
  changes.
- `tools/content-validate/src/{validate,schemas,pack}.test.ts` — tests for the above.
- `docs/packets/CONTENT-002.md` — this file.
- `PACKETS.md` — tracker bookkeeping (the convention since ARCH-002).

No foreign path is written, so no grant is needed (contrast CONTENT-001's granted XWR-1). What other
workstreams and the context docs owe is filed at the end of this file as **CCR-1…CCR-3** (D-807) and
**XWR-1…XWR-3** — reports, not edits (08:418).



## No-touch files / paths

- `packages/content/json/zones/north_entrance.json`, `packages/content/json/props/north_entrance.json`,
  `packages/content/json/world_flags/morning_arrival.json` — untouched on purpose: the pending edge
  is resolved by the *new* record, not by editing the record that made it, which is the seam
  CONTENT-001 note 5 designed ('a generic dangling reference stays a warning, which is what lets
  CONTENT-002 land an edge before its target zone record').
- `packages/shared/**` (Architecture, D-813) — `ZoneId` / `PropId` / `ItemId` brands and
  `CONTENT_ID_PREFIXES` consumed as-is. `item.bottle_rocket` is referenced and left undeclared
  (Notes 2).
- `packages/render-three/**` (Renderer) — `hallway-stub.ts` says 'CONTENT-002 owns the real plan'
  and exports `HALLWAY_DIMENSIONS` for exactly that; this packet reads those metrics and files
  Request XWR-3 instead of editing the adapter.
- `apps/web/**` (Architecture) — still boots `DEFAULT_BOOT_ZONE_ID = zone.hallway.main`; that is
  CONTENT-001's CCR-2, unchanged.
- `packages/game-core/**` — CORE-002's `patrolSpeedMps: 1.2` (`authorities/tuning.ts:66`) is read
  as the walking speed the density rule calibrates against, not copied into a constant.
- `eslint.config.js`, root `tsconfig*.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.github/**`,
  `test/**`, `deploy/**`, `docs/context/**`, and every other workstream package.

## Context docs to read

- Required (08:358 Content / map row): 00_PROJECT_BRIEF.md, 01_CANON_WORLD.md, 03_CORE_LOOP.md,
  04_PRANKS_AND_STUNTS.md, 05_CONTENT_AND_SCHOOL_MAP.md, 06_AUDIO_AND_VISUAL_STYLE.md,
  08_AGENT_WORKFLOW.md.
- Also loaded, as CONTENT-001's packet did for the same reason: 07_TECH_ARCHITECTURE.md — 07:239-293
  ('Proposed structure': `zones/hallway_north_1.json`) and 07:294-313 (Validation / Content loading)
  are this packet's spec, and 07:539 is the ownership line that grants `tools/content-validate/**`.

## Canon references

- **08:402 packet title** — 'Hallway zone blockout data: select lockers, fire alarm, bottle rocket
  locker, mop bucket, PA speaker'. **08:436** slice criterion — 'One hallway zone streams with a
  select locker, fire alarm, bottle rocket locker, mop bucket, PA speaker'.
- **05:383** first-map acceptance — 'At least one hallway blockout includes select interactable
  lockers, one fire alarm, one bottle-rocket locker, and a placed mop bucket'.
- **05:61-64 zone card 'Hallways and Locker Banks'** — purpose 'Primary prank/traversal space,
  locker interactions, fire alarms, authority patrols'; key content 'Locker banks, select
  interactable lockers, fire alarms, water fountains, bulletin boards, trophy cases, classroom
  doors, stairwells, janitor closets'; interactions 'Locker pranks, bottle rocket caches, fire
  alarm, hallway stunts, PA announcements'.
- **D-502** / 05:121-127 — about one meaningful interactable per 15 s of normal walking along
  primary routes; 05:127 'Primary routes should hit the 15-second interactable target'.
- **05:25 / 05:129 / 05:362** — 'All locker banks exist visually, but interactable lockers must be
  explicitly tagged', 'Select lockers only. Do not make all lockers interactable just because they
  exist'. **D-408** (04:14) — locker pranks are open/jam, stuff, surprise, graffiti, and 'only
  select lockers are interactable'.
- **D-504** — 'Bottle rockets are always available at a couple of specific lockers' → the cache is a
  locker record with `contents`, shaped by 05:173-191's locker schema.
- **D-510** — 'PA speakers are in hallways' (05:167 `pa.speaker.hallway.*`, 05:268-283 PA schema,
  05:322 'PA speakers — Hallways — later quest/collectible indication').
- **Mop bucket** — 05:229-245 vehicle placement schema (`vehicle.mop_bucket.hallway_01`,
  `stunt.mop_bucket_ride`, `physics.splash`, debugLabel `MOP_BUCKET_HALLWAY_01`), 05:311 'Placed in
  world … Stealable; push or ride; arcade physics', 04:206 `stunt.mop_bucket_push / _ride`.
- **Fire alarm** — 05:163 (`prop.fire_alarm.basic`, 'High-tier prank; source unknown if unseen'),
  05:310, 05:329, **D-305** (03:11) 'immediately detected as an event, but authorities cannot
  identify Roger as the source', 01:118 'Alarm escalation — fire alarms … increase response'.
- **D-113** (01:19) — 'All classrooms are enterable. Many have two doors to the same hallway' →
  classroom doors are hallway key content; two are placed here.
- **D-118** (01:24) / 03:44 — 'After BUSTED … Roger respawns in the hallway nearest the area where
  he performed his punishment' → this zone carries the pack's only `use: "after_busted"` spawn.
- **D-313** / 03:204-210 — 'Roger can stash items in a locker when not actively spotted' → the three
  selected locker records carry `stashable` in `tags`; `prop.schema.json` has no stash field, and
  `tags` is the extension point it declares, so canon metadata lands there rather than in a new field.

- **D-308** (03:14) — escape by 'entering another zone' → the declared connection back to
  `zone.north_entrance` is a gameplay route, not only a streaming edge.
- **05:45 ASSUMPTION / D-501** — compass wings and every blockout metric are the map agent's to
  choose; all numbers here are D-501, not canon. **D-511** — 3 floors + basement, rectangular
  footprint; this zone is floor 1.
- 07:230-313 content architecture — the cross-reference list, 'A content manifest lists packs',
  'Content IDs are stable strings; changing IDs is a breaking content change'. D-706, D-809.

## Contracts consumed

- `@rbr2/shared` `ids.ts` — `ZoneId`, `PropId`, `ItemId`, `CONTENT_ID_PREFIXES`, `contentIdPrefixOf()`.
  The new content-id gate in the reference pass is built *from* `CONTENT_ID_PREFIXES`
  (`validate.ts:186`), not from a hand-written list, so this packet cannot widen the grammar and does
  not need to keep a second copy of it in sync (D-813).
- `@rbr2/shared` `geometry.ts` — `Vector3` / `AABB`. The new geometry pass parses `position` and
  `bounds` into those shapes rather than inventing a validator-local vector type, so the rules read
  the same objects an adapter will later deserialize.
- `packages/content/schemas/prop.schema.json` — the `kind` enum this packet consumes (locker, door,
  fire_alarm, notice_board, pa_speaker, storage, vehicle, world_sign, generic) and the one member it
  adds (`stairwell`).
- `packages/content/json/zones/north_entrance.json` — read, not edited: its `connections[0]` into
  `zone.hallway_north_1` fixes where the hallway's north wall must sit, and its `floor`/`bounds` fix
  the coordinate convention this record inherits (-Z north, +Z south, `yawRadians: 0` faces +Z).
- `packages/render-three/src/hallway-stub.ts` `HALLWAY_DIMENSIONS` — read as the section the player
  already sees (`width: 4`, `height: 3.4`, floor plane `y = 0`). Its own comment says "CONTENT-002
  owns the real plan"; this packet answers with data and files Request XWR-3 for the geometry half.
- `packages/game-core` tuning — `patrolSpeedMps: 1.2` is the walking speed the D-502 density rule is
  calibrated against; it reaches the tests as `pack.test.ts`'s `WALK_SPEED_M_PER_S`, not as a copied
  constant in data.

## Contracts produced or changed

- **`prop.schema.json` `kind` enum + `stairwell`** (CCR-1 asks 05's taxonomy to carry the member).
  Additive: no existing record changes
  meaning, no field is renamed, and `additionalProperties: false` is untouched.
- **Three blockout-geometry rules in `validateContentRoot`** (Notes 6), all `severity: "error"`:
  (a) a prop's `bounds` and `position` must lie inside its owner zone's `bounds`; (b) a zone's
  `anchor`, every `spawnPoints[].position` and every `connections[].position` must lie inside its own
  `bounds`; (c) two props in one zone must not strictly overlap — sharing a face is legal.
  These are new failures for hypothetical future data; nothing shipped regresses, and the pack is
  clean with them on.
- **The reference pass stops reading `hooks`** (`recordsIn` skips the key) and **only scans strings
  that match the whole content-id grammar** (`isContentId`). Both narrow warning output; neither
  changes `ValidationIssue`, the `--json` shape, the exit codes, or the CLI flags.
- **Pack data**: one new zone record, twenty new prop records, one new manifest pack (`hallway`).
- No `packages/shared` change, no new event, no new record kind, no new schema file.

## Content IDs touched

Resolved (was pending, now declared): `zone.hallway_north_1` — this is the pack's one allowed
warning in CONTENT-001 disappearing.

Produced (all new; none renames an existing id):

- `zone.hallway_north_1`
- Lockers: `prop.locker.hallway_north_1_a`, `prop.locker.hallway_north_1_b`,
  `prop.locker.bottle_rocket_cache_a`, and six bank volumes
  `prop.locker.bank_hallway_north_1_west_1` … `_west_6`.
- Slice props: `prop.fire_alarm.basic`, `prop.vehicle.mop_bucket_hallway_01`,
  `prop.pa_speaker.hallway_north_01`, `prop.pa_speaker.hallway_north_02`.
- Connective blockout: `prop.door.classroom_104`, `prop.door.classroom_105`,
  `prop.stairwell.north_1`, `prop.storage.janitor_closet_1`,
  `prop.water_fountain.hallway_north_1`, `prop.trophy_case.hallway_north_1`,
  `prop.notice_board.hallway_north_1`.

Referenced and deliberately left undeclared (one warning in the gate): `item.bottle_rocket` — an
`item.*` record is CORE-005's / SYSTEMS-owned inventory data, not this packet's, and 05:177 fixes
only its name ("Bottle Rockets x4").

Referenced but no longer *checked* (Notes 3): the hook targets `prank.locker_open`,
`prank.fire_alarm`, `stunt.mop_bucket_ride`, `stunt.mop_bucket_push`, `physics.splash`,
`audio.locker_squeak`, `audio.broadcast_announcement`, and the scripted
`zone.enter('zone.classroom_104')` / `zone.enter('zone.classroom_105')`. Classroom zones
`zone.classroom_104` / `zone.classroom_105` are **not** declared — D-113 makes them real rooms, and
CONTENT-003+ owns them.

## Deliverable

- **Zone (data)** — `packages/content/json/zones/hallway_north_1.json`: 4 × 48 m floor plate
  (`x −2…2`, `z 10…58`) at the section the renderer already draws, `anchor` at the spine midpoint,
  one connection back to `zone.north_entrance` in the north wall, two spawns (`from_north_doors`,
  and the pack's only `use: "after_busted"` respawn per D-118), and a three-point `crowd.routes`
  spine for the crowd system to walk.
- **Props (data)** — `packages/content/json/props/hallway_north_1.json`: 20 records, 12 of them
  `interactable: true`. Six `visual_only` locker banks partition the west wall; the five interactables
  08:402 names sit in the gaps between them; two classroom doors, a stairwell, a janitor closet, a
  water fountain and a trophy case fill the zone card's key-content list.
- **Manifest (data)** — `packages/content/json/manifest.json` gains the `hallway` pack owning
  `zone.hallway_north_1`; `core` and `bootZoneId` unchanged.
- **Schema (data)** — `packages/content/schemas/prop.schema.json`: `stairwell` added to `kind`.
- **Code** — `tools/content-validate/src/validate.ts` only: the Vec3/AABB parse + containment +
  strict-overlap helpers, the geometry pass, the `hooks` exclusion in `recordsIn`, and the
  `isContentId` gate in the reference pass. No new file, no CLI surface change.
- **Tests** — `tools/content-validate/src/pack.test.ts` (the shipped pack, now two zones: geometry,
  slice contents, D-502 leg, hook exclusion), `validate.test.ts` (hook targets and scripted strings
  are not references), `schemas.test.ts` (the `stairwell` member).
- **Docs** — this file and `PACKETS.md` (current packet, sequence statuses, gate row). No
  `docs/context/*` edit (D-807); everything owed to another workstream is a Request below.

## Acceptance tests

- **Unit** — (a) `schemas.test.ts`: the widened enum accepts `kind: "stairwell"` and still rejects a
  made-up kind; (b) `validate.test.ts`: a `hooks` table full of `prank.*`, `stunt.*` and
  `zone.enter('…')` produces no issue at all, while a `contents` reference in the *same* record is
  still warned about, and a scripted `zone.enter('…')` in an ordinary string field is not mistaken for
  an id; (c) `pack.test.ts` geometry: abutting volumes pass, a prop volume reaching past the zone
  wall fails, a prop standing outside its zone fails, two props sharing a volume fail, and a spawn or
  doorway outside its own bounds fails — each with exactly one error naming the coordinates.
- **Pack (the 05:383 criterion, executable)** — `pack.test.ts` over the real
  `packages/content/json`: exactly six files, zero errors, exactly one warning and it is
  `item.bottle_rocket`; `kindCounts` = flag 1 / props 26 / zones 2; 29 unique `SCREAMING_SNAKE`
  labels; `prop.locker.bottle_rocket_cache_a` carries `contents: ["item.bottle_rocket"]` and verb `E`;
  `prop.fire_alarm.basic` hooks `prank.fire_alarm`; the mop bucket is a `vehicle` with
  `on_mount`/`on_push`/`on_exit`; ≥ 2 `pa_speaker`; ≥ 2 individually interactable lockers and every
  non-interactable bank tagged `visual_only`; every hallway prop inside the zone bounds and no two
  overlapping; the doorway-to-spawn hop and the D-502 density leg (3 interactables in the first 25 m,
  ≥ 2 in the far half); every zone connection now resolves to a declared zone.
- **Integration** — unchanged and still green: `test/tooling-gates.test.ts` asserts the CLI contract
  (exit 0 on the real pack, exit 1 on a duplicate, `--json` shape, loud skip). No new `test/` file:
  the pack semantics this packet adds are unit-visible, and CONTENT-001's Notes 9 already settled
  where CLI-level assertions live.
- **Content validation** — `pnpm content:validate` exits 0 with 6 files / 0 errors / 1 warning;
  `pnpm assets:validate` keeps its loud skip (ART-001).
- **Manual/smoke** — no visible game change: `apps/web` still boots
  `DEFAULT_BOOT_ZONE_ID = zone.hallway.main` and reads no content, so there is nothing to screenshot
  (XWR-1 names the packet that would change that). The executable evidence is the pack suite driving the real
  validator over the real files.

## Definition of done checklist

- [x] Lint passes (`eslint .` clean)
- [x] Typecheck passes (`pnpm -r typecheck` + `pnpm typecheck:root`, strict)
- [x] Unit tests added and passing (`pack.test.ts` +8, `validate.test.ts` +2, `schemas.test.ts` +1)
- [x] Integration tests passing (`pnpm test:integration` — 24 tests, 4 files; no new file needed)
- [x] Content validation passes (`pnpm content:validate` — 6 files, 0 errors, 1 expected warning)
- [x] Build passes (`pnpm build` exits 0 and the chunk set is identical to the
  CONTENT-001/CORE-002 baseline — 4,336.73 kB `rapier-*.js` + 797.75 kB app chunk — because `apps/web`
  still reads no content)

- [ ] Container build passes — not applicable: no `deploy/**` or build-config change
- [ ] Playwright smoke passes — not applicable: no boot/renderer/game-loop change
- [x] Debug labels added for new interactables/entities — all 21 new records (1 zone + 20 props)
  carry the schema-required `debugLabel`; uniqueness is asserted across the whole pack (29 labels)
- [x] Docs updated (this packet + `PACKETS.md`; context docs via Requests only, D-807)
- [ ] Smoke screenshot/video attached to PR — nothing visible to capture (see Acceptance tests); the
  PR body carries the `content:validate` output and the pack suite instead
- [x] No-touch paths untouched — `zones/north_entrance.json`, `props/north_entrance.json`,
  `world_flags/morning_arrival.json`, `packages/shared/**`, `packages/render-three/**`, `apps/web/**`,
  `packages/game-core/**` all unchanged in `git status`
- [x] No new canon invented — every metre, count and window is flagged D-501 in the record's own
  `$comment`; the two borrowed metrics (4 m width, 3.4 m ceiling) are cited to
  `HALLWAY_DIMENSIONS`, not invented

## Verification (measured on `task/CONTENT-002-hallway-blockout`)

- **Content gate** — `pnpm content:validate` exits 0: `content:validate: 6 file(s), 167 record(s),
  0 error(s), 1 warning(s)` plus `kinds — flag: 1, props: 26, zones: 2; manifest: yes; 4 schema(s)
`. The single warning is the one this packet chooses to leave open:
  `props/hallway_north_1.json: field "contents" references "item.bottle_rocket" which no content
  record declares`. CONTENT-001's pending `zone.hallway_north_1` warning is gone — the edge now
  resolves, and `pack.test.ts` asserts that *all* connections resolve. (`167` is ARCH-001's
  object-node count, not a record count; `kindCounts` sums to 29 records — see Notes 9.)
- **Unit** — `pnpm test`: 570 tests across 30 files green. This packet adds 11:
  `pack.test.ts` 29 → 37, `schemas.test.ts` 16 → 17, `validate.test.ts` 16 → 18.
  `packages/content/src/index.test.ts` (10) is unchanged — its layout invariants already covered a
  second zone and a second pack.
- **Integration** — `pnpm test:integration`: 24 tests across 4 files green, unchanged. The
  CLI-contract suite's repo-default case now runs over the two-zone pack and still expects exit 0.
- **Lint / typecheck** — `eslint .` clean; `pnpm -r typecheck` (15 projects) and
  `pnpm typecheck:root` (`tsconfig.tests.json`) clean.
- **Build** — `pnpm build` exits 0 and emits the two chunks CONTENT-001 recorded unchanged
  (4,336.73 kB `rapier-*.js`, 797.75 kB app chunk), which is expected: no app or bundler file changed
  and the app still reads no content.

- **Rules stay sharp** — the geometry rules are not decorative: each of the five failure shapes
  (prop box through a zone wall, prop standing outside its zone, two props sharing a volume, spawn
  outside bounds, doorway outside bounds) is asserted to produce exactly one error naming the
  offending coordinates, and the abutting-volumes case is asserted to stay clean.

## Scope budget

Target 1-2 h (08:57). Landed: one workstream, two owned packages, zero granted foreign writes, one
schema enum member, one validator file. Split candidates deliberately left out: classroom zones
(CONTENT-003+), `item.*` records (Notes 2 / CCR-3), hook-name validation (Notes 3 / XWR-2), content
loading and the boot zone (XWR-1), renderer geometry sync (XWR-3), prop meshes/materials (ART-001).

## Notes / open questions

1. **One zone for the whole spine.** 05:61-64 describes "Hallways and Locker Banks" as one area, and
   the renderer stub draws one corridor. Splitting `hallway_north_1` into three streaming cells would
   be honest to a bigger school but would need connection edges through unnamed portals, which D-113
   forbids as level geometry ("Hallways connect to rooms through named doorways; rooms are never
   sealed off from a hallway"). 48 m × 4 m is cheap: 20 props, no meshes, one AABB.
2. **`item.bottle_rocket` is referenced, not declared.** The shared grammar admits `item.` ids
   (`@rbr2/shared` `ids.ts`), so the reference is legal and the schema accepts it; what does not exist
   is an `item` *record* — the pack layout has no `json/items/` directory, `CONTENT_DIRS` does not
   declare one, and no packet owns item records yet. Dropping `contents` would have made the gate
   quiet and destroyed the D-504 evidence (a locker that *contains* the bottle rockets is the
   map-agent's own answer to "where are the caches"). So the warning stays, and `pack.test.ts` pins
   the warning set to exactly this one id, so a *second* dangling reference goes red.
3. **`hooks` values are not references, and the gate is deliberately blind to them.**
   `prop.schema.json` types `hooks` as free-form strings, and in practice a hook names an engine
   handler or ability (`prank.locker_open`, `stunt.mop_bucket_ride`, `audio.locker_squeak`,
   `physics.splash`) or a whole scripted expression (`zone.enter('zone.classroom_104')`).
   Cross-checking those against declared content records is meaningless today — no `prank.*` or
   `stunt.*` schema exists — and it was actively harmful: eight of the pack's nine warnings were hook
   noise that buried the one real dangling id. Two changes implement this: `recordsIn` no longer
   descends into `hooks` (so hook strings are not *collected*), and the reference pass only checks
   strings that match the whole content-id grammar built from `CONTENT_ID_PREFIXES` (so a sentence that
   happens to contain an id, or a script that calls `zone.enter`, is not mistaken for a
   declaration-level reference). **Cost:** a typo in a hook target is now invisible to the content
   gate. That is acceptable only until the handler names are enumerable, which is PRNK-001's job — see
   Request XWR-2.
4. **Every number here is a map-agent value (D-501).** The 48 m length, the zone's crowd
   `targetCount: 6` and `arrivalWindowSeconds: 600`, every prop count, position and volume, and the
   12-interactable budget: none of it is canon, and each record's `$comment` says so. Two numbers
   are *not* invented:

   the 4 m clear width and 3.4 m ceiling are the section `packages/render-three/src/hallway-stub.ts`
   already renders (`HALLWAY_DIMENSIONS.width/height`), chosen so the data and the pixels the player
   has already seen do not disagree. The D-502 target itself is canon (05:8 — "one meaningful
   interactable every 15 seconds at normal walking speed"); how many metres that is comes from
   `game-core`'s `patrolSpeedMps: 1.2`, which is how CONTENT-001 calibrated the same rule.
5. **Props are grouped by zone, one file per zone.** 07's content section sketches per-record shapes,
   not per-record files; CONTENT-001 shipped `json/props/<zone>.json` and `CONTENT_DIRS` declares
   `json/props` flat. Keeping that convention means a zone's blockout is reviewable as one diff, and
   the pack tests can assert per-file counts (`json/props/<zone>.json` = that zone's props).
6. **The three blockout-geometry rules, and their edges.** (a) prop `bounds` *and* `position` inside
   the owner zone's `bounds`; (b) zone `anchor`, spawn and connection positions inside its own
   `bounds`; (c) no strict AABB overlap between two props in one zone. Rationale is streaming: 07
   loads a zone by its bounds, so a prop outside the box is authored into space that never loads with
   it, and two overlapping boxes describe a blockout that cannot be built. All three are errors: a
   dangling id reads as "not written yet", overlapping lockers is a contradiction an author must
   resolve now. Deliberate edges: touching faces and edges is legal (a locker flush with a wall is
   normal); the overlap check is per-zone, so props in *different* zones may overlap (classroom
   interiors get their own bounds and will be checked when both zones are authored); a prop whose
   `bounds` the schema pass already rejected is skipped rather than double-reported; and `y`
   participates normally, which is what lets the mounted mop bucket hang above the floor plane without
   colliding with the fountain while still catching a locker bank that runs through a selected locker.
   Not checked: prop-inside-prop, wall clearance / walkable width, navmesh, sight lines, or whether a
   doorway's `position` also sits inside the *other* zone's bounds (only ARCH-001's reverse-edge rule
   covers that pairing today).
7. **Crowd route points are hints, not paths.** The zone's `crowd.routes` are three points down the
   spine; nothing navmeshes them and no packet owns hallway navmesh yet. Enforcing rule (b) over them
   is still worth it: it is what stops a later packet from authoring a route through a locker.
8. **No visible change, so no screenshot.** `apps/web` still hard-boots `zone.hallway.main` and reads
   no content, and `packages/render-three` still draws its own 24 m stub. The executable evidence is
   `pack.test.ts` driving the real `validateContentRoot` over `packages/content/json`.
9. **`recordCount` semantics.** The report's 167 is ARCH-001's count of id-bearing object *nodes*
   (every `Vector3` counts), not of records; `kindCounts` is the per-kind truth and the `--json` report
   carries both. Changing that would break ARCH-001's CLI contract, so this packet leaves it alone and
   the tests assert `kindCounts`.

### Context Change Requests (D-807 — for the human to apply)

- **CCR-1 · Doc: `05_CONTENT_AND_SCHOOL_MAP.md` · Sections:** "Interactable prop taxonomy v0.3",
  zone card "Hallways and Locker Banks" (05:61-64).
  **Proposed change:** add `stairwell` to the prop taxonomy alongside the members CONTENT-001
  requested (`locker`, `door`, `fire_alarm`, `vehicle`, `pa_speaker`, `storage`, `world_sign`,
  `notice_board`, `generic`), noting that the zone card already lists stairwells as hallway key
  content. **Reason:** the schema's `kind` enum is the only place a prop category can live, and
  `prop.stairwell.north_1` — canon per D-113 and 05:83, not invented here — had no representable kind.
  The enum gained it; 05 should carry it too, or the two lists drift. **Evidence:**
  `packages/content/schemas/prop.schema.json`, `packages/content/json/props/hallway_north_1.json`,
  `docs/context/05_CONTENT_AND_SCHOOL_MAP.md:83`. **Blocking: no** — the pack ships and validates.
- **CCR-2 · Doc: `07_TECH_ARCHITECTURE.md` · Section:** "Validation / Content loading"
  (07:294-313). **Proposed change:** add the three rules `tools/content-validate` now enforces — prop
  `bounds`/`position` inside the owning zone's `bounds`, zone `anchor`/spawn/connection positions
  inside their own `bounds`, no strict AABB overlap between two props in one zone — and state the
  reference-pass policy: a string is a declaration-level reference only if it matches the whole
  content-id grammar, and `hooks` values are engine-handler targets, exempt from cross-referencing
  until a handler registry exists. **Reason:** 07 lists the cross-reference checks and nothing else, so
  the blockout rules and the deliberate blindness on `hooks` are currently discoverable only in
  `validate.ts` comments and CONTENT-002's Notes 3. **Blocking: no.**
- **CCR-3 · Doc: `07_TECH_ARCHITECTURE.md` · Section:** "Proposed structure" (07:239-293).
  **Proposed change:** declare where `item.*` records live (a `json/items/` directory plus its schema),
  or rule that items are code-side tuning and may not be content records.
  **Reason:** `@rbr2/shared` admits the `item.` prefix and 05:177 defines "Bottle Rockets x4", but the
  layout declares no item directory, so nothing in `packages/content/json` may declare
  `item.bottle_rocket`. That is why `prop.locker.bottle_rocket_cache_a` carries a payload id that no
  record owns, and why the pack's single warning exists. A ruling either way retires it.
  **Blocking: no.**
- The boot-load request that would make this pack visible (`apps/web`'s
  `DEFAULT_BOOT_ZONE_ID = zone.hallway.main`, 07:134) is already filed as **CONTENT-001 CCR-2** and is
  not re-filed here.

### Cross-Workstream Requests (08:418 — reported, not applied)

Nothing outside Content / Map was written: `git diff --name-only main...HEAD` touches only
`packages/content/**`, `tools/content-validate/**`, `docs/packets/CONTENT-002.md` and `PACKETS.md`.
No grant was needed, so unlike CONTENT-001's XWR-1 these are reports on paths this packet deliberately
left alone.

- **XWR-1 · Path:** `apps/web/**` (Architecture). **Observation:** the pack now declares two zones and
  a manifest, and nothing loads it; the app hard-boots `zone.hallway.main`, an id no content record
  declares, and `content:validate` cannot see `apps/web`, so a boot-zone divergence is invisible to this
  gate. **Owning workstream:** Architecture. **Blocking: no.**
- **XWR-2 · Path:** `packages/game-core/**` and PRNK-001's `prank.*` / `stunt.*` handler set (Systems).
  **Observation:** `hooks` targets (`prank.locker_open`, `stunt.mop_bucket_ride`, `audio.locker_squeak`,
  `physics.splash`) are free-form strings the content gate no longer reads (Notes 3). Once the handler
  names are enumerable, a registry the validator can check would remove that blindness without
  re-widening the reference pass. **Owning workstream:** Systems. **Blocking: no.**
- **XWR-3 · Path:** `packages/render-three/src/hallway-stub.ts` (Renderer). **Observation:** the stub
  names its group `zone.hallway.main` and builds from `HALLWAY_DIMENSIONS` (24 m), while the authored
  plan is 48 m × 4 m at `x −2…2`, `z 10…58`, with six `visual_only` locker-bank volumes in
  `props/hallway_north_1.json` as the blockout to draw. The file's own comment says CONTENT-002 owns
  the real plan; this packet answers with data and asks that when XWR-1 lands the adapter render zone
  bounds and prop AABBs from content and retire `zone.hallway.main`. **Owning workstream:** Renderer.
  **Blocking: no.**






