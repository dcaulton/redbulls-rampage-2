# TASK PACKET: CONTENT-001 — Content schemas, validator gate, north entrance zone data, debug labels

## Packet ID

CONTENT-001

## Workstream

Content / Map (08:73 — owns `packages/content/**`, `tools/content-validate/**`,
`tools/asset-manifest/**`; scope "JSON content, schemas, zone blockouts data, prop/prank
placement, cross-reference validation").

## Objective

Turn `pnpm content:validate` from an ARCH-001 scaffold that loud-skips into a real gate: per-record
JSON Schemas for the record kinds the first zone needs (manifest, zone, prop, world flag), loaded
from disk by the CLI, plus the first shipped content pack — `zone.north_entrance` and its canon
props with debug labels (D-301, 05:56-59). Every later content packet (CONTENT-002 hallway,
CHAR-001, PRNK-001) writes data through this seam, so the shapes and the ID grammar are ruled here
once.

## Owned files / paths

- `packages/content/**` — schemas (`schemas/*.schema.json`), the JSON pack (`json/**`), the package
  constants in `src/index.ts`, and a new `src/index.test.ts`.
- `tools/content-validate/**` — schema loading/registry, per-record validation, pack-level
  semantics, `formatReport`, this package's unit tests, and a new `src/pack.test.ts` that runs the
  shipped pack through the real gate.
- `docs/packets/CONTENT-001.md` — this file.
- `PACKETS.md` — tracker bookkeeping (the convention since ARCH-002).
- **Granted for this packet only (human-approved; see Requests XWR-1):**
  `test/tooling-gates.test.ts` — one fixture edit. Its `content:validate` "valid input" fixture is
  `{ "props": [ { "id": "prop.bleachers" } ] }`, which a real prop schema must reject, so the
  fixture becomes a complete valid prop record. No assertion is weakened and the `assets:validate`
  half of the file is untouched.

## No-touch files / paths

- `packages/shared/**` (Architecture, D-813) — `ZoneId` / `PropId` / `ItemId` brands and
  `CONTENT_ID_PREFIXES` are consumed as-is; no prefix is added to fit 05's `vehicle.*` / `food.*` /
  `pa.speaker.*` / `sign.*` example IDs (Notes 2).
- `eslint.config.js`, root `tsconfig*.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.github/**`
  — Architecture-owned config, and nothing here needs them: schemas ship as data so the CLI can
  read them without a new `@rbr2/*` import (Notes 1).
- `packages/content/package.json`, `tools/content-validate/package.json` — unchanged. `ajv` is
  already a declared dependency of `@rbr2/content-validate` and is driven for the first time here.
- `apps/web/**` (Architecture) — the boot zone stays `zone.hallway.main`; only a change request is
  filed (Request CCR-2).
- `packages/game-core/**`, `packages/render-three/**`, `packages/physics-rapier/**`,
  `packages/ui/**`, `packages/audio/**`, `packages/cutscene/**`, `tools/asset-manifest/**`,
  `tools/dev-fixtures/**`, `deploy/**`, `docs/context/**`.

## Context docs to read

- Required (08:358 Content / map row): 00_PROJECT_BRIEF.md, 01_CANON_WORLD.md, 03_CORE_LOOP.md,
  04_PRANKS_AND_STUNTS.md, 05_CONTENT_AND_SCHOOL_MAP.md, 06_AUDIO_AND_VISUAL_STYLE.md,
  08_AGENT_WORKFLOW.md.
- Also loaded, explicitly for this packet: 07_TECH_ARCHITECTURE.md — its "Content architecture"
  section (proposed `packages/content/json/` layout, validation rules, manifest) is this packet's
  spec, and 07:539 is the ownership line that grants `tools/content-validate/**`.

## Canon references

- **D-301** (03:7, 03:28-33) — fresh spawn is the north entrance, 7:50 AM, buses stopping, students
  streaming in, morning PA soon; "must feel like a lived-in school morning arrival, not an empty
  lobby".
- **D-501** / 05:45 — map dimensions and blockout metrics are the map agent's to choose. **D-502** /
  05:121 — about one meaningful interactable per 15 s of normal walking along primary routes.
- 05:47-52 entrance canon table — north entrance is Roger's fresh-session spawn and the bus stop.
- 05:56-59 zone card "North Entrance and Bus Loop" — key content: north entrance doors, bus stop,
  students streaming in, morning PA speakers, notice boards.
- 05:138-158 interactable base schema, 05:173-191 locker schema, 05:268-283 PA-speaker schema —
  these field names (`debugLabel`, `tags`, `hooks`, `cooldownSeconds`, `states`,
  `interactionPoints`, `requiredVerb`, `contents`) become machine-checked here.
- 05:29 / 05:359 "Debug labels are mandatory" / "Every interactable needs a debug label";
  05:362 "Select lockers only. Do not make all lockers interactable".
- 05:382 first-map acceptance — "North entrance blockout exists with bus stop context, student
  stream stub, and PA speaker hook".
- 05:343 world flag `world.time.morning_arrival` (7:50 AM before school; buses/students).
- 03:38 — buses are "visible set dressing only, not rideable" (the bus-stop prop is therefore
  `interactable: false`).
- D-511 / 05:36-38 — rectangular footprint, 3 floors plus basement, central courtyard. Bounds are
  authored inside that footprint; no new geography is invented.
- 07:230-313 content architecture — JSON in the repo validated against schemas; cross-reference
  checks ("Zone IDs exist", "safe zone conditions reference known flags"); "Content IDs are stable
  strings; changing IDs is a breaking content change"; "A content manifest lists packs".
- D-706 (JSON content checked in), D-809 (`content:validate` blocks merge).

## Contracts consumed

- `@rbr2/shared` `ids.ts` — `ZoneId`, `PropId`, `ItemId`, `ContentId`, `CONTENT_ID_PREFIXES`,
  `contentIdPrefixOf()`. The validator keeps reusing this grammar rather than re-inventing it (the
  reason ARCH-001 wrote it that way), so content files and runtime types cannot drift apart.
- `@rbr2/shared` `geometry.ts` — `AABB` / `Vector3`; the schema's `bounds` and `position`
  subschemas mirror them so an adapter can deserialize straight into shared types.
- `ajv` ^8.17.1 (already a dependency) — draft-07, `allErrors: true`, strict mode left **on** so a
  typo'd keyword in a schema file fails the gate instead of quietly passing it.
- `@rbr2/shared` `events.ts` — `zone.entered` / `zone.exited` / `zone.streamed` are keyed by
  `ZoneId`; read-only, and it is what settled the ID ruling (Notes 3).

## Contracts produced or changed

- **JSON Schema files** (draft-07 data under `packages/content/schemas/`): `manifest.schema.json`,
  `zone.schema.json`, `prop.schema.json`, `flag.schema.json`. Each carries
  `$id: "rbr2://content/schema/<kind>"` — that is how the CLI maps a document to its schema — and
  all four set `additionalProperties: false`, so an unknown field is a gate failure, not a silently
  ignored typo.
- **`@rbr2/content` constants** — `CONTENT_PACKAGE`, `CONTENT_DIRS` (now the declared pack layout,
  and corrected: it no longer credits GRND-001, a claim PACKETS.md already reported as packet-ID
  drift), plus new `CONTENT_JSON_DIR`, `CONTENT_SCHEMA_DIR`, `CONTENT_SCHEMA_ID_PREFIX`,
  `CONTENT_PACK_SCHEMA_VERSION`.
- **`@rbr2/content-validate` API** — `loadContentSchemas(schemaDir)`, and
  `validateContentRoot(root, options?)` gaining an optional `{ schemaDir }`. Schema failures arrive
  through the existing `ValidationIssue` stream with `severity: "error"`, so `--json` consumers and
  the exit code are unchanged.
- **The zone-ID grammar ruling** (Notes 3), which `packages/render-three/src/hallway-stub.ts:11`
  explicitly deferred: "Which one becomes canonical is a content-schema decision."
- No `packages/shared` change, no new event, no change to a shared enum.

## Content IDs touched

Produced (all new, none rename an existing ID):

- `zone.north_entrance`
- `prop.door.north_entrance_main`, `prop.bus_stop.north_01`, `prop.pa_speaker.north_01`,
  `prop.pa_speaker.north_02`, `prop.notice_board.north_01`, `prop.notice_board.north_02`
- `flag.world.time.morning_arrival`

Referenced and deliberately left undeclared in this pack (CONTENT-002 owns it; the pack test
tolerates exactly this one pending reference): `zone.hallway_north_1` (07:242
`hallway_north_1.json`, and 05:59 "entry to main halls").

Untouched: every `prank.*`, `stunt.*`, `challenge.*`, `cutscene.*`, `char.*`, `bark.*`, `cue.*`,
`vfx.*`, `item.*` ID. 05's `vehicle.*` / `food.*` / `sign.*` / `pa.speaker.*` / `room.*` example
IDs are not created (Notes 2).

## Deliverable

- **Schemas (data)** — `packages/content/schemas/manifest.schema.json`, `zone.schema.json`,
  `prop.schema.json`, `flag.schema.json`.
- **Content pack (data)** — `packages/content/json/manifest.json`,
  `json/zones/north_entrance.json`, `json/props/north_entrance.json`,
  `json/world_flags/morning_arrival.json`.
- **Code** — `packages/content/src/index.ts` (declared layout + constants),
  `tools/content-validate/src/schemas.ts` (load + registry + document classification),
  `tools/content-validate/src/validate.ts` (schema pass, pack semantics, report wording), and
  `tools/content-validate/src/index.ts` (package entry now re-exports both halves, so a later packet
  can drive validation without going through the CLI).
- **Tests** — `packages/content/src/index.test.ts` (pack/layout invariants),
  `tools/content-validate/src/schemas.test.ts` (each schema accepts its own record and rejects
  realistic mistakes), `tools/content-validate/src/pack.test.ts` (the shipped pack is clean through
  the real validator), updated `tools/content-validate/src/validate.test.ts` (ARCH-001 fixtures made
  schema-valid; footnote wording), one fixture in `test/tooling-gates.test.ts`.
- **Debug labels** — every shipped record carries a `debugLabel` (zone, 6 props, flag) and the
  schema *requires* it, so a future record without one fails the gate (05:359). Labels are
  `SCREAMING_SNAKE`-patterned and uniqueness is asserted. Nothing renders them yet: no packet owns
  drawing entity labels (Notes 8).
- **Docs** — this file, `PACKETS.md` (status + gate row), and the change requests below. No
  `docs/context/*` edit (D-807).

## Acceptance tests

- **Unit** — (a) each schema file loads, has a `rbr2://content/schema/<kind>` `$id`, and compiles
  under ajv strict mode; (b) `zone.schema.json` rejects a missing `debugLabel`, a `floor` of 4, and
  an unknown field, and accepts the shipped north-entrance record; (c) `prop.schema.json` requires
  `requiredVerb` exactly when `interactable` is true, rejects a `debugLabel` that is not
  `SCREAMING_SNAKE`, rejects a `kind` outside the canon/declared enum, and rejects
  `zone` (05's spelling) as an unknown field; (d) `manifest.schema.json` pins `schemaVersion` to 1
  and requires a `bootZoneId` shaped like a `ZoneId`; (e) pack semantics: two `fresh_session`
  spawns in one zone, two zones each claiming `fresh_session`, a `bootZoneId` that names no zone,
  and a prop whose `zoneId` names no zone are each an error; (f) `packages/content` layout
  invariants: every directory under `json/` is declared in `CONTENT_DIRS`, and every record prefix
  present in the pack has a schema.
- **Integration** — `tools/content-validate/src/pack.test.ts` runs `validateContentRoot` over the
  real `packages/content/json`: not skipped, exactly the 4 expected files, **zero errors**, every
  warning drawn from the known-pending set (only `zone.hallway_north_1`), the manifest's boot zone
  is `zone.north_entrance`, exactly one `fresh_session` spawn exists and it is in that zone
  (D-301), and the primary spawn→south-connection route (17.5 m at 1.2 m/s ≈ 14.6 s) carries ≥ 1
  interactable (D-502). The existing `test/tooling-gates.test.ts` keeps asserting the CLI contract
  (exit 0 on valid, exit 1 on duplicate, `--json` shape, loud skip when the root is absent).
- **Content validation** — `pnpm content:validate` exits 0 and prints counts (not `SKIPPED`) for
  the first time; `pnpm assets:validate` keeps its loud skip (ART-001 still unlanded); a deliberate
  bad record in a temp root exits 1 with the offending id named.
- **Manual/smoke** — `pnpm content:validate --json | head` shows 4 files / N records / 0 errors.
  No visible game change, so no screenshot: `apps/web` does not read content yet (Notes 8); the
  executable evidence is `pack.test.ts` driving the real CLI entrypoint.

## Definition of done checklist

- [x] Lint passes (`eslint .` clean)
- [x] Typecheck passes (`pnpm -r typecheck` + `tsconfig.tests.json`, strict)
- [x] Unit tests added and passing (`packages/content/src/index.test.ts`,
  `tools/content-validate/src/{schemas,validate}.test.ts`)
- [x] Integration tests added and passing (`tools/content-validate/src/pack.test.ts` on the unit
  project; the CLI-level integration assertions live in `test/tooling-gates.test.ts`, which runs on
  the root integration project — see Notes 9 for why no new `test/` file was added)
- [x] Content validation passes (`pnpm content:validate` — real pass, zero errors)
- [x] Build passes (`pnpm build`; content JSON is not imported by `apps/web` yet, so output is
  byte-identical to the RNDR-001b/CORE-002 baseline)
- [ ] Container build passes — not applicable: no `deploy/**` or build-config change
- [ ] Playwright smoke passes — not applicable: no boot/renderer/game-loop change (the e2e gate
  stays skip-gated for SMOKE-001)
- [x] Debug labels added for new interactables/entities (schema-required on every record; asserted)
- [x] Docs updated (this packet + `PACKETS.md`; context docs via change requests only, D-807)
- [ ] Smoke screenshot/video attached to PR — no visible change to screenshot (Notes 8); the PR
  body carries the `content:validate` output and `pack.test.ts` as evidence instead
- [x] No-touch paths untouched (only `packages/content/**`, `tools/content-validate/**`,
  `docs/packets/`, `PACKETS.md`, plus the granted `test/tooling-gates.test.ts` fixture)
- [x] No new canon invented (Notes 4 lists every authored number as a map-agent metric under D-501)

## Verification (measured on `task/CONTENT-001-content-schemas`)

- **Content gate** — `pnpm content:validate` exits 0 and is not a skip for the first time:
  `content:validate: 4 file(s), 51 record(s), 0 error(s), 1 warning(s)` plus
  `kinds — flag: 1, props: 6, zone: 1; manifest: yes; 4 schema(s) from …/packages/content/schemas`.
  The single warning is the one pending edge the packet allows:
  `zones/north_entrance.json: field "toZoneId" references "zone.hallway_north_1" which no content
  record declares`. The 8 records show as 51 because `recordCount` keeps ARCH-001's object-node
  semantics (Notes 9); `kindCounts` is the per-kind truth and the `--json` report carries both.
- **Unit** — `pnpm test`: 559 tests across 30 files green. This packet adds
  `packages/content/src/index.test.ts` (10), `tools/content-validate/src/schemas.test.ts` (16) and
  `tools/content-validate/src/pack.test.ts` (29); `validate.test.ts` (16) carries the ARCH-001 rules.
- **Integration** — `pnpm test:integration`: 24 tests across 4 files green;
  `test/tooling-gates.test.ts` contributes 12 (six per validator), including the repo-default
  no-flags CLI run against the real pack.
- **Lint / typecheck / build** — `eslint .` clean; `pnpm -r typecheck` and `pnpm typecheck:root`
  (`tsconfig.tests.json`) clean; `pnpm build` emits the same chunks as the CORE-002 baseline
  (4,336.73 kB `rapier-*.js`, 797.75 kB app chunk) because `apps/web` does not read content yet.
- **Bad records stay red** — the granted fixture's duplicate-id case exits 1 naming `prop.bleachers`
  (`test/tooling-gates.test.ts`), and the schema-shape mistakes are covered record-by-record in
  `schemas.test.ts` / `pack.test.ts` rather than by a manual step.

## Scope budget

Target 1-2 h (08:57). Landed: one workstream, two owned packages, one granted fixture. Split
candidates that were deliberately left out: `prank.*` / `stunt.*` / `challenge.*` / `char.*` /
`cutscene.*` schemas (they belong to the packets that need them — Notes 7), the hallway pack
(CONTENT-002), and any content-loading runtime (Notes 8).

## Notes / open questions

1. **Schemas ship as data because of the import boundary.** 07:47 draws `packages/content/` as
   "JSON content + schemas + validators + generated types", but `eslint.config.js` restricts
   `tools/*/src/**` and `packages/*/src/**` to `@rbr2/shared` only, so a `schemas.ts` in
   `@rbr2/content` could not be imported by the CLI without editing an Architecture-owned config
   file (and a workspace dep, and `pnpm-lock.yaml`). Instead the schema files are data under
   `packages/content/schemas/` and the CLI reads them off disk, which satisfies both 07:47 and the
   lint rule, and lets a later packet add `prank.schema.json` without touching CLI logic for the
   schema itself. Ajv strict mode is on, so a mistyped keyword in a schema file is a gate failure.
   Alternative for the human: admit `@rbr2/content` in `eslint.config.js` and move the schemas into
   `src/` as typed constants. See Request CCR-3.
2. **05's example prop IDs are not representable in the shared grammar, and the grammar was not
   widened.** `vehicle.mop_bucket.hallway_01`, `food.fart_boost.chili`, `pa.speaker.hallway_north_01`,
   `sign.talent_show.afternoon`, `room.basement.motorcycle_closet` and `npc.generic_student.*` all
   fail `contentIdPrefixOf()` — `@rbr2/shared` admits `zone. prank. stunt. prop. challenge. char.
   bark. cutscene. cue. vfx. flag. item.` only. Widening `CONTENT_ID_PREFIXES` is a
   `packages/shared` change (D-813) and therefore not this packet's to make. The schema therefore
   models those categories as `prop.*` records discriminated by a `kind` enum
   (`vehicle`, `food_source`, `pa_speaker`, `world_sign`, `locker`, `fire_alarm`, `safe_zone`,
   `bottle_rocket`, `roof_interaction`, `storage`, plus the three this zone needs: `door`,
   `bus_stop`, `notice_board`) — and 05:136's own instruction, "Use a shared content schema so
   agents don't invent their own", is what that obeys. `door` / `bus_stop` / `notice_board` are new
   *enum members* for content that is canon (05:58), not new canon objects. See Request CCR-1.
3. **Zone-ID grammar ruling** (`packages/render-three/src/hallway-stub.ts:11` asked for it):
   content uses the `ZoneId` template-literal grammar — `zone.` plus dot/underscore-separated
   snake_case segments — so `zone.north_entrance` and `zone.hallway.main` are the canonical forms
   and 05's bare `"zone": "hallway.main"` is a doc typo, not a second spelling. `ZoneId` is a
   compile-time brand and `zone.entered` / `ActiveZone` are keyed by it, so a pack that wrote
   `hallway.main` could never emit a legal event. The schema enforces it. Renderer's
   `isHallwayMainZone()` dual-spelling shim can be retired by a renderer packet once 05 is corrected.
4. **Every number in the pack is a map-agent blockout metric, not canon** (D-501, 05:45: "Map
   dimensions and default blockout metrics are chosen by the map agent"). Authored here: bounds
   x −14..14, y 0..4, z −24..10 (an entry hall 28 × 20 m with the bus loop z −24..−10 treated as the
   exterior half of the same zone, because 05:56 makes "North Entrance and Bus Loop" one zone card);
   prop positions; two PA speakers high-mounted at y = 3; the crowd stub
   (`targetCount` 12 inside a 300 s arrival window) and `streamingPriority: "boot"`. Walk speed used
   for the D-502 density check is **1.2 m/s**, which is CORE-002's ratified patrol speed, so the two
   packets calibrate against the same number. **Convention this packet invents and later zones must
   inherit:** `yawRadians: 0` faces **+Z (south, into the school)** and floors are `-1` (basement)
   and `1..3` per 05:37. Open question for the human: whether `floor` for exterior props should be
   `1` (what the bus stop uses here, to keep the field single-valued inside a zone) or a distinct
   outdoor value once the courtyard/basement/roof packs land.
5. **Manifest shape is deliberately small.** 07:310 "A content manifest lists packs" is honoured by
   one `core` pack carrying `zones` and `flags`; **props are not listed** — a prop names its zone
   through `zoneId`, so there is one owner for the membership fact instead of two that can disagree.
   `bootZoneId` is the pack's answer to 07:134 "Load initial content pack and spawn zone (north
   entrance)", and the validator makes an unresolvable `bootZoneId` an *error* (a generic dangling
   reference stays a warning, which is what ARCH-001 pinned and what lets CONTENT-002 land an edge
   before its target zone record).
6. **`zone.safe.*` is left unresolved on purpose.** The shared grammar types it as a *zone* id, while
   05:248-266 writes it as a record with `kind: "safe_zone"`, a `condition` object and
   `onEnterSafe` / `onFailCondition` hooks — i.e. a thing that lives inside a zone. This packet ships
   neither shape: no safe zone exists in the north entrance (D-309 puts it in the cafeteria kitchen,
   05:66-69), and choosing between "a safe zone is a zone" and "a safe zone is a `kind: safe_zone`
   prop" is a decision the cafeteria pack has to pay for. Listed as an open question for CONTENT-003+
   rather than guessed at now.
7. **Only four record kinds get schemas.** `prank.*`, `stunt.*`, `challenge.*`, `char.*`, `bark.*`,
   `cutscene.*`, `cue.*`, `vfx.*`, `item.*` documents are still id-grammar-checked, de-duplicated and
   reference-checked by the ARCH-001 passes, but a document made only of them reports one warning
   ("no content schema registered for prefix …") instead of pretending to be covered. Each schema
   should land with the packet that authors that kind (PRNK-001 owns 05:356's 15-field prank
   definition; CHAR-001 owns characters and barks; CUT-001 owns the 07:358 timeline shape).
8. **No runtime loading, so no browser wiring, and no screenshot.** 07:134's boot-time pack load
   lives in `apps/web` (Architecture), and the composition root currently boots
   `DEFAULT_BOOT_ZONE_ID = zone.hallway.main`. Nothing here makes the pack readable at runtime:
   `@rbr2/content` is data on disk, and the eslint boundary has to admit it before a package can
   import it (Request CCR-2). Debug labels therefore exist as schema-required data (and in the
   `--json` report) rather than as on-screen text. The renderer already stores `RenderEntity.debugLabel`
   (RNDR-001a) so the seam exists, but no packet yet owns turning a prop record into a render entity.
9. **Why no new root `test/` file.** The shipped-pack assertions are meaningful in exactly one place:
   behind `validateContentRoot`, which `tools/content-validate/src/pack.test.ts` covers with no
   cross-directory claim. The CLI-process contract (spawn under bare `node`, exit codes, `--json`
   shape) is already integration coverage in `test/tooling-gates.test.ts`, which runs on
   `vitest.integration.config.ts` — this packet extends that file's fixture rather than duplicating
   it. Two behaviours there were written while the pack did not exist and are honoured as-is: the
   repo-default "SKIPPED (not a pass)" assertion is guarded by `existsSync(defaultRoot)` so it
   self-disables now that `packages/content/json` exists, and the loud-skip case still passes because
   it points at an explicitly missing directory. `recordCount` keeps ARCH-001's counting semantics
   (wrapper objects included) so the report line stays comparable to earlier gate rows.
10. **Deliberate deviations from 05's example records**, each visible in a schema: `"zone"` becomes
    `"zoneId"` (a bare value cannot be told apart from any other string by the reference pass, and
    `zoneId` names the type it must satisfy); every record carries `debugLabel` (05 shows it on
    interactables only — 05:359 asks for it on everything, and a zone is where a debug overlay most
    needs it); 05's free-form hook targets (`inventory.add('item.bottle_rocket')`) stay plain strings
    and are *not* reference-checked, so `hooks` cannot smuggle behaviour the schema has not seen.
    Request CCR-1 asks 05 to adopt the same spellings.
11. **`packages/content/src/index.test.ts` deliberately reads no files.** `packages/content/tsconfig.json`
     extends `tsconfig.base.json`, whose `"types": []` means `@types/node` is not visible anywhere in
     this package (and the package has to stay browser-safe to import at boot, D-310). So the layout
     rules that are constant-level — one directory per kind, every prefix inside the shared grammar, an
     explicit schema/no-schema decision per kind, uniqueness, frozen data — are asserted there against
     `CONTENT_DIRS` / `CONTENT_KIND_DIRECTORIES` / `CONTENT_PACK_SCHEMA_VERSION`; the rules that need the
     shipped files (the four files and their record counts, unique `SCREAMING_SNAKE_CASE` debug labels,
     the directories actually in use) run in `tools/content-validate/src/pack.test.ts`, which has node
     types and owns the validator. The CLI cannot close that loop itself: Notes 1's boundary admits only
     `@rbr2/shared`, so the directory assertion there is pinned as literals and cross-referenced by
     comment to this package's table.

### Context Change Requests (D-807 — for the human to apply)

- **CCR-1 · Doc: `05_CONTENT_AND_SCHOOL_MAP.md` · Sections:** "Interactable prop taxonomy v0.3",
  "Canon prop categories", "PA speaker schema".
  **Proposed change:** in every example record write `"zoneId": "zone.hallway.main"` (not
  `"zone": "hallway.main"`), and restate the category examples as `prop.<kind>.<name>` — e.g.
  `prop.vehicle.mop_bucket_hallway_01`, `prop.food_source.chili_locker`,
  `prop.pa_speaker.hallway_north_01`, `prop.world_sign.talent_show_afternoon`,
  `prop.storage.motorcycle_closet_basement` — noting that the category lives in `kind`.
  **Reason:** the only grammar the runtime admits is `@rbr2/shared`'s `CONTENT_ID_PREFIXES`; the
  current examples cannot be authored without either a shared-type change or a schema that lies.
  Evidence: `packages/shared/src/ids.ts:42-55`, `packages/content/schemas/prop.schema.json`,
  `packages/render-three/src/hallway-stub.ts:5-12`. **Blocking: no** — this packet ships the
  `prop.*` + `kind` form and the docs can follow.
- **CCR-2 · Doc: `07_TECH_ARCHITECTURE.md` · Section:** "Boot sequence" (07:134).
  **Proposed change:** record that the boot spawn zone is `zone.north_entrance` (D-301) and that
  switching `apps/web`'s `DEFAULT_BOOT_ZONE_ID` off `zone.hallway.main` and loading
  `packages/content/json/manifest.json` at boot is one Architecture packet (proposed `ARCH-003` or a
  boot/WRLD packet), which also needs the eslint grant to import `@rbr2/content`.
  **Reason:** the pack now exists and names its boot zone; leaving the shell on a zone id that no
  content record declares is a silent data-vs-boot divergence. **Blocking: no.**
- **CCR-3 · Doc: `07_TECH_ARCHITECTURE.md` · Section:** "Monorepo layout" (07:47).
  **Proposed change:** either amend line 47 to "content/ — JSON content + schemas (data, under
  `packages/content/schemas/`); validation logic in `tools/content-validate/`", or plan an
  Architecture packet that admits `@rbr2/content` into `eslint.config.js` so schemas can be typed
  constants inside the package.
  **Reason:** as written, 07:47 puts schemas and validators in a package the CLI may not import.
  **Blocking: no.**

### Cross-Workstream Change Requests (D-808)

- **XWR-1 · Path:** `test/tooling-gates.test.ts` (Tooling/Architecture-owned root test).
  **Requested change:** replace the `content:validate` `clean` fixture
  `{ "props": [ { "id": "prop.bleachers" } ] }` with a complete valid `prop.bleachers` record
  (`displayName`, `kind`, `zoneId`, `floor`, `position`, `interactable: false`, `debugLabel`), and
  keep the `broken` fixture as the duplicate-id pair.
  **Owning workstream:** Testing / Tooling. **Reason:** that file asserts `report.issues` is empty
  for the fixture; once per-record schemas exist the record is genuinely invalid, so the fixture —
  not the assertion — is what must change. **Status: approved by the human for this packet only**
  before work began. **Blocking: yes** without the grant (any strict schema would red a Tooling test).
  **What landed (one step wider than the request, same grant):** the fixture is a whole pack fragment
  — `manifest.json`, two zones joined by a connection in each direction, and the `prop.bleachers`
  record — not the record alone. A lone record cannot satisfy the rules this packet adds:
  `zone.schema.json` puts `minItems: 1` on `connections` (05: connections are bidirectional), the
  connection needs a target zone, and every declared zone must be owned by a `manifest.pack[]` entry.
  Still exactly one fixture, no assertion weakened, no `assets:validate` case touched.
- Nothing else outside Content / Map was written. `packages/shared/**`, `eslint.config.js`,
  `pnpm-lock.yaml`, `apps/web/**` and every other workstream package are untouched —
  `git diff --name-only main...HEAD` is the evidence.
