# TASK PACKET: WRLD-006 — the boot zone is read, not assumed

## Packet ID

`WRLD-006` — this file, `docs/packets/WRLD-006.md`. Row 1 of sub-wave 6A in
[`../ws6/01_sequence.md`](../ws6/01_sequence.md) (that file's §2, lines 35–67, is the brief), whose
Delivers column is the whole job: *"the boot zone is resolved — saved `progress.currentZoneId` ??
manifest `bootZoneId` ?? the zone owning `fresh_session` ?? pack order — in one pure module returning
zone **and** source, with one `boot-zone:` line naming both"*. TRUE-1.

## Workstream

**Architecture (`apps/web`)** — the shell's first frame, and nothing else. No shared contract, no
renderer, no content record and no game-core system moved. The one thing this packet cannot close inside
its own workstream is the manifest branch, which is Content's to open (**CR-6-1**,
[`../ws6/02_change_requests.md`](../ws6/02_change_requests.md) §1); it ships with that branch *reported*
rather than silently absent.

## Status / wave position

**Implemented and locally green on `task/WRLD-006-boot-zone-from-manifest`**, cut from `main` at
`f755f0b` (PR #75, the WS6 plan merge — this checkout's `HEAD` at cut time, so no reconciliation is
owed). Measured on the final tree: `pnpm lint` exit 0 · `pnpm typecheck` exit 0 · **unit 94 files / 2 209
tests** · **integration 22 files / 148 tests** · `pnpm build` exit 0 · `pnpm test:e2e` **25 passed**, twice
in a row. The first full browser run on this tree was 24 passed / 1 failed until a test-side parse fix in a
case this packet does not own (**DEV-4**, **F-5**); the two runs quoted above are both after it. A fresh
boot now comes up in `zone.north_entrance` and prints
`boot-zone: zone.north_entrance (fresh_session spawn) (manifest: not reachable) — …` (abridged; the whole
line is pasted under Design). Code and tests ride in one commit (`cacdcb5`); this file, the
`docs/packets/LOG.md` entry and the `PACKETS.md` row ride in the docs commit after it. Both are pushed to
`origin`; the PR itself is handed over as a compare link plus the finished body rather than opened, because
this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1).

## Objective

Stop `boot()` from deciding where the game starts. It hands `bootActiveZones` the **save's** zone and,
on a first run with no save, whatever `@rbr2/content` concatenated first — the north hallway — while two
shipped records (`manifest.json`'s `bootZoneId`, `north_entrance.json`'s `fresh_session` spawn) already
say the player arrives at the north doors. One pure resolver in `apps/web` reads all four sources in
`D-769`'s order, returns the zone **and** the source that decided, and prints both, so the first frame
is content's answer rather than a `[0]`-index.

## Grounding — what the source actually did (read 2026-12-28, `main` at `f755f0b`)

| # | Claim, at source | What it forced here |
| --- | --- | --- |
| 1 | `docs/ws6/00_decisions.md:97-110` (**D-769**) — one resolver, four inputs, one order, and *"each fall-through is a named reason on that line, never silence"*. | `reasons` is part of the return value, not a debug nicety: `describeBootZone` prints it, so a rejection cannot be lost on the way to the report. |
| 2 | `docs/ws6/01_sequence.md:43-51` — `resolveBootZone(input)` returning `{ zoneId, source }`, `source ∈ save \| manifest \| fresh_session \| fallback`; malformed input falls through **with a named reason** and never throws; `bootActiveZones` keeps its signature and still receives arrays. | The module is pure records in / pure object out, and `boot()` still calls `bootActiveZones` exactly once. The resolver decides *which*; that function still decides the weights. |
| 3 | `docs/ws6/01_sequence.md:66-67` — the falsifier: *a save pointing at `nowhere` boots the gym with no line explaining why (not fine)*. | Membership is checked **here**, not deferred: `bootActiveZones` answers an unknown id by quietly weighting the first pack zone, which is exactly how that falsifier would have been produced. |
| 4 | `packages/content/json/manifest.json:3` — `"bootZoneId": "zone.north_entrance"`. | The manifest rung and the `fresh_session` rung agree today, so TRUE-1 holds whether or not CR-6-1 lands; this boot path takes the second rung. |
| 5 | `packages/content/json/zones/north_entrance.json:25` — `"use": "fresh_session"`, a claim only one zone pack-wide may make (`packages/content/schemas/zone.schema.json`, 03 **D-301**). | The third rung reads the records, not a name constant: a pack that moves the doors moves the boot zone. Two claimants is a content fault decided by pack order **plus a line saying so**, not by `find()`'s luck. |
| 6 | `packages/content/src/index.ts:47-48` — the hallway pack is concatenated before the entrance pack; the barrel exports zones, props, characters, pranks, barks, cues and `CONTENT_MANIFEST_FILE` (a **file name**), never the manifest record. | The `[0]` accident is explained, and the manifest branch is **unreachable by design**: parsing `json/manifest.json` from `apps/web` would make the shell a second, validator-shaped reader of a pack file. The input stays unfed; **CR-6-1** is what would feed it. |
| 7 | `apps/web/src/renderer-setup.ts:52,96` — `DEFAULT_BOOT_ZONE_ID = HALLWAY_MAIN_ZONE`, and an empty or unknown request yields `[{ zoneId: savedZoneId ?? DEFAULT_BOOT_ZONE_ID, weight: 1 }]`. | The labelled fallback boot keeps that default. The resolver returns `null` — "the pack answered nothing" — and `boot()` passes `zoneId ?? undefined` rather than minting an id. |
| 8 | `apps/web/src/boot.ts:800` — `messages.push(\`camera-framing: …\`)`, with `:691` and `:799` saying why that is a hand-printed note rather than a `BootStage`. | Same treatment: `BootStage` is a closed union in `@rbr2/shared` (Architecture-owned; adding a member is a change request), so `boot-zone:` is a report note on the boot report. |

## Owned files / paths

Row 1's Delivers column (`docs/ws6/01_sequence.md:23`) names exactly these, and the diff keeps to them
plus the packet record:

- `apps/web/src/boot-zone.ts` — new, 277 lines: `resolveBootZone`, `describeBootZone`,
  `BootZoneInputs`, `BootZoneDecision`, `BootZoneSource`, `FRESH_SESSION_USE`,
  `MANIFEST_UNREACHABLE_NOTE`, `MANIFEST_UNREACHABLE_REASON`.
- `apps/web/src/boot-zone.test.ts` — new, 353 lines / **32** tests, literal records, no pack mocks.
- `apps/web/src/boot.ts` — +17/−1: the import, the single `resolveBootZone` call site replacing
  `bootActiveZones`' saved-zone argument, and the `boot-zone:` line.
- `e2e/smoke.spec.ts` — +9: three assertions inside the existing boot case, pinning the printed line in
  the built bundle.
- `test/boot-zone-resolution.test.ts` — new, 218 lines / **6** tests. Not in the row's path list, and
  required by the row's own exit gate (`:61-64`); declared as **DEV-2**.
- `docs/packets/WRLD-006.md` — this file, plus `PACKETS.md` row 1 and this packet's `docs/packets/LOG.md`
  entry (AGENTS §3).

## No-touch files / paths

`packages/shared/**` (Architecture-owned: no `BootStage` member was added), `packages/content/**`
including `json/manifest.json` and the zone packs (read, never written; **CR-6-1** is a request, not an
edit), `packages/render-three/**`, `apps/web/src/renderer-setup.ts` (its signature is this packet's
constraint, not its target), `packages/game-core/**`, `docs/context/**`, and every other `e2e/**` file —
with the single exception declared as **DEV-4**.

## Canon references

`D-769` (the four-rung order, the printed source, the never-throw-plus-name-a-reason rule), `D-301`
(exactly one zone pack-wide owns `fresh_session`; `docs/ws6/00_decisions.md:399`), `D-723` (read-time
tolerance for a malformed value), `D-770` (cited in `boot-zone.ts` as the reason `after_busted` /
`checkpoint` spawn uses stay unconsumed here), `TRUE-1` (`docs/ws6/README.md`), `CR-6-1` (pending, not
spent), `D-773` / `08:178` (evidence pasted; screenshots are not attachable by an agent).

## Contracts consumed

`SaveEnvelope["progress"]["currentZoneId"]` (a `` `zone.${string}` `` template id, ARCH-004) as
`savedZoneId`; `ZoneId` from `@rbr2/shared`; the string arrays and raw zone records `@rbr2/content`
exports. Nothing outside `apps/web` imports the new module.

## Contracts produced or changed

None in `packages/shared/**`. Two module-level exports in `@rbr2/web`'s own source (`resolveBootZone`,
`describeBootZone`) and one new boot-report line —
`boot-zone: <zone> (<source>) [(manifest: not reachable)] — <reasons>` — which is now an observable
string the smoke gate pins. `bootActiveZones` is untouched in signature and behaviour.

## Design — `apps/web/src/boot-zone.ts`

Pure: it imports the `ZoneId` type and nothing else, reads no storage, touches no DOM, throws on nothing.
`resolveBootZone(inputs)` takes `unknown` for the two external values (a save file is whatever was last
in `localStorage`) and returns `{ zoneId, source, reasons, manifestReachable }`.

| Rung | Input it reads | Label it prints | What makes it step aside (each a named reason) |
| --- | --- | --- | --- |
| 1 `save` | `savedZoneId` — `save.current().progress.currentZoneId` | `(save)` | absent / not a string / not `zone.*` / names a zone this pack does not ship |
| 2 `manifest` | `manifestBootZoneId` | `(manifest bootZoneId)` | **never fed today** — `@rbr2/content` exports `CONTENT_MANIFEST_FILE`, a file name, not the record (**CR-6-1**); prints `(manifest: not reachable)`, then the usual membership test |
| 3 `fresh_session` | `zoneRecords[].spawnPoints[].use === "fresh_session"` | `(fresh_session spawn)` | no record claims it; a claimant whose `id` is not a shipped `zone.*` |
| 4 `fallback` | `zoneIds` — `packZoneIds(contentZones)`, pack order | `(fallback: pack order)` | nothing — if the pack ships one usable zone it wins; if it ships none, `{ zoneId: null }` and `bootActiveZones` keeps its `DEFAULT_BOOT_ZONE_ID` default |

Two rules the brief left to the implementer, decided deliberately:

- **Membership is checked here, not at the seam.** `bootActiveZones` answers an unknown id by weighting
  `zones[0]` — the exact silence D-769's falsifier is about — so every candidate is tested against the
  deduplicated, `zone.*`-filtered pack list before it can win.
- **Two `fresh_session` claimants is a content fault, not a coin toss.** 03 D-301 allows exactly one; if
  a pack ever ships two, pack order decides *and the line says the pack shipped two*, rather than leaving
  it to which one `find()` met first.

The call site is one statement in `boot()` (`apps/web/src/boot.ts:888-903`): build the decision,
`messages.push` the `boot-zone:` line beside the existing `camera-framing:` note, then hand the unchanged
`bootActiveZones(contentZones, bootZone.zoneId ?? undefined)` the answer. `null` stays out of the seam
rather than becoming an id there.

Observed, from a boot of the real `@rbr2/content` pack with `MockRenderer` at the render seam (a
throwaway evidence harness run under `vitest.integration.config.ts`, deleted after the capture):

```text
fresh      | boot-zone: zone.north_entrance (fresh_session spawn) (manifest: not reachable) — manifest: @rbr2/content exports no manifest record, so bootZoneId never reached the shell (CR-6-1 pending); save: nothing has recorded a zone yet
saved      | boot-zone: zone.hallway_north_1 (save) (manifest: not reachable) — manifest: … (CR-6-1 pending)
bad-save   | boot-zone: zone.north_entrance (fresh_session spawn) (manifest: not reachable) — manifest: … ; save: the save names zone.vanished, which this pack does not ship
empty-pack | boot-zone: none (fallback: pack order) (manifest: not reachable) — manifest: … ; save: nothing has recorded a zone yet; fresh_session: no zone in this pack claims a fresh_session spawn point; pack: the pack ships no usable zone — boot's labelled fallback owns the frame
```

Deliberately not done here, each with its owner: a `BootStage` member for the new line (a
`@rbr2/shared` union — Architecture's to add, and `record` rewinds `reached`); reading
`json/manifest.json` from `apps/web` to feed rung 2 (would make the shell a second reader of a pack file
— **CR-6-1**, Content); consuming `after_busted` / `checkpoint` spawn uses (respawn is still a save-level
zone move, **D-770** Q3); re-sorting the pack (rung 4 is a fallback, not a reorder — the integration case
asserts the array order reaching `setActiveZones` is unchanged).

## Findings

- **F-1 — the arrival zone and the boot zone were different zones, and three tests were the only thing
  spanning the gap.** `zone.north_entrance` owns `fresh_session` (`north_entrance.json:25`, the
  `north_doors` spawn) while `@rbr2/content` concatenates `hallway_north_1` before `north_entrance`
  (`packages/content/src/index.ts:47-48`), so every first run opened in the corridor. That `[0]` was
  load-bearing: `test/patrol-boot-render.test.ts`, `test/crowd-boot-render.test.ts` and
  `test/character-binding-boot.test.ts` all assert behaviour the pack authors in the *patrol* zone, and
  all three went red the moment the boot zone moved. TRUE-1 is confirmed — the corridor was never the
  arrival — and D-769's read of it holds.
- **F-2 — `test/character-binding-boot.test.ts` was passing vacuously.** With boot in the corridor, no
  bound character was in scope, so its fetch-interception route never fired for a real character and the
  case asserted over an empty set. It now boots the zone that actually carries bound characters, names
  them (`char.roger`, `char.generic_hall_monitor`), and fails if the route is never asked for an asset —
  which is the claim its own header says it is making. The other two cases keep their original claims by
  writing a save that names the zone each scenario is about: D-769's own first rung, not a weakened
  assertion and not a reverted resolver.
- **F-3 — CR-6-1's hole is real and now measured.**
  `Object.keys(await import("@rbr2/content")).filter((name) => /manifest/i.test(name))` is
  `["CONTENT_MANIFEST_FILE"]`, and that export is a string (the file's *name*). `manifestBootZoneId`
  therefore has no producer, and the resolver's second rung can only report its own absence.
  `test/boot-zone-resolution.test.ts` asserts that exact export list, so the day Content ships a manifest
  record the case goes red and forces the wiring, the printed line and this packet's docs to move
  together. That assertion is the tripwire; without it the branch would read as "decided" rather than
  "never fed".
- **F-4 — the browser gate does run on this box.** `/opt/google/chrome/chrome` exists, so
  `RBR2_E2E_CHANNEL=chrome` resolves and `pnpm test:e2e` executes — while several recent
  `docs/packets/LOG.md` entries state there is no Chrome here and hand the gate to CI. Not corrected here
  (those entries are not this packet's path); flagged so the next packet's handover stops saying it.
- **F-5 — `e2e/character-assets.spec.ts` had a latent census bug that WRLD-006 only made likely.** The
  case parsed the overlay's fallback census with `/· (\d+) fallbacks \(/`, but
  `characterOverlaySegment` (`apps/web/src/boot.ts:1932-1933`) writes `1 fallback` — `counted()` — and
  appends ` +N more` only when there is more than one. Alone, the case passed 3/3; inside a full-suite
  run the census landed on exactly one fallback (one bound record, no student on screen at the sampled
  tick) and the case failed on its own regex, with `printed === null`. This packet's fresh-profile boot
  zone changes who is on screen at that tick, which is how a bug that would eventually have bitten `main`
  surfaced here (fix: **DEV-4**).

- **F-6 — the exit gate's wording does not match how the shell prints.** The row asks for the line "observed
  in `pnpm dev`'s console"; `boot()` never `console.log`s its report. The dev-server page checked here
  emitted four console messages, none of them the boot line, while `__rbr2__.report.messages` carried exactly
  one. The evidence in this packet is therefore the report, read off a live `vite` page, and the honest
  version of the gate is "the line is present in `__rbr2__.report.messages` on a `pnpm dev` page". Flagged
  rather than satisfied by force: adding a `console.log` to `boot()` to match the sentence would put a second
  copy of the boot report on a channel nothing reads.
- **F-7 — the debug overlay still prints `zone: none` on the boot this packet fixed.** Its `zone:` field is
  `input.zone` (`packages/game-core/src/core/debug-overlay.ts:155`), fed from game-core's loop state, which
  this packet does not touch; the same page's boot report says `boot-zone: zone.north_entrance (fresh_session
  spawn)`. Two "which zone" answers disagree on screen, and whether the loop state should learn the boot zone
  is a game-core question — recorded here because it reads like a WRLD-006 bug to anyone who looks at the
  overlay rather than the report.

## Deviations

- **DEV-1 — the packet record was written after the code**, so this file is a completion record rather
  than a pre-flight contract. AGENTS §3 wants the paperwork in the PR; it is here, before the push.
- **DEV-2 — `test/boot-zone-resolution.test.ts` is new and is not in row 1's Delivers path list.** Row
  1's own exit gate (`docs/ws6/01_sequence.md:61-64`) demands "an integration case that boots the real
  pack and asserts the resolved id is `north_entrance` and that `bootActiveZones` received it", and the
  integration project (`vitest.integration.config.ts`) is the only one allowed to import `@rbr2/testing`.
- **DEV-3 — three test files outside the packet's owned paths changed**:
  `test/patrol-boot-render.test.ts` (+63/−3), `test/crowd-boot-render.test.ts` (+62/−2),
  `test/character-binding-boot.test.ts` (+71/−4). They are collateral of F-1 and are fixed as described
  there; no product file outside `apps/web/src/boot.ts` moved.
- **DEV-4 — `e2e/character-assets.spec.ts` +12/−2**: the census parse now accepts both forms the shell
  prints and asserts the absence of ` more` at the singular. Test-side only — no product change, and the
  case's claims (every bound record named, nothing outside bound ∪ crowd named, `reason`/`detail`
  non-empty, instances zero) are untouched.
- **DEV-5 — a type-only import correction inside DEV-3's files.** They first imported `StorageLike` from
  `@rbr2/shared`, which does not export it (game-core owns it, `packages/game-core/src/systems/save.ts`),
  and `pnpm typecheck` answered with 129 errors. The import source, not the boot behaviour, was wrong.
- **DEV-6 — `PACKETS.md`, this file and the `docs/packets/LOG.md` entry are outside row 1's Delivers path
  list.** They are the packet paperwork AGENTS §3 requires in the same PR as the code, so they ride here
  rather than in a follow-up. Nothing under `docs/context/**` is touched, and `docs/ws6/**` is untouched
  too — the row's text is corrected in `PACKETS.md`, which is tracker-owned, not canon.


## Verification — gates as run (2026-12-28, this box, final tree)

| Gate | Command | Observed |
| --- | --- | --- |
| Lint | `pnpm lint` (`eslint .`) | exit 0, no findings |
| Typecheck | `pnpm typecheck` (workspace `tsc --noEmit`, then `tsc --noEmit -p tsconfig.tests.json`) | exit 0 — only after **DEV-5** |
| Unit | `pnpm test` | `Test Files 94 passed (94)` · `Tests 2209 passed (2209)`, exit 0; `pnpm exec vitest run apps/web/src/boot-zone.test.ts` alone: 32 passed |
| Integration | `pnpm test:integration` | `Test Files 22 passed (22)` · `Tests 148 passed (148)`, exit 0 — includes `test/boot-zone-resolution.test.ts` (6 tests) and the three **DEV-3** files |
| Build | `pnpm build` | exit 0 — `✓ built in 2.77s` |
| Browser | `pnpm test:e2e` | first run on this tree: **24 passed / 1 failed**, `e2e/character-assets.spec.ts:586`, which is **F-5**. After **DEV-4**: **25 passed (1.9m)** and, re-run, **25 passed (2.0m)**, exit 0 both times. The same case run alone before the fix passed 3/3 — the bug only lands inside a full-suite run |
| Dev-server check | `vite --port 5173` plus a throwaway playwright spec reading `__rbr2__.report.messages` | exactly one `boot-zone:` line, quoted under Smoke evidence; the spec was deleted after the capture |

## Smoke evidence (08:178 — pasted, not described)

The exit gate asks for the line "observed in `pnpm dev`'s console". Verbatim from a `vite` dev-server page
(`http://127.0.0.1:5173/`, Chrome through this repo's Playwright fixtures), read off
`__rbr2__.report.messages`:

```text
boot-zone: zone.north_entrance (fresh_session spawn) (manifest: not reachable) — manifest: @rbr2/content exports no manifest record, so bootZoneId never reached the shell (CR-6-1 pending); save: nothing has recorded a zone yet
```

One honest caveat about the gate's wording: `boot()` does not `console.log` its report — that same page
emitted four console messages, none of them the boot line — so "in the console" is only reachable as "on
the dev page's boot report", which is where the panel and `__rbr2__` read report notes from.

- **Built bundle:** `e2e/smoke.spec.ts` asserts there is exactly one `boot-zone:` line and that it contains
  `boot-zone: zone.north_entrance (fresh_session spawn)`, on a fresh e2e profile (no save in the context).
  Green in both full e2e runs above.
- **The render seam:** `test/boot-zone-resolution.test.ts` asserts the single zone weighted `1` at
  `setActiveZones` is the arrival, that the hallway's weight is `0`, and that the array order reaching the
  seam is still the pack's order.
- **Screenshots / video:** not attachable by an agent (08:178). Playwright keeps its own artifacts under
  `artifacts/playwright/`; a human adding visual evidence should capture the boot panel of a `pnpm dev`
  session.

## Definition of done

Row 1's own exit gate and falsifier (`docs/ws6/01_sequence.md:57-64`), plus the AGENTS §1 step:

- [x] `apps/web/src/boot-zone.ts` — one pure resolver, four rungs in D-769 order, every unknown or
  malformed input falling through **with a named reason** and never throwing; `bootActiveZones` keeps its
  signature and still receives arrays; one call site.
- [x] `pnpm exec vitest run apps/web/src/boot-zone.test.ts` green — 32 tests: four sources, two malformed
  shapes, the manifest-points-nowhere footnote, literal records, no pack mock.
- [x] `pnpm test:integration` green with a case that boots the real pack and asserts both halves — the
  resolved id is `zone.north_entrance`, and the seam received it (`test/boot-zone-resolution.test.ts`).
- [x] The `boot-zone:` line names zone and source, and every fall-through; pasted under Smoke evidence
  rather than described, per D-773.
- [x] `pnpm lint` and `pnpm typecheck` exit 0.
- [x] `pnpm test`, `pnpm test:integration`, `pnpm build` green; `pnpm test:e2e` 25/25 — the last one only
  after **DEV-4**, which is a test-side parse fix and is called out rather than folded in.
- [x] Falsifier, first clause: a save naming a zone this pack does not ship falls to the next step **and
  the line says so** (`save: the save names zone.vanished, which this pack does not ship`).
- [x] Falsifier, second clause: a first run's first frame no longer names the hallway — the integration
  case pins the hallway's render weight at `0` while its pack-order position is unchanged.
- [x] `docs/context/**` untouched; no context change request raised.
- [ ] **PR opened** — not done by an agent: this box has no `gh` CLI and no `GITHUB_TOKEN` (AGENTS §1). The
  branch is pushed; the compare link and the finished PR body are handed over in the same message as the
  push, and the row in `PACKETS.md` says *committed and pushed, PR not opened* in `CRWD-003`'s wording.

## Open questions / next work (flagged, not decided — 08:388)

1. **CR-6-1** (Content → Architecture, `docs/ws6/02_change_requests.md`): export a manifest record or
   summary so a `bootZoneId` can reach the shell. The tripwire here is the assertion in
   `test/boot-zone-resolution.test.ts` that `@rbr2/content` still has no such export, plus
   `(manifest: not reachable)` on the printed line; the next packet with a manifest accessor should retire
   both.
2. Should `boot-zone:` become a `BootStage` member? It is a note, not a stage: it advances nothing and
   cannot move `reached`, which is why it prints like `camera-framing:`. The union lives in `@rbr2/shared`,
   which is Architecture-owned.
3. The three **DEV-3** files now pin their scenario's zone with a save rather than moving a zone's content.
   If Content later authors patrol/crowd/binding content in the arrival zone, those saves become
   unnecessary — worth revisiting when the packs move, and deliberately not fixed by relocating content in
   a shell packet.
4. **F-7** stands: whether game-core's loop state should learn the boot zone, so the debug overlay's `zone:`
   field stops reading `none` on the fresh boot quoted under Smoke evidence. A game-core question, and a
   shell packet is not the place to answer it.
5. **F-5**'s class: this repo parses overlay copy by shape in tests. A grep of `e2e/**` for the same
   `· N <noun> (` parse found only the site fixed in **DEV-4**; any future census-style assertion should
   reuse the shape from `apps/web/src/boot.ts:1925-1933` rather than re-typing a plural-only regex.


