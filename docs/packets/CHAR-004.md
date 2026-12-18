# TASK PACKET: CHAR-004 — Generic tier: shared base + variation slots

## Packet ID
CHAR-004

## Workstream
Characters / Models (08:74) — owns `packages/content/json/characters/**`.

## Objective
Two generic record files whose `prefab` is one shared base rig plus a closed variation menu, so 06:189's "generic teachers, hall monitors, VP/principal, students … shared skeletons, low-cost reactions" is data rather than prose.

## Owned files / paths
- `packages/content/json/characters/generic_students.json` (new)
- `packages/content/json/characters/generic_authorities.json` (new)
- `docs/packets/CHAR-004.md`, `PACKETS.md`

## No-touch files / paths
- `packages/content/json/characters/roger.json` (CHAR-003 owns it), every schema, `packages/content/src/**`
- `packages/shared/**`, `apps/**`, `packages/render-three/**`, `tools/**`, `assets/**`, `docs/context/**`

## Context docs to read
- Required: `02_CHARACTERS.md` (02:22-34 roster, 02:60-70 appearance, 02:523 model stage)
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:142-196 named cast and 06:189 generic cast, 06:375-400 budgets incl. 06:394 NPC caps)
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:90)
- Planning input: `docs/ws2/05_parameter_schema.md` (variation block), `docs/ws2/00_decisions.md` (Q6)

## Canon references
- 06:189 — generic cast: teachers, hall monitors, VP/principal, students; shared skeletons, low-cost reactions
- 06:195 — the silhouette test is **named-only**; generic records carry no silhouette promise
- D-201 (02:7) — exactly one `playerCharacter: true` pack-wide; every generic record is `false`
- 02:74-91 — generic cast is a backdrop; no interaction or animation needs are promised for it
- 06:394 — 24 / 16 skinned-NPC caps; one shared asset is how those caps are affordable

## Contracts consumed
- `definitions.prefab` (CHAR-002), `definitions.prefabVariation` in particular
- The `char.` kind row in `@rbr2/content` (`prefix: "char"`, envelope key `characters`, one file may carry several records)
- `tools/content-validate` pack rules, including debug-label uniqueness and the one-player rule

## Contracts produced or changed
- **The generic base becomes a real contract:** every generic record's `proportions` and `slots` must be byte-identical to the shared base, because `CHRP-001` emits one glb per `rig`, never per record. The pack test in this packet is what pins it.
- `variation.maxVariants` becomes the number `RNDR-002` caps material clones with (Q6: one record per role + runtime `variantIndex`).
- No schema change, no shared interface, no new prefix.

## Content IDs touched
- New: `char.generic_student`, `char.generic_teacher`, `char.generic_hall_monitor`, `char.generic_principal`
- Debug labels: `GENERIC_STUDENT`, `GENERIC_TEACHER`, `GENERIC_HALL_MONITOR`, `GENERIC_PRINCIPAL` (pack-wide uniqueness grows to 34)
- No `zone.` / `prop.` / `flag.` / `manifest.json` reference is added; no zone spawns a generic character yet.

## Deliverable
- Two files, four records, each `tier: "generic"`, `playerCharacter: false`, `authority` true only for teacher/hall monitor/principal, `modelStage: "placeholder"`.
- Identical `proportions` + `slots` across all four (the shared base), and a `variation` block each: `heightScaleRange` ⊆ [0.85,1.15], `girthRange` ⊆ [0,0.15], `varySlots` ⊆ declared slots − `skin`, `attachSets` drawn from `{hair}`, `{cap}`, `{cap, backpack}`, `maxVariants` 1..16.
- No `morphs` opinions beyond the shared defaults, no `outfits` (canon gives generics none), no animation clips beyond the shared set, no new identity prose.

## Acceptance tests
- **Content validation.** `pnpm content:validate` → 9 files, 0 errors, 1 warning (`item.bottle_rocket`); `kindCounts` carries `char: 5`.
- **Unit (pack).** Four generic records exist with distinct ids and labels; their `proportions` and `slots` arrays are deep-equal across records; `varySlots` ⊆ slots − `skin`; `attachSets` ⊆ declared attachment pieces; `maxVariants` ∈ [1,16]; none sets `playerCharacter`; the one-player rule still finds exactly one claimant (Roger).
- **Regression.** `pnpm test` +cases, `pnpm test:integration` 24/4, `eslint .`, typecheck, `build` chunks unchanged.
- **Manual/smoke: none** — nothing renders and no zone spawns a generic yet.

## Definition of done checklist
- [x] Lint passes — `eslint .`, no diagnostics
- [x] Typecheck passes — `pnpm typecheck` (15 recursive projects, then the root step) and `pnpm typecheck:root`, no `error TS`
- [x] Unit tests added and passing — 5 new cases in `pack.test.ts`, plus 5 existing shipped-pack cases widened to read the generics (996 tests / 45 files)
- [x] Integration tests passing (unchanged: 39 tests / 6 files)
- [x] Content validation passes — **12 files, 316 records, 0 errors, 13 warnings**, `kindCounts` `char: 5` (this packet's own "9 files / 1 warning" was stale; finding F-3)
- [x] Build passes (chunk set unchanged: `rapier-tMBXwmGl.js` 4,336.73 kB + `index-BABwwBF5.js` 822.60 kB)
- [x] Container build passes — n/a
- [x] Playwright smoke passes — n/a
- [x] Debug labels added — four new labels, format and uniqueness asserted; pack-wide label count 30 → **34**, exactly the arithmetic in "Content IDs touched"
- [x] Docs updated (packet + tracker; context docs via CCR-2 only, filed below, not applied)
- [x] Smoke screenshot/video — n/a, nothing renders and no zone spawns a generic
- [x] No-touch paths untouched — one contradiction in this packet's own text, resolved under finding F-2
- [x] No new canon invented — `role` restates 02:30-34's Role column, ages stay absent, no streets or names are invented; every number below cites a line or is called a placeholder


## Scope budget
1.5 h. Two data files, ~8 assertions.

## Notes / open questions
- **Dependencies.** CHAR-002 (Batch B). Feeds CHRP-002 (generic glb) and CHRP-003.
- **CCR-2** (06: name the generic variant menu — `heightScaleRange`, `girthRange`, `varySlots`, `attachSets`, `maxVariants`) goes in the PR body. **XWR-1** (`variantIndex` in the renderer state channel) is filed, not applied.
- Two files, not seven per-character files: 07:269-276 lists `generic_authorities.json` and `generic_students.json` as *file* names, and one shared base is cheaper to validate.

## Status

**IN REVIEW** on `task/CHAR-004-generic-tier-shared-base`, branched from `main` at `ddae2b5` (CHRP-002's
merge). Three shipped files move — two new record files
(`packages/content/json/characters/generic_authorities.json`
with three records, `generic_students.json` with one) and `tools/content-validate/src/pack.test.ts`, where
five new cases pin the tier and five existing shipped-pack cases had to be widened to read it at all (file
count, `kindCounts`, the one-player/authority rule, the debug-label count, the prefab-coverage loop — see
finding F-2 for why a `tools/**` path is in a data packet's diff at all). The remaining two files in the diff
are this write-up and this packet's `PACKETS.md` row. No schema, no interface, no code,
no `.glb` committed, no new prefix, and `modelStage` reads `placeholder` on all four records.

The packet's premise held without touching the converter: `charpipe` compiles the whole generic tier to
**one** asset. Measured on this branch —

```
rbr2-charpipe --pack packages/content/json --out /tmp/charout --json
recordsFound 5 → built 2, nodes 40, 968 triangles, 64,844 bytes, exit 0, no issues
  char.generic_hall_monitor  generic_hall_monitor_body_base.glb  20 nodes  484 tris  32,396 B
  char.roger                 roger_body_base.glb                 20 nodes  484 tris  32,448 B
  shared: generic_principal → generic_hall_monitor
          generic_student  → generic_hall_monitor
          generic_teacher  → generic_hall_monitor
```

Four generic records, one 20-node body, and the file is owned by the lowest content id — the rule
`tools/charpipe/src/validate.ts:182-225` (`resolveGenericBases`) already enforces, and the reason
`proportions` + `slots` are byte-identical here rather than merely similar.

## Packet table — every number to the line it comes from

Canon describes this cast in one three-line block (`06:191-193`) and a roster row each (`02:30-34`); it never
gives a measurement, a colour or a wardrobe item for any of them. So the shared body is built from the one
number the record owns — `stance`, whose capsule is `2 × (0.5 + 0.35) = 1.70 m` tip-to-tip and 0.70 m across —
and everything the corpus is silent about is marked a **labelled placeholder** so nobody later mistakes it
for canon. `02:35`'s ASSUMPTION row is what lets all four carry `species: "human"` without a per-record note.

### The shared body — `proportions`, identical in all four records

| Key | Value | Where it comes from |
| --- | --- | --- |
| `heightMetres` | 1.68 | **Labelled placeholder.** 02:30-34's age column reads TODO for every row (and "Teen" for the students), so no canon line states a height. Anchor: the shared capsule's 1.70 m tip-to-tip minus 0.02 m of headroom, so the tallest generic variant is still inside the collider the physics body sweeps. Adults vary ±0.10 around it (`heightScaleRange`), the crowd ±0.10 below it. |
| `headRadiusMetres` | 0.16 | Chin-to-crown 0.32 m = 19% of height against a human ~13%: `06:192` asks for role read "at a glance" and `06:84`'s pillar is "readable at speed — characters, props, authorities … must read instantly during chases", so the head is a block, not a detail. Kept below `legLowerMetres` (0.42) — the same `05:28` check CHAR-003 wrote for Roger, asserted for all four records. |
| `torsoHeightMetres` | 0.50 | Shoulder line to hip line = 30% of height, human-normal. The generic tier has no silhouette promise (`06:195` makes the readability rule named-only), so nothing here is exaggerated; role read has to come from the variation menu, which is what `06:192` actually asks for. |
| `torsoDepthMetres` | 0.24 | **Labelled placeholder** — human-normal chest depth against the 0.70 m collider width; deliberately outside the height sum, as `char.schema.json` allows. |
| `shoulderWidthMetres` | 0.42 | Human-normal. Half of it (0.21) plus arm girth (0.065) = 0.275 ≤ the stance radius 0.35, so arms at rest stay inside the collider — asserted for all four. |
| `hipWidthMetres` | 0.32 | Human-normal, narrower than the shoulders. 0.16 + 0.045 = 0.205 ≤ 0.35. |
| `legUpperMetres` | 0.44 | Human-normal thigh, longer than the shin, so the knee sits where a human's does. Nothing in 06 asks for a stylised leg on a background body. |
| `legLowerMetres` | 0.42 | Legs sum to 0.86 = 51% of height; with torso 0.50 and head 0.32 the stack lands on 1.68 exactly, so `char.schema.json`'s height-consistency rule is satisfied without leaning on its ±10% window. |
| `armUpperMetres` | 0.30 | Human-normal. `06:150`'s long-arms rule is Roger's, not the tier's. |
| `armLowerMetres` | 0.28 | Human-normal; at rest a hand hangs from the shoulder line (0.86 + 0.50 = 1.36) down 0.58 and stops above the knee, as a human's does. |
| `armRadiusMetres` | 0.065 | Human-normal, and deliberately *not* the 1.6× arm-to-leg ratio CHAR-003 asserts for Roger — that ratio is a canon promise about one orangutan, and copying it here would make every teacher look like Roger's cousin. |
| `legRadiusMetres` | 0.045 | Human-normal shin; the denominator the capsule-fit check above uses. |
| `footLengthMetres` | 0.26 | **Labelled placeholder** — no document mentions any generic's feet. Inside the collider footprint: 0.26 ≤ 0.35. |
| `bellyMetres` | 0 | Girth is a dial, not a body: `06:189`-193's variation menu is where the tier's girth lives, so the shared body starts at rest (`girthRange` 0 → 0.15 / 0.10 per role). Asserted at 0 for all four. |

Height consistency: `0.44 + 0.42 + 0.50 + 2 × 0.16 = 1.68 = heightMetres` — exact, so ±5% is not being leaned
on, and the neck gap (`1.68 − 0.86 − 0.50 − 0.32`) is 0.00 m against `builder.ts`'s 0.12 m ceiling.

### The shared body — `slots`, `attachments`, `stance`, clips

Six slots, all greys, because `06` gives this cast no appearance at all and a generic must not be able to
out-cost a named one. `pack.test.ts` asserts the six names *and* that every colour is a grey (max channel −
min channel < 0.02), so the first saturated hex anyone adds to this tier fails a test rather than a review.

| Slot | Colour | Where it comes from |
| --- | --- | --- |
| `skin` | `#9A9A9A` | **Labelled placeholder.** `02:35` makes every generic human; no canon line gives any generic a skin, and skin is excluded from `varySlots` (the schema's own rule) — so this grey is the tier's stand-in, not a choice about anyone's appearance. Filed as CCR-2. |
| `hair` | `#4F4F4F` | `06:189`-style hair variation is a generic-tier dial: `hair` is in every record's `varySlots`, so the value is a mid-grey starting point the runtime recolours. |
| `jersey` | `#7C7C7C` | **Labelled placeholder.** `06:191` names the roles, never their clothes. Mid-grey because the slot is a `varySlots` member; the vocabulary word `jersey` is `definitions.prefab`'s, not this packet's invention. |
| `cap` | `#3C3C3C` | Dark grey, because a cap is one of `docs/ws2/05`'s three published attachment sets and the only headwear the menu can dress. |
| `shoe` | `#2B2B2B` | **Labelled placeholder**, same reasoning as `skin`; it is a `varySlots` member so variants may part with it. |
| `backpack` | `#5E5E5E` | Declared because the crowd needs it: `06` never says students carry backpacks, but `docs/ws2/05`'s published `attachSets` include `{cap, backpack}` and the crowd is the only role that menu can plausibly dress. Grey so it cannot read as Roger's carried item (`06:149`). |

`attachments` — three pieces, all `visible: false`: `hair@head@top`, `cap@head@top`, `backpack@torso@back`.
Nothing is worn at rest because the pack ships no default outfit for this tier (there is no wardrobe to be
dressed in); the menu's `attachSets` are what put a piece on a variant at runtime. The three are identical in
all four records — see F-4 for why that is load-bearing rather than tidy.

`stance` — capsule radius 0.35 m, half-height 0.50 m, mass 1.8 kg. The radius and mass are Roger's stance
values (`char.roger.stance`), reused so the tier's collider is the campus's standard human-scale one;
half-height is 0.50 rather than his 0.60 because his body is 1.9 m and this one is 1.68 m. All four records
carry the same stance, and `pack.test.ts` compares them as JSON so a divergent capsule fails.

`movementSet` `["walk", "run"]` and three clips (`idle`, `walk`, `run`, all looping) — the core CHAR-003
calls "the set every biped NPC needs". `06:193` asks the crowd for "low-cost reactions" and names none of
them; `02` names none either, so no reaction clip is invented here (Deliberately-not-done, and the open item
below). `morphs` is absent entirely: the four defaults stay at rest, and stating them would be four records
re-stating a default.

### The four variation menus — where the roles actually differ

`06:192`'s "distinguishable by role at a glance" has to be bought from the menu, since the body is shared by
construction. Bounds are this packet's Deliverable section (`heightScaleRange` ⊆ [0.85, 1.15], `girthRange` ⊆
[0, 0.15], `attachSets` ⊆ {`{hair}`, `{cap}`, `{cap, backpack}`}, `maxVariants` 1..16); `docs/ws2/05`'s
`variation` block publishes the shape and the three legal sets.

Two shape rules here come from `docs/ws2/05:62-69`'s tier matrix rather than from this packet, and the pack
test enforces both sides of each: `morphs` is *omitted* (matrix: "omitted or all-zero"), `attachments` are
*catalog only, all hidden*, `outfits` are *forbidden* for a generic — and `variation` is *required*, which is
why the four menus exist at all. The one place this tier departs from 05's example is `varySlots`: the example
names `jersey, jumpsuit, shoe`, but `jumpsuit` is a slot this tier has no reason to declare (it is Roger's
garment, `06:147`), so the third dial is `hair` — which the `{hair}` attach set needs a material for anyway.

| Record | `heightScaleRange` | `girthRange` | `varySlots` | `attachSets` | `maxVariants` | Why these numbers |
| --- | --- | --- | --- | --- | --- | --- |
| `char.generic_teacher` | [0.95, 1.10] | [0, 0.15] | hair, jersey, shoe | `{hair}` | 6 | `02:30` "Hallway/classroom authority". Adults, so they start above the crowd's floor; no cap, because a cap is patrol-and-crowd kit in this pack's vocabulary. 6 is a classroom-sized cast — `02` never counts teachers. |
| `char.generic_hall_monitor` | [0.95, 1.10] | [0, 0.15] | hair, jersey, shoe | `{hair}`, `{cap}` | 6 | `02:31` "Hallway patrol authority under Mrs. Fortuna" (`D-210` keeps the monitors generic while she is named). The only authority the cap set dresses — `06:187` gives *her* the vest/clipboard kit and the monitors are "around her". Lowest id of the four, so this record owns the shared `.glb`. |
| `char.generic_principal` | [0.95, 1.10] | [0, 0.15] | hair, jersey, shoe | `{hair}` | **2** | `02:32` and `02:33` are the same Role column, and `06:191` files them as one line, "VP/principal" — so two offices are two variants of one record (F-1). The main office is not a crowd: 2 is exactly the count those two rows justify. |
| `char.generic_student` | [0.85, 1.05] | [0, 0.10] | hair, jersey, shoe | `{hair}`, `{cap}`, `{cap, backpack}` | **12** | `02:34` "Ambient crowd, reactions", age "Teen" — the only row whose age column is not TODO, which is what puts its height band below the staff's. Widest menu because it is the only role that can approach `06:386`'s 24-animated-NPCs-per-zone cap, and the backpack is the crowd's one readable prop. |

`maxVariants` is RNDR-002's material-clone ceiling (`docs/ws2/00` Q6: one record per role plus a runtime
`variantIndex`), so the four menus sum to 26 cloneable looks against a 24-per-zone cap — the crowd's 12 is
the only line that could get close, which is the point of giving it the widest menu and the shortest girth
band.

## Fields the tier deliberately does not carry

| Field | Absent because |
| --- | --- |
| `ageYears` | `02:30-33` read TODO and `02:34` reads "Teen"; a teen band is a range, not a year, and `char.schema.json` wants a number. |
| `silhouette` | `06:195`'s readability rule is **named-only** ("Every named character must pass a black-silhouette readability test"). A generic with a silhouette promise would be a promise canon did not make. |
| `colorIdentity` | `06` gives this cast no palette; per-variant colour is runtime (`docs/ws2/00` Q6), and this packet's Notes already say the shared base is "a proportion + slot identity, not a look". |
| `outfits` | `docs/ws2/05:68` — `outfits` are *forbidden* for a generic. |
| `morphs` | `docs/ws2/05:66` — omitted is legal; four records re-stating four zeros is four chances to diverge. |
| `authority` on the student | `02:34`'s Authority column reads "No"; the three staff rows read "Yes". |
| reaction clips | `06:193` asks for them and names none. See Deliberately-not-done. |

## Verification (measured on this branch)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass — `eslint .`, no diagnostics |
| Typecheck | `pnpm typecheck` | pass — 15 recursive projects + the root `tsconfig.tests.json` step, `tsc --noEmit`, no `error TS` |
| Typecheck (root) | `pnpm typecheck:root` | pass — `tsconfig.tests.json`, no diagnostics |
| Unit | `pnpm test` | pass — **996** tests / 45 files (`main` at 991; this packet adds 5, and widens 5 existing shipped-pack cases in place) |
| Integration | `pnpm test:integration` | pass — 39 tests / 6 files, untouched |
| Content | `pnpm content:validate` | pass — **12 files, 316 records, 0 errors, 13 warnings**, `kinds — chars: 5`, 7 schemas |
| Converter | `rbr2-charpipe --pack packages/content/json --out /tmp/charout --json` | pass — 5 records in, **2 assets** out, 3 generics reported `shared` into `char.generic_hall_monitor`, exit 0, no issues |
| Build | `pnpm build` | pass — `rapier-tMBXwmGl.js` 4,336.73 kB + `index-BABwwBF5.js` 822.60 kB, chunk names identical to CHAR-003's row |
| Assets / Container / e2e | | skip — nothing under `assets/**`, `deploy/**`, `apps/**` or the runtime loop moved; committed `.glb`s are CHRP-003's |

Three rows carry the real assertions. The content row's warning count is **still 13** — PRNK-001's ledgered
`cue.` / `vfx.` / `bark.` edges plus CORE-005's locker edge — which is what "this packet authored no dangling
reference" looks like here, and its `chars: 5` is the `kindCounts` figure the Acceptance section asks for. The
charpipe row is this packet's premise measured rather than asserted: four generic records, one `.glb`. And the
build row's chunk *names* are unchanged, which is what "data plus a test file, nothing entered the bundle"
looks like.

## Findings

**F-1 — the packet says "four records" and canon's roster has five generic rows; the fold is the honest read.**
`02:32` (Vice Principal) and `02:33` (Principal) carry the *identical* Role column, "Main-office authority", and
`06:191` files them as a single line, "VP/principal". In a tier whose whole rule is that a role is a record and
an individual is a variant, two offices sharing a role string are two variants of one record — which is how the
four ids and four debug labels under "Content IDs touched" stay four, and why `char.generic_principal` carries
`maxVariants: 2`. The alternative (a fifth record, `char.generic_vice_principal`) would have been a second
record with a byte-identical body, and `resolveGenericBases` would then make it share the *same* `.glb` anyway:
five records, four roles. If the human wants the offices separable at the record level, the change is one record
plus `maxVariants: 1`, and nothing in the shared body moves.

**F-2 — the packet contradicts itself about `tools/**`, and the diff follows the acceptance test.**
"No-touch files" (line 19) lists `tools/**`, while "Acceptance tests" (line 56) requires pack-level assertions,
which can only live in `tools/content-validate/src/pack.test.ts` — the file CHAR-002 owns and the only place in
the repo that reads the shipped pack. Same contradiction CHAR-003 recorded as its F-2, same resolution: the
assertion wins. The touch is one test file; `tools/charpipe/**`, `tools/ci/**` and every non-test file under
`tools/` are absent from `git diff --name-only`, as are all schemas, `packages/content/src/**` and `roger.json`.

**F-3 — three of this packet's acceptance numbers were stale before anyone claimed the packet.**
"9 files, 0 errors, 1 warning (`item.bottle_rocket`)" → the pack is **12 files / 316 records / 0 errors / 13
warnings**, and the one-warning figure predates PRNK-001's ledgered audio/vfx edges. "`test:integration` 24/4" →
**39/6**. Canon citations drifted: the generic-cast block is `06:191-193` (the packet cites `06:189`, which is
its heading line), the NPC caps are `06:386` (the packet cites `06:394`), and `02:22-34` is only right as a
range — the generic rows are `02:30-34`. The claims that were current stayed current: the four content ids and
four debug labels match what shipped, `kindCounts` reports `char: 5`, and pack-wide label uniqueness landed on
exactly the 34 the packet predicted.

**F-4 — `genericBaseKey` ignores `attachments`, and this is the one place the shared body can rot silently.**
`tools/charpipe/src/builder.ts:1134` (`genericBaseKey` — `rig` + the 14 proportions + the slot table, nothing
else) and `resolveGenericBases` (`validate.ts:196-225`) then refuse a second generic base — so proportions
and slots cannot drift. But the three attachment nodes are baked into that single `.glb`, so two generics with
*different* `attachments` would share one body file that fits only one of them, and the converter would call
that clean. Nothing in the tooling catches it; the pack test does. `sharedBaseKey()` in `pack.test.ts` therefore
hashes `version`, `tier`, `rig`, `proportions`, `slots` **and `attachments`** — a deliberately stricter key than
the converter's, and the reason this packet's central assertion is "one distinct key across four records" rather
than "each record is valid". Related: `validate.ts:190` and `builder.ts:1134`'s own docstring both cite **`06:81`**
for the one-body rule; on the current corpus that line is prose about cutscene panels. The rule is `06:193`
("shared skeletons"), and the pillar they may have meant is `06:84`. Both files are `tools/charpipe/**` —
no-touch here — so it is reported, not edited.

**F-5 — the validator's record count moved 242 → 316 and it is this packet's doing, benignly.**
`recordsIn` (`tools/content-validate/src/validate.ts:202-213`) counts every nested object in a file, not every
prefab, so a record's proportions, stance, variation block and its slots / attachments / clip items each count
as a "record". Measured with that function: each generic prefab contributes exactly **18** entries and each file
envelope contributes 1, and 4 × 18 + 2 = **74**, which is the observed delta to the letter. The number that means
something is `kindCounts`, and it reads `char: 5`; the pack test additionally pins the file list and the
debug-label total (34), so a dropped record fails a test rather than quietly lowering a total.

## Deliberately not done here

- **No reaction clips.** `06:193` asks the crowd for "low-cost reactions" and neither `06` nor `02` names one.
  Inventing `react_startled` / `react_point` would be new canon, which the DoD forbids. The shared set is
  therefore `idle` / `walk` / `run` only, and the naming is left as an open item for whoever owns crowd
  behaviour: one clip name per reaction, added to all four records at once so the tier stays one clip table.
- **No `charpipe` fixture.** The packet budgets 2 h "if the shared-`.glb` assumption needs a `charpipe` fixture
  to prove it". It did not: `resolveGenericBases` already makes a second generic base an error, the pack test now
  pins the identity the converter keys on, and the CLI run above is the end-to-end proof. Adding a fixture would
  have meant editing `tools/charpipe/**`, which is no-touch twice over (line 19, and CHRP-002 owns that tool).
  CHRP-003 is where these records get committed `.glb`s.
- **No spawn placement.** `07` puts generic crowds in zone packets, and the last assertion in the new block
  checks that no file outside `characters/**` mentions a `char.generic_` id — so this packet cannot smuggle a
  crowd into a zone.
- **No colour.** The six slot values are greys and the grey-ness is asserted. Giving the cast a palette is
  DSGN-001's; `modelStage` stays `placeholder` for the reason CHAR-003 gives (02:523, and Q11's promotion packet).
- **`variants` are not enumerated.** Runtime picks them (Q6's `variantIndex`); a record publishes the menu, not
  the roster. **XWR-1** (`variantIndex` in `ARCH-003`'s `visualState` channel) stays filed and unapplied.

## Context change requests (filed here and in the PR body; `docs/context/**` untouched)

- **CCR-2 · `06_AUDIO_AND_VISUAL_STYLE.md` · the generic-cast block (06:191-193).** Give each generic role at
  least one named visual attribute — a garment, an accessory, a colour family — and name the reaction set the
  crowd is allowed to play. *Why:* `06:192` demands the roles be "visually distinguishable at a glance" and then
  supplies no attribute that distinguishes them, so this packet had to derive the menus from
  `docs/ws2/05:48-58`'s budget-shaped example (`heightScaleRange`, `girthRange`, `varySlots`, `attachSets`,
  `maxVariants`) and the only role-level cues it could ship honestly are a cap on the hall monitors and a
  backpack on the crowd. That is a budget answer, not an art answer, and DSGN-001 will want to overwrite it.
  Related half-line: `06:193`'s "low-cost reactions" has no named reaction anywhere in the corpus, which is the
  single Deliverable line here that could not be filled without inventing.
- **CCR-2b · `02_CHARACTERS.md` · the roster's Age column (02:30-33).** Fill the TODO ages, or mark the generic
  rows "ageless — a role, not a person". *Why:* `ageYears` is a typed field a record cannot leave blank and
  canon cannot fill, so all four records omit it and the omission is asserted, so nobody fills it with a guess
  later.

## Open questions from the packet, answered

1. *"Dependencies: CHAR-002 (Batch B). Feeds CHRP-002 (generic glb) and CHRP-003."* CHRP-002 already merged the
   enforcement this packet needed — `resolveGenericBases` makes a second generic base an error, so the one-body
   rule is now guarded from both ends (converter and pack test). CHRP-003 inherits five records that build to two
   assets: 968 triangles and 64,844 bytes total, of which the shared generic body is 484 and 32,396.
2. *"Two files, not seven per-character files."* Confirmed against `07:275-276`, which lists both names; the
   envelope key is `characters` and both files carry multiple records, as `@rbr2/content`'s `char.` row allows.
3. *"The shared base is a proportion + slot identity, not a look."* Held, and hardened — but see F-4 for the one
   field (`attachments`) the converter leaves out of that identity and this packet's test puts back in.




- The shared base is a **proportion + slot** identity, not a look: per-variant colour is runtime, so do not bake six palettes into the record.