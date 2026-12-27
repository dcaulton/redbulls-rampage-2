# BARK-002 — One `BarkDirector` with D-763's three trigger sources, and the apology record a bump resolves through

**Tracker:** Wave 5 row 8 of [PACKETS.md](../../PACKETS.md) · `docs/ws5/00_decisions.md` **D-763** · ALIVE-11
**Depends on:** BARK-001 (WS4 row 9 — the `bark.*`/`cue.*` kinds, `bark.schema.json`, `SHIPPED_BARKS`, and the
"the record supplies the address, the event supplies the throat" rule `prank-audio-wiring.ts` learned),
CRWD-003 (row 6 — `CrowdSystem.onBump(memberId, position, speed)`, one call per contact episode, D8's handle on
`GameHandle.crowd`), AUD-002 (row 4 — the `MusicDirector` this director deliberately does *not* duck through),
AUD-001/PRNK-001 (the `IAudio.playBark(barkId, speaker)` port and the `prank.effect` beat)
**Modules:** `packages/game-core/src/audio-dispatch/` · `packages/content/` · `apps/web/src/`
**Blocks:** nothing in the tracker. PRNK-003 (row 9) is the next row that hears barks at all — it is the first
prank whose effect beat lands where the crowd actually stands.
**Branch:** `task/BARK-002-bark-director-triggers`, cut from `origin/main` at `d001dff` (AUTH-003's cone-half
merge, PR #71)

**Decision under test:** D-763's trigger table is the whole surface, and it is satisfiable with **no new shared
event and no new bus channel**: `prank.effect` is subscribed by the director itself (its one bus listener),
CRWD-003's bump is *constructed* in as a port callback, and the third source is a key the composition root binds
behind `import.meta.env.DEV` and asks `debugBark` directly. One trigger resolves to at most one
`IAudio.playBark` per event — the "exactly one call" gate is satisfied by construction, not by a de-dupe window.

---

## Objective

Give the crowd a voice at exactly the two places the tree already says something happened to it, plus a dev key,
and voice all three through one object so the "one director" clause is checkable:

- **Contact.** `CRWD-003`'s bump port fires `onBump(memberId, position, speed)` once per contact episode. The
  bumped student apologises: `bark.student_apologize`, a new record, spoken by the member's own id.
- **Prank reaction.** `prank.effect` carries a position. The nearest crowd member inside **4 m** (the exit
  gate's number, `docs/ws5/01_sequence.md:223`) panics: `bark.student_panic`, already shipped by BARK-001.
- **Debug.** A `KeyB` bind, dev-only, cycles the pack's shipped barks through `debugBark(id, authoredSpeaker)`.


## What shipped

- **`packages/game-core/src/audio-dispatch/bark-director.ts`** (312 lines, new) — `createBarkDirector(deps)` with
  the frozen `BARK_TRIGGER_TABLE` (`bump → bark.student_apologize`, `prank_reaction → bark.student_panic`) and
  `BARK_REACTION_RADIUS_METRES = 4` exported beside it so the table and the radius are interrogable without
  driving a bus. It subscribes to `prank.effect` itself through a minimal `BarkDirectorBusPort`, exposes
  `onCrowdBump(bump)` as the typed other end of CRWD-003's port, `debugBark(barkId, speaker)` for the third
  source, `stats()` (calls, last speaker/bark) for the overlay and tests, and `dispose()` releasing its one
  subscription. Reading members through a **provider called at event time** is what makes "nearest" answer with
  the zone's actually-live students. The record supplies address and fallback throat; the event supplies the
  speaking member's id (the cast in `speak` is D-763's exit-gate wording, not an oversight); a missing record is
  one report line and the authored play-as-named; a throwing `playBark` is caught in place.
- **`packages/game-core/src/audio-dispatch/bark-director.test.ts`** (361 lines, 24 cases) — the four
  `01_sequence.md:221-226` clauses: one bump → exactly one `playBark("bark.student_apologize", memberId)`;
  one `prank.effect` near two members → one call, the nearest, with the inclusive 4 m boundary pinned;
  a bark with no record → one log line, resolves, never throws; a throwing adapter → one report line and the
  listener survives. Plus nearest-tie, no-members silence, table/radius identity, `dispose()` release, stats.
- **`packages/content/json/barks/contact_reactions.json`** (new) — one wrapped document, one record:
  `bark.student_apologize`, `speaker: char.generic_student`, `assetId` equal to the id (D-753). The pack's
  sixth bark. `packages/content/src/index.ts` folds it into `SHIPPED_BARKS` in ascending-file order.
- **`packages/game-core/src/index.ts`** — the director and its table/radius/types re-exported, matching the
  `MusicDirector` block above it.
- **`apps/web/src/boot.ts`** (+128) — the composition-root half: `createBarkDirector` built with the live bus,
  the audio port, `deps.contentBarks`, a members provider reading `crowd.snapshot().members` at event time, and
  the degradation report; `crowd.onBump((bump) => barkDirector.onCrowdBump(bump))` — the listener CRWD-003's
  comment said order 8 would attach; the `KeyB` bind behind `import.meta.env.DEV`, hosted on INP-001's
  `inputTarget` seam or `window`, ignoring autorepeat and modifier chords; the quiet `barks:` overlay slot
  (suppressed at zero calls, placed before `audio:` so INP-001's segment slice is unchanged); `GameHandle.barks`
  (the `music`-handle pattern: stats for tests/overlay, dispose ownership); `handle.dispose()` releases the bump
  listener and the director **before** the adapter (UI-001's ordering rule).
- **`apps/web/src/boot.test.ts`** (+145) — the bus-listener census `9 → 10` (the director's `prank.effect`
  subscription is the tenth); three new cases: a crowd bump driven through the boot-wired port plays
  `bark.student_apologize` through the fake adapter; `KeyB` calls `debugBark` and the listener is released on
  dispose; with the bind erased the director is still live — the same `debugBark` call still plays, which is
  the proof the port and subscription came up anyway.
- **`tools/content-validate/src/pack.test.ts`** — the pack ledgers BARK-001 set now move with the new file:
  16 files, `recordCount` 526 → 528 (wrapper + one record), `bark.` kind count 5 → 6, and
  `barks/contact_reactions.json: barks[].speaker` joins the authorised-generic-edges allowlist beside
  `barks/prank_reactions.json`'s entry — the same claim (a bark must name a speaker; the roster's crowd-reaction
  throat is `char.generic_student`), the same key, no new kind of edge.

## What deliberately did not ship

- **No `crowd.bumped`, no shared event, no `packages/shared/**` edit** — D-763 refuses the first, and the last
  is Architecture-owned.
- **No adoption of `audio.bark`** — the bus channel still has no subscriber; the director calls `IAudio`
  directly, the way BARK-001's dispatcher does. The cut stays cut.
- **No ducking, no `tick()`, no positional panning** — ducking is AUD-002's `MusicDirector` (its beds already
  duck on `prank.effect`/`prank.reacted`); a bark is caused by an event, not by time; and nothing yet moves the
  `AudioContext` listener (BARK-001's Notes 3 still stands).
- **No bark bytes** — D-752's logged silence still answers every call; the asset manifest moves not at all.
- **No authority barks, no proximity radius in content** — D-763's table has two gameplay rows and a key, and
  the 4 m is the gate's number held in code beside the table that names it.

## Deviations

- **DEV-1** The tracker row's owner column reads "Content + Game core", but the row's own third trigger — "a
  dev-only key" — and CRWD-003's unwired `onBump` both live in the composition root, so `apps/web/src/boot.ts`
  and `boot.test.ts` are this row's as surely as the director is; BARK-001 set the precedent (its Modules line
  carried `apps/web/src/` on the same owner column).
- **DEV-2** `BootOptions.devBarkKey?: boolean` — a one-field seam the packet did not plan. `vi.stubEnv("DEV",
  …)` does not reach the env object `boot()` reads under vitest's SSR transform, and the packet's
  "inert-in-production" gate has to run in the suite that boots the real game; the option is the honest seam of
  that read (`deps.devBarkKey ?? import.meta.env.DEV`), omitted-by-default so nothing outside tests can drift
  the production behaviour. What the suite cannot measure — vite's build-time erasure of the DEV branch — is
  flagged under Notes rather than claimed.
- **DEV-3** This paperwork.

## Verification record

Measured on the branch-tip tree, `node` v24.22.1 / `pnpm` 12.29.0. Gates not run say so with the reason.

- Bark director package: `vitest run --project unit packages/game-core/src/audio-dispatch …/crowd …/audio-director`
  — **4 files / 118 tests passed** (bark-director itself **24**).
- Boot suite: `vitest run --project unit apps/web/src/boot.test.ts` — **exit 0**, including the `listeners 10`
  census and all three new BARK-002 cases. The whole `apps/web/src` scope: **13 files / 307 tests passed**.
- Pack ledger: `vitest run --project unit tools/content-validate/src/pack.test.ts` — **68 passed**.
- `pnpm content:validate` — **exit 0; 16 files / 528 records / 0 errors / 3 warnings**, the three warnings being
  the pre-existing `vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket` edges; no `bark.` or `cue.`
  warning exists, and the kind line reads `barks: 6, cues: 7`.
- `pnpm typecheck` — **exit 0** (all projects plus `tsconfig.tests.json`).
- `pnpm lint` — **exit 0**, zero problems.
- `pnpm test` (full repo) — **exit 0; 91 files / 2,124 tests / 0 failed** — the tree this packet was measured
  on, sentinels read back from the run log.
- Not run and why: integration (boot's change is listener/lifecycle; the integration suite touches neither
  `onBump` nor barks — flagged, not decided), `pnpm build` (fronted by `assets:sync`'s server on this box,
  house blocker named in the CRWD-003/AUD-002 rows), `assets:validate` (no manifest row or byte moved),
  `docker:build` (no deploy/build-config change), `test:e2e` (no Chrome here). No audio evidence can be
  attached by an agent — the human's manual sitting is named under *Definition of done*.


## Definition of done

- [x] Unit tests added and passing for new logic — 24 director cases + 3 boot cases + 4 ledger moves.
- [x] Content validation passes (new record validates; no new warnings).
- [x] Typecheck passes in strict mode.
- [x] Debug labels: the record carries `debugLabel: STUDENT_APOLOGIZE`; the overlay's quiet `barks:` slot
      reports calls and last bark/speaker once any bark has fired.
- [x] No-touch: no `docs/context/**`, no `packages/shared/**`, no `packages/audio/**` edit; DEV-1/2 declared.
- [x] Lint and full repo unit green on this tree — `pnpm lint` exit 0; `pnpm test` 91 files / 2,124 tests,
      exit 0.
- [ ] Integration / build / e2e — not run, reasons above.
- [ ] Smoke evidence: on a real machine, `?debug=1` — walk Roger into a student and watch `barks:` climb **one
      per approach, not per tick**; tap `B` in dev and the pack's barks cycle; a production build binds nothing.

## Notes / open questions

Flagged, not decided:

1. **The build-time erasure is unmeasured here.** The "a production build does not even bind it" clause is
   proven at the behaviour level (bind off → key inert, director still live); vite's tree-shake of the DEV
   branch is only checkable in a real build, which this box cannot run. The `barks:` slot and the bind are
   separate statements on purpose, so the erasure can only ever remove the bind.
2. **The panic trigger's live reachability.** `prank.effect` fires wherever a prank runs; whether a shipped
   prank's effect position lands within 4 m of the hallway crowd is PRNK-003's geography. Nothing here waits
   on it; it decides when the clause is *heard* rather than tested.
3. **Bump speakers are crowd entity ids, not `char.*` ids** — D-763's exit gate says "with the member's id" and
   the director casts at the port boundary to honour it. If the adapter ever validates `speaker` against the
   character pack, this seam complains first.
4. **`crowd.bumped` stays refused.** If a second consumer ever wants bumps, D-763's refusal should be reopened
   rather than a second port-callback chain being grown by accretion.

## Handover

- Branch `task/BARK-002-bark-director-triggers`, cut from `origin/main` at `d001dff` (AUTH-003's cone merge,
  PR #71 — the remote tip and this checkout's `HEAD` at cut time). Does not stack on any unmerged row. Code at
  **`9bae5ca`** (the branch's only code commit), plus these records.
- No `gh` CLI and no `GITHUB_TOKEN` on this box: the pushed branch, the compare link and the finished PR body
  in the hand-over reply are the hand-over (AGENTS §1). Nothing here claims a PR was opened.

