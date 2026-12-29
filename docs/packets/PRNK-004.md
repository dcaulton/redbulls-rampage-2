# TASK PACKET: PRNK-004 — A keycap is not a verb: the prompt stops signing the prank request

## Packet ID

PRNK-004 — `docs/packets/PRNK-004.md` (authored at pickup, which is the Wave 6 rule: order 3 of
`PACKETS.md`'s wave table was **PLANNED — no branch, no gates** until this file existed).

## Workstream

WS6 — Pranks / Game core (`packages/game-core/src/interaction/**`). Row 3 of the wave table in
`docs/ws6/01_sequence.md`; the decision that authorises it is **D-768**, "A keycap is not a verb, and the
alarm stops being asked to prove it" (`docs/ws6/00_decisions.md:15-72`).

## Objective

The interaction prompt stops authoring a verb. One accepted `interact` press hands the prank start port the
prop's record id and the prop's placement, and nothing else — so `prop.fire_alarm.basic` (keycap `E`) hooked
to `prank.fire_alarm` (`triggerVerb: "pull"`) runs its five stages instead of answering `wrong_verb`. No
content file, no schema and no shared interface moves: the prompt was the thing that lied, and the prompt is
the only thing this packet changes.

## Owned files / paths

- `docs/packets/PRNK-004.md` (this file)
- `PACKETS.md` (wave-6 row 3's status cell; finding **F-1** in the two `09` debt rows that carry it)
- `docs/packets/LOG.md` (one entry, matching the entries above it)
- `packages/game-core/src/interaction/interaction-prompt-system.ts`
- `packages/game-core/src/interaction/interaction-prompt-system.test.ts`
- `test/prank-executor-boot.test.ts`

## No-touch files / paths

- `packages/content/**` and `packages/content/schemas/**` — D-768's first two consequences: *"No content
  edit… No schema edit."* `prop.schema.json:59` still enumerates `["E","F","G","Q"]`.
- `packages/shared/**` — Architecture-owned (08:84). `PrankStartRequest` is not even in that package (it is
  `packages/game-core/src/pranks/executor.ts:102`) and its `verb?` was already optional, so no interface moves.
- `packages/game-core/src/pranks/**` — the executor's guard is the correct code in this story; not one line of
  `executor.ts` changed, and it still refuses a *supplied* verb that disagrees.
- `apps/web/**` — `boot()`'s `startPrank` port (`boot.ts:1459`:
  `startPrank: { start: (prankId, request) => prankExecutor.start(prankId, request) }`) is one line that
  forwards the request as-is; a field that is no longer built needs no edit at the forwarding site.
- `packages/ui/**` — the chip copy is unchanged (D-742).
- `e2e/**`, `tools/**`, `packages/render-three/**`, `packages/physics-rapier/**`, `docs/context/**`,
  `docs/ws6/**`.

## Context docs to read

- Required: `docs/ws6/00_decisions.md` (D-768 in full, including its rejected alternatives and its falsifier),
  `docs/ws6/01_sequence.md` (Wave 6 row 3, its TRUE-3 / FALSE-3 steps), `docs/context/04_PRANKS_AND_STUNTS.md`
  (`:48`, the verb vocabulary `triggerVerb` belongs to), `docs/context/07_TECH_ARCHITECTURE.md` (D-737's rule
  that key knowledge lives in `packages/input`), `docs/packets/PRNK-002.md` (**F-1** as raised, at `:237`),
  `docs/context/08_AGENT_WORKFLOW.md` (branch/PR rules, 08:223 on drive-by edits).

## Canon references

- **D-768** — this packet. Its own words are the reason for the change, and D-768:55 names this file as where
  the supersede is recorded.
- **D-743** — *superseded on one half*. Its first half ("the prompt target's `propId` **and `requiredVerb`**
  are passed to `PrankExecutor.start()`") is what D-768 ends. Its second half — "an `interact` press with **no
  active target is a no-op** … not 'the nearest prop regardless of facing'" — is untouched and still asserted
  as loudly as before.
- **D-742** — `` `${requiredVerb} — ${displayName}` ``; the chip still reads `E — Fire Alarm Pull Station`.
- **D-745** — the prompt asks only "does the registry resolve this hook"; the executor's gates are passed
  through, never pre-checked. Unmoved: this packet removed a field from the request, not a gate.
- **D-737** — why the rejected fix "a keycap→verb table inside the executor" is unlawful.
- **04:48** — `pull`, `offer_finger`: the vocabulary `triggerVerb` speaks and `requiredVerb` never did.
- **08:223 / D-773** — no "while I was here" edits; the stale prose this packet leaves in `apps/web` is named
  under Notes, not fixed here.

## Contracts consumed

- `PrankStartRequest` (`packages/game-core/src/pranks/executor.ts:102`) — `{ position; propId?; verb?; targetId? }`.
  The absent `verb` is the case that type already allows, and the executor's guard says why in its own comment
  (`executor.ts:365-368`): *"An absent verb is not a refusal: `triggerVerb` is canon (04:48) but only a caller
  that resolves input into a verb can supply one, and the executor must not invent input."* That quote is
  D-768:33-37's evidence and this packet's reason.
- `PrankRegistry.resolvePrankId(hookRef)` — D-745's one question, unchanged.
- The prop candidate shape `InteractionPromptSystem` is handed (`propId`, `position`, `requiredVerb`,
  `hooks`) — read, never rewritten.

## Contracts produced or changed

- `InteractionStartRequest` (`interaction-prompt-system.ts:164`, documented from `:147`) **loses its
  `verb: string` field**; the
  type is now `{ propId; position }`. It is deliberately *absent* rather than optional: a field that exists
  gets refilled by the next person who reads D-743, and the keycap would be back on the request with nobody
  deciding it. The only producer is `press()`; the only consumer is `boot()`'s one-line port.
- `InteractionPromptSystem.press()` (`:841`, documented from `:826`) — the observable behavior change: the
  built request is `{ propId, position }`.
- `InteractSnapshot.verb` (interface at `:358`, field at `:374`) — **unchanged in name and value** (the
  target's keycap), re-documented:
  it is HUD/debug copy, and nothing downstream compares it with a `definition.triggerVerb` any more.
- `InteractSnapshot.request` — unchanged type, now two keys; it stays the seam tests pin.

## Content IDs touched

Read only, **not edited**: `prop.fire_alarm.basic` (`props/hallway_north_1.json:186-199`, `requiredVerb: "E"`
at `:196`, `hooks.on_interact: "prank.fire_alarm"`) and `prank.fire_alarm` (`pranks/fire_alarm.json:9`,
`triggerVerb: "pull"`). Both records are correct as they ship — D-768's whole point — and `content:validate`
was run for the record to show the pack is undisturbed.

## Deliverable

- `interaction-prompt-system.ts`: `InteractionStartRequest` without `verb`; `press()` building
  `{ propId, position }`; the module, type, snapshot and method comments rewritten so D-743's superseded half
  reads as superseded where it is quoted (D-768:55-56 asks for exactly this record).
- Tests that pin the *shape* rather than the value: `toEqual` alone passes on a `verb: undefined` key, so the
  unit suite asserts `not.toHaveProperty("verb")` **and** `Object.keys(request).sort() === ["position","propId"]`.
- A second unit case with the two vocabularies pushed apart on purpose (keycap `Q` on a prop hooked to a
  `pull` prank) so the rule is not "the alarm happens to work", plus the boot integration case that used to
  pin the refusal and now pins the five stages running.

## Acceptance tests

- Unit `interaction-prompt-system.test.ts` (**43 tests**): the request is `{ propId, position }` with no
  `verb` key; a `Q`-keycap prop aimed at a `pull` prank sends no verb and refuses nothing; the chip and
  `snapshot().interact.verb` still read `E`; the keycap-requirement case is re-justified as a *copy* rule
  ("Since D-768 this is the only use a keycap is put to here"); D-743's no-target no-op, the hook gate, the
  reach/facing gates and the publication cadence are unchanged and still green.
- Unit `executor.test.ts` (**27 tests**, untouched file): the executor's absent-verb branch and its
  `wrong_verb` refusal of a *supplied* verb both stay green — this packet did not soften a gate to win.
- Integration `test/prank-executor-boot.test.ts` (**11 tests**, real Rapier, real `boot()`): the happy rig
  presses and reports no `verb` on the request; the **shipped pair** (`requiredVerb: "E"`,
  `triggerVerb: "pull"`) now runs `interact → setup → trigger → effect → react` and fires
  `vfx.fire_alarm_steam`, where before this packet the same file asserted `refusalReason: "wrong_verb"` and
  empty effect lists — the flip of a pinned refusal is the finding closing.
- Browser: `pnpm exec playwright test` **24 passed / 1 failed**, the one red being the known
  `e2e/character-assets.spec.ts:586` census flake (see Verification).
- Manual TRUE-3: **not run** — see Verification and Notes.

## Definition of done checklist

- [x] Lint passes (`pnpm lint`) — exit 0
- [x] Typecheck passes (`pnpm typecheck`, whole repo) — exit 0
- [x] Unit tests added and passing (`pnpm test` — 95 files / 2,243 tests)
- [x] Integration tests passing (`pnpm test:integration` — 23 files / 153 tests); the boot case was rewritten,
  not added
- [x] Content validation passes (`pnpm content:validate` — 16 files / 528 records / 0 errors / 3 pre-existing
  warnings) — run for the record; no content file touched
- [x] Build passes (`pnpm --filter ./apps/web build` — `✓ built in 2.52s`)
- [ ] Container build — not run: no `deploy/**` or build-config file touched
- [x] Playwright — 24 passed / 1 failed, the failure pre-existing and named in Verification; **not claimed green**
- [x] Debug labels — no new interactable or entity; the `interact:` overlay segment is unchanged and still
  prints the target, the chip copy, the reach and the facing dot
- [x] Docs updated — `PACKETS.md` row + **F-1**; `docs/context/**` and `docs/ws6/**` untouched
- [ ] Smoke evidence attached for a visible change — agents cannot attach images, and TRUE-3 is unrun (Notes)
- [x] No-touch paths untouched (`git diff --name-only main...HEAD` is exactly the six owned files)
- [x] No new canon invented (D-768 is cited, not restated; PRNK-002's diagnosis wording is flagged, not rewritten)

## Scope budget

~1 hour of code: one field removed, one request literal trimmed, three comment blocks rewritten, two tests
added, one pinned refusal flipped.

## Verification — gates as run (2026-12-29)

Branch `task/PRNK-004-prompt-verb`, cut from **`main` at `92f5b45`** (PR #78, the PLY-008 merge, which is also
`origin/main`'s tip — so this packet is not stacked on an unmerged branch). Code is commit `27afc3e`
(3 files, +142/−63); this file, `PACKETS.md` and `LOG.md` ride in a docs commit on top and change no code,
which is why the counts below are the ones that apply to the tree the PR ships.

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | exit 0 |
| Typecheck (whole repo) | `pnpm typecheck` | exit 0 |
| Unit — whole workspace | `pnpm test` | **95 files / 2,243 tests passed** (PLY-008's 2,242 plus this packet's new `Q`-keycap case) |
| Unit — the two files this packet argues with | `pnpm vitest run --reporter=basic packages/game-core/src/interaction/interaction-prompt-system.test.ts packages/game-core/src/pranks/executor.test.ts` | **2 files / 70 tests passed** (43 prompt + 27 executor) |
| Integration — whole suite | `pnpm test:integration` | **23 files / 153 tests passed** (same count as `main`: a refusal case became a run case, nothing lost) |
| Integration — the boot witness | `pnpm vitest run --config vitest.integration.config.ts --reporter=dot test/prank-executor-boot.test.ts` | **1 file / 11 tests passed** |
| Interaction + pranks dirs | `pnpm vitest run --reporter=dot packages/game-core/src/interaction packages/game-core/src/pranks` | **3 files / 99 tests passed** |
| Content validation | `pnpm content:validate` | exit 0 — `16 file(s), 528 record(s), 0 error(s), 3 warning(s)`; the same three warnings `main` carries (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`) |
| Asset manifest | `pnpm assets:validate` | exit 0 — `1 manifest(s), 5 entry(s), 0 error(s), 0 warning(s)`; run for the record, nothing here touches `assets/**` |
| Build | `pnpm --filter ./apps/web build` | exit 0 — `✓ built in 2.52s` |
| Playwright | `pnpm exec playwright test` | **24 passed / 1 failed (1.9m)** — the red is `e2e/character-assets.spec.ts:586`, the one-tick census read WRLD-006 logged and PLY-008 measured red **on `main` at `a1d0ca1` with its own diff stashed and the bundle rebuilt**. This packet touches no character, render or asset path; an earlier partial run of this same suite on this tree had that very case **passing** (`✓ 5 e2e/character-assets.spec.ts:586`), which is the flake showing its face rather than evidence either way about this diff. Triaged: re-run **alone** on this branch (`pnpm exec playwright test e2e/character-assets.spec.ts:586`) the case is **green — `1 passed (915ms)`**, which is what a one-tick census read does under load. Pre-existing, unrelated to a prompt that touches no character, render or asset path, and not a blocker for this PR |
| Container build | not run | no `deploy/**` or build-config file touched |
| Manual TRUE-3 in `pnpm dev` | **not run** | a human minute; why it is not scripted here is in Notes |

### What the diff actually removes

`press()` used to build three keys; it builds two:

```diff
 const request: InteractionStartRequest = {
   propId: candidate.propId as PropId,
-  // Non-blank by `promptableCopy` — the gate that let this target be prompted at all.
-  verb: candidate.requiredVerb ?? "",
   position: candidate.position,
 };
```

and `InteractionStartRequest` loses `readonly verb: string`. That is the whole mechanism; everything else in
the commit is the documentation of it and the tests that hold it.

### The two assertions that would catch a regression

- `expect(Object.keys(request ?? {}).sort()).toEqual(["position", "propId"])` — a future edit that reintroduces
  `verb: undefined` still trips this, which `toEqual` alone would not.
- The boot integration case that boots the **shipped** keycap (`"E"`) and asserts `prank.triggered`'s stage
  order `["interact","setup","trigger","effect","react"]` plus the `vfx.fire_alarm_steam` call. Before D-768
  this file asserted the opposite (`wrong_verb`, empty lists), so the finding's closure is pinned by a test
  rather than by this paragraph.

## Deviation from the owned paths

**None.** `git diff --name-only main...HEAD` is the three code files of commit `27afc3e` plus this file,
`PACKETS.md` and `docs/packets/LOG.md` — exactly the six paths this packet owns.

## Notes / open questions

- **TRUE-3 is unrun, and that is the honest gap.** `docs/ws6/01_sequence.md`'s TRUE-3 asks for a hand-walk in
  `pnpm dev`: `E` prompts, `E` presses the alarm, the lamp answers, no console error. No e2e spec drives the
  interaction prompt (`grep -n "interact\|prompt\|fire_alarm" e2e/*.spec.ts` returns nothing on this tree), so
  claiming it would be invention; writing that spec here would be **PRNK-003**'s ground, not this packet's.
  What is machine-checked instead is the nearest thing to it: `test/prank-executor-boot.test.ts` boots the real
  composition with the shipped pair and reads five stages plus the VFX call out of the renderer's own log. The
  line to watch by hand is the overlay's — `interact: prop.fire_alarm.basic "E — Fire Alarm Pull Station"
  d…/… dot…` before the press, no `refusalReason` after it — because D-768 moved no copy, so a TRUE-3 walk
  should see the same chip it saw before this packet and a lamp that answers.
- **Flagged, not fixed (08:223):** three comments outside the owned paths still state D-743's superseded half —
  `apps/web/src/prank-wiring.ts:18-19` ("a prank's own `triggerVerb` reaches the executor as
  `PrankStartRequest.verb`"), `:150-151` (where a prop's `requiredVerb` is still called "the prompt's first half" — D-743's superseded half in
  prose), and
  `apps/web/src/prank-wiring.test.ts:301` ("the two fields D-743 says the executor matches"). None is
  load-bearing — the code they sit next to still forwards the request untouched, and `prank-wiring.test.ts:412`
  still expects the keycap in the snapshot and still passes — but they now describe a rule that no longer
  exists, and `CLEAN-003`'s row already says *"F-1/D-743 close in this tracker"*, so the prose repair belongs there.
- **The one red browser case is triaged, not argued away.** `e2e/character-assets.spec.ts:586` fails inside
  the full-suite run and passes alone on this same branch (`1 passed (915ms)`); PLY-008 measured the identical
  failure on `main` at `a1d0ca1` with its own diff stashed and the bundle rebuilt. The mechanism is in that
  spec already — it polls until every bound record has been named a fallback, then re-reads the overlay on one
  later tick, and `apps/web/src/boot.ts` prints what the renderer degraded *that frame*. Nothing in this packet
  reaches a character, a render path or an asset, so the row records the flake instead of loosening an assert
  it does not own, and the repair belongs to whoever owns `e2e/character-assets.spec.ts`.
- **Flagged, not decided:** `InteractSnapshot.verb` now holds a keycap under a verb-shaped name. D-768 kept the
  value on purpose ("the snapshot still reports the keycap for the same reason"), but a rename to `keycap`
  touches the debug surface `PRNK-003` reads, so that packet is better placed to approve it.
- **Flagged, not decided:** `docs/packets/PRNK-002.md:237` records **F-1** as "a content mismatch, not boot".
  D-768 adjudicated the opposite — the prompt was the liar, both records are correct — and `PACKETS.md`'s two
  debt rows now say so in F-1's own cells. `PRNK-002.md` is that packet's file and was not edited here.
- **Still open after this packet:** **F-2** (two of the three prank ids the shipped props hook have no prank
  record) and **F-3** (`zone.enter(...)` / `audio.*` / `pa.*` hooks can never prompt under D-745's registry
  gate) both stand, and so does "nobody has watched the chip in a browser".
- **The absent verb is not a licence for every caller.** D-768 keeps `PrankStartRequest.verb` for "a caller that
  has resolved *input* into a verb" — a future command-line, dialogue or hold-key input may still supply one,
  and the executor's `wrong_verb` refusal stays exactly where it is for that caller. This packet closed one
  illegal author of the field, not the field.
- The boot fixture still authors `"pull"` as a **keycap** (`ALARM_KEYCAP`, `test/prank-executor-boot.test.ts:76-83`)
  — it is the rig's old crutch, kept so the happy path exercises a verb-shaped keycap while the shipped-pair
  case beside it exercises the real `"E"`. Both run identically, which is the claim D-768 makes; the comment
  names the reason rather than pretending the value is tidy.



