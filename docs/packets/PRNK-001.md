# TASK PACKET: PRNK-001 — Five-stage prank executor + `prank.pull_my_finger` + `prank.fire_alarm`

## Packet ID

PRNK-001

## Workstream

Systems / Gameplay (08:70-77 — owns `packages/game-core/src/pranks/**`; scope "prank framework,
five-stage executor").

This packet borrows three paths from workstream 7 (Content / Map) under the 08:82 overlap rule, for
the reason CHAR-001 gave for the same three: the prank records cannot ship *schema-covered* without
them. `packages/content/src/index.ts` already declares the `prank` kind (`dir: json/pranks`,
`prefix: "prank"`) with `schema: null`, and `validate.ts` turns a pack that uses a schema-less prefix
into a "no content schema registered" warning, which CONTENT-001 note 7 rules is never a pass. The
borrowed paths: `packages/content/schemas/prank.schema.json` (new), the `prank` row of
`packages/content/src/index.ts` (one field: `schema: null` → `"prank.schema.json"`), and
`packages/content/src/index.test.ts` (its two schema-coverage invariants enumerate covered kinds by
file name). The file is named for the **content-id prefix**, not the kind — `schemas.ts` /
`validate.ts` derive a schema's kind from the file-name stem and match it against `prank.` — so
`prank.schema.json` is the only spelling that can match (Notes 2). `tools/content-validate/**` is
claimed the way CONTENT-001, CONTENT-002 and CHAR-001 claimed it. The borrowed paths are repeated in
the XWR section for the human's sign-off.

## Objective

Turn 04's two Must pranks into data the engine can run, and give the engine the executor that runs
them. `packages/content/json/pranks/` gains `pull_my_finger.json` (04:77-100, transcribed field for
field) and `fire_alarm.json` (04:145-159); the `prank.` prefix gains its schema;
`packages/game-core/src/pranks/` gains the definition parser and the D-402 five-stage state machine
(04:24 `interact → setup → trigger → effect → react`; 04:34 "Do not collapse them into one
function"). Heat and score reach the executor only through injected ports, so this packet imports
neither system (07:187).

## Owned files / paths

- `packages/content/json/pranks/{pull_my_finger,fire_alarm}.json` — new; the two records, authored to
  04:77-100 and 04:145-159 (D-425 keeps the other three out).
- `packages/content/schemas/prank.schema.json` — new; draft-07 schema for the `prank.` prefix
  (borrowed path — Notes 2).
- `packages/content/src/index.ts` — the `prank` row's `schema: null` → `"prank.schema.json"`, plus the
  comment recording why the `zone.` strings are matcher patterns and not refs (borrowed path).
- `packages/content/src/index.test.ts` — the two schema-coverage invariants the new row moves
  (covered kinds four → five) (borrowed path).
- `tools/content-validate/src/validate.ts` — pass 4 widened from "top-level strings and string arrays
  whose prefix `@rbr2/shared` knows" to "every string a record carries that is a well-formed content
  id", so a `npcReactionIds` reference nested in a priority map is no longer invisible. `hooks` stays
  exempt (05:273-279); container fields are skipped so a reference is attributed to the record that
  makes it; one (record, field, target) reports once.
- `tools/content-validate/src/{pack,schemas}.test.ts` — the prank pending-reference ledger (13
  warnings), the zone-matcher debt tests, and the `prank.schema.json` coverage describes.
- `packages/game-core/src/pranks/definition.ts` + `.test.ts` — new; the loader gate over 04:41-72's
  field list, plus the two tier-derived tables the records leave out: `PRANK_NOISE_PRIORITY` (D-306,
  owned here because `authorities/tuning.ts:53` hands the scale to PRNK packets) and
  `HEAT_DELTA_BY_TIER` (D-409). Zone matchers (`ZONE_MATCHER_PATTERN`, `zoneListAllows`,
  `zoneAllowsPrank`) live here because the schema and the executor both read them.
- `packages/game-core/src/pranks/executor.ts` + `.test.ts` — new; `createPrankExecutor`, one
  `FixedLoopSystem` that runs one prank at a time, one stage per tick, emitting `prank.triggered`,
  `prank.effect`, `prank.reacted` and `score.awarded`, and pushing heat through
  `PrankHeatPort.addHeat(delta, "prank.fire_alarm:react")`.
- `packages/game-core/src/index.ts` — the package surface for the above, in the file's existing
  per-subsystem block style.
- `docs/packets/PRNK-001.md` — this file (Notes 11).
- `PACKETS.md` — tracker bookkeeping (the convention since ARCH-002).

No `packages/shared/**`, `apps/web/**`, `packages/render-three/**`, `packages/physics-rapier/**` or
`docs/context/**` path is written.

## No-touch files / paths

- `packages/shared/src/{ids.ts,events.ts}` — `PrankStage`, the three prank event payloads and the id
  grammar are the contract this packet implements. `prank.` is already in `CONTENT_ID_PREFIXES`, so
  no shared change is needed (D-813).
- `packages/game-core/src/core/heat.ts` — D-302's accumulator is CORE-001's; `addHeat` arrives
  structurally, the system is not imported.
- `packages/game-core/src/authorities/**` — `tuning.ts` only multiplies the `noisePriority` it is
  handed by `suspicionNoisePerPriority`.
- `packages/content/json/{zones,props,world_flags,characters}` and `manifest.json` — no zone, prop or
  flag is added to satisfy a prank reference; that is Notes 4's debt, not this packet's content.
- `packages/content/schemas/{zone,prop,char,flag,manifest}.schema.json` — unchanged.
- `apps/web/src/boot.ts` — the executor is not wired into the runtime; CONTENT-002's XWR-1 (the
  boot-side content load) is the blocker and is not re-filed here.
- `eslint.config.js`, root `tsconfig*.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.github/**`,
  `test/**`, `deploy/**`, `docs/context/**`, every other workstream package.

## Context docs to read

- Required (08:358 Systems row): 03_CORE_LOOP.md, 04_PRANKS_AND_STUNTS.md, 08_AGENT_WORKFLOW.md.
- Also read: 01_CANON_WORLD.md (D-104 verb set), 05_CONTENT_AND_SCHOOL_MAP.md (05:273-285 hooks and
  the reference rules, 05:356 the `prank` kind's field list), 07_TECH_ARCHITECTURE.md (07:187 heat is
  CORE-001's; 07:298-301 the cross-reference pass; `game-core` dependency rules),
  09_ACCEPTANCE_AND_RISKS.md.

## Canon references

- **D-401** (04:7) — "Pranks are hybrid implementations: data-authored definitions plus code hooks for
  complex sequences." Records + a parser + one executor, not three bespoke prank classes.
- **D-402** (04:8), **04:24**, **04:34**, **04:71** — five fixed stages as distinct state transitions,
  never collapsed; `flow` is fixed for v0.1.
- **04:41-72** — "Prank data schema v0.3": the field list the schema and `parsePrankDefinition`
  implement, including `cooldownSeconds ≥ 0` and `points.{base,style,chain}`.
- **04:77-100** — Pull My Finger: `tier: "low"` (04:80), `triggerVerb: "offer_finger"` (04:81),
  "Zones: Anywhere" (04:83) hence an empty `allowedZones`, `authorityIdentifiable: true` (04:84 "Yes
  if watched"), heat with a tier and no number (04:85), cooldown "none by default" (04:87) → 0, the
  setup beat "Roger extends finger toward target" (04:89), cartoon fart SFX + cloud puff VFX (04:91),
  students laugh (04:97), and 04:100's "canonically non-miss" note.
- **04:145-159** — Fire Alarm: `tier: "high"` (04:148), `triggerVerb: "pull"` (04:149), "Zones:
  Hallways" (04:150), `authorityIdentifiable: false` (04:151 "unless seen pulling"), "Heat: High;
  school-wide event" (04:152) with the delta 2 the schema example authors (04:52), "High base; bonus
  for escaping the scene without being identified" (04:153) with the 150 from 04:53, cooldown "30
  seconds (per prop)" (04:154), and the four stage beats 04:156-159 give in prose.
- **D-306** — the noise ordering (fire alarms highest, farts next, floor waxer lowest); **D-409** —
  low/medium/high tiers carry heat, numeric deltas layered on later; **D-425** (04:31) — Fire Alarm
  and Pull My Finger are the two Must pranks for v0.1, which is why exactly two records ship.
- **04:326** — "Keep the scorer decoupled from the prank execution; pranks emit score events."
- **D-310** — pausing must always work; the executor reads the same pause flag `core/fixed-loop`
  publishes and freezes the stage clock.

## Contracts consumed

- `@rbr2/shared`: `PrankId`, `PrankStage`, `ZoneId`, `PropId`, `CharacterId`, `EntityId`, `Vector3`,
  the `prank.triggered` / `prank.effect` / `prank.reacted` / `score.awarded` payloads in
  `GameEventMap`, and `isContentId` / `contentIdPrefixOf` / `CONTENT_ID_PREFIXES`.
- `@rbr2/content`: the `prank` kind row and the schema-shipping loader surface.
- `../core/fixed-loop` (`FixedLoopSystem`) and `../core/event-bus` (`GameEventBus`).

## Contracts produced or changed

- Content ids introduced: **`prank.pull_my_finger`**, **`prank.fire_alarm`**. No new prefix, so no
  shared change (08:84).
- New content directory in the pack: `packages/content/json/pranks/` (the pack goes 7 content files
  → 9, six kinds → seven).
- `@rbr2/game-core` surface added: `parsePrankDefinition`, `PrankDefinition`, `PrankTierName`,
  `PrankHeatCost`, `PrankPoints`, `PRANK_STAGES`, `PRANK_TIERS`, `PRANK_NOISE_PRIORITY`,
  `HEAT_DELTA_BY_TIER`, `heatDeltaFor`, `noisePriorityFor`, `ZONE_MATCHER_PATTERN`, `isZoneMatcher`,
  `zoneListAllows`, `zoneAllowsPrank`, `createPrankExecutor`, `PrankExecutor`, `PrankExecutorOptions`,
  `PrankHeatPort`, `PrankScorePort`, `PrankRefusal`, `PrankRun`, `PrankStartRequest`,
  `PrankStartResult`.
- No `packages/shared/**` interface changed.

## Content IDs touched

- Produced: `prank.pull_my_finger` (its `allowedTargets: ["generic_student"]` is a target *type*, not a
  content id — canon's table for this prank, 04:79-87, carries no valid-targets row, the non-authority
  rule comes from 04:117's hybrid-flow clause and 08's slice criterion, and no `npc.*` record exists in
  the pack to name instead; one value is narrower than 04:92-97's own reactor list, which is CCR-2's
  subject), and `prank.fire_alarm`.
- Referenced but unowned, left as pack warnings rather than invented records: `bark.student_laugh`,
  `bark.student_panic`, `cue.cartoon_fart`, `cue.alarm_ring`, `cue.fire_bell_loop`,
  `cue.fire_alarm_pull`, `vfx.stink_cloud`, `vfx.steam_burst` (Notes 4).
- Zone matcher, checked as a matcher shape and deliberately not as a ref: `zone.hallway*` (Fire
  Alarm's only entry, and it matches the shipped `zone.hallway_north_1`). 04:50's example also lists a
  classroom-exit matcher; neither record authors one, because 04:150 scopes this prank to hallways
  (Notes 5).

## Deliverable

Two prank records, the `prank.` schema, the content-kind wiring, the definition parser and five-stage
executor with their suites, the widened cross-reference pass, the game-core barrel, this packet, and
the tracker row. No assets, no runtime wiring, no new interactable to label.

## Acceptance tests

- Unit — `packages/game-core/src/pranks/definition.test.ts`: both records parse from the shipped JSON;
  the two tier tables; every rejection path of 04:41-72 (foreign field, bad id grammar, negative
  cooldown, malformed `heat`, bare-token vs content-id step shapes, unknown stage).
  `executor.test.ts`: stage order and one stage per tick, one prank at a time, the five refusals
  (`not_in_range`, `already_active`, `cooldown`, `wrong_verb`, `zone_not_allowed`), the four event
  payloads and their positions, heat on the React stage only, pause freezing the clock, `stop()`
  silence, `lastTriggerAt`. Sizes as last measured: 42 and 44.
- Content validation — `tools/content-validate`: `schemas.test.ts` must resolve the `prank.` prefix to
  `prank.schema.json` and cover a minimal Pull My Finger record, a full Fire Alarm record, the fixed
  stage order, the tier enum, the `heat` pair rule, zone matchers, step shapes and the rejection cases;
  `pack.test.ts` must parse both files, list both ids, account for all 13 pending-reference warnings,
  and stay quiet about the two zone matchers.
- Integration — none new: nothing is wired into `apps/web` yet (XWR-2).
- Manual/smoke — none; SMOKE-001 is the first packet to trigger a prank through the boot.

## Definition of done checklist

- [ ] Lint — **not run where these fixes were authored (the sandbox has no Node runtime); run
      `pnpm lint`.**
- [ ] Typecheck — **not run; `pnpm -r typecheck`.**
- [x] Unit tests written, and the four defects that made the last recorded run red are fixed
      (Notes 9) — **execution pending `pnpm test`.**
- [ ] Integration tests — n/a (no runtime wiring).
- [ ] Content validation — **not run; `pnpm content:validate` must exit 0 carrying exactly the
      thirteen Notes-4 warnings.**
- [ ] Build — **not run.**
- [ ] Container build — n/a.
- [ ] Playwright smoke — n/a (SMOKE-001).
- [x] Debug labels: there is no new interactable or entity to label, and `prank.schema.json` has no
      `debugLabel` property (04:41-72's field list does not carry one), so the pack's label-uniqueness
      invariant — which covers zones, props, flags and characters, not pranks — is unchanged.
- [x] No new content id is coined here except `prank.pull_my_finger` and `prank.fire_alarm`
      (`pack.test.ts`'s manifest guard); the eight cue/vfx/bark ids the records name stay unregistered
      and warned about (Notes 4).
- [ ] Docs updated via change request only — CCR-1, CCR-2.
- [x] No new canon invented: every stage, verb, number and reaction id in both records traces to
      04:77-100 or 04:145-159.

## Scope budget

Two to three hours of agent work for the executor + records + schema, and roughly an hour of
close-out for the red-test triage in Notes 9. The wide surfaces (`validate.ts`'s pass 4,
`pack.test.ts`'s debt ledger) grew because the schema is *strict*, not because of the executor.

## Notes / open questions

1. **`$schema` in a shipped content schema is the meta-schema URI, not the file's own `$id`.**
   `tools/content-validate/src/schemas.ts:67` builds its draft-07 validator with `{ schemaId: "id" }`,
   so a shipped schema's `$schema` is read as *its* id and dereferenced when the schema compiles.
   `prank.schema.json` first shipped `"$schema": "prank.schema.json"`, which ajv then looked up as a
   schema named `prank.schema.json` — one "no schema with key or ref" compile error per validation of
   any prank record. That character-level mistake accounted for eight of the ten red `pack.test.ts`
   assertions: a failed compile returns zero errors, so the record-level tests found either nothing or
   twice as much as expected. It also tripped the "every schema's `$schema` is the draft-07
   meta-schema" invariant. The other four schemas all carry the URI; `prank.` now matches.
2. **The file is named for the prefix, not the kind** (`prank.schema.json`, like CHAR-001's
   `char.schema.json`), because `loadSchemas` keys `byKind` on `ContentKind` while prefix coverage is
   matched on the file stem — a `prank`-stemmed file would register and never cover the `prank.`
   prefix. `index.test.ts`'s two invariants and `schemas.test.ts`'s shipped-file list move four → five.
3. **One `points.base` is canon, the other is provisional, and no bonus is paid.** Fire Alarm's 150 is
   04:53's own example value; 04:153 says only "High base". Pull My Finger's 25 is a placeholder —
   04:86 gives the adjective "Small base" and no number, and D-409's "value tunable" note (04:70) is
   what licenses putting one in at all. The two `bonus` names are transcriptions of canon's prose
   conditions ("bonus for escaping the scene without being identified", 04:153; "Yes if watched",
   04:84). The executor pays `base` and applies nothing from `bonus`: both conditions need an
   identification system that does not exist yet, and a silently-ignored bonus is better than an
   invented one.
4. **Thirteen pack warnings are the pack's whole pending-reference debt, and `pack.test.ts` now
   accounts for every one.** Twelve come from these two records and cover eight distinct ids —
   `cue.cartoon_fart`, `cue.alarm_ring`, `cue.fire_bell_loop`, `cue.fire_alarm_pull`,
   `vfx.stink_cloud`, `vfx.steam_burst`, `bark.student_laugh`, `bark.student_panic` — the audio/vfx/bark
   names 04:55-58 and 04:91 use in prose and no manifest defines. The Audio/VFX packets (06) own those
   ids; CONTENT-001 note 6 already refuses to mint 05's audio objects, so inventing records here was the
   wrong move. `bark.student_panic` is named by two fields (`reactSteps`, `npcReactionIds`) and
   `cue.fire_bell_loop` by two (`effectSteps`, `audioCueIds`), which is how twelve warnings cover eight
   ids; the ledger pins the dedupe rule (one warning per record-field-target, never per mention) by
   asserting exactly that field pair. The thirteenth warning is not a prank's: `item.bottle_rocket`, the
   locker cache's edge into CORE-005's item record. Everything that does resolve stays quiet —
   `prop.fire_alarm.basic` is declared by `props/hallway_north_1.json`, whose `hooks.on_interact` points
   back at `prank.fire_alarm` (hooks are exempt from reference checking), and the zone matchers are not
   ids at all (Notes 5).
5. **`allowedZones` is authored in zone-matcher form, not in 04's prose.** 04:150 scopes Fire Alarm to
   "Hallways"; the record spells that `zone.hallway*`, which matches the shipped `zone.hallway_north_1`.
   04:50's *example* value is `hallway.*`, which `prank.schema.json`'s pattern rejects and
   `@rbr2/shared`'s `isContentId` rejects too (the `*` makes it not an id), so it could never be
   schema-valid, never cross-reference, and would be refused at the executor's own gate. The schema
   admits only `zone.` + a valid id stem + at most one trailing `*` — the same grammar
   `ZONE_MATCHER_PATTERN` in `pranks/definition.ts` enforces at load — and `pack.test.ts` keeps a test
   asserting no zone warning, so the ruling cannot be reversed quietly. This is CCR-1.
6. **`heat` is authored only where canon authors a number.** Fire Alarm carries `{tier: "high",
   delta: 2}` because 04:52's example does (its heat row, 04:152, gives only the word "High") —
   canon's single numeric delta, and 04:69's rule is what lets it live in data at all: "Numeric
   `heat.delta` may be authored in data but must map back to the tier system." Pull My Finger (04:85,
   "Heat: Low; small increase") carries no block and takes its delta from `HEAT_DELTA_BY_TIER` through
   `heatDeltaFor`. The schema therefore treats `heat` as optional-but-atomic: absent is fine, present
   means both a tier and a strictly positive delta. It does not pin a unit beyond "D-302 accumulator
   units", which the schema says in its own description, and the core ladder it could be confused with
   is numeric, not verbal — `core/heat.ts` has `HEAT_MAX_LEVEL = 3` and `heatLevelFor` onto 0-3, and
   nothing in `pranks/` imports those.
7. **`noisePriority` is the tier's rank, not canon's numbers.** 04:41 and 04:58 both show
   "noise priority: 2" without ever saying what the scale is or what it counts, so the field is
   derived: low 1, medium 2, high 3. It sits next to, and not on top of, the executor's own
   stage-to-priority mapping (idle 0, setup 1, effect 2, react 3, recovery 1), so a high-tier prank's
   effect out-shouts a low-tier one's at the same stage. Both feed the authority state machine
   (04:163-173), which reads the word without defining the scale — and 04:163's worked example ("Noise
   event: priority 2") is the evidence the field is load-bearing rather than decorative.
8. **One prank at a time is enforced here; the zone half of the gate is fed from outside.** 04:120's
   rule has two clauses. The first is the executor's: a second start while one is running throws
   `PrankAlreadyActiveError` (04:118's error list). The second — "the active zone must match
   `allowedZones`" — the executor also applies, but only to an `activeZoneId` its caller supplies,
   because nothing in the repository publishes which zone the player is standing in: `ActiveZone` in
   `core/types.ts` is a local alias with no system behind it and no zone-membership query exists.
   Hence the separate typed `ZoneNotPermittedError` / `isZoneNotPermitted` rather than one opaque
   refusal, so a boot wrapper can tell "wrong place" from "busy" (XWR-3).
9. **Four defects made the last recorded run red; three of them were load-bearing.** (a) Both prank
   files carried `"$schema": "https://rbr2.dev/schemas/prank.schema.json"` — no other file in the pack
   references a URI, no such domain exists, and the loader never reads the field, so it was either a
   lie or a pointer to nowhere; it is a `$comment` now, carrying the decisions that used to live only
   in the commit message. (b) `definition.test.ts` reached the shipped records through a path resolved
   from `packages/game-core/src/pranks/`, which lands two directories above the pack root; the
   corrected relative path is `../../../content/json/pranks/…`. (c) The required-pair assertion looked
   for `heat.tier`, but a missing sibling is reported at the object that owns it, so the path is
   `heat` — and the assertion substring-matched a message where every sibling around it asserts the
   structured `{path, message}` pair, which is the shape that stops drifting from the message wording.
   (d) `executor.test.ts` was missing the `});` closing its first `describe`, so the file did not
   parse; a suite that cannot be collected reports as red without saying what is wrong with the code.
10. **The missing public contract was the game-core barrel, and nothing listed it.** The executor's
    own header comment says a boot wrapper would import from `@rbr2/game-core`, and the executor test
    does exactly that, but `packages/game-core/src/index.ts` did not exist to answer the import — the
    only package in the workspace without an entry point. `PACKETS.md`'s charter carries "what goes in
    `packages/game-core/src/index.ts`" as a standing question and no packet had claimed it. The export
    block added here is exactly `./pranks/definition` and `./pranks/executor`, in the file's existing
    commented-subsystem style, so the barrel stays a list rather than becoming a grab bag.
11. **This packet was written at close-out, not before the work**, so it documents decisions that had
    already been made under time pressure rather than constraining them. The Notes above are the
    reconstruction; the Canon references section is the audit trail that made the reconstruction
    checkable. The concrete cost: the scope-budget line about one new kind meaning one new schema file
    (Notes 2) was argued in a test comment before it was argued here. Process debt, and the reason
    this line exists in the document at all.

## Canon change requests

**CCR-1 — 04's own example uses reference strings the id registry cannot register.**
*Trigger:* 04:44-66, the worked example. It spells four of its references in namespaces that are not
the pack's: `"npcReactionIds": ["barks.student.panic"]` (04:57, plural `barks.` where the registered
namespace is `bark.`), `"audioCueIds": ["audio.sfx.cartoon_fart", "audio.amb.fire_bell_loop"]`
(04:58, two namespaces where the registry has one `cue.`), `"allowedZones": ["hallway.*",
"cafeteria.*"]` (04:50, un-namespaced, and a `*` makes a string not an id at all), and
`"reactSteps": ["authority.investigate_noise", "npc.panic_barks"]` (04:56, namespaces CONTENT-001's
D-813 registry does not reserve and no schema kind matches). *Problem:* an author copying 04's example
produces records that fail `isContentId`, fail the schema's `pattern` / `format: content-id`, and then
produce unresolved-reference warnings — which reads like the validator being strict rather than the
example being wrong. *Proposed change:* rewrite 04's example block into the registry's namespaces
(`cue.*`, `vfx.*`, `bark.*`), document `allowedZones` explicitly as matchers under their own grammar
rather than as ids, and express the authority/npc react steps as flags or npc ids instead of invented
namespaces. *Blocking:* nothing today — both records use the corrected spellings and Notes 4/5 pin
them — but it is a standing trap for the next prank author. *Who to ask:* whoever owns 05's registry,
and the Audio/VFX packets (06), which own the `cue.`/`vfx.` ids the example gestures at.

**CCR-2 — 04's per-NPC reaction tables cannot be expressed by a flat per-prank list.**
*Trigger:* 04:92-97 gives Pull My Finger four different reactions by character ("Mario: Angry bark",
"Fat Freddy: Laughing", "Crazy Freddy: Cackling, then pulls out a camera", "Generic students:
Laughing, some clap"), and 04:159 does the same for Fire Alarm. *Problem:* `npcReactionIds` is one
flat array with no subject, so a record can say "there is a reaction" but not "who reacts how".
Expressing 04 faithfully would need either a reaction id per character, which mints ids implying a
character-scoped dispatch nothing implements, or four per-character prank records for one prank.
*Ruling:* both records carry one generic reaction (`bark.student_laugh`, `bark.student_panic`) and the
split is not modeled. *Proposed change:* a per-prank reaction map keyed by character id, or reaction
entries with a `subject`, landing with the per-NPC-state work D-803 defers. *Blocking:* the richness of
these two records only; nothing errors and no test asserts a richer shape.

**CCR-3 — stage durations are unspecified, and v0.1 spends exactly one tick per stage.**
*Trigger:* 04:71-74 fixes the five stages and their order and gives no durations; the executor's
`advanceStage` moves one stage forward per `tick()`. *Problem:* nothing says whether Setup lasts a
second or five, so the executor's choice is invisible-but-authoritative: it decides how long the
react window is open, and 04's "player must react within N ticks" language implies the number is
somebody's. *Proposed change:* either durations become data (a `stageSeconds` per prank or per stage)
or 04 states that one stage is one tick and the core loop's tick rate becomes the authority.
*Blocking:* nothing observable in v0.1. It becomes a real problem the moment audio or animation (06)
needs to know how long a stage lasts.

## Cross-workstream requests

**XWR-1 — the score system owes a ruling on `points.base`.** The records carry raw base values
(provisional: Notes 3) and `scoreFor()` hands them back untouched. 04:70 makes the tier→score mapping a
function the score system owns, and no packet has claimed that system. The packet that does must
either adopt these two numbers or replace the field with a tier reference; either way `points.base`
should be treated as provisional data, not a settled value.

**XWR-2 — `apps/boot` owns the missing prank host.** Nothing constructs `createPrankExecutor` at
runtime; the barrel exports it, the executor test imports it, and no caller exists. Boot currently
wires the core loop and the clock only. Whoever wires the interaction path needs `start()`, `tick()`,
`abort()` and `reset()` plus the two error guards, and should decide whether stage advancement rides
the loop's fixed tick or an interaction command.

**XWR-3 — something must publish the active zone.** 04:120's zone clause needs a zone id at
`start()`; the executor only checks the one its caller supplies, and the repository has no
player-position-to-zone lookup (`ActiveZone` in `core/types.ts` is a bare alias). Until a packet
supplies one, `zoneNotPermitted` cannot fire in real play no matter what `allowedZones` says.
`ZoneNotPermittedError` / `isZoneNotPermitted` are exported from the barrel so the wrapper that closes
this gap can distinguish "wrong place" from "another prank is running".

