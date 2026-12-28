# ENVD-001 — dressing silhouettes per `kind`: the palette and the detail parts that tell a PA speaker from a fire alarm

**Status**: **IN REVIEW** — the code is `a3d22b1`, these records follow it, both on `task/ENVD-001-per-kind-prop-silhouettes`,
committed and pushed; the PR is handed over by hand (AGENTS §1 — no `gh` CLI and no `GITHUB_TOKEN` on this box). The spec
below was written at pickup, before any code, per `PACKETS.md`'s spec-first convention (as `SCI-001`, `CRWD-001` and
`ANIM-001` did it) — but it was **never committed before that code**, which is this row's own **F-7**. The Implementation,
Verification record, Deviations and Findings sections at the end of this file were written after the gates ran, and say so
where they disagree with the spec above them.
**Human owner**: Dan
**Source**: `docs/ws4/01_sequence.md` §"order 7 — `ENVD-001`: dressing silhouettes per `kind`" (lines 164–178)
**Depends on**: `WRLD-004` — `packages/render-three/src/prop-geometry.ts` (`partsForTag`, `buildPropGeometry`,
`ZonePropGeometrySource`, `zonePropStubBuilder`) and `packages/render-three/src/prop-palette.ts` (`PROP_PALETTE`,
`PropMaterialCache`), the grammar this row dresses rather than replaces · `WRLD-002` — `apps/web`'s `planPropEntities`,
the box path that keeps counting zone-fed props · `CONTENT-002` — `packages/content/json/props/hallway_north_1.json`
and `north_entrance.json`, the 52 records whose `kind` values this row has to cover.
**Blocks**: ALIVE-5's dressing half (`docs/ws4/README.md:36`), and with it `01_sequence.md:180-181`'s sub-wave 4B exit
claim ("the hallway legible at a glance").
**Satisfies**: ALIVE-5 (dressing half); **D-750** (`../ws4/00_decisions.md:147-159`); cites `06_AUDIO_AND_VISUAL_STYLE.md:225-238`
(VFX rules — readable, cartoon-first), `06:140` (the contrast rule) and `06:205-216` (zone palettes: hallways are
"cool neutrals, black/yellow lockers/signage").
**Written**: at pickup, before the code.

**Branch**: `task/ENVD-001-per-kind-prop-silhouettes`, cut from `main` at `165d990` (AUTH-001's merge, PR #58).

**Owned paths** (`01_sequence.md:170-173`): `packages/render-three/src/props/**` (new: one builder per kind) ·
`packages/render-three/src/zone-roots.ts` (named as the call site) · `packages/render-three/src/index.ts` ·
`packages/render-three/src/props/prop-visuals.test.ts` (new, geometry-only) · `apps/web/src/renderer-setup.ts` *only if*
the prop stub builder needs a kind table.

**Planned deviations, declared before the code**:
- **`DEV-1`**: `packages/render-three/src/prop-geometry.ts` is **not** on the row's list and is going to be edited
  anyway. The row names `zone-roots.ts` as the call site, and that is where prop geometry reached the scene graph when
  the sequence doc was written; since WRLD-004 `zone-roots.ts` builds no props at all (it calls a `ZoneStubBuilder` and
  fades whatever comes back — 174 lines, not one `BoxGeometry`). The only prop call site left in the package is
  `buildPropGeometry`. `zone-roots.ts` is expected to go **untouched**, and an owned file nobody needed is not a deviation.
- **`DEV-2`**: two test files outside the owned paths hold arithmetic this row's parts move — `packages/render-three/src/
  budgets.test.ts:156` (`propParts === 143`, a tag histogram times `PROPART_COUNT_BY_TAG`) and `test/boot-content.test.ts:412,443,120`
  (`parts 143`, `geometries 97`, `PALETTE_SLOTS = 17`). Both get their arithmetic recomputed, never relaxed: the
  inequalities stay, the equalities move to new measured numbers, and the numbers are reported here rather than quietly retuned.

**Stop conditions** (D-750's and WRLD-004's texts read as bans): no `modelRef` becomes load-bearing and no field is added
to `prop.schema.json` · nothing new under `assets/**` · no `@rbr2/content` import inside `packages/render-three` (ESLint
`SHARED_ONLY`) · no existing `partsForTag` part count or `PROP_PALETTE` hex changes · no part is ever placed outside its
record's authored AABB (the collider invariant WRLD-004 owns) · no collider, no `semanticTag` re-tagging, no content
record edited · no highlight affordance is invented for an interactable prop (D-750: the D-742 prompt *is* the affordance).

## Objective

Props in the hallway stop being distinguishable only by size. Every `kind` the shipped hallway pack uses resolves to a
builder that says two things about that kind — which palette slots it recolors and which detail parts it adds — so a PA
speaker and a fire alarm, which today are the same three grey boxes because they are both `equipment`, stop being the same
three grey boxes, and the corridor reads as a school in one screenshot.

## Background

Seven facts, each checked against the tree at `165d990`, that decide the shape of this row.

- **The row's premise is already false on `main`: props are not anonymous boxes.** WRLD-004 shipped `partsForTag`, which
  models nine `semanticTag`s, and every one of the two packs' 52 records carries a modelled tag — `floor` 14, `wall` 12,
  `locker` 9, `equipment` 6, `door` 4, `sign` 3, `furniture` 2, `stair` 1, `decoration` 1. The shipped scene is 143 parts
  and **zero** generic boxes. What `01_sequence.md:166` calls "anonymous boxes" was true of WRLD-002's `planPropEntities`
  path, which WRLD-004 replaced. Recorded as **F-1**; it is why this row is a dressing layer rather than a from-scratch
  silhouette system, and why its visible delta is smaller than its prose.
- **`kind` cannot carry structure in this pack.** 28 of the 52 records are `kind: "generic"`, and those 28 are the 12
  walls, the 14 floors, one bench and one water fountain. A design in which `kind` *replaces* `semanticTag` as the shape
  source would draw the school's entire architecture as one grey block, and `01_sequence.md:176`'s own fallback clause
  ("an unknown kind falls back to the one-box blockout") would then be the most common render path in the game.
- **`prop-geometry.ts` forbids it out loud.** Its header: "**Shape comes from `semanticTag`, never from `kind`.** `kind`
  is the *physics* field." That is a WRLD-004 decision with a reason attached (a door is blockable and a poster is not,
  and neither fact should change what either looks like), not an oversight this row is free to walk through.
- **`kind` is nevertheless the only field that separates three pairs of props that today render identically.** `kind`
  values in the shipped packs: `generic` 28, `locker` 9, `pa_speaker` 4, `notice_board` 3, `door` 3, `vehicle` 1,
  `storage` 1, `stairwell` 1, `fire_alarm` 1, `bus_stop` 1. Crossed with tags, three collisions fall out: `equipment`
  holds PA speakers (×4), a fire alarm (×1) and a water fountain (×1); `door` holds classroom doors (×3) and the janitor
  closet, whose kind is `storage` (×1); `furniture` holds a bench (kind `generic`) and the mop bucket (kind `vehicle`).
  D-750's "the palette is keyed by `kind`" is precisely the distinction the tag palette cannot make.
- **The records are small, so the relief is small.** Measured off the pack: `pa_speaker` 0.20 × 0.30 × 0.30 m and
  `fire_alarm` 0.20 × 0.40 × 0.40 m (wall units with centimetres to spare), `locker` bank 0.50 × 1.90 × 4.00, `door`
  0.15 × 2.10 × 2.00, `storage` 0.50 × 2.10 × 2.00, `notice_board` 0.10 × 1.20 × 2.00 (the only two records asking for
  yaw, 90° and 270°), `stairwell` 1.00 × 3.40 × 2.00, `vehicle`/mop bucket 0.60 × 0.85 × 0.60, and `bus_stop`
  6.00 × **0.20** × 3.00 — a banner flat on the ground, which cannot receive a standing panel of any height.
- **Two arithmetic pins guard the shipped scene, and both move here.** `budgets.test.ts:156` asserts the pack is
  52 records → 143 parts from `PROPART_COUNT_BY_TAG`; `test/boot-content.test.ts:412` repeats it against the real pack
  with `geometries === 97` (line 443) and `materialsPerZone <= PALETTE_SLOTS` (lines 120, 448). `prop-geometry.test.ts`
  derives its own expectations from `PROPART_COUNT_BY_TAG` using `kind: "blockable"` records — an unregistered kind —
  which is why a design that adds parts **only** for registered kinds leaves that file's arithmetic alone.
- **The ceiling has room.** `BACKEND_BUDGET_LIMITS.webgl2.drawCalls` is 450 (`budgets.ts:37`); the shipped scene spends
  143 prop parts + `HALLWAY_STUB_RENDERABLES` 10 + 8 companions (`budgets.test.ts:143-149`). Roughly one dressing part
  per dressed record leaves the WebGL2 ceiling under half used, and `budgets.test.ts`'s "trips when the prop load grows"
  case keeps the ceiling sharp rather than raising it.


## Decisions, taken before the code

**ED-1 — dressing layers onto the tag grammar; it never replaces it.** The tag grammar stays the record's structure; a
kind builder adds detail parts and recolors slots. This is the only reading under which both D-750 ("each prop `kind` a
silhouette built from primitives") and the pack's data can be true at once: walls and floors keep their shape, and the
kinds that exist to be told apart get told apart. The exit-gate clause "an unknown kind falls back to the one-box
blockout" is honoured as written for *unregistered* kinds — they add nothing, so what renders is the base grammar, which
for an unmodelled tag **is** the one-box blockout.

**ED-2 — a kind says exactly two things: a slot recolor and a part list.** No kind gets a private mesh builder, a private
material cache, or its own path into the scene graph. `KindVisual = { grammar, slots, palette, parts }`.

**ED-3 — the recolor is a hex→hex remap over `PROP_PALETTE`, not a second palette.** `paletteRemapForKind(kind)` pairs
`PROP_PALETTE[slot]` with the kind's override for that slot; `buildPropGeometry` looks each part's colour up in the map
and falls back to the base hex otherwise. Existing hexes are untouched (WRLD-004's look is inherited, not re-lit), the map
is empty for kinds that name no overrides, and a kind can therefore only *differentiate*, never globally restyle. Dressing
parts take their own colours from a small kind-accent table in the same file, which is why `prop-palette.ts` — not an
owned path — does not need a single line changed.

**ED-4 — dressing parts are subject to the bounds rule and to nothing else.** They come back as the same `PartSpec`
records the base grammar uses, so they pass through `partStaysInBounds`, the shared `BoxGeometry` size cache, the per-zone
`PropMaterialCache` and the report counters on exactly the same terms. A dressing part that crosses a record's AABB is
dropped and named in `report.outOfBounds`, because a silhouette that disagrees with WRLD-001's collider is the worse bug:
the mop bucket is 0.60 m wide and a bail 0.62 m wide would be a wall you walk through.

**ED-5 — an unregistered kind is reported once per kind, as the gate's own string.** `report.unknownKinds` collects the
literal `prop-visuals:<kind>` label, deduplicated per kind, aggregated by `totalReport()` and therefore visible on the
overlay path `stats.propGeometry` already uses. Not through `warn`: the two existing warn-count tests
(`prop-geometry.test.ts:618-627`, `:694-707`) cover parse-failure paths, and a content census riding the same channel
would make a census compete with an error channel for the same assertion.

**ED-6 — `generic` is a registered kind whose part list is empty.** It is the pack's most common kind (28 records) and the
gate says every shipped kind resolves, so it resolves — to "your silhouette is your tag's shape, and no recolor". That is
a documented answer rather than a fallback miss, and it keeps `generic` out of the unknown-kind report, where a human
reading the overlay would otherwise take 28 records for a gap in the grammar.

**ED-7 — the seam is an injected table, so there is still one mesh builder.** `buildPropGeometry(records, { kindVisuals })`
takes the table and defaults to `DEFAULT_PROP_KIND_VISUALS`; `NO_PROP_KIND_VISUALS` opts out, and `zonePropStubBuilder` /
`ZonePropGeometrySource` gain a pass-through option so a caller can dress a zone off or swap a table in for a test. The
alternative — a second `buildDressedPropGeometry` inside `props/**` — would fork the bounds rule, the geometry cache and
the report, which is the one way this row could genuinely break WRLD-004's guarantees.

**ED-8 — no import cycle: `props/**` imports types from `../prop-geometry` and values from `../prop-palette` only.** The
`Extent` / `PartSpec` / `ZonePropRecord` shapes it needs are `import type`; the along/thin splitting it needs is its own
two three-line helpers, because the dressing splits are kind-specific anyway (a 0.15 m locker gap is not the base
grammar's `0.3 · along`). `prop-geometry.ts` then imports the shipped table one way, and the package barrel re-exports both.

**ED-9 — part counts are pinned per kind the way they are per tag, and the budget pins are recomputed.** A frozen
`PROP_KIND_PART_COUNT` table sits beside the grammar prose; the row's own test asserts each builder's emitted count
equals its pin across three aspect ratios (a builder that grows silently is a draw-call budget that grew silently), and
`DEV-2`'s two files get the new sum with the arithmetic written out rather than a number pasted in.

**ED-10 — what this row does not do, on purpose.** No new schema field and no `modelRef` read (D-750: "assets are not in
this wave"); no content record edited, so no prop's `kind` or `semanticTag` is re-tagged to make a builder's life easier;
no per-record authored detail (the registry is keyed by kind, so nine lockers cost one builder); no collider; no highlight
or glow on interactables (D-750 defers that to the D-742 prompt). Where the pack's `kind` values are too coarse to dress
honestly — a mop bucket registered as `vehicle`, a water fountain registered as `generic` — the row says so in Findings
instead of quietly special-casing an id.


## Deliverables

**D1 — `props/kind-palette.ts` (new).** `PROP_KIND_PALETTE`: for each dressed kind, the `PROP_PALETTE` slots it recolors
and to what hex (`pa_speaker` housing dark + cone pale, `fire_alarm` housing and face safety-red, `storage` leaf painted
metal rather than classroom wood, `vehicle`/mop bucket galvanised white on a dark base, `notice_board` cork rather than the
shared sign yellow, `bus_stop` black for the banner). `PROP_KIND_ACCENTS`: the colours the *dressing* parts alone wear
(locker gap, pinned cards, speaker cone, bucket bail, stair rail, banner yellow). `paletteRemapForKind(kind)` returns the
frozen base-hex→kind-hex map (empty for `generic` and for any unregistered kind), and `KIND_PALETTE_SLOTS` is the census
the material-count pin is allowed to quote. Nothing behavioural.

**D2 — `props/kind-visuals.ts` (new).** The registry: one builder per kind, each returning `PartSpec[]` authored in the
record's own frame, plus `PROP_KIND_PART_COUNT` (the budget pin), `PROP_KIND_GRAMMAR` (the same grammar in prose, matching
`PRO_GEOMETRY_GRAMMAR`'s house style), `PROP_KIND_VISUAL_NAMES`, and the two censuses the tests read — `SHIPPED_PROP_KINDS`
(the ten the packs actually use) and `UNBUILT_SCHEMA_KINDS` (`food_source`, `world_sign`, `safe_zone`, `bottle_rocket`,
`roof_interaction`: legal in `prop.schema.json`, absent from the pack, so they take the unknown-kind path and are named
rather than silently missing). The ten shipped kinds and what each adds: `locker` +2 (the two dark reveals between the base
grammar's three door leaves — D-750's "door leaves with gaps", which the base grammar leaves as bare carcass), `door` +1 (a
handle plate proud of the leaf's free edge), `storage` +1 (a louver band low on the closet leaf, so the janitor door is not
a classroom door), `notice_board` +2 (two pinned cards proud of the board face), `pa_speaker` +1 (a cone proud of the
equipment face band), `fire_alarm` +1 (a gong plate below the face), `vehicle` +1 (the mop bucket's bail across its top),
`stairwell` +1 (a handrail band along the run), `bus_stop` +1 (a banner stripe, flat: the record is 0.20 m tall and cannot
hold an upright panel), `generic` +0 (ED-6).

**D3 — `props/prop-visuals.ts` (new).** The seam and its default: `PropKindVisuals` (the structural interface
`buildPropGeometry` consumes — `remapForKind`, `partsForRecord`, `labelForUnknownKind`), `DEFAULT_PROP_KIND_VISUALS`
(built from D1+D2), `NO_PROP_KIND_VISUALS` (the opt-out a WRLD-004 baseline comparison uses), and
`unknownKindVisualLabel(kind)` — the one place the `prop-visuals:<kind>` string is spelled.

**D4 — `props/index.ts` (new barrel)** so the row's surface is importable without deep paths, matching how `animation/**`
is reached.

**D5 — the `prop-geometry.ts` hunks (declared deviation `DEV-1`).** One import, one `kindVisuals` option on
`buildPropGeometry` / `ZonePropGeometrySource` / `zonePropStubBuilder` (defaulting to the shipped table), the three-line
recolor lookup where a part's material is chosen, the appended dressing parts inside the existing per-record loop (so the
bounds check, the geometry cache and every counter see them), and one new `unknownKinds` field on `PropGeometryReport`
carried through `aggregatePropGeometryReports`. No hunk touches `partsForTag`, `parseZonePropRecord`'s rules, or the
placement arithmetic.

**D6 — `packages/render-three/src/index.ts`.** The row's names through the barrel: the registry, the part-count and
grammar tables, the two censuses, `paletteRemapForKind`, `DEFAULT_/NO_PROP_KIND_VISUALS`, `PropKindVisuals`,
`unknownKindVisualLabel` — so `apps/web`, `apps/character-designer` and a reviewer can see which kinds are dressed without
a deep import.

**D7 — `props/prop-visuals.test.ts` (new, geometry-only).** `three` scene objects and the pure part tables; no WebGL, no
`@rbr2/content` import (the histogram is written as a histogram, exactly as `budgets.test.ts` does it for the same reason).

**D8 — the two pins, recomputed (`DEV-2`).** `budgets.test.ts` gains a kind histogram beside the tag histogram so
`52 records → 143 base + <dressed> parts` is arithmetic again rather than a pasted number, and
`test/boot-content.test.ts`'s `parts` / `geometries` / per-zone-material equalities move to the measured values with their
comments rewritten to say what the new numbers are made of.


## Acceptance tests

`packages/render-three/src/props/prop-visuals.test.ts`, picked up by `vitest.config.ts:19-23` under `pnpm test`;
`test/**` stays integration-only.

| Exit-gate clause (`01_sequence.md:175-177`) | Test | What it pins |
| --- | --- | --- |
| "every `kind` in the shipped hallway pack resolves to a builder" | V-1 | all ten `SHIPPED_PROP_KINDS` (the hallway's nine plus `bus_stop`) resolve non-null, and the registry's key set equals the shipped list exactly — no builder exists for a kind the packs do not use |
| "each builder emits the documented slot set" | V-2 | per kind, the emitted part **names** equal `PROP_KIND_GRAMMAR`'s documented set and the count equals `PROP_KIND_PART_COUNT`, checked across the three aspect ratios `prop-geometry.test.ts` uses (thin-x, thin-z, cube) |
| "an unknown kind falls back to the one-box blockout" | V-3 | a record whose kind is unregistered builds identical part names, sizes and colours to the same record built under `NO_PROP_KIND_VISUALS`; for an unmodelled tag that fallback is literally the one `generic` box |
| "and reports `prop-visuals:<kind>` once" | V-4 | three records sharing one unknown kind produce exactly one `prop-visuals:<kind>` entry in `report.unknownKinds`, and the label is `unknownKindVisualLabel`'s output verbatim |
| (D-750's palette half) | V-5 | `paletteRemapForKind` names only real `PROP_PALETTE` slots, returns an empty map for `generic`/`null`/unregistered, `PROP_PALETTE`'s hexes are distinct so a hex identifies its slot, and a dressed `pa_speaker` and a dressed `fire_alarm` end up with **different** housing colours while an undressed run gives them the same one |
| (WRLD-004's bounds rule, re-asserted over dressing) | V-6 | every dressing part of every kind, across the three aspect ratios and the pack's real record sizes, passes `partStaysInBounds`, and a built batch reports `outOfBounds === []` |
| (ED-6: `generic` resolves and adds nothing) | V-7 | a `generic`-kind record's parts equal its tag's `partsForTag` output exactly — no extra mesh, no recolor, and no entry in `unknownKinds` |
| (the budget half of the row's arithmetic) | V-8 | base parts + dressing parts over the shipped tag-and-kind histograms equals the number `DEV-2`'s two files now pin, and that number plus companions still passes `checkBudget(BACKEND_BUDGET_LIMITS.webgl2)` |

Gate set for this row: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:integration` (nothing here changes boot
wiring, but `test/boot-content.test.ts` is one of the two files `DEV-2` moves, so this gate is the deviation's evidence),
`pnpm content:validate` (no record changes — the point is that it stays at 458 records / 13 warnings), `pnpm assets:validate`,
`pnpm build`, `pnpm test:e2e`. `pnpm docker:build` is not run (no docker CLI here; nothing under `deploy/**` is touched).
Manual, per `01_sequence.md:177-178`: `?debug=1`, look down the north hallway, and see lockers, doors, a notice board and a
PA speaker rather than nine slabs — the screenshot is attached by the human (08:178), and this box has no display.

## Implementation

Written after the code, against the tree that ran the gates below. Where it differs from the spec above, the section
named it says so, and the difference is in **Deviations** rather than a silent edit of the spec.

**The three files under `props/**` (the row's owned paths).**

- **`props/kind-palette.ts`** (168 lines) — the colour half. `PropVisualKind` (the ten `kind`s the shipped packs use, as
  a union); `PROP_KIND_REMAP` (kind → the `PROP_PALETTE` slots it recolors → hex; `locker`, `door`, `stairwell` and
  `generic` answer `{}`, which ED-6 wanted as an answer rather than a gap); `PROP_KIND_ACCENTS` (the eight accent slots
only dressing parts may wear — `lockerGap`, `cardPaper`, `cardFlyer`, `speakerCone`, `alarmGong`, `bucketBail`,
`stairRail`, `bannerYellow`; six new hexes, because `cardFlyer` and the reserved `bannerYellow` are deliberately
`PROP_PALETTE.signPlate`'s own `0xf2c14e`, so bringing the deferred `bus_stop` stripe back cannot add a colour to a
zone's material batch); `KIND_PALETTE_SLOTS` **counted from the two tables**
  rather than typed in (= 14); `paletteSlotsForKind`; `paletteRemapForKind` (base-hex → kind-hex, cached per kind,
  empty for `null` and for any unregistered kind).
- **`props/prop-dressing.ts`** (457 lines) — the geometry half, Three-free. `PropExtentShape` (declared here, not
  imported from `../prop-geometry`, so a dressing is measurable against a hand-written extent), `DressingAlong`,
  `PropDressingSpec` (every dimension a fraction of the record's own extent, with `minThickness` as the readability
  floor), `dressingAlongWidth`, `PROP_KIND_DRESSINGS` (ten authored parts across eight kinds; `bus_stop` and `generic`
  empty by decision, each with its reason in prose beside it), `placeDressing`, `dressingsOf`, `isRegisteredKind`,
  `PROP_KIND_PART_COUNT`, `PROP_KIND_GRAMMAR` (prose, `PRO_GEOMETRY_GRAMMAR`'s house style),
  `PROP_KIND_VISUAL_NAMES` (spelled by hand so V-2 cannot be a file asserting it equals itself), `SHIPPED_PROP_KINDS`,
  `UNBUILT_SCHEMA_KINDS`, `unknownKindVisualLabel` (the one place `prop-visuals:<kind>` is spelled).
- **`props/prop-visuals.test.ts`** (546 lines, 16 tests) — D7 as written: part tables and `three` scene objects, no
  WebGL, and no `@rbr2/content` import; both histograms are written as histograms, the way `budgets.test.ts` does.

**The `DEV-1` hunks.** `prop-geometry.ts` **+92/−8**: the two imports, `partsForRecord` (the composition — that tag's
parts, then that kind's dressings placed against the *same* `Extent`), the recolor lookup where a part's hex is chosen,
the per-record call site moved from `partsForTag` to `partsForRecord` so the existing bounds check, geometry cache and
every counter see the extras, and `report.unknownKinds` carried through `aggregatePropGeometryReports`.
`partsForTag`, `parseZonePropRecord`, the placement arithmetic and `zone-roots.ts` are untouched, as DEV-1 predicted.
`apps/web/src/renderer-setup.ts` — the owned path conditional on "only if the stub builder needs a kind table" — needed
none and is untouched. `src/index.ts` **+35**: the row's names out through the package barrel (D6).

**The arithmetic (ED-9, `DEV-2`), as the two pin files now state it.**

| Cut | Records | Parts |
| --- | --- | --- |
| Base grammar (`semanticTag`, WRLD-004) | 52 | **143** |
| ENVD-001 dressing (`kind`) | 23 of 52 records dressed | **+35** |
| Dressed scene | 52 | **178** |

`budgets.test.ts` holds the kind histogram beside the tag histogram and derives both sums: `locker` 9×2,
`notice_board` 3×2, `pa_speaker` 4×1, `door` 3×1, `storage` 1×1, `fire_alarm` 1×1, `vehicle` 1×1, `stairwell` 1×1,
`bus_stop` 1×0, `generic` 28×0 = **35**, and it asserts the two histograms are the same 52 records cut two ways — if
they ever stop agreeing, one has been left behind by Content and the arithmetic below prices a scene that no longer
exists. `SHIPPED_KIND_HISTOGRAM.generic * 0 + SHIPPED_KIND_HISTOGRAM.bus_stop * 0 === 0` is ED-6's cost sentence:
**29 of the 52 records cost this row nothing at all**. With the blockout the scene is 178 + 10 + 8 = **196 draw calls
against WebGL2's 450**; the "trips when the prop load grows" case was re-derived, not relaxed — four packs deep it now
reports `used: 730` (was 588) against the same unchanged ceiling, which is this row's own growth priced.
`test/boot-content.test.ts` moves `parts` 143 → **178**, `geometries` 97 → **116**, and the per-zone material bound
17 → **17 + 14 = 31**, with the comments rewritten to say what each number is made of.

**What each kind got.** (Records from the shipped packs; parts from `PROP_KIND_VISUAL_NAMES`; colour from
`PROP_KIND_REMAP`.)

| `kind` | records | parts each | names | recolor |
| --- | --- | --- | --- | --- |
| `locker` | 9 | +2 | `reveal-a`, `reveal-b` | — |
| `pa_speaker` | 4 | +1 | `cone` | `equipment` → dark housing, `equipmentFace` → pale horn |
| `notice_board` | 3 | +2 | `card`, `flyer` | `signPlate` → cork, yellow moves to the cards |
| `door` | 3 | +1 | `handle` | — |
| `storage` | 1 | +1 | `louvre` | `doorPanel` → painted metal |
| `fire_alarm` | 1 | +1 | `gong` | `equipment` → safety red |
| `vehicle` | 1 | +1 | `bail` | `furniture` → galvanised, `furnitureBase` → dark frame |
| `stairwell` | 1 | +1 | `newel` | — |
| `bus_stop` | 1 | **+0** | — | `decoration` → 06's black |
| `generic` | 28 | **+0** | — | — |

## Verification record

Written after the gates ran. Every number below is what the command printed on the final tree (the tree this file is
committed with); nothing is inherited from an earlier run, and the two things that did not run say so.

| Gate | Command | Result |
| --- | --- | --- |
| Focused — the row's own file | `pnpm exec vitest run --config vitest.config.ts packages/render-three/src/props` | exit 0 — 1 file / **16 tests** |
| Focused — the moved pin | `pnpm exec vitest run --config vitest.config.ts packages/render-three/src/budgets.test.ts` | exit 0 — 1 file / **14 tests** |
| Focused — DEV-2's other pin | `pnpm exec vitest run --config vitest.integration.config.ts test/boot-content.test.ts` | exit 0 — 1 file / **11 tests** |
| Unit | `pnpm test` | exit 0 — **82 files / 1,821 tests** (+1 file / **+17** over AUTH-001's 81 / 1,804 — 16 of it `prop-visuals.test.ts`, the 17th the one census case `budgets.test.ts` gains) |
| Integration | `pnpm test:integration` | exit 0 — **20 files / 131 tests, unchanged** — the two boot-census equalities moved inside an already-collected file, which is what a declared deviation should look like on a count |
| Typecheck | `pnpm typecheck` | exit 0 |
| Lint | `pnpm lint` | exit 0 |
| Content | `pnpm content:validate` | exit 0 — **13 files / 458 records / 0 errors / 13 warnings** — the inherited ledger, nothing added: no record was re-tagged, so no id entered or left, which is what ED-10's "say it, do not special-case it" is supposed to cost |
| Assets | `pnpm assets:validate` | exit 0 — **1 manifest / 2 entries / 0 errors / 0 warnings**, nothing under `assets/**` |
| Build | `pnpm build` | exit 0 |
| Browser | `pnpm test:e2e` | exit 0 — **21 / 21 (1.7 m)** |
| Docker | `pnpm docker:build` | **not run** — no `docker` CLI on this box, nothing under `deploy/**` touched |
| Manual (`01_sequence.md:177-178`) | `?debug=1`, look down the north hallway | **not run** — this box has no display, so there is no screenshot to attach (08:178); the human owes the clip |

**Re-run on the committed tree** (`a3d22b1` plus this file): typecheck exit 0 · build exit 0 · unit **82 files / 1,821
tests** · integration **20 files / 131 tests** · e2e **21 passed in 1.7 m** · lint exit 0 on the final code tree (only
markdown has moved since). Those are the runs the table quotes; the one figure an earlier run had rounded is the e2e
wall-clock, which is 1.7 m, not 1.8.

**What the gate set does and does not prove here.** The browser suite is 21 specs about booting, bytes and input — not
one of them can see a locker reveal, so V-2's "documented slot set" and the manual clause are covered by unit geometry
and by nothing else. The one place the row's parts meet a real boot is `test/boot-content.test.ts`: it reads the two
shipped packs through `loadContent()`, and its report asserts `unplaceable === []`, `unknownTags === []`,
`outOfBounds === []` and `unknownKinds === []` across all 52 dressed records.

## Deviations

`DEV-1` and `DEV-2` were declared before the code and both played out exactly as declared: `zone-roots.ts` went
untouched (it builds no props), `prop-geometry.ts` took the hunks, and the two foreign test files had their arithmetic
re-derived rather than relaxed. The four below were not predicted at pickup. They are the row's honest cost.

- **`DEV-3` — `D3`'s seam was not built; the composition is a function, not an injected table.** There is no
  `props/prop-visuals.ts`, and `PropKindVisuals`, `DEFAULT_PROP_KIND_VISUALS`, `NO_PROP_KIND_VISUALS` and a `kindVisuals`
  option on `buildPropGeometry` / `ZonePropGeometrySource` / `zonePropStubBuilder` do not exist. What shipped is
  `partsForRecord(record)` in `prop-geometry.ts` — one function returning the tag's parts then the kind's dressings — plus
  `paletteRemapForKind` and `unknownKindVisualLabel` as free functions. ED-7's real concern ("there is still one mesh
  builder", so the bounds rule, the geometry cache and the report cannot fork) holds: `partsForTag` is untouched,
  `partsForRecord` is the only concat, and a test guards that no second one appears. What does **not** exist is
  swappability — no caller can dress a zone off, no test can swap a table in. Two consequences have to be paid for later
  if anyone wants them: (a) V-3 is asserted against `partsForTag`'s own output rather than against `NO_PROP_KIND_VISUALS`,
  which is the same comparison with the seam's name removed; (b) there is no WRLD-004-baseline path to A/B against, so a
  before/after screenshot means a `git revert`, not an option. `src/index.ts:240-245` says this at the export rather than
  implying the packet's names exist. Flagged for Architecture, not decided here (08:388).
- **`DEV-4` — `D2`'s registry is split, and `D1`'s table is renamed.** `props/kind-visuals.ts` does not exist: the part
  lists, `PROP_KIND_PART_COUNT`, `PROP_KIND_GRAMMAR`, `PROP_KIND_VISUAL_NAMES`, `SHIPPED_PROP_KINDS`,
  `UNBUILT_SCHEMA_KINDS` and `unknownKindVisualLabel` live in `props/prop-dressing.ts`, because a dressing and the count of
  that dressing belong in one file. `D1`'s `PROP_KIND_PALETTE` shipped as **`PROP_KIND_REMAP`** — ED-3 had already decided
  it is a hex→hex remap over `PROP_PALETTE` and not a palette, and the name now says so.
- **`DEV-5` — no `props/index.ts` (`D4`).** The row's surface goes out through `packages/render-three/src/index.ts` (+35),
  which is where D6 put the censuses a reviewer reads. A second barrel over two files whose only external consumer is that
  barrel is a second list to keep in sync.
- **`DEV-6` — two kinds' dressing differs from `D2`'s prose, so the totals are 10 authored parts / 35 dressed, not
  11 / 36.** `bus_stop` gets **+0**, not D2's +1 banner stripe: the record is 6.00 × 0.20 × 3.00 lying flat, so a stripe
  proud of its face has no depth to sit on, and honouring `minThickness` would make the stripe thicker than the panel it
  decorates — ED-4's bounds rule refuses that. `PROP_KIND_ACCENTS.bannerYellow` is reserved as the colour it is meant to
  arrive in, with the reason written into the dressing table. `stairwell`'s one part is a **newel post** over the lowest
  tread, not D2's "handrail band along the run": a band along the run is coplanar with treads the base grammar already
  owns, so it would be a second shape fighting the first. Part counts match D2's pins in both cases; the shapes do not.
- **Not deviations, stated so nobody mistakes them for one:** `prop-visuals.test.ts` is **16 tests over the eight
  acceptance rows**, and all sixteen map to V-1…V-7 plus ED-8/D3 — nothing in the acceptance table was dropped; the owned
  path `apps/web/src/renderer-setup.ts` was conditional on needing a kind table, needed none, and is untouched; and no file
  outside `packages/render-three/**`, `test/boot-content.test.ts` and this packet's paperwork was edited.

## Findings

Things the code surfaced that the spec did not know at pickup. Nothing here is fixed by editing this row.

- **`F-1` — the premise was already false, and the delta is smaller than the prose.** Recorded at pickup; the
  implementation confirms it. Against WRLD-004's 143 parts this row adds **35 parts across 23 of 52 records**, plus
  recolours on 8 base slots across 6 of the 10 kinds. The visible win is colour plus relief, not new silhouettes;
  `01_sequence.md:166`'s "anonymous boxes" describes WRLD-002's path, which WRLD-004 replaced.
- **`F-2` — more than half the pack is unreachable by construction.** 28 of 52 records are `kind: "generic"`, and they are
  the 12 walls, 14 floors, the bench and the water fountain. ED-6 registers `generic` with an empty part list — correctly,
  since that is what stops the school's architecture being redrawn as one grey block — which means **kind-keyed dressing
  can only ever reach the other 24 records**, and 18 of its 35 parts sit on nine lockers. Anything further that makes this
  corridor read as a school is a tag-grammar job, a wall-grammar job, or a `modelRef` job (the last one D-750 puts out of
  this wave). ALIVE-5's dressing half is done; the sub-wave-4B claim "the hallway legible at a glance" should be read
  against that reach, not against the test count.
- **`F-3` — the two mis-tags `ED-10` predicted are load-bearing now.** The mop bucket is `kind: "vehicle"`, so it is
  dressed with a `bail`: the right part for the object and the wrong part for the label — the first real cart or bicycle
  Content ships arrives with a bucket's handle across it. The water fountain is `kind: "generic"`, so it stays the grey box
  this row exists to retire, which makes the objective's "a PA speaker and a fire alarm stop being the same three grey
  boxes" true for **5 of the 6** `equipment` records. Both are content re-tags, which the stop conditions forbid here;
  `PROP_KIND_GRAMMAR.vehicle` says "mop bucket" in prose so the mismatch is visible at the table instead of buried in a
  builder.
- **`F-4` — the pack's smallest records cap its detail.** `pa_speaker` is 0.20 m thick and `bus_stop` is 0.20 m tall.
  Because every dressing dimension is a fraction of the record's own extent with a `minThickness` floor for readability,
  dressings on small records are proportionally chunky, and the two flattest kinds get one part or none. Detail is paid for
  in centimetres and this pack is stingy — which is the arithmetic reason the row's biggest wins are on its biggest records.
- **`F-5` — geometry-cache identity is a size signature, not a kind.** `buildPropGeometry` caches on
  `` `${sx}x${sy}x${sz}` `` (`prop-geometry.ts:943`), so `geometries` counts distinct sizes in a batch: 35 new parts cost
  **19** new entries (97 → 116), because nine lockers share two reveal shapes and a card and a flyer share a footprint. The
  per-kind part counts are therefore draw-call arithmetic, not memory arithmetic. `geometries` is the number to watch if a
  later row moves from per-kind to per-record detail, where sharing stops happening.
- **`F-6` — the boot census's material number changed character, from a fact to a bound.** Up to this row
  `materialsPerZone <= 17` was a statement about `PROP_PALETTE`; it is now `17 + KIND_PALETTE_SLOTS (14) = 31`, a statement
  about what this layer is *allowed* to introduce, counted from the two tables at import time so a runaway kind trips the
  guard rather than sliding under a stale 17. The property the 17 used to guarantee — a cross-zone fade cannot travel
  through a material two zone roots share — now only holds up to 31, and nobody has asked for that to be tightened.
- **`F-7` — this row's paperwork break is worse than `PRNK-002`'s and `AUTH-001`'s.** Those two committed a spec after the
  code; this one never committed it at all. `docs/packets/ENVD-001.md` sat **untracked** in the working tree from pickup, so
  `git log` shows this branch as the file's first commit and the repo cannot demonstrate that the spec predates the code —
  the only thing the spec-first convention is worth. Worth a line in `08_AGENT_WORKFLOW.md`: a spec is committed to its
  branch before its code, not merely written before it.

## Definition of done

- [x] Every `kind` in the shipped hallway pack resolves to a builder — V-1, and the registry's key set equals the shipped
      list exactly, so no builder exists for a kind the packs do not use.
- [x] Each builder emits the documented slot set — V-2, names **and** counts, across three aspect ratios; the two shape
      differences from `D2`'s prose are `DEV-6`, not a silent miss.
- [x] An unknown kind falls back to the base grammar and reports `prop-visuals:<kind>` once — V-3, V-4 (three records, one
      entry), plus the no-`kind`-at-all case, which reports nothing.
- [x] The palette is keyed by `kind`, no `PROP_PALETTE` hex changed, a zone's colours bounded at 17 + 14 = 31 — V-5, and
      `F-6` for what that number now means.
- [x] No dressing part leaves its record's authored AABB, across aspect ratios and the pack's real record sizes — V-6, and
      `outOfBounds === []` on the real 52.
- [x] `generic` costs nothing: 28 records, 0 parts, 0 recolours, 0 unknown-kind entries — V-7, ED-6.
- [x] Budget arithmetic re-derived, ceiling untouched: 178 of 450, and the growth case still trips, at 730 — V-8.
- [x] Gate set green on the final tree: typecheck, lint, unit (82 files / 1,821 tests), integration (20 / 131),
      `content:validate` (still 458 records / 13 warnings — no record edited), `assets:validate`, build, e2e (21 / 21).
- [x] No stop condition crossed: no schema field, no `modelRef` read, nothing under `assets/**`, no `@rbr2/content` import
      inside `packages/render-three` (guarded by a test that reads the import clauses, not the comments), no `partsForTag`
      count or base hex changed, no collider, no re-tag, no interactable highlight.
- [ ] **Manual clause (`01_sequence.md:177-178`) — not run.** `?debug=1`, look down the north hallway, and see lockers,
      doors, a notice board and a PA speaker rather than nine slabs. This box has no display, so the screenshot is owed by
      the human (08:178). Everything this row asserts about geometry is asserted without ever rasterising it.
- [ ] `pnpm docker:build` — **not run**, as this file's own gate set said it would not be (no docker CLI here, nothing under
      `deploy/**` touched).

## Notes / open questions

Flagged, not decided (08:388).

- **`N-1`** — the `?debug=1` hallway screenshot is the only exit-gate clause left, and it is the only check that can catch
  what no unit test can: a dressing that sits correctly inside its AABB and still reads as noise at play distance.
- **`N-2`** — for Architecture: is `D3`'s injectable seam wanted later? It is the price of a WRLD-004-baseline A/B
  screenshot harness, and `DEV-3` is the row that would have to grow it. Three names and one option, deliberately not built
  for a harness that does not exist.
- **`N-3`** — `UNBUILT_SCHEMA_KINDS` (`food_source`, `world_sign`, `safe_zone`, `bottle_rocket`, `roof_interaction`) are
  legal in `prop.schema.json` and absent from the packs, so they take the unknown-kind path and name themselves on the
  overlay. That overlay line is the trigger to open their dressings; it should not be read as a bug when Content ships them.
- **`N-4`** — the water-fountain and mop-bucket mis-tags (`F-3`) are a Content packet, not a render patch. A re-tag there
  dresses one more record and mislabels one less kind; whether that is worth a wave-boundary change is Content's call.
- **Cross-workstream / shared-interface requests: none.** `packages/shared/**` is untouched, no public interface outside
  `packages/render-three` changed shape, and `apps/web` needed no change.


---

## Tracker-state correction — `CLEAN-001`

*Added 2026-12-27 by [`CLEAN-001`](CLEAN-001.md), the off-wave cleanup packet whose owned-paths list includes the finding records of the Wave 4 packets with stale tracker state. Nothing above this line is rewritten: the prose above is the record of what the box that wrote it could see.*

Its status line still reads **in review**. That was true at authoring time — this machine has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the branch was pushed and the compare link plus the filled PR body were handed over for a human to open. The PR was then opened and merged outside this box, and nothing came back to update the claim. The fact, read off `git log --merges --first-parent origin/main`: **merged as PR #59 (`13134cc`, 2026-12-25)**. [`PACKETS.md`](../../PACKETS.md) carries it in this packet's row, and `CLEAN-001` added the rule that keeps it from drifting again — *row status is written by the merge, not by the branch that wrote the row*.
