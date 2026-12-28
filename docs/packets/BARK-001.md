# BARK-001 — Bark and cue records for prank reactions, plus the audio dispatcher for `prank.*`

**Tracker:** Wave 4C row 9 of [PACKETS.md](../../PACKETS.md) · [PRD §Game Feel](../context/01_PRD.md)
**Depends on:** PRNK-001 (merged row 3 — the `prank.started` / `prank.interrupted` / `prank.completed` /
`prank.reacted` contract and `PrankTriggerSchema.targetId`), AUD-001 (merged row 4 — `@rebulls-rampage/audio`:
`AudioManager`, `IAudio.playCue`, `cueAssetId` / `isCueAssetId`, the boot-once rule, and the "missing bytes are a
console line, never a throw" rule), CHAR-003 (merged row 5 — `char.*` records and the two hall monitors)
**Modules:** `packages/content/` · `apps/web/src/`
**Blocks:** nothing in the tracker. What stops being a promise is the split between naming a bark and voicing one:
`docs/ws4/01_sequence.md:279-280` defers the *bytes* ("the records exist, the bytes do not; the voice-lab question
(Q1) is the unblocking decision, not the dispatcher"), never the wiring this row supplies
**Branch:** `task/BARK-001-bark-cue-records-and-prank-audio-dispatch`
**Decision under test:** the content pack gains two record kinds and the shell gains one subscriber — nothing else.
The pack declares its own sounds, and the shell reads them rather than naming them. `prank.effect` carries only a
`prankId`, so the cue list comes out of the registered `PrankDefinition` looked up by that id — the same
`definition(id)` read PRNK-002's VFX sink uses (`apps/web/src/prank-wiring.ts`). `prank.reacted` already carries
one `npcReactionIds` entry as `reaction` (`packages/game-core/src/pranks/executor.ts:267`), so a bark needs no
lookup at all: the id arrives in the payload, and the bark record is asked only for the address and the throat
(`assetId`, `speaker`). Nothing here invents an id, synthesises one, or decides what a hall monitor "should" sound
like. That is the same rule the VFX dispatch followed when `prank-wiring.ts` started reading `visualFxId` off the
prank record instead of carrying a literal, and it is why the second half of this row is a wiring change rather
than a content change.

---

## Objective

Give prank reactions a voice, and make the prank events AUD-001 already subscribed to actually reach the audio
bus. Two halves, one row:

- **The records.** `packages/content/json/barks/prank_reactions.json` is the first bark manifest the repo has
  ever had, and `packages/content/json/cues/prank_effects.json` is the first cue manifest: seven prank-triggered
  effect cues, four of which the shipped prank records already reference by name. The two new JSON Schemas,
  `schemas/bark.schema.json` and `schemas/cue.schema.json`, are the third and fourth in the pack's `id`
  cross-reference graph, so `content:validate` can now check a `bark.*` or `cue.*` reference against a declared
  record instead of only warning about it.
- **The dispatch.** The prank executor already publishes the two beats that mean "a thing happened": `prank.effect`
  and `prank.reacted` (`packages/shared/src/events.ts:61-62`), and `@rbr2/audio` already exposes `playCue` and
  `playBark` (`packages/shared/src/audio.ts:47-48`, implemented at `packages/audio/src/audio-adapter.ts:291` and
  `:303`). **Nothing joined them.** Outside `packages/audio/`, `playCue`/`playBark` had zero production call sites,
  and `packages/audio/src/` contains no `EventBus` reference and no `.on(` — the audio package never listens. So
  every sound the content names was unheard. `apps/web/src/prank-audio-wiring.ts` is that join: it subscribes to
  the two beats and calls the port. `boot.ts` owns the lifecycle the same way it owns the VFX wiring.

## Why this row, and why nothing else

`docs/context/06_AUDIO_AND_VISUAL_STYLE.md:270` rules that "gameplay-critical cues — alarm, authority alert, heat,
score — must cut through the mix", `:456-459` already names the files it expects
(`audio/sfx/prank_fire_alarm_pull.ogg`, `prank_bottle_rocket_pop.ogg`), and `:318-324` is the bark rule — "Every bark
is an event with an ID… Do not hardcode clips into prank logic; pranks emit bark event IDs." `docs/STATE_OF_THE_GAME.md:59`
carries the honest line — "13 dangling `cue.` / `vfx.` / `bark.` references are an accepted ledger" — and until this
row `packages/content/json/` held `characters`, `cutscenes`, `pranks`, `props`, `world_flags`, `zones` and
`manifest.json`, with no bark or cue directory in it at all. The row is the smallest thing that converts that ledger
into data: the ids PRNK-001's records were already pointing at, plus the three extra lines D-753's example set names.

**What the row is not**, and the two temptations that had to be declined:

- **Not a barks system.** `docs/context/07_TECH_ARCHITECTURE.md:277` already lists `barks/` as a content directory
  and `:300` states the expectation as "Bark IDs exist."; `docs/context/02_CHARACTERS.md:468-500` is the
  bark/voice plan v0.1, whose priority order is "Generic barks: short, reusable, non-specific" (`:491`). This
  packet emits nothing. It supplies the records the prank content can point at — `docs/context/04_PRANKS_AND_STUNTS.md:57`
  shows the shape it was always meant to feed, `"npcReactionIds": ["barks.student.panic"]` — and the subscriber that
  reads them, and it adds no proximity trigger, no bark scheduler, and no per-NPC line-assignment rule.
  `docs/packets/CHAR-001.md:316-318` (Notes 6) is the standing flag that no spec names bark ids, so the set
  here is deliberately the minimum PRNK-001's records already reach for.
- **Not an audio engine.** `@rbr2/audio` is AUD-001's and is untouched — no file under `packages/audio/` changes.
  Its port (`packages/shared/src/audio.ts:42-59`) takes `playCue(cueId, options)` and
  `playBark(barkId, speaker, options)`, and `PlayOptions` (`:24-29`) carries only `bus`, `gain`, `playbackRate` and
  `positional`
  — there is **no loop or duration field**, so `cue.fire_bell_loop`'s `loop: true` has nowhere to go: the adapter's
  looping (`packages/audio/src/audio-adapter.ts:384`, `:552`) is reached only by `setMusic`. Positional *is*
  implemented (`:437-498`, including `positionalFallbacks` for hosts with no `PannerNode`), but nothing in the shell
  moves `AudioContext.listener`, so asking for it would pan every cue against a listener that never moved. Both
  gaps are therefore **content declarations the shell cannot honour yet** — declared in the data, asserted by the
  schema, documented as gaps, and NOT faked. Details under *What is not implemented*.

## Spec and contract references

- **`docs/packets/TEMPLATE.md`** — the shape of this file.
- **`PACKETS.md:305`** (as numbered on `main` at `827a816`; row 9 sits at `:308` on this branch) — the only line the
  tracker carried for this packet until this file existed:
  "`bark.*` / `cue.*` records and the one dispatcher that turns a prank's ids into `playBark` / `playCue`", owner
  "Content + Audio", status "PLANNED". **`PACKETS.md:291`** on `main` is the sentence this file retires — "No
  `BARK-001.md` yet; that absence is the state, not a gap."
- **D-753** — `docs/ws4/00_decisions.md:185-192`: barks and cues become records with `SHIPPED_BARKS` /
  `SHIPPED_CUES`, the executor's `npcReactionIds` / `audioCueIds` feed "a single dispatcher that calls
  `playBark`/`playCue`", a bark naming a missing record is "the D-752 silence", and "the dispatcher is the only
  code that turns a content id into an audio call" — that last clause is what §"Why this row, and why nothing
  else" checks by `grep`. **`docs/ws4/01_sequence.md:205-226`** is this row's spec: the objective, the owned paths,
  and the three-clause exit gate quoted under *Definition of done*. Its `## 6` deferred-items list already says of
  barks that "the records exist, the bytes do not; the voice-lab question (Q1) is the unblocking decision, not the
  dispatcher" (`docs/ws4/01_sequence.md:279-280`) — the plan expected this row to ship silence with paperwork.
- **PRNK-001** — `docs/packets/PRNK-001.md:274-287` (Notes 4, the ledgered thirteen-warning list this row pays down).
- **The event contract** — `packages/shared/src/events.ts:54-62`: `prank.triggered`, and the two beats this row
  subscribes to, `prank.effect { prankId, position, noisePriority }` and `prank.reacted { prankId, npcId, reaction }`.
  There is no `prank.started`, `prank.interrupted` or `prank.completed` event in the repo — those names appear in
  `PACKETS.md`'s prose, not in the `EventPayloads` map — and the executor publishes exactly these three
  (`packages/game-core/src/pranks/executor.ts:192`, `:247`, `:267`). `prank.reacted`'s `reaction` is a plain
  `string`, because 04's `reactSteps` are sometimes verbs; it is a *candidate* bark id, and the lookup rule belongs
  to the subscriber.
- **The audio port** — `packages/shared/src/audio.ts:42-59` (`IAudio`), `:24-29` (`PlayOptions`), and the adapter
  that implements it: `packages/audio/src/audio-adapter.ts:291` (`playCue`), `:303` (`playBark`), `:384` (the
  private `play(id, options, defaultBus, loop, note)` both funnel into), `:437-498` (panning). The adapter turns an
  id into an asset url and resolves missing bytes as logged silence; this packet supplies the records those ids name
  and never invents one.
- **The bus events this row did *not* use** — the same map declares `audio.bark { barkId, speaker }`,
  `audio.sfx { cueId, position? }`, `audio.music` and `audio.redbulls` (`packages/shared/src/events.ts:92-95`), and
  `packages/cutscene/src/manager.ts:361` publishes `audio.bark` for cutscene bark steps. **Nothing subscribes to any
  of them**: `@rbr2/audio` never references `EventBus`. This row calls the port directly rather than building that
  bus→`IAudio` relay, because deciding whether audio should be driven by events or by direct calls is an
  architecture question, not a content row — flagged under *Notes*, not decided here.
- **The boot rules** — AUD-001's own record (`docs/packets/AUD-001.md`): one `AudioManager` per boot, never
  `initContext()` at boot time, and a cue whose bytes never arrived is a console line and never a throw. And
  `docs/context/08_AGENT_WORKFLOW.md` §6 (D-814: branch, commit, push, PR; D-826: hand over a state summary).

## Boundaries

**Owned and not to be touched by anyone else right now** (the tracker's `Modules:` for this row is
`packages/content/` · `apps/web/src/`):

- `packages/content/json/barks/prank_reactions.json`, `packages/content/json/cues/prank_effects.json` — new
- `packages/content/schemas/bark.schema.json`, `packages/content/schemas/cue.schema.json` — new
- `packages/content/src/index.ts`, `packages/content/src/index.test.ts` — the loaders and their pins
- `apps/web/src/prank-audio-wiring.ts`, `apps/web/src/prank-audio-wiring.test.ts` — new
- `apps/web/src/boot.ts`, `apps/web/src/boot.test.ts`, `apps/web/src/main.ts` — the lifecycle seam
- `test/prank-executor-boot.test.ts` — the integration pin that `prank.reacted` carries a resolvable bark id
- `tools/content-validate/src/pack.test.ts`, `tools/content-validate/src/schemas.test.ts` — the census pins

**Architecture-owned or another packet's; read from, never edited here:**

- `packages/shared/**` — `prank.effect` / `prank.reacted` and the `IAudio` port are already what this row needs; no
  event, payload, or port member changed, and none was added.
- `packages/audio/**` — AUD-001's. Its `PlayOptions` has no loop field and its panner has no listener to pan
  against, and this row does not widen it; the gaps are recorded instead.
- `packages/game-core/**` — PRNK/CROWD/AUTH's. The executor is the only emitter of `prank.reacted` and this row
  does not touch it, including its `targetId !== undefined` precondition (see *The `targetId` truth*).
- `packages/content/json/pranks/*.json` — PRNK-001's; the cue ids referenced there were already written. This
  row adds the records those names point at and edits nothing in them.
- `docs/STATE_OF_THE_GAME.md:59` carries the "13 dangling references are an accepted ledger" line. The ledger
  moves when this lands; that file is not in this row's owned paths, so the change is flagged under *Notes*
  rather than made.

## Plan

Eleven files, all of them on this row's `Modules:` line. The order is content first, then the seam that reads it,
because the dispatcher has to index records that already exist:

| # | File | What it does |
| --- | --- | --- |
| 1 | `packages/content/schemas/bark.schema.json` (56, new) | The shape of a bark: `id`, `displayName`, `debugLabel`, `speaker` (a `char.*` reference), `text`, optional `assetId`, optional `description` / `tags`. `additionalProperties: false`. |
| 2 | `packages/content/schemas/cue.schema.json` (54, new) | The shape of a cue: the same identity block, then `bus` (a mix intent, an enum over the seven `AudioBus` strips), optional `loop`, optional `assetId`, optional `description` / `tags`. `additionalProperties: false`. |
| 3 | `packages/content/json/barks/prank_reactions.json` (55, new) | Five barks. |
| 4 | `packages/content/json/cues/prank_effects.json` (69, new) | Seven cues. |
| 5 | `packages/content/src/index.ts` (+~60) | Registers both kinds in `CONTENT_KIND_SOURCES` and exports `SHIPPED_BARKS` / `SHIPPED_CUES` (321 lines total) — raw records, for the same reason every other accessor here is raw: there is no bark or cue *grammar* to parse into. |
| 6 | `apps/web/src/prank-audio-wiring.ts` (340, new) | `subscribePrankAudio({ bus, audio, definitions, barks, cues, report })` → unsubscribe. The only new logic in this row. |
| 7 | `apps/web/src/boot.ts` (+~40 of 2,031) | Imports it at `:119`, constructs it at `:1311` next to the VFX wiring, tears it down at `:1923` inside `handle.dispose()`. |
| 8 | `apps/web/src/main.ts` (+~8 of 231) | Passes `SHIPPED_BARKS` / `SHIPPED_CUES` into `boot()`. |
| 9 | `apps/web/src/prank-audio-wiring.test.ts` (421, new) | The dispatcher's rules, one case each, against a fake `IAudio`. |
| 10 | `apps/web/src/boot.test.ts` | Boot-level pins: subscription exists, records reach the dispatcher, disposal unsubscribes. |
| 11 | `test/prank-executor-boot.test.ts` (+~60 of 730) | The integration exit gate: a real executor run ends with a bark the pack can resolve. |
| — | `tools/content-validate/src/pack.test.ts`, `…/schemas.test.ts` | Census re-pins: `recordCount` 458 → 472, `kindCounts` gains `bark.` and `cue.`, the dangling-reference debt list shrinks from 13 to 3, the schema set from 7 to 9. |

## What shipped — the records

**`json/barks/prank_reactions.json`** — the first bark manifest in the repo. `speaker` is a `char.*` reference, so
the shape pass refuses a line no shipped character can say, and a bark's `assetId` defaults to its own id: a bark
record and the eventual recording are the same address.

| id | speaker | line | referenced by shipped content? |
| --- | --- | --- | --- |
| `bark.student_laugh` | `char.generic_student` | "Ha! Did you see his face?" | **yes** — `prank.pull_my_finger`'s `reactSteps` and `npcReactionIds` |
| `bark.student_panic` | `char.generic_student` | "Fire alarm! Everybody out!" | **yes** — `prank.fire_alarm`'s `reactSteps` and `npcReactionIds` |
| `bark.hall_monitor_stop` | `char.generic_hall_monitor` | "Hey! Stop right there!" | no — authored for D-753's named example set |
| `bark.principal_in_my_office` | `char.generic_principal` | "Student! My office. Now!" | no — same |
| `bark.alarm_pull_confetti` | `char.generic_student` | "Somebody pulled the alarm! It's confetti!" | no — same |

**`json/cues/prank_effects.json`** — seven cues, and the honest split matters more here than anywhere else in the
file: **four of the seven are named by shipped prank records; three are declared ahead of use.**

| id | bus | loop | named by a shipped prank record? |
| --- | --- | --- | --- |
| `cue.cartoon_fart` | `sfx` | — | yes — `prank.pull_my_finger` `effectSteps`, `audioCueIds` |
| `cue.alarm_ring` | `sfx` | — | yes — `prank.fire_alarm` `effectSteps` |
| `cue.fire_bell_loop` | `ambience` | **yes** | yes — `prank.fire_alarm` `effectSteps`, `audioCueIds` |
| `cue.fire_alarm_pull` | `sfx` | — | yes — `prank.fire_alarm` `audioCueIds` |
| `cue.steam_burst` | `sfx` | — | **no** — declared ahead of use; `vfx.steam_burst` is the id `prank.fire_alarm` carries, and that is a VFX id with no VFX pack behind it |
| `cue.confetti_pop` | `sfx` | — | **no** — declared ahead of use (D-753's example set) |
| `cue.fire_alarm_horn` | `redbulls` | — | **no** — declared ahead of use |

An earlier draft of that file's `$comment` claimed all seven ids were referenced by shipped prank records. They
are not, and the comment now says which four are and which three are not. A content comment that overstates its
own provenance is worse than no comment, because the next reader will trust it.

## What shipped — the dispatcher

`apps/web/src/prank-audio-wiring.ts` exports six functions and five types; one of the functions is the seam boot
calls, and the other five are the pure mappings a vitest can pin without a bus or an adapter.

```ts
subscribePrankAudio({ bus, audio, definitions, barks, cues, report }) → () => void
```

`audio` is deliberately `Pick<IAudio, "playCue" | "playBark">` (`:94`) — the two port methods this seam can reach.
Everything else on `IAudio` (`unlock`, `setMusic`, `setBusLevel`, `status`) belongs to `boot.ts`; taking the whole
port here would have invited the dispatcher to make music or change levels, which is not its job. `definitions` is
the same `PrankDefinitionLookup` the executor was built with, read as `definitions.definition(payload.prankId)` —
not a second copy of the content.

### Two subscriptions, and who owns the order

`prank.effect` is handled first because the executor publishes it first; its handler plays cues in the order the
prank record lists them. `prank.reacted` is handled second. Both subscriptions go away when the returned unsubscribe
runs, and `boot.ts:1923` calls it inside `handle.dispose()` — before `audioGate.detach()` (`:1928`) and before
`audio.dispose()` (`:1929`). Stop asking for sound, then let go of the device that makes it.

Both beats are published on the same tick (both from `startPrank`), so a cue and a bark land in one beat. The order
they reach the port in is the executor's publish order, not a choice made here.

### Where a cue id comes from

`prank.effect` carries only `{ prankId, position, noisePriority }` (`packages/shared/src/events.ts:61`), so the cue
ids cannot come from the event. They come from the registered `PrankDefinition`, which is why the function takes
`definitions` — the same `PrankDefinitionLookup` the executor was built with, read through its `definition(id)`
accessor, not a second copy of the content.

1. `definitions.definition(payload.prankId)`. An unregistered prank reports `<prankId> is not registered — no effect
   sound to play` and plays nothing; no synthesized cue id.
2. `prankEffectCueIds(definition)` merges `effectSteps` then `audioCueIds` through a `Set`, keeping first-seen order,
   and keeps only what starts with `cue.`.
   The dedupe is load-bearing, not tidiness: **`prank.pull_my_finger` lists `cue.cartoon_fart` in both arrays**
   (`packages/content/json/pranks/pull_my_finger.json:16` in `effectSteps` and `:19` in `audioCueIds`), and this row's
   exit gate is *exactly one*
   `playCue` for that id. A naive concat rings it twice.
3. Non-`cue.` entries are dropped here (`apps/web/src/prank-audio-wiring.ts:185`). `effectSteps` is one flat
   `readonly string[]` (`packages/game-core/src/pranks/definition.ts:120`) that mixes VFX ids, bare verb labels and
   audio ids with nothing in the type to separate them, and the VFX half of the same problem is filtered the mirror way
   at `apps/web/src/prank-wiring.ts:361`. Both halves stay pure functions of the definition and the payload — no bus,
   clock or DOM reference in either — which is what lets vitest pin them exhaustively. They sit in sibling modules in
   `apps/web/src/`, neither importing the other.

The bus a cue lands on comes from the cue record when it declares one (`record.bus`, and the record's `assetId` when
it authors one — D-753's rule is that it equals the id); otherwise the dispatcher passes no options and lets
`AudioAdapter` apply its own default, rather than this row choosing a bus for it.

### Where a bark id comes from

`prank.reacted` carries `{ prankId, npcId, reaction }` (`packages/shared/src/events.ts:62`) and `reaction` is
already the id: `packages/game-core/src/pranks/executor.ts:265-269` emits **one event per `npcReactionIds` entry**,
only when the start request named a `targetId`, and passes each entry through verbatim. The dispatcher therefore
**reads `payload.reaction` and looks nothing up** — no actor map, no synthesized `bark.*`, no re-derivation from the
prank definition that would risk a second, different answer. It then requires the id to start with `bark.`, and takes
the speaker from `payload.npcId` — the NPC that actually reacted — falling back to the record's authored `speaker`
only when the event has no throat to offer, and plays nothing when neither gives one, because
`IAudio.playBark(barkId, speaker, options)` cannot be called without a `CharacterId`
(`packages/shared/src/audio.ts:48`). The record's speaker is a stand-in by necessity: `npcReactionIds` is a
per-*prank* list, so per-NPC lines are not expressible in v0.3's grammar (CCR-2, `docs/packets/PRNK-001.md`).

### Six situations, and the one thing that is never one of them

| Situation | What happens | Why |
| --- | --- | --- |
| `prankId` not registered | one report line, nothing plays | The content is the only source of ids, and an unregistered prank firing is a fault worth naming. |
| `effectSteps` entry that is not `cue.*` | dropped, no report | A VFX id or a bare verb label travelling in `effectSteps`; the renderer owns the first and neither has audio meaning. |
| `cue.` id with no record | **still plays** as authored, on the default strip, plus a report line | D-753 made the id the address — the record supplies mix intent, not existence. Muting a prank over a missing record would swap D-752's *logged* silence for an unlogged one. |
| `bark.` id with no record | **still plays** as authored, with no line of copy, plus a report line | Same reasoning; and `reaction` is a plain `string`, so a content fix must never require a code change. |
| `reaction` that is not a `bark.` id | report, nothing plays | A 04 react-step verb is a label, not a filename — asking the adapter for it would invent a clip. |
| no `char.*` speaker from event or record | report, the line is not played | `playBark` has no default speaker, and inventing a character to fill the parameter would be inventing content. |

Missing **bytes** are not on that list. A record whose clip was never committed still dispatches; `AudioAdapter`
resolves it to silence and logs one line (D-752). That is the row's whole point: a prank with no sound succeeds, and
the reason is in the console.

### Nothing in this file throws

Every call into the port goes through one local `attempt` helper (`:279-286`) that catches in place, reports
`prank-audio: could not play <id> for <prankId> — <message>`, and carries on with the remaining cues. That is
stricter than the bus requires — `packages/game-core/src/core/event-bus.ts:91-102` already catches a throwing
listener and continues to the next one — but the catch unwinds *this* listener, so the first cue an adapter refuses
(a graph past `dispose()`, a `dispose()` racing a prank's last beat) would otherwise cost the rest of the same
prank's cues, and the bus's own report cannot name which cue or which prank. `report` is this seam's channel for
both skips and throws, same shape as the VFX sink's.

## The `targetId` truth

`docs/ws4/01_sequence.md:221-226` gives the exit gate as one `playBark` for `bark.student_laugh` and one `playCue`
for `cue.cartoon_fart` through a spy, in beat order — the bark half arriving on `prank.reacted`, in the reacting
NPC's voice. The mechanism is
built and pinned by tests; whether any of it fires in normal play is a question this row cannot answer, and the reason
is upstream of this packet.

`packages/game-core/src/pranks/executor.ts:265-267` publishes `prank.reacted` **only when the start request named a
target**:

```ts
if (request.targetId !== undefined) {
  … bus.emit("prank.reacted", { prankId: definition.id, npcId: request.targetId, reaction });
}
```

`targetId` is optional on `PrankStartRequest` (`packages/game-core/src/pranks/executor.ts:111-114`). In `apps/web`
the only wiring that reaches `executor.start` is the interaction prompt system's `startPrank`, which boot supplies as
`startPrank: { start: (prankId, request) => prankExecutor.start(prankId, request) }` (`apps/web/src/boot.ts:1270`;
the port it fills is `packages/game-core/src/interaction/interaction-prompt-system.ts:171`). Whether that call carries
a `targetId` when a player pulls the fire alarm is settled inside the interaction system, and **this row has not
measured it**. That is the one open flag on the exit gate's second clause: if no live path supplies a `targetId`, a
bark record can exist, a dispatcher can be listening, and the hallway can still be silent.

So `test/prank-executor-boot.test.ts` runs both halves and labels them. The real traversal runs and asserts the cue
half fires — exactly one `cue.cartoon_fart` on the `sfx` bus (`:706`, `:710-711`) — and the same run's bark list is
asserted **empty** (`:721`), because that traversal produced no `prank.reacted`. The test then publishes one
`prank.reacted` by hand (`:722-726`) and asserts the bark that must follow (`:727-728`). The comment above those
lines says out loud which half is simulated and why.

**Deliberately not fixed here.** Making the prompt path resolve a nearby actor needs a target-resolution rule no spec
names, and having the shell synthesize a `CharacterId` instead would be the content-invention error this dispatcher
exists to prevent. It is flagged for Architecture under *Definition of done* rather than patched. The mechanism is
proven; its live reach is stated, not dressed up.

## What is not implemented

Everything in this table is a fact about the tree, not a promise. Each row says what the content declares, what the
port can actually do, and what this row refrained from doing about it.

| Declared | Port reality on this branch | What this row did |
| --- | --- | --- |
| `cue.fire_bell_loop`'s `loop: true` | `PlayOptions` has no loop or duration field (`packages/shared/src/audio.ts:24-29`); the adapter's looping is internal and reached only by `setMusic` (`packages/audio/src/audio-adapter.ts:384`, `:552`) | Declared, schema-enforced, **read by nothing**. Not faked: the bell plays once, as a one-shot. |
| Positional cues | `PlayOptions.positional` exists and the adapter builds a `PannerNode` (`:437-498`, with `positionalFallbacks` for hosts lacking one), but no code in the shell moves `AudioContext.listener` | The dispatcher sends **no** positional data. Panning against a listener that never moves is worse than centring. |
| Sustained / looping playback generally | `setMusic` is the port's only sustained seam | Not called. A loop seam on `IAudio` is a `packages/shared/**` change — Architecture's call, not this row's. |
| Live NPC reactions from ordinary prompts | `prank.reacted` exists only for a start request that named a `targetId` (`packages/game-core/src/pranks/executor.ts:265-267`); whether the prompt path supplies one is unmeasured here | The dispatch rule is proven by a hand-published event, and the natural-run assertion states plainly that its bark list is empty — see *The `targetId` truth*. |
| Audio bytes for all twelve ids | CR-4-3 commits no audio assets | Twelve records, zero clips. Every dispatch resolves to D-752's logged silence, which is the *expected* outcome and is stated in the PR body as `docs/ws4/01_sequence.md:294` demands. |

Three cues (`cue.steam_burst`, `cue.confetti_pop`, `cue.fire_alarm_horn`) and three barks
(`bark.hall_monitor_stop`, `bark.principal_in_my_office`, `bark.alarm_pull_confetti`) are **intentionally unreferenced
authored records**. They are not dead weight pretending to be used: the tables above say so, and they exist so the
next prank or stunt row points at a real record instead of inventing an id in code.

## Verification

All eight gates on the final tree, in `package.json`'s order. The battery was run twice: once at the end of the code
work — that pass was drift-hashed across the battery, `dde04100768ef9e9` → `dde04100768ef9e9`, **no drift** — and once
more after the last proofread of this file, whose eight exits are all **0** (`/tmp/g4_lint.exit` …
`/tmp/g4_e2e.exit`). The only files that changed between the two batteries are this packet's own markdown and
`PACKETS.md`, which no gate reads.
The battery ran on the tree the branch's two code commits carry (`bbb2474`, `3f49d93`) on top of `origin/main` at
`827a816` (AUD-001's merge); this file and `PACKETS.md` are the only commits after it, and no gate reads either.

**A third pass, after the citations in this file were corrected.** Same code tree, docs-only delta: `pnpm lint`,
`pnpm test:integration`, `pnpm build` and `pnpm test:e2e` exited **0** (`/tmp/g5_lint.exit`,
`/tmp/g5_integration.exit`, `/tmp/g5_build.exit`, `/tmp/g5_e2e.exit` — e2e **22 passed** in 1.7 m), `pnpm test` again
measured **85 files / 1,897 tests**, `pnpm content:validate` again **15 / 472 / 0 / 3**, and `pnpm typecheck` /
`pnpm assets:validate` again exit **0**. `origin/main`'s content baseline was re-measured the same way in a throwaway
worktree of `827a816` — **13 files / 458 records / 0 errors / 13 warnings, 7 schemas** — which is the left column of
the table below rather than a figure carried over from row 8. One leg of this pass first came back **129** with no
diagnostic lines at all, the same `SIGHUP`-from-polling artifact described under this section; it is counted only from
the detached re-run, which is what `/tmp/g5_lint.exit` records.

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | exit **0** |
| Content | `pnpm content:validate` | exit **0** — **15 files / 472 records / 0 errors / 3 warnings**; kinds `barks: 5, chars: 5, cues: 7, cutscenes: 2, flag: 1, pranks: 2, props: 52, zones: 2`; manifest yes; **9 schemas** |
| Assets | `pnpm assets:validate` | exit **0** — 1 manifest / 2 entries / 0 errors / 0 warnings (untouched) |
| Typecheck | `pnpm typecheck` (= `pnpm -r typecheck` + `pnpm typecheck:root`) | **rc=0** and **rc=0** — every workspace `Done`, `apps/web` and `apps/character-designer` included |
| Unit | `pnpm test` | exit **0** — **85 files / 1,897 tests passed** |
| Integration | `pnpm test:integration` | exit **0** — **20 files / 132 tests passed** |
| Build | `pnpm build` | exit **0** |
| E2E | `pnpm test:e2e` | exit **0** — **22 passed** (1.8 m) |

Honest footnote on the battery: the typecheck leg of the **first** pass came back **exit 129**, not 0. It is not a
code result — the log's only failure lines are `apps/web typecheck: Failed` / `apps/character-designer typecheck:
Failed` with **zero `error TS` lines**, and the driver's own log says `Hangup`: polling that battery from another
command sent the leg `SIGHUP`. It was re-run alone on the same tree (`rc=0` / `rc_root=0`), and the second full
battery's typecheck leg then exited **0** inside the battery, which is the number in the table above. A number
recorded because a poll killed a process is worse than no number.

**Counts, and where each one came from** — the delta is this packet's, and it is fully accounted for:

| | `main` at `827a816` | this branch | delta |
| --- | --- | --- | --- |
| Unit files / tests | 84 / 1,871 (row 8's figures) | **85 / 1,897** | +1 file (**`prank-audio-wiring.test.ts`, 19 tests**), +7 cases: `content/src/index.test.ts` 13 → 14, `schemas.test.ts` 50 → 56 |
| Integration files / tests | 20 / 131 | **20 / 132** | +1 case, all of it `test/prank-executor-boot.test.ts` 10 → 11 |
| Content files / records / errors / warnings | 13 / 458 / 0 / **13** | 15 / **472** / 0 / **3** | +2 files (the two records), +14 records, **−10 warnings** |
| Assets | 1 / 2 / 0 / 0 | unchanged | nothing to do with this row |
| `boot.test.ts` | 87 tests | 87 tests | no case added; two census equalities move (`listeners 3 → 5`) |
| `pack.test.ts` | 68 tests | 68 tests | re-pinned in place: `recordCount 458 → 472`, `warningsIn(…) 13 → 3` |

The **13 → 3** is this packet's whole effect on the ledger. PRNK-001's Notes 4
(`docs/packets/PRNK-001.md:274-287`) counts the thirteen as twelve warnings over eight ids from the two prank
records, plus `item.bottle_rocket`. Of those twelve, two are `vfx.*` and ten are `cue.*` / `bark.` — six naming
`cue.cartoon_fart`, `cue.alarm_ring`, `cue.fire_bell_loop`, `cue.fire_alarm_pull` and four naming
`bark.student_laugh`, `bark.student_panic`, counted per record-field-target rather than per mention. Those ten are
what these two record files retired; the arithmetic is Notes 4's, the 3 is measured.
`tools/content-validate/src/pack.test.ts:843` now pins the survivors, and `:861` says which half of the list
BARK-001 paid off. What is left is not audio's: `vfx.steam_burst` and `vfx.stink_cloud` (no VFX pack) and
`item.bottle_rocket` (CORE-005's inventory).

## Deviations, and what was deliberately not touched

`git diff --name-only origin/main...HEAD` lists sixteen files, two of which are this packet's own records
(`PACKETS.md`, `docs/packets/BARK-001.md`). Of the fourteen that do the work, six are named owned paths in
`docs/ws4/01_sequence.md:212-219` — the two record files, the two schemas, `packages/content/src/index.ts`
("exports + registration") and `apps/web/src/boot.ts` ("wire it") — and a seventh,
`tools/content-validate/src/pack.test.ts`, is the same list's "the validator's fixture for the two records". The
remaining seven are not named, and each is asked for by the packet's own plan:

| File | Why |
| --- | --- |
| `apps/web/src/prank-audio-wiring.ts`, `apps/web/src/prank-audio-wiring.test.ts` | The dispatcher the spec's owned paths place at `packages/game-core/src/audio-dispatch/**` — same object, different directory, and the reason is the next section, not a preference. |
| `apps/web/src/main.ts` | Not named by the spec, and it is where the records actually arrive: `SHIPPED_BARKS` / `SHIPPED_CUES` are handed to the `contentBarks` / `contentCues` boot options those lines document (`apps/web/src/boot.ts:451-460`). |
| `apps/web/src/boot.test.ts` | Adds no case; it moves one census equality, panel `listeners 3 → 5`, and rewrites the comment that explains the count (`apps/web/src/boot.test.ts:860-867`). That single equality is the machine-checked proof both subscriptions exist in the real composition root. |
| `test/prank-executor-boot.test.ts` | PRNK-002's file owns the executor's stage order, which this packet must not regress — so that file is the only honest home for the rule "`audioCueIds` still becomes `vfx.*` effects, unchanged", and for the natural-traversal evidence in §"The `targetId` truth". |
| `packages/content/src/index.test.ts`, `tools/content-validate/src/schemas.test.ts` | Registering the two schemas is the plan's first row, and these are the two files where every other registration is pinned — `index.test.ts` goes 13 → 14, `schemas.test.ts` 50 → 56. |

**The dispatcher is in the shell, not in `game-core`.** The spec's owned paths for this row
(`docs/ws4/01_sequence.md:212-219`) name `packages/game-core/src/audio-dispatch/**` and its colocated
`dispatch.test.ts`. What shipped is `apps/web/src/prank-audio-wiring.ts` and
`apps/web/src/prank-audio-wiring.test.ts`. The reason is that the seam needs three things that only exist
together in the composition root — the live `IAudio`, the `PrankDefinitionLookup`, and the buses — and its twin
rule, "`effectSteps` that are not `vfx.*` are not sounds", already lives in `apps/web/src/prank-wiring.ts`.
Putting it in `game-core` would hand a bus subscription and an `IAudio` import to a package whose entries in
`docs/context/08_AGENT_WORKFLOW.md`'s scope table are the prank flow (workstream 6, `packages/game-core/src/pranks/**`)
and the loop/bus (workstream 3, `…/src/core/**`) — neither of which names playback — while `apps/web/**` is exactly
what workstream 1 owns, and is where PRNK-002 already put the VFX half of the same beat. D-753's own requirement is
locational: "the dispatcher is the only code that turns a content id into an audio call"
(`docs/ws4/00_decisions.md:191-192`), and that property holds wherever the file sits. Flagged as a workstream
question for Architecture, not quietly relocated. The spec's second owned-path item,
"`packages/content/json/manifest.json` … only if D-752's manifest-kind decision needs a row", needed none: the pack
loads and the validator still reports `manifest: yes` with no new kind.

Not touched, deliberately:

- **`packages/audio/**`** — `@rbr2/audio` still has no bus import, which is the point. The one-line
  "`audio.bark` has no consumer yet" note in `packages/audio/src/audio-adapter.ts` was **not** added: that file
  is AUD-001's, and AUD-001 lives on `main` now with no branch left to amend. That note is a follow-up for
  whoever next touches the adapter.
- **`packages/shared/**`** — Architecture-owned (`AGENTS.md`). Nothing here needed a shared change; the loop gap
  in *Notes* is exactly the kind of change this row is not allowed to make.
- **`docs/STATE_OF_THE_GAME.md`** — not in this row's owned paths, so its v0.1 scorecard row 14 was not edited:
  it still reads
  "13 dangling `cue.` / `vfx.` / `bark.` references are an accepted ledger" (`docs/STATE_OF_THE_GAME.md:59`),
  while the gate on this branch reports **3**. That file is a snapshot measured on `main` at `fcce371` and carries
  no owner table or ownership rule, so there is no rule here that let this row push to it — the correction is
  flagged under *Notes* for whoever next measures the page.

## Definition of done

The exit gate is `docs/ws4/01_sequence.md:221-226`, clause by clause.

- [x] **The barks and cues validate** — `pnpm content:validate` is green with 5 barks and 7 cues, 0 errors. The
      two schemas are the 8th and 9th in `packages/content/schemas/` and are registered on both sides
      (`packages/content/src/index.ts`, `tools/content-validate/src/schemas.ts`).
- [x] **The prank cross-references resolve, and the zero-warning clause for `bark.` / `cue.` ids holds** — the
      gate's wording is "zero warnings for `bark.`/`cue.` ids", and there are none: the ten PRNK-001 Notes 4
      audio warnings are retired, and the three that remain name `vfx.steam_burst`, `vfx.stink_cloud` and
      `item.bottle_rocket`. Pinned at `tools/content-validate/src/pack.test.ts:843`.
- [x] **Exactly one `playCue` for `cue.cartoon_fart` and one `playBark` for `bark.student_laugh`, through a spy,
      in beat order** — the cue half is asserted as a single-element list
      (`apps/web/src/prank-audio-wiring.test.ts:326-335`); the bark half is asserted as a single-element list of
      `{ barkId, speaker }` at `:370-383`, with the throat taken from the event's `npcId` and the record's `speaker`.
      The spy is this repo's equivalent of the gate's `MockAudio` — a recording `IAudio` double in
      `apps/web/src/testing/`, the shape `e2e/audio-gate.spec.ts` and `boot.test.ts` already use, because vitest
      `fn` spies are not the house style here.
      **Honest qualification:** the gate says "a successful `prank.pull_my_finger` produces" both. For the cue that
      is exactly what happens in a real traversal. For the bark it is not — the dispatcher's rule is right and the
      executor never reaches the emit, because the traversal's start request names no `targetId` and this row has not
      measured a live path that does (§"The `targetId` truth"). The end-to-end case therefore publishes the reaction
      by hand and says so. This box is ticked for the dispatcher; the traversal half is *not* done, and is the first
      item under *Notes*.
- [x] **A prank whose bark is missing still succeeds, with one log line** — `:357-368` (cue with no record plays
      as authored and reports the pack is short), `:259`/`:272` (a bark whose record never arrived, and a bare label
      that is not a line), and `:385-403` (an adapter that refuses still yields one log line per call and no throw
      out of the listener).
- [x] **One dispatcher, and only one** — `apps/web/src/prank-audio-wiring.ts` is the only thing in the repo that
      calls `playCue`/`playBark` off an event; `packages/audio/**` is untouched and imports no bus. The bus-listener
      census in `boot.test.ts` moving `3 → 5` is the machine-checked half of this claim.
- [x] **`audio.bark` is not adopted here** — `packages/cutscene/src/manager.ts:361` still emits it, and a grep for
      `"audio.bark"` across `packages/`, `apps/` and `test/` (TypeScript, non-`dist`) finds only that emit, the
      declaration in `packages/shared/src/events.ts:92`, and two test files; nothing in `apps/web` subscribes. The
      cut stays cut, and this row's dispatcher listens to `prank.*` events instead.
- [ ] **Manual: the first click unlocks audio, the cue plays if bytes exist, and the console is quiet when they do
      not** — **not run, nothing attached**; no display and no audio device, and no clip exists for any of the
      twelve ids. AUD-001's `e2e/audio-gate.spec.ts` covers the gesture half in a headless browser and is still
      green.
- [ ] **A human confirms the dispatcher is the only place prank sound is decided** — true by `grep` and by
      construction; it still wants a reviewer's eye.

## Handover

- Branch `task/BARK-001-bark-cue-records-and-prank-audio-dispatch`, based on `main` at `827a816` (AUD-001).
  This branch does **not** stack on an unmerged packet: AUD-001 is already merged, and it is the unlock gate and
  the boot line that landed there which §"Boundaries" builds on.
- Two code commits carry the feature — `bbb2474` (the twelve records, their two schemas, and both registrations) and
  `3f49d93` (the dispatcher, its boot wiring and teardown, and the tests) — followed by the records commits
  (`cca819c` this file plus the tracker row naming those two SHAs, then `f985fe3` and `0a414c4`, corrections to this
  file's own wording). All of them are **pushed** to `origin/task/BARK-001-bark-cue-records-and-prank-audio-dispatch`;
  this line names them rather than counting them, so the count cannot go stale under its own next edit.
- This box has no local `main` ref; every "against main" figure here is measured against `origin/main` at `827a816`.
  The gate battery ran on the tree the two code commits carry; only this file and `PACKETS.md` were committed after it.

- No `gh` CLI and no `GITHUB_TOKEN` on this machine, so the PR body is written out in full in the handover
  reply. Nothing here claims a PR was opened.

## Notes / open questions

Flagged, not decided:

1. **`prank.reacted` has no producer in the game code.** `grep` over `packages/` and `apps/` finds it published
   only from `packages/game-core/src/pranks/executor.ts` — and only when a `targetId` exists (§"The `targetId`
   truth"). So the five `bark.*` records are reachable today from tests and from prompts that resolve an NPC,
   and from nothing else. Should live-NPC target resolution be wired here, or left to the crowd/patrol rows
   work? This row assumes the latter and says so rather than inventing an actor.
2. **`loop: true` is declared on `cue.fire_bell_loop` and cannot be honoured.** `PlayOptions`
   (`packages/shared/src/audio.ts`) has no loop or duration field; looping lives only behind `IMusicPort.setMusic`.
   Either the port grows a loop field or the cue's `loop` is decoration. That is a shared-interface change —
   Architecture's call, not this row's.
3. **`positional` is deliberately never requested for cues.** The adapter wires a positional voice at
   `packages/audio/src/audio-adapter.ts:437-441` and builds its `PannerNode` in `makePanner` (`:462-498`, where
   `positionalFallbacks` counts hosts that offer none), but
   neither `IAudio` nor the adapter exposes anything that moves the listener — there is no `setListener` to call —
   so every pan would be measured against an ear that never leaves the origin. When something does move the listener,
   does this dispatcher start sending positions, or is that a second packet?
4. **The fire alarm asks for its bell twice, in two different namespaces of intent.** `prank.fire_alarm` lists
   `cue.alarm_ring` and `cue.fire_bell_loop` in `effectSteps` (`packages/content/json/pranks/fire_alarm.json:17`) and
   `cue.fire_alarm_pull` plus `cue.fire_bell_loop` again in `audioCueIds` (`:20`); the records give each its own
   `assetId` (equal to its id, per D-753), and only the loop declares `loop`. Because nothing reads `loop` (Notes 2),
   one prank currently plays the one-shot and the loop back to back as two unlooped voices. Is the fix to drop the
   loop from the prank's lists, or to hold the content as authored until the port grows the seam? This row held the
   content — the bytes do not exist, so nobody has heard the doubling yet.
5. The **3 surviving cross-reference warnings** (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`) are
   printed in this packet's evidence because the packet's gate asks for them. They belong to WRLD/CRD work and are
   not this row's to fix. Ten older warnings — the prank records naming `cue.*` and `bark.*` ids no record declared,
   counted per record-field across `audioCueIds`, `effectSteps`, `reactSteps` and `npcReactionIds`
   (`docs/packets/PRNK-001.md:274-287`) — are what these twelve records retired, which is why the count is ten and the
   distinct ids are six.



---

## Tracker-state correction — `CLEAN-001`

*Added 2026-12-27 by [`CLEAN-001`](CLEAN-001.md), the off-wave cleanup packet whose owned-paths list includes the finding records of the Wave 4 packets with stale tracker state. Nothing above this line is rewritten: the prose above is the record of what the box that wrote it could see.*

Its status line still describes the pr as this box’s unfinished handover. That was true at authoring time — this machine has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1), so the branch was pushed and the compare link plus the filled PR body were handed over for a human to open. The PR was then opened and merged outside this box, and nothing came back to update the claim. The fact, read off `git log --merges --first-parent origin/main`: **merged as PR #61 (`b679ec2`, 2026-12-25)**. [`PACKETS.md`](../../PACKETS.md) carries it in this packet's row, and `CLEAN-001` added the rule that keeps it from drifting again — *row status is written by the merge, not by the branch that wrote the row*.
