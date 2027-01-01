# TASK PACKET: PRNK-006 — Alarm triggers visible authority reaction

## Packet ID
PRNK-006

## Workstream
Stream A

## Objective
Firing the fire alarm produces a visible authority reaction in addition to heat and the flash.

## Owned files / paths
- `apps/web/src/prank-authority-link.ts` (new)
- `apps/web/src/boot.ts` (one call site)
- `docs/packets/PRNK-006.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/game-core/src/pranks/**`
- `packages/render-three/**`
- `packages/shared/**`
- Stream B files

## Context docs to read
- `docs/ws8/01_sequence.md` (PRNK-006 section)
- `docs/packets/AUTH-005.md`
- `docs/packets/PRNK-005.md`

## Canon references
- D-305, D-306, D-902

## Contracts consumed
- Alarm effect stage or `heat.changed`
- AUTH-005 feedback seam

## Contracts produced or changed
- Shell-local link. No shared change.

## Content IDs touched
- Consumes `prank.fire_alarm`. No new records.

## Exit gate
Panel-fired alarm produces flash and authority cue. Test asserts the link.

## Falsifier
Alarm fires, authority appearance unchanged.

## Verification record (written after the code)

Branch `task/PRNK-006-alarm-authority-reaction`, cut from **`main` at `54681ce`** — AUTH-005's merge commit, which was
also `origin/main`'s tip at cut time (`git rev-parse HEAD main origin/main` all three equal before the first commit), so
the PR base is plain **`main`** and nothing here stacks on an unmerged branch. AUTH-005's feedback seam is therefore in
the base tree: this packet reads it, it does not re-implement it.

The falsifier is answered by one pull: `handle.debugFirePrank("prank.fire_alarm")` grows PRNK-005's flash **and** moves
the corner chip, the DEV authority row, the `authorities:` segment, the patrol descriptor's label and AUTH-005's world
cue to `suspicious` in the same rendered frame, while `handle.patrol.snapshot().state` stays `"patrol"`.

### What shipped

| File | Size | What it is |
| --- | --- | --- |
| `apps/web/src/prank-authority-link.ts` | 270 lines, new | The rule table, the window, the bus subscription |
| `apps/web/src/boot.ts` | +118/−10, 7 spots | One construction site, one resolver, six read sites, one pump, one dispose |
| `apps/web/src/prank-authority-link.test.ts` | 262 lines, new, 16 tests | Unit: the rule, the window, the counters, containment |
| `test/prank-authority-link.test.ts` | 503 lines, new, 3 tests | Integration: all five surfaces, aging, containment |
| `apps/web/src/boot.test.ts` | +6/−5 | One inherited assertion: the boot bus listener count, 11 → 12 |

`prank-authority-link.ts` is four things and nothing else:

- `PRANK_AUTHORITY_REACTION_RULES` — a frozen table with **one** entry,
  `prank.fire_alarm → suspicious for FIRE_ALARM_AUTHORITY_REACTION_MS`. `prank.wet_floor` and `prank.confetti` are
  deliberately absent: the sequence names one reaction rule, and giving the other two pranks a rung would be a balance
  decision this wave did not make. An unmatched `prank.effect` is counted (`unmatchedEffects`) and ignored, which is the
  packet's falsifier written as data rather than as a hoped-for absence.
- `PrankAuthorityLink` — one live window. `react(prankId, noisePriority)` opens it, `update(deltaMs)` ages it,
  `reaction` answers "what should the shell say the authority on screen is doing", `status` carries the counters
  (`reacts`, `extensions`, `effectsSeen`, `unmatchedEffects`, `loudestNoisePriority`) for the event line. A re-pull
  inside an open window **restarts** it and counts as an extension: one alarm, one monitor, however many times the panel
  button was clicked.
- `FIRE_ALARM_AUTHORITY_REACTION_MS = FIRE_ALARM_LAMP_SECONDS * 1000` — not a new number. The reaction and PRNK-003's
  authored ten-second ring are one duration read twice, so the cue cannot outlast the bell.
- `subscribePrankAuthorityLink({ bus, report })` — one `prank.effect` listener, filtered by the rule table and **never**
  by zone: by the time the effect is on the bus the executor has already judged the run, and a second zone check here
  would be a second, possibly disagreeing answer to a question game-core settled
  (`apps/web/src/fire-alarm-wiring.ts:651-652`).

Why the shell reports a state instead of publishing one: the machine's own publish is `authority.suspicious`
(`packages/game-core/src/authorities/state-machine.ts:449`), the machine behind that publish is **still not constructed
by this shell** (CR-7-1), and AUTH-005 listens for no event at all — it paints what `boot.ts` hands it each frame. A
shell-published machine event would be indistinguishable from the real thing to every present and future consumer of
that bus. So this is AUTH-004's containment, one notch out: the shell widens *its own report*, and
`PatrolRouteSnapshot.state` — the field the machine owns, the one suspicion timers, pursuit and the BUSTED cutscene
read — stays the system's. That is D-904's rule for a presentation packet read literally, and D-903's bar ("a coloured
cue, a state label … if it is unambiguous") met without an animation state machine.

Why `suspicious` and not `chase`: D-305 (`docs/context/03_CORE_LOOP.md:11`) is that a fire alarm "is immediately
detected as an event, but authorities cannot identify Roger as the source". `suspicious` is exactly that rung — the
highest a noise with no placed source can honestly claim. `chase` would put a caught-the-prankster implication on
screen that canon refuses the alarm, and `authority.chase`'s payload carries a `targetId` this shell has no authority
to name.

Why the window is fed rather than timed: `FireAlarmWiring`'s reason unchanged — a reaction timed off
`performance.now()` would run out under a cutscene that is holding the bell. Boot pumps it with the same
simulation-gated delta it gives the ring (`apps/web/src/boot.ts:2843-2846`),
so the monitor is as worked up as the alarm is loud and the two cool off on the same frame.

### Reported-state precedence

There are now three sources of one reported fact and seven places that read it. `authorityReport(frame)`
(`apps/web/src/boot.ts:2151`) is the single resolver; every surface asks it one question and reports **who answered**:

1. **Panel debug force** (`authorityOverride`, AUTH-004) — wins. A developer who clicked `chase` is asking a question
   about `chase`; a bell in the wall must not answer it.
2. **Fire-alarm reaction** (this packet) — second.
3. **The machine** (`PatrolRouteSnapshot.state`) — the floor.

| Surface | With the alarm's claim | Unclaimed |
| --- | --- | --- |
| DEV panel authority row | `suspicious (alarm) · char.generic_hall_monitor · route walking` | `patrol · …`, byte for byte as shipped |
| Corner chip (`writeAuthorityCue`) | text `authority suspicious` | `authority patrol` |
| `authorities:` overlay segment | `… char.generic_hall_monitor walking · alarm suspicious` | no clause |
| Patrol descriptor `debugLabel` | gains the `suspicious` marker | bare label |
| AUTH-005 world cue (`fx.authority_state_marker`) | the `suspicious` disc colour/size | the `patrol` one |

`claimedAuthorityState()` gates the label seam through `isAuthorityForceState`, AUTH-004's existing guard, so a claim in
a state the label builder has no colour for says nothing rather than inventing one. `forced` keeps its AUTH-004 meaning
of "the panel chose this" on both the chip and the world cue — it cannot quietly start meaning "something happened
somewhere".

### Containment, asserted rather than asserted-about

- **No game-core write.** `handle.patrol.snapshot().state` stays `"patrol"`, and the route's position / waypoint /
  target fields move only by walking, across the pull, the claim window and the aging
  (`test/prank-authority-link.test.ts`, the containment case).
- **No event.** That case subscribes to all five `authority.*` names (`authority.suspicious` / `.chase` / `.caught` /
  `.lost` / `.stateChanged`, `packages/shared/src/events.ts`) **before** the pull and requires the transcript to stay
  empty through the pull, the claim window and the aging. `GameEventBus` is subscribe-based, not drain-based, so this is
  the only shape the check can take; a listener installed after the pull would miss a synchronous publish. `heat.*` and
  `score.*` are not re-litigated here — the alarm's heat and score behaviour belongs to the existing alarm tests.
- **No entity.** `debugDescriptors` keeps exactly one `authority:` line with one `authority:` id token: the reaction
  re-words AUTH-005's existing marker rather than adding a second (`fx.authority_state_marker` is one id, defined at
  `apps/web/src/authority-feedback.ts:54`).
- **No second window on hot re-boot.** `prankAuthorityLink.dispose()` sits beside `fireAlarm.dispose()`
  (`apps/web/src/boot.ts:3031`, the link's own at `3035`), so the listener is off the bus before `main.ts` can re-boot
  and stack a second claimant.

### Verification

Focused, on the final tree:

- `pnpm --filter @rbr2/web typecheck` — exit **0**
- `vitest run --config vitest.config.ts apps/web/src/prank-authority-link.test.ts
  apps/web/src/fire-alarm-wiring.test.ts apps/web/src/prank-effect-flash.test.ts` — 3 files / **70** tests, exit **0**
- `vitest run --config vitest.config.ts apps/web/src/boot.test.ts` — 1 file / **116** tests, exit **0** (the listener
  count is the only case edited)
- `vitest run --config vitest.integration.config.ts test/prank-authority-link.test.ts
  test/fire-alarm-visible-effect.test.ts test/fire-alarm-blink.test.ts test/patrol-boot-render.test.ts` —
  4 files / **22** tests, exit **0**

Full gates, same tree:

- `pnpm lint` — exit **0**
- `pnpm typecheck` — exit **0**
- `pnpm test` — **100 files / 2,419 tests** passed, exit **0** (AUTH-005's 99 / 2,403 plus this row's 1 file / 16 cases;
  no other case moved)
- `pnpm test:integration` — **25 files / 169 tests** passed, exit **0** (AUTH-005's 24 / 166 plus 1 file / 3 cases)
- `pnpm --filter @rbr2/web build` — exit **0** (`✓ built in 5.86s`)
- `pnpm test:e2e` — **not run** by this packet: no spec asserts `fx.authority_state_marker` or the shell's reported
  authority claim (finding **F-1** below), so that suite can neither prove nor disprove this exit gate.
- content / assets gates — **not run**: no `packages/content/**`, no content JSON, no asset touched.

### The one edited inherited assertion, and why it is not a weakening

`apps/web/src/boot.test.ts:1074` pins the bus listener count the DEV panel prints. This packet adds exactly one bus
subscription, so the line reads `listeners 12` where it read `listeners 11`, and the comment above it now names this
packet's listener among the eight subsystem listeners plus the music director's four. The count moving **is** the
evidence that the link is a listener and not a publisher. Nothing else in the file changed, and no assertion was relaxed
to accommodate the packet.

### What the three integration cases pin

1. **One pull, five surfaces.** After a single `handle.debugFirePrank("prank.fire_alarm")` and one rendered frame: the
   DEV line contains `suspicious (alarm)`, the corner chip is `authority suspicious`, the `authorities:` segment carries
   the alarm claim, the patrol debug label gains the suspicious marker, the world marker descriptor changes, **and**
   PRNK-005's flash still fired from the same publish — the exit gate's "both the flash and an authority cue" in one
   assertion set.
2. **Aging / claim release.** Roughly half-way through `FIRE_ALARM_AUTHORITY_REACTION_MS` the claim is still on screen;
   past the window it is gone and every surface is back to the patrol machine's own word. The wait is measured through
   the live boot frame loop (`rig.runUntil(...)`) because boot owns the simulation-gated delta, so the assertion is a
   frame-band around `FIRE_ALARM_AUTHORITY_REACTION_MS / STEP_MS`, not an exact tick — the exact boundary belongs to the
   unit file, where the pumped `deltaMs` is a literal.
3. **Containment.** Snapshot state, route fields, descriptor set, absence of any `forced` override, and an empty
   `authority.*` transcript across all three phases.

### Deviations

1. **Test files outside the owned list.** The packet's owned paths name the two product files, this file and
   `PACKETS.md`. `apps/web/src/prank-authority-link.test.ts`, `test/prank-authority-link.test.ts` and the
   `apps/web/src/boot.test.ts` listener count are additions the exit gate's "Test asserts the link" cannot be met
   without. The two new files add no fixture and touch nothing else's.
2. **Seven read sites in `boot.ts`, not one call site.** The sequence says "one boot call site". The **construction** is
   one (`boot.ts:2128`). Routing an alarm claim onto the surfaces that already report an authority means the five places
   that spelled out `authorityOverride ?? snapshot().state` now call `authorityReport()`. Stating a three-way precedence
   five times is five chances for the surfaces to disagree, and panel-over-alarm has to hold identically on the chip, the
   panel row, the overlay, the label and the disc. With no alarm pulled and no panel touched, all five print what they
   printed before — the cases that predate this packet in the other three integration files pass unedited.

### Notes / open questions — flagged, not decided

- **F-1 — the browser gate still cannot see this packet.** No Playwright spec asserts `fx.authority_state_marker` or the
  shell's reported authority claim, so `pnpm test:e2e` says nothing about the exit gate either way. This is AUTH-005's
  **F-1** unchanged; this row neither closes it nor adds a selector outside its owned paths.
- **F-2 — the claimed word is one of three, by AUTH-004's shape.** `claimedAuthorityState()` filters through
  `isAuthorityForceState`, the guard AUTH-004's label seam already used. The reaction's own rung is one of the three, so
  today the filter is a no-op; it becomes load-bearing if a later packet lets something claim `return`. The alternative —
  widening AUTH-004's label seam — edits a shape this packet does not own.
- **F-3 — no boot-level test pins the alarm's claimed word.** `apps/web/src/boot.test.ts` covers the panel-forced word
  and no other, so the ` (alarm)` suffix is asserted only in `test/prank-authority-link.test.ts`. Adding a boot case
  would be a second edit to a file already edited once for the listener count, so it is flagged rather than folded in
  (08:223).
- **D-902 note.** `boot.ts` is listed as a single-writer shared file. This row writes it while Stream B's four packets
  are unbooked, and `git status` over `packages/**` is empty, so there is no second writer to collide with.



