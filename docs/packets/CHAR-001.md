# TASK PACKET: CHAR-001 — Roger placeholder model data + movement animation stubs

## Packet ID

CHAR-001

## Workstream

Characters / Models (08:74 — owns `packages/content/json/characters/**`,
`packages/content/json/barks/**`, character prefab data; scope 'Character data, bark manifests,
silhouette/asset references').

This packet borrows two paths from workstream 7 (Content / Map) under the 08:82 overlap rule —
`packages/content/schemas/char.schema.json` and the `character` row of
`packages/content/src/index.ts` — because the character kind cannot ship *schema-covered* without
them: `index.ts` already declares the kind (`dir: json/characters`, `prefix: "char"`) with
`schema: null`, and `validate.ts:314-322` turns a pack that uses a schema-less prefix into a
"no content schema registered" warning, which CONTENT-001's note 7 rules is never a pass. The schema
file is named `char.schema.json`, not the `character.schema.json` this packet first drafted, because
the validator derives a schema's kind from the file-name stem and matches it against the **content-id
prefix** (Notes 1) — a third borrowed path comes with that rename: `packages/content/src/index.test.ts`,
whose two schema-coverage invariants enumerate the covered kinds by file name. All three are flagged
here and in the PR body for the human's sign-off; no other workstream's file is written.

## Objective

Give the pack its first character record — `char.roger` in `characters/roger.json`, the file
07:269-270 names — so "Roger" stops existing only as three unowned constants in engine code
(`PLAYER_CAPSULE` in `packages/physics-rapier/src/backend.ts:25`, `PLAYER_CHARACTER` in
`apps/web/src/boot.ts:196-201`, and the `char.roger` string two test suites invent locally). It
carries the stance `apps/web/src/boot.ts:194` already says this packet owns, the silhouette and
palette roles 02:62-68 and 03:32 fix, and a name-keyed clip table so 07:368's
`{"type":"anim","actor":"char.beulah","clip":"charge_run"}` step and 05:356's `animationIds` field
have something to resolve against.

## Owned files / paths

- `packages/content/json/characters/roger.json` — new; the record (07:270 names this exact file).
- `packages/content/schemas/char.schema.json` — new; draft-07 schema for the `char.` prefix
  (borrowed path, see Workstream and Notes 1).
- `packages/content/src/index.ts` — the `character` kind's `schema: null` → `"char.schema.json"`.
  Nothing else changes (borrowed path).
- `packages/content/src/index.test.ts` — the two schema-coverage invariants that enumerate covered
  kinds, which the new row moves from three to four (borrowed path).
- `tools/content-validate/src/validate.ts` — one pack rule (Notes 5): at most one character record
  may set `playerCharacter: true` pack-wide.
- `tools/content-validate/src/{schemas,pack}.test.ts` — tests for the schema, for the one-player rule,
  and for the seven-file pack the character joins. `validate.test.ts` is unchanged: its fixture
  schemas are permissive and id/reference rules are untouched here.
- `docs/packets/CHAR-001.md` — this file.
- `PACKETS.md` — tracker bookkeeping (the convention since ARCH-002).

No `packages/shared/**`, `apps/web/**`, `packages/render-three/**`, `packages/game-core/**`,
`packages/physics-rapier/**` or `docs/context/**` path is written. What those workstreams and the
context docs owe is filed at the end of this file as **CCR-1…CCR-3** (D-807) and **XWR-1…XWR-3**; the
borrowed paths in the list above are reported there rather than treated as owned, and no foreign file
is written beyond them.

## No-touch files / paths

- `packages/physics-rapier/src/backend.ts`, `apps/web/src/boot.ts` — the two places the stance
  placeholder lives today. This packet *ratifies their numbers as data* and files XWR-1 asking that
  they read the record instead; it does not edit either file.
- `packages/shared/src/ids.ts` — `CharacterId` / `CONTENT_ID_PREFIXES` consumed as-is; the grammar
  already admits `char.`, so no shared change is needed (D-813).
- `packages/game-core/src/authorities/**`, `test/authority-state-machine.test.ts` — both already use
  the literal `"char.roger"`; this packet makes that id real rather than editing code that guessed it.
- `packages/render-three/**` (Renderer) — `entity-visuals.ts` capsule handling and `camera-rig.ts`
  are read as the consumer contract; XWR-2 is a report.
- `packages/content/json/zones/**`, `packages/content/json/props/**`,
  `packages/content/json/world_flags/**`, `packages/content/json/manifest.json` — untouched: the
  manifest schema (07:310's zone-area packs) has no slot for a character record (Notes 2 / CCR-1),
  and no zone needs to reference one.
- `packages/content/schemas/{zone,prop,flag,manifest}.schema.json` — unchanged; a character needs no
  new field in any existing record.
- `eslint.config.js`, root `tsconfig*.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.github/**`,
  `test/**`, `deploy/**`, `docs/context/**`, and every other workstream package.

## Context docs to read

- Required (08:358 Characters row): 02_CHARACTERS.md, 06_AUDIO_AND_VISUAL_STYLE.md,
  08_AGENT_WORKFLOW.md.
- Also read, because their systems consume the record: 01_CANON_WORLD.md (D-104 movement set, D-118,
  D-121), 03_CORE_LOOP.md (03:32 the spawn outfit and carried backpack),
  04_PRANKS_AND_STUNTS.md (D-412 ragdoll policy, 04:297 recover-to-idle),
  05_CONTENT_AND_SCHOOL_MAP.md (05:356 prank `animationIds`, 05:397 what this workstream must not
  touch), 07_TECH_ARCHITECTURE.md (07:269-276 `characters/roger.json`, 07:361-368 the `anim` step,
  07:225 input actions, 07:148 `player.*` events, 07:310 manifest packs),
  09_ACCEPTANCE_AND_RISKS.md (09:76 walk/sprint/jump; 06:386 the per-zone budget for skinned NPCs).

## Canon references

- **D-201** (02:7) — "Roger Clapsaddle is the player character: grade 10, age 14, orangutan." The
  one-player-record rule (Notes 5) is D-201 expressed as a gate.
- **02:60-70 Appearance / Silhouette test** and **06:144-151** — orange Bears jersey, black sideways
  cap, orange jumpsuit underneath, apron only in the kitchen, backpack carried; "Silhouette
  priorities: orangutan arms, sideways cap, orange jersey block, loose limbs"; 06:195 "Every named
  character must pass a black-silhouette readability test."
- **02:75 Movement set** and **D-104** (01:19) — "run, jump, climb, vault, parkour, ragdoll stunts,
  ride vehicles"; **09:76-78** — "Roger can walk, sprint, jump" plus a vault/parkour stub.
- **02:82-91 Animation needs** — the ten lines the clip table is transcribed from (idle/impatient/
  bored-in-class; run, sprint, jump, climb, vault, parkour, land; ragdoll stumble/recover; interact
  with lockers, alarms, bottle rockets, mop bucket, floor waxer; kitchen apron-on cooking and
  sous-chef work; pranks: pull-my-finger, crop-dusting, locker gag, bottle-rocket launch; vehicles:
  mop bucket, floor waxer, motorcycle, wheelie; BUSTED annoyed chore face, detention slouch,
  call-to-mom cringe).
- **06:151** — "Animation: squash/stretch, parkour poses, ragdoll, vehicle awkwardness";
  **D-412** (04:18) — "Ragdoll should be used as much as possible", 04:297 "recover-to-idle path".
- **07:368** — `{"type":"anim","actor":"char.beulah","clip":"charge_run"}`: clips are addressed by
  name, which is why `animationClips` is a map keyed by clip name and not an array.
- **03:32** — "Roger starts with backpack (carried) and default outfit — orange Bears jersey, black
  sideways cap, orange Bears jumpsuit"; **02:66-67** — apron only in the kitchen, backpack can be
  stored in his locker. These are the two `outfits` entries.
- **07:225 / 07:148** — the input-action list and the `player.moved / player.landed /
  player.ragdolled` event group are the only canon vocabulary for the `states` enum.
- **02:24 roster row** — "Roger Clapsaddle · Orangutan · 14 / grade 10 · Player character ·
  Authority? No · First priority: Must" gives `species`, `role`, `authority`, `priority`.
- **GRND-001 via `apps/web/src/boot.ts:188-194`** — the capsule proportions "are not canon …
  CHAR-001 owns stance, CONTENT-001 owns geometry".

## Contracts consumed

- `@rbr2/shared` — `CONTENT_ID_PREFIXES` / `contentIdPrefixOf` (the `char.` prefix already exists in
  the id grammar, so no `packages/shared/**` change was needed or made: D-813), plus `isDebugLabel`'s
  `SCREAMING_SNAKE` shape, which `char.schema.json` re-states as a `pattern` because a JSON Schema
  cannot import a TS predicate.
- `@rbr2/content` — `CONTENT_KIND_DIRECTORIES` (the `character` row: `dir`, `recordKey: "characters"`,
  `prefix: "char"`) and `CONTENT_JSON_DIR` / `CONTENT_SCHEMA_DIR` layout constants. The record's
  envelope key (`"characters"`) and its directory both come from that row; nothing in this packet
  invents either.
- `tools/content-validate` — `loadContentSchemas` (filename stem → `$id` → kind),
  `schemaForContentId`, `formatSchemaErrors`, `validateContentRoot`'s report shape, and ARCH-001's CLI
  contract (exit codes, `--json`, loud-skip). All consumed as they shipped in CONTENT-001/002.
- The `char.` prefix is *consumed* from the engine side too, as a string only: `PLAYER_CAPSULE`
  (`packages/physics-rapier/src/backend.ts:25`), `PLAYER_ENTITY_ID` / `PLAYER_CHARACTER`
  (`apps/web/src/boot.ts:196-201`) and the `"char.roger"` fixtures in two authority test suites
  (`packages/game-core/src/authorities/state-machine.test.ts`, `test/authority-state-machine.test.ts`)
  are read as the consumer contract, not imported.

## Contracts produced or changed

- **New content kind, schema-covered.** `char.*` moves from "declared, no schema" to "shape-checked":
  `char.schema.json` is the 5th schema in `packages/content/schemas/`, and the CLI's
  `no content schema registered for prefix "char."` warning can no longer fire. Registry shape is
  unchanged — one row's `schema` field went from `null` to a filename, which is the change CONTENT-001
  designed the table to absorb.
- **New pack rule.** `validateContentRoot` now enforces 02 D-201: at most one `char.*` record pack-wide
  may carry `playerCharacter: true`. It is pack-wide because no single record can express it, and it
  permits zero (an NPC-only pack is legal content) — the same shape as the `fresh_session` spawn-point
  rule it sits beside, whose error style it copies: the second claim names the first claimant and its
  file, so the fix is not a search.
- **The character record's field set** (19 fields, 11 required) is now a contract other workstreams can
  read: `stance` (what body physics may assume), `movementSet` (the nine-member canon vocabulary from
  02:75 + D-104 + 09:76-78), `animationClips` (33 name-keyed clips — the thing 07:368's `clip` field
  and 05:356's `animationIds` resolve against), `modelStage` (02:523's placeholder/approved split),
  `silhouette` / `colorIdentity` (06:195's readability test inputs), `outfits` / `carriedItems` (D-203).
- **Nothing in `packages/shared/**` changed**, and no event, interface, or engine type was added
  (08:417's architecture-approval trigger is not pulled).

## Content IDs touched

- `char.roger` — **new**, `debugLabel: "ROGER"`, in
  `packages/content/json/characters/roger.json`. The first `char.` record in the pack, and the only
  character record this packet writes: the rest of the 02:22-34 roster (Mario, Beulah, Freddy,
  Fortuna, the generic authorities and students) waits for the packet that needs them, since 02 leaves
  Mario's and Fortuna's ages as `TODO` and a record with invented identity fields is worse than no
  record.
- No existing content id changed, and no `zone.*`, `prop.*`, `flag.*` or `manifest.json` record was
  edited: the manifest's packs are zone areas (07:310) with no slot for a character (Notes 2), and no
  zone needs to reference one.
- `item.bottle_rocket` stays the pack's one warning, unchanged from CONTENT-002 — this packet neither
  creates nor resolves it (CONTENT-002 CCR-3 owns the ruling).

## Deliverable

- One content record: `packages/content/json/characters/roger.json` — 19 fields, 33 animation clips
  (`02:82-91`'s ten need-lines collapsed into a name-keyed table), two outfits, nine movements, five
  interaction verbs, four tags. Its `$comment`-equivalent provenance lives in the schema's per-field
  `description` strings, which cite 02/03/06/07/D-2xx line by line.
- One schema: `packages/content/schemas/char.schema.json` — draft-07, `additionalProperties: false`
  everywhere, 6 definitions, enums only where canon closes the set (species, model stage, movements,
  interaction verbs, animation states) and free text where it does not (`role`, clip names).
- One registry row, one pack rule, **14 new tests** (7 schema + 7 pack), plus the two coverage
  invariants updated.
- Debug labels: `ROGER` is the record's, and it is folded into the pack-wide label-uniqueness assertion
  (now 30 labels across zones, props, flags and characters).
- Docs: this packet file and `PACKETS.md`; context docs via CCR-1…CCR-3 only (D-807).
- No assets, no media, no runtime wiring — the record is data nothing loads yet (XWR-1/XWR-2).

## Acceptance tests

- **Unit — schema (`tools/content-validate/src/schemas.test.ts`, 17 → 24).** `char.schema.json` loads,
  its `$id`/kind derive to `char`, and it resolves for a `char.` id; it accepts a bare eleven-field cast
  member and Roger's shipped record with every optional field; it keeps `role` free text while refusing
  a non-string; it refuses a fourth species, a non-boolean `playerCharacter`, a capsule missing a member
  or with a zero radius, a `crouch` key smuggled into `stance`, an off-vocabulary or empty `movementSet`,
  an array of unnamed clips, an empty clip map, a `Charge_Run` key, and a clip whose `states` member is
  not engine vocabulary; it refuses an unknown top-level field, a `character.*` id, a lowercase
  `debugLabel`, and a `modelStage` of `"final"`. The registry test that enumerates schema-covered kinds
  now expects four — `zone`, `prop`, `flag`, `character` — and explains the `char` / `character` split
  it is pinning.
- **Unit — pack (`tools/content-validate/src/pack.test.ts`, 37 → 44).** Exactly one character record is
  shipped and it is the player; a second claim in a *later file* produces exactly one error on the
  second record naming the first claimant and its file; two claims *inside one file* are still caught
  (the rule reads records, not files); zero claims is legal; Roger's placeholder is readable
  (`modelStage`, positive capsule, deduplicated movement set, every 02/09 baseline movement present,
  every promised clip addressable by name, every clip with ≥1 state and a boolean `loop`); the shipped
  file list gains `characters/roger.json` and its directory; the report's `kindCounts` carries `char: 1`
  and its schema set is 5; debug-label uniqueness covers 30 labels.
- **Integration.** `pnpm test:integration` unchanged at 24 tests / 4 files; ARCH-001's CLI-contract
  suite still runs its repo-default case over the real pack and still expects exit 0 — which is now a
  stronger statement, because that pack carries a kind the CLI had never shape-checked.
- **Content validation.** `pnpm content:validate` exits 0 over **7 files** with **0 errors** and the
  same **1 warning** CONTENT-002 left (`item.bottle_rocket`). No `no content schema registered for
  prefix "char."` warning may appear — per CONTENT-001's note 7 a pack using a schema-less prefix is not
  a pass, which is the whole reason the borrowed schema had to land here.
- **Manual/smoke: none, deliberately.** No visible change exists to capture: `apps/web` reads no
  content, so the record cannot appear on screen until XWR-1 (content loading) lands. The PR body
  carries the `content:validate` output and the pack suite instead — the same call CONTENT-001 (Notes 8)
  and CONTENT-002 recorded.

## Definition of done checklist

- [x] Lint passes (`eslint .` clean)
- [x] Typecheck passes (`pnpm -r typecheck` — 15 projects — plus `pnpm typecheck:root`, strict)
- [x] Unit tests added and passing (`schemas.test.ts` +7, `pack.test.ts` +7; `index.test.ts` and
  `validate.test.ts` updated/unchanged in count)
- [x] Integration tests passing (`pnpm test:integration` — 24 tests, 4 files; no new file needed)
- [x] Content validation passes (`pnpm content:validate` — 7 files, 0 errors, 1 expected warning)
- [x] Build passes (`pnpm build` exits 0; the chunk set is identical to the CORE-002 / CONTENT-001 /
  CONTENT-002 baseline — 4,336.73 kB `rapier-*.js` + 797.75 kB app chunk — because `apps/web` still
  reads no content)
- [ ] Container build passes — not applicable: no `deploy/**` or build-config change
- [ ] Playwright smoke passes — not applicable: no boot, renderer-selection, loop or gameplay change
- [x] Debug labels added for new interactables/entities — `char.roger` carries `ROGER`, and the
  pack-wide format + uniqueness assertion now spans 30 records including the character
- [x] Docs updated (this packet + `PACKETS.md`; context docs via Requests only, D-807)
- [ ] Smoke screenshot/video attached to PR — nothing visible to capture (see Acceptance tests)
- [x] No-touch paths untouched — `packages/shared/**`, `apps/web/**`, `packages/physics-rapier/**`,
  `packages/render-three/**`, `packages/game-core/**`, `packages/content/json/{zones,props,world_flags}/**`,
  `packages/content/schemas/{zone,prop,flag,manifest}.schema.json` and `docs/context/**` all unchanged
  in `git status`; the only foreign writes are the three declared borrowed paths
- [x] No new canon invented — every field is transcribed from 02/03/06/07 with the citation in the
  schema's own `description`; the two places canon is silent (clip names, animation `states`) are
  flagged in Notes 3 and CCR-3 rather than presented as lore; the capsule numbers are labelled
  `modelStage: "placeholder"` and cited to the engine constants that already use them

## Verification (measured on `task/CHAR-001-roger-placeholder-model`)

Measured at the branch's code commits (`aac0d46`, `14d5d01`, `ef6bfa6`) and re-run against the committed
tree after the doc commits — `pnpm content:validate` again exited 0 with
`7 file(s), 206 record(s), 0 error(s), 1 warning(s)` and the same `kinds — char: 1, flag: 1, props: 26,
zones: 2; manifest: yes; 5 schema(s)` line, and `pnpm build` re-emitted the five chunks below unchanged:

| Gate | Command | Result |
| --- | --- | --- |
| Content | `pnpm content:validate` | **pass** — `7 file(s), 206 record(s), 0 error(s), 1 warning(s)`; `kinds — char: 1, flag: 1, props: 26, zones: 2; manifest: yes; 5 schema(s)`. The one warning is `prop.locker.bottle_rocket_cache_a → item.bottle_rocket`, unchanged from CONTENT-002. No `no content schema registered for prefix "char."` warning appears |
| Assets | `pnpm assets:validate` | pass (loud skip unchanged — no packet has produced media for `content/palettes`) |
| Unit | `pnpm test` | **pass** — 584 tests / 30 files (CONTENT-002 baseline 570; +14 here) |
| Integration | `pnpm test:integration` | **pass** — 24 tests / 4 files, unchanged; ARCH-001's repo-default CLI case still exits 0 over the grown pack |
| Lint | `pnpm lint` | pass — `eslint .` clean |
| Typecheck | `pnpm typecheck`, `pnpm typecheck:root` | pass — 15 projects plus `tsconfig.tests.json`, strict |
| Build | `pnpm build` | **pass** — `✓ built in 1.68s`, the same five chunks at the same byte sizes as the CORE-002 / CONTENT-001 / CONTENT-002 baseline (`rapier-*.js` 4,336.73 kB, app 797.75 kB, `three.webgpu` 744.41 kB, 1.24 kB html, 1.21 kB css) because `apps/web` still reads no content |
| Container | `pnpm docker:build` | not run — skip-gated (DEPLOY-001); no `deploy/**` or build-config change |
| Browser smoke | `pnpm test:e2e` | not run — skip-gated (SMOKE-001); no boot, renderer-selection, loop or gameplay change |

Suite deltas behind the +14: `tools/content-validate/src/schemas.test.ts` 17 → 24,
`tools/content-validate/src/pack.test.ts` 37 → 44, `tools/content-validate/src/validate.test.ts` 18
unchanged, `packages/content/src/index.test.ts` 10 (count unchanged; two coverage assertions widened to
four kinds). `tools/content-validate` total 72 → 86.

## Scope budget

Target: 1-2 h (08:90). Landed: one content record, one schema, one registry row, one pack rule, 14
tests, three borrowed-path writes pending sign-off. What was deliberately **not** widened: no NPC
records for the rest of the 02:22-34 roster (02 leaves ages `TODO`; the packet that needs an NPC writes
it), no `json/barks/**` manifest, no animation assets or clip→asset binding, no boot loading of the
record (XWR-1), no renderer placeholder (XWR-2), no rename of the engine's `player.roger` handle
(Notes 5), no `item.bottle_rocket` resolution (CONTENT-002 CCR-3 owns it), no change to
`packages/shared/**`, and no reference pass giving a zone or prop a `char.` field.

## Notes / open questions

1. **The schema file is `char.schema.json`, not `character.schema.json` as this packet drafted — please
   ratify.** `schemas.ts:67-80` takes a schema's kind from its filename stem *and* its `$id`, and
   `validate.ts:314-322` decides coverage by `schemaKindForPrefix(recordKindByPrefix.get(prefix), …)`.
   The `char.` prefix's registered kind is the *kind* string `character`, whose `prefix` is `char`, so
   a file named `character.schema.json` never matches and the pack would have shipped with the
   "no content schema registered" warning this packet exists to remove. `$id` is therefore
   `rbr2://content/schema/char`, matching `flag`/`prop`/`zone`/`manifest`. The consequence is that the
   registry's `kind` and its schema filename disagree for this one kind (`kind: "character"`, file
   `char.schema.json`), which `index.test.ts` now pins with a comment. CONTENT-002 note 10 is the same
   mechanism (it needed `manifest.json`'s record key to be singular); the fix here is naming, not
   engine code, so no foreign file was opened to work around it. CCR-1 asks 07 to record the rule.
2. **The one-player rule keys on `playerCharacter: true`, not `role: "player"` as Notes 5 drafted.**
   02's roster carries `role` as prose ("Player character; high-school student; …", 02:46), so a string
   equality test on it would be a coin-flip against future wording; 02:7 D-201 is the actual claim and a
   boolean states it exactly. The rule's substance is what the packet drafted.
3. **Clip names and the animation `states` vocabulary are the packet's proposal, not canon.** 02:82-91
   gives ten need-lines in prose; something has to key 07:368's `{"type":"anim","clip":…}` step, so the
   names are lower-snake, prefixed by their group (`interact_`, `prank_`, `ride_`, `busted_`), and the
   16-member `states` enum is those lines collapsed to one verb per movement plus ragdoll/recover
   (04:297) and the groups 02:87-91 name. Renaming any of them later is a content change under 07's
   rules, and every rename will touch this record — CCR-3 asks for the list to get a doc home before a
   second consumer appears. No asset path is referenced anywhere in the field, so nothing dangles.
4. **The stance numbers are placeholders with a known source, not invented numbers.** The capsule
   mirrors `PLAYER_CAPSULE` (`packages/physics-rapier/src/backend.ts:25`) and the mass is boot.ts's
   1.8 kg `CharacterDesc` value; GRND-001 assigned stance here, and `modelStage: "placeholder"` records
   the status so 02:523's "placeholder or approved" line cannot be misread as final art. 06:195's
   silhouette test is what promotes it, and it needs XWR-2 to run.
5. **`player.roger` (engine) vs `char.roger` (content) is a live divergence, reported as XWR-3.** The
   driven body is `player.roger` in `apps/web/src/boot.ts:196` and in the `player.*` event group
   (07:148); the content record must be `char.roger` because `player.` is not a content prefix in
   D-813's grammar. This packet cannot reconcile them without opening two other workstreams' files, so
   it flags: the first system that wants to look an actor up by content id needs a ruling.
6. **`json/barks/**` is still empty.** This workstream owns it (08:74) and `bark.` is a reserved prefix
   with no registered kind, but no packet has produced a bark manifest and 05:280-285 gives no bark ids.
   Inventing them here would be exactly the "03's descriptive names are not ids" error CONTENT-001 note
   6 records.
7. **`recordCount` in the CLI report remains ARCH-001's schema-object count (206), not a record count**;
   `kindCounts` (`char: 1, flag: 1, props: 26, zones: 2`) is the per-kind truth. Reading the headline
   number as records is a CONTENT-001 note-5 trap that still applies.
8. **No existing record was re-checked against a new rule**, because no rule widened — the character
   schema is the fifth and applies only to `char.` ids. If a later packet tightens `prop`/`zone`/`flag`
   shape, it must re-run the acceptance list for its own kind plus the two CONTENT-002 geometry rules.

## Requests to context docs (CCR-1…CCR-3)

Agents do not edit `docs/context/*` (08:417, D-807). These are the doc changes this packet needs.

- **CCR-1 · `07_TECH_ARCHITECTURE.md` · "Proposed structure" (07:269-276) and the validation / content
  loading rules (07:294-313).** Two asks. (a) Record that `json/characters/roger.json` now exists and that
  a kind's schema file is named after the **content-id prefix**, not the registry's kind string —
  `char.schema.json` / `$id: rbr2://content/schema/char` for kind `character`, prefix `char`. (b) Add the
  one-player-character rule (at most one `char.*` record with `playerCharacter: true`) to the validator's
  rules list, which CONTENT-002's CCR-2 already asks to grow with the geometry rules. *Why:* an author
  following 07's structure list would create `character.schema.json`; `schemas.ts:67-80` derives the kind
  from the stem and `validate.ts:314-322` matches it against the `char.` prefix, so the file would never
  match and the pack would ship the "no content schema registered" warning CONTENT-001's note 7 rules is
  never a pass. The naming rule is currently implicit in code only.
- **CCR-2 · `02_CHARACTERS.md` · roster (02:22-34) and Roger's Gameplay role (02:75-77).** Add the
  machine-readable columns the record needs beside the existing `Authority?` column — `Player character?`
  and `Model stage` (placeholder / approved, 02:523) — and rule on the movement vocabulary: 02:75 lists
  seven movements, 09:76-78 tests `walk` and `sprint`, and the schema enum had to carry all nine. *Why:*
  `role` is prose ("Player character; high-school student; …", 02:46), so the gate can only enforce a
  canon identity claim from a closed column; without these two columns the next character record re-derives
  both by reading prose.
- **CCR-3 · `06_AUDIO_AND_VISUAL_STYLE.md` · the per-character `Animation:` lines (06:151 for Roger, 159
  and 167 for the authorities), or `02_CHARACTERS.md` · Animation needs (02:82-91).** Give the 33 clip
  names in `char.roger.animationClips` and the 16-member `states` vocabulary a doc home, or assign the list
  to a Systems-owned state enum. *Why:* 07:368's
  `{"type":"anim","actor":…,"clip":"charge_run"}` step and 05:356's `animationIds` both address clips by
  name, 06:151 describes animation qualities without naming a single clip, and this packet had to mint
  keys to make the field addressable at all (Notes 3). Two consumers minting different names for the same
  need-line is the failure this asks the docs to close before PRNK-001 or CUT-001 needs a clip.

## Cross-workstream / shared-interface requests (XWR-1…XWR-3)

**Borrowed-path report first (08:82, 08:418).** `git diff --name-only main...HEAD` is:
`packages/content/json/characters/roger.json`, `packages/content/schemas/char.schema.json`,
`packages/content/src/index.ts`, `packages/content/src/index.test.ts`,
`tools/content-validate/src/validate.ts`, `tools/content-validate/src/pack.test.ts`,
`tools/content-validate/src/schemas.test.ts`, `docs/packets/CHAR-001.md`, `PACKETS.md`. Three of those are
**workstream 7 (Content / Map)** paths this workstream (Characters / Models, 08:74) does not own: the new
`char.schema.json`, the `character` row of `index.ts` (one field — `schema: null` →
`"char.schema.json"`), and `index.test.ts`'s two schema-coverage invariants (covered kinds three → four,
plus the `$id`/filename list). They are the minimum that makes the `char.` prefix schema-covered, and they
need the human's sign-off: per the Workstream section this packet cannot ship its own kind without them.
`tools/content-validate/**` is claimed the way CONTENT-001 and CONTENT-002 claimed it (Content / Map wrote
it; `PACKETS.md` calls it Tooling-owned in the skip-gate note) — worth stating once in 08 so the next
packet stops guessing. No `packages/shared/**` file is touched (08:84), and no shared interface changed.

- **XWR-1 · Architecture / Ground — `packages/physics-rapier/src/backend.ts:25` (`PLAYER_CAPSULE`) and
  `apps/web/src/boot.ts:194-201` (`PLAYER_CHARACTER`, mass 1.8 kg).** Both hard-code exactly what
  `char.roger.stance` now carries. Ask: read the record (or receive the stance through boot's content load)
  and delete the duplicated constants, so the capsule is authored in one place — GRND-001 already ruled
  "CHAR-001 owns stance, CONTENT-001 owns geometry", and this packet is the stance arriving; the
  `capsuleRadiusMetres` description in `char.schema.json` already names `PLAYER_CAPSULE` as the value's
  source.
  **Blocking: no** — the numbers agree today, so nothing breaks either way, and until this lands no runtime
  reads a character record at all. (CONTENT-002's XWR-1 already asks for the boot-side content load this
  depends on; it is not re-filed here.)
- **XWR-2 · Renderer — `packages/render-three/src/entity-visuals.ts` and `camera-rig.ts`.** `modelStage:
  "placeholder"` is the signal to draw a placeholder capsule instead of a model, and `silhouette` /
  `colorIdentity` are the authored inputs to 06:195's black-silhouette readability test (four shapes, orange
  and black). Ask: drive the character visual from those fields once a loader exists, and report what the
  silhouette test needs from content beyond them. **Blocking: no** — CHAR-001 ships no geometry
  (CONTENT-001 owns it) and no model, and `apps/web` draws its own stub today.
- **XWR-3 · Systems / Architecture — `apps/web/src/boot.ts:196` (`export const PLAYER_ENTITY_ID =
  "player.roger"`), the `player.*` event group (07:148), and the two suites that already hard-code a
  `char.roger` fixture for the player side (`packages/game-core/src/authorities/state-machine.test.ts`,
  `test/authority-state-machine.test.ts`).** The content record is `char.roger`; the driven body is
  `player.roger`. **Reported, not renamed:** `player.` is not a content prefix in D-813's grammar, and
  unifying the two means editing two other workstreams' files plus an event-name contract. Ask the human to
  rule before the first system resolves an actor from a content id (nameplate, save file, cutscene actor
  binding — CUT-001's `{"type":"anim","actor":"char.beulah",…}` step is the nearest one). **Blocking: no**
  for this packet; yes for whoever binds clip steps to actors.
