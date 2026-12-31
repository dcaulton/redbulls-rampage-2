# TASK PACKET: AUTH-005 — Suspicion and chase feedback

## Packet ID
AUTH-005

## Workstream
Stream A (gameplay loop) — Architecture / game-core

## Objective
Make the authority's suspicion and chase states readable in the world, not only in the debug panel.

## Owned files / paths
- `apps/web/src/authority-feedback.ts` (new)
- `apps/web/src/boot.ts` (one call site only)
- `docs/packets/AUTH-005.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/render-three/**`
- `packages/audio/**`
- `packages/shared/**`
- `packages/content/**`
- Stream B files (`renderer-setup.ts` crowd/character branches, `gltf-character.ts`)

## Context docs to read
- `docs/ws8/01_sequence.md` (AUTH-005 section)
- `docs/ws8/00_decisions.md` (D-903)
- `docs/packets/AUTH-004.md`

## Canon references
- D-307, D-303, D-903

## Contracts consumed
- `handle.patrol.snapshot()`
- Existing authority events if present

## Contracts produced or changed
- Shell-local feedback cue. No shared contract change (file CR-8-4 if one is required).

## Content IDs touched
- None.

## Exit gate
Forcing chase or raising suspicion changes a world cue. Test covers cue selection.

## Falsifier
Patrol and chase look identical outside the panel.

## Verification record (2026-12-31; node v24.22.1 under `~/.local/share/fnm`, `pnpm` 12.29.0 from
`~/.local/share/pnpm/bin` — both exported on `PATH` for every command below, and each row claims exactly
what it measured)

Branch `task/AUTH-005-suspicion-chase-feedback`, cut from `main` at `5f94933`, which was also
`origin/main`'s tip at cut time (`git rev-parse HEAD main origin/main` all three equal before the first
commit), so the PR base is plain `main` and nothing here stacks on an unmerged branch. The code commit
**`6afbbae`** moves **five files, +898/−2**: `authority-feedback.ts` +359 (new),
`authority-feedback.test.ts` +329 (new), `boot.ts` +24/−0, `test/patrol-boot-render.test.ts` +180/−0,
`test/crowd-boot-render.test.ts` +6/−2. The last of those five is the one existing file whose logic moved,
and Deviation 2 is its reason; **no assertion written before this packet was weakened or deleted anywhere**.
The branch's second commit, **`77d342c`**, is comment-only (2 files, +3/−3) and corrects three citations in
comments this packet had just added: the no-op-removal guarantee is documented at `render-three.ts:795`, not
`692` (which sits in the fire-alarm doc), and AUTH-001's second-authority guard asserts at
`test/patrol-boot-render.test.ts:318`, not `308` (which is that case's setup). After it, `pnpm lint` exited
`0`, `pnpm typecheck` exited `0`, and the two files it touches re-ran green together —
`test/crowd-boot-render.test.ts` + `test/patrol-boot-render.test.ts`, **2 files / 19 tests passed**.

| Gate | Command | Result |
| --- | --- | --- |
| Focused unit | `pnpm exec vitest run --config vitest.config.ts apps/web/src/authority-feedback.test.ts apps/web/src/boot.test.ts` | `pass` — `2 files / 133 tests passed`, exit `0`: `authority-feedback.test.ts` **17** (this row's new file), `boot.test.ts` **116** (VIS-001's inherited count, zero assertions edited) |
| Full unit | `pnpm test` | `pass` — `99 files / 2,403 tests passed`, exit `0`. VIS-001's row was 98 files / 2,386; the +17 is this row's 17 exactly, in one new file, with no other case moved |
| Focused integration | `pnpm exec vitest run --config vitest.integration.config.ts test/patrol-boot-render.test.ts` | `pass` — `1 file / 11 tests passed`, exit `0`: the eight cases AUTH-001…VIS-001 left, unchanged, plus this row's **3** |
| Full integration | `pnpm test:integration` | `pass` — `24 files / 166 tests passed`, exit `0` (VIS-001's 24 / 163 plus this row's 3), including CRWD-001's retirement case on its scoped detector |
| Browser smoke | `pnpm test:e2e` | `pass` — `26 passed (2.0 m)`, exit `0`, five specs, unchanged from VIS-001's row. No spec looks at `fx.authority_*` pixels — Finding F-E is the honest version of that green |
| Lint | `pnpm lint` (`eslint .`) | `pass` — exit `0` |
| Typecheck | `pnpm typecheck` | `pass` — exit `0`, 16 workspace projects plus the root test project |
| Content | `pnpm content:validate` | `pass` — exit `0`, `16 file(s), 528 record(s), 0 error(s), 3 warning(s)`; the three warnings are the CRWD-004 trio (`vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket`), unchanged, and `packages/content/**` is untouched |
| Assets | `pnpm assets:validate` | `pass` — exit `0`, `1 manifest(s), 5 entry(s), 0 error(s), 0 warning(s)` |
| Build | `pnpm build` | `pass` — exit `0`, `✓ built in 5.09s` |
| Docker | `pnpm docker:build` | **not run** — `deploy/**` is untouched and there is no Docker daemon on this box |

Record note — the first full-integration run logged `INTEGRATION_EXIT=129`, which is two facts stacked.
The 129 is terminal turnover (SIGHUP) catching the chained batch after its per-file lines and before any
summary, and it is not a verdict. Inside that same partial log one case was genuinely red:
`CRWD-001 — boot draws the shipped crowd > retires a student at the last waypoint…`,
`expected [] to deeply equal [ 'crowd.crowd_stage.0' ]`. That failure was **this packet's doing**, and the
cause, the fix and why the fix is the narrow one are Deviation 2. Every number in the table above is from a
run on the final tree: `pnpm typecheck` and `pnpm lint` were re-run after the crowd-test edit landed, and so
was the whole integration suite.

## What shipped

**The cue, in one new file** — `apps/web/src/authority-feedback.ts` (+359), renderer-agnostic and DOM-free:
it imports types from `@rbr2/shared` and `authorityStateCue` from `./renderer-setup`, and writes nothing but
ordinary `RenderEntity` records through `Pick<IRenderer, "createOrUpdateEntity" | "removeEntity">`. Nothing
under `packages/render-three/**` moved, because nothing had to — a built `box` with a transform and a colour
is exactly what that adapter already draws.

- Two entity ids, `fx.authority_state_marker` and `fx.authority_sight_beacon`. The `fx.` prefix is load-bearing,
  not cosmetic: the character-binding rules (D-734, D-748) make a `char.*` id a claim on a content record, and
  AUTH-001's integration guard at `test/patrol-boot-render.test.ts:318` fails the boot if a second `patrol.*`
  or `authority.*` entity appears. `prop.` would be a lie — props are the pack's, placed once at mount. `fx.`
  says "an effect the shell draws" and lets the one-authority guard keep reading as *"no second body"* rather
  than degrading into *"no second anything"*.
- `AUTHORITY_STATE_MARKER_SIZE_M` carries the escalation in metres — `idle 0.35`, `patrol 0.45`,
  `return 0.6`, `suspicious 0.7`, `chase 0.95` — so heat survives a colour-blind reader and a grey hallway.
  The disc is `AUTHORITY_STATE_MARKER_THICKNESS_M = 0.06` lifted `AUTHORITY_STATE_MARKER_LIFT_M = 0.04` off
  `PatrolRouteSnapshot.position`, which is a **ground** point (`route.ts:74`) and a built box is centred on its
  own transform — the same correction the character fallback capsule makes at `renderer-setup.ts:913-921`.
- `authorityStateMarkerColour` is AUTH-004's table read in a second unit: `cssColourToNumber` turns the chip's
  own CSS foreground (`"#bbf7d0"` → `0xbbf7d0`) into the number `RenderEntity.color` wants
  (`renderer.ts:195-200`). One palette, two surfaces, so the chip and the world cannot disagree about what
  `chase` looks like (D-903). An unparseable colour falls back to grey `AUTHORITY_CUE_FALLBACK_COLOUR`, never
  to `NaN` — a `NaN` colour reaches the renderer as black and reads as an intentional night cue.
- `authoritySightSignal` answers the line-of-sight half from geometry: it asks `IPhysics.raycast`
  (`physics.ts:122`) from `authoritySightOrigin(anchor)` — chest height, `AUTHORITY_SIGHT_ORIGIN_HEIGHT_M = 1.1`,
  so the floor is never the first thing in the way — to Roger's position, over the exact distance, excluding
  the authority's and the player's own entity ids. No hit → `in_sight`; a hit → `hidden`; no physics world, no
  endpoint, a degenerate distance (`AUTHORITY_SIGHT_MIN_DISTANCE_M = 0.05`), a non-finite hit distance, or an
  adapter that throws → `unknown`. `unknown` draws **no beacon** rather than guessing: the sequence asks for the
  LOS half only "if a line-of-sight or occlusion query already exists", one does, and what is *not* done is
  inventing an answer a query could not produce. The beacon floats at `AUTHORITY_SIGHT_BEACON_HEIGHT_M = 2.35`,
  near-white `0xf8fafc` at `0.26 m` when seen, slate `0x475569` at `0.16 m` when not — deliberately not state
  hues, so a player never has to decode two meanings out of one colour.
- `authorityWorldCue` is the single selection the exit gate names, and `authorityWorldCueEntities` turns it into
  zero, one, or two descriptors: none with no authority or no anchor, the disc alone with `unknown` sight, both
  once physics has answered. The disc is drawn for `patrol` too. A cue that appeared only when things went warm
  would make "the monitor is calm" and "there is no monitor" look identical from the player's seat, which is
  this packet's falsifier read from the wrong side.
- `applyAuthorityWorldCue(target, input)` is the only entry point `boot.ts` calls. It writes what the frame
  wants and then removes any of the two ids the frame does not want, unconditionally and every rendered frame —
  idempotent by the adapter's own contract (`removeEntity` on an id it never saw does not throw,
  `render-three.ts:795`, the same reason `boot.ts` re-sends the crowd's removals on render-only frames). That
  is what makes forcing `patrol` after `chase` *revert* the world instead of stranding a red disc under a calm
  monitor, and it means no bookkeeping to get out of sync. It returns the number of entities written — `0` is
  "nothing on screen" — so a test counts what the frame handed the renderer instead of trusting intent.

**One call in the frame pump** — `apps/web/src/boot.ts` (+24/−0), the packet's whole boot-side footprint: one
import at `:92` and one call at `:2865-2875`, placed immediately after the authority descriptor write it shares
an anchor and an override with.

- Its facts are the pair `paintAuthorityCue` reads — `authorityOverride ?? patrol.snapshot().state`, plus
  `forced: authorityOverride !== null`, behind the existing `authorityOnScreen()` gate — so the chip and the
  floor can never disagree, and a boot with no authority on screen draws nothing and says so every frame.
- The anchor and the authority entity id come from `patrol.snapshot()`, not from the static NPC placement the
  descriptor path also reads: the disc has to travel with the monitor, and `test/patrol-boot-render.test.ts`
  pins that it does.
- A forced state reaches the scene on the next rendered frame while the authority state machine stays
  unconstructed (CR-7-1). The disc is presentation, so AUTH-004's inherited falsifier still holds: a debug click
  cannot cause a catch.

## Cases added, and what each exists to catch

`apps/web/src/authority-feedback.test.ts` **+17** (new file; it drives the cue through
`packages/testing`'s `MockRenderer` and a hand-written `raycast` double, so nothing here needs a browser or
Rapier):

- *Palette and escalation* — **"gives every state its own colour"**, **"keeps the escalation monotone: a hotter
  state is a wider disc"** (the falsifier's two axes, asserted as an ordering rather than as five literals, so
  retuning a number cannot silently flatten the cue), **"paints the chip's own colour rather than a second
  palette"** (every marker colour equals `cssColourToNumber(authorityStateCue(state).foreground)` — one palette,
  D-903), **"answers a forced state with the same cue the system's own state would get"** (`forced` changes the
  label, never the hue: a forced `chase` must not look like a cheap imitation of a real one).
- *Selection* — **"raises suspicion by changing the cue, not by adding a second one"** (one id, mutating
  descriptor, across state pairs: the exit gate's "test covers cue selection"), **"draws nothing when there is
  no authority, and nothing when there is no body"** (`state: null` and `anchor: null` each select zero
  entities).
- *Line of sight* — **"reads a ray that hits nothing as the authority seeing Roger"**, **"reads a ray stopped by
  something else as Roger being out of sight"**, **"answers unknown — and draws no beacon — rather than
  guessing"** (no physics, missing endpoint, degenerate distance, and a throwing `raycast` — all four answer
  `unknown`), **"asks from the monitor's chest rather than its ground point"** (the origin is lifted, and the
  ray's `maxDistance` is the true distance to the player), **"resolves the signal into the facts the pure layer
  reads"** (`resolveAuthorityWorldCueFacts` asks once, on the way in — the pure layer never touches physics).
- *Geometry and naming* — **"lays the disc on the floor under the monitor and floats the beacon over its head"**
  (marker `y = anchor.y + LIFT_M`, beacon `y = anchor.y + 2.35`, both sharing the anchor's `x`/`z`), **"names the
  state in the debug label, and says so when the panel chose it"**, **"keeps to the `fx` namespace so nothing can
  mistake the cue for a second authority"** (no `patrol.` / `authority.` / `char.` / `prop.` id escapes).
- *Applying* — **"writes the disc and the beacon for a hot state, then removes both when the authority leaves"**,
  **"reverts the world when the panel drops a chase back to patrol"**, **"withholds the beacon, and still removes
  its id, when physics cannot answer"** (the last two are the unconditional sweep earning its keep: an absent cue
  is a cue *removed*, so nothing strands).

`test/patrol-boot-render.test.ts` **+3** in the existing live-boot rig, which is where the packet's falsifier can
actually be falsified — `apps/web/src/boot.test.ts`'s fake physics answers every `raycast` with `null`, so in the
unit project the beacon would always read `in_sight` and prove nothing:

- **"stands a state disc under the monitor that answers a forced state, and answers it back"** — a real boot on
  the short-leg stage draws `fx.authority_state_marker` at `patrol`'s colour and its smallest box, at
  `patrol.snapshot()`'s `x`/`z` and more than 5 m away from the stage's static placement (the disc travels with
  the monitor; it is not a second placement), and `debugForceAuthorityState("chase")` changes the colour *and*
  the box size under the same id, over the moved snapshot, with `chase` and `forced` both in the debug label and
  `authority chase · forced` on AUTH-004's chip in the same frame. The case then reads the beacon off the real
  Rapier world — near-white, `· in_sight` label, over the monitor's head, tracking the same `x`/`z` — and forces
  `patrol` to prove the cue *reverts* to the calm colour and size rather than accumulating.
- **"presents without inventing an authority, and leaves the monitor's own descriptor alone"** — with the cue
  running, exactly one `STAGE_AUTHORITY_ID` entity exists, `patrol.*` and `authority.*` ids number zero, and the
  monitor's own descriptor keeps its own primitive and its snapshot-tracked position while its snapshot stays
  `patrol`. This is the case that keeps `fx.` honest: the cue is allowed to be the only new thing in the frame.
- **"answers an empty street with nothing on the floor, and says so every frame"** — a no-patrol boot writes
  neither id, *removes* both every rendered frame, and leaves no `fx.*` entity behind. This is the behaviour that
  broke CRWD-001's detector, and it is pinned here precisely because it is a standing cost to everyone else's
  removal-counting (Finding F-C).

`apps/web/src/boot.test.ts` was not touched: 116 cases, unchanged from VIS-001's row, zero assertions edited.

## Deviations from the packet

1. **`test/patrol-boot-render.test.ts` (+180/−0) is not on the packet's owned list.** The exit gate is a *world*
   cue and the falsifier is what patrol and chase look like *outside the panel*, and only a real boot has a live
   patrol with a moving snapshot, a force hook, and a Rapier world that can answer a sight ray — the unit
   project's physics double cannot. This file is the existing live-patrol boot rig (AUTH-001 → VIS-001), so the
   three new cases joined it rather than a parallel rig being built beside it. No case in it was edited or
   removed. `test/crowd-boot-render.test.ts` is the other test file this row touches, and deviation 2 is its
   reason.
2. **`test/crowd-boot-render.test.ts` (+6/−2) — the only pre-existing logic this packet changed, and the reason
   is a collision this packet caused.** `CRWD-001 … retires a student at the last waypoint` locates the
   retirement frame by watching `renderer.calls.removed.length` grow. That reading was sound while the crowd was
   the only thing in the shell that removes entities. AUTH-005's cue removes its two unused ids on every rendered
   frame — by design, and pinned by the case above — and this stage puts no authority on screen, so the sweep
   fires on frame 0; the re-admission loop then accepted the *next* ordinary descriptor of the still-walking
   student as its re-admission, and the case failed with `expected [] to deeply equal
   [ 'crowd.crowd_stage.0' ]`. The fix scopes both the before-count and the comparison to `crowdRemovedIds()`,
   the file's own `crowd.`-prefixed helper, with a comment naming why. No expectation moved: same retirement
   frame, same terminal `z ≈ 2.4`, same re-admission window `0 ≤ z < 0.5`, same `lap: 1`, same zero-crowd wording.
   The alternative — making the cue remember what it drew and remove only on transitions — was rejected: it
   trades a stateless function for bookkeeping that can desync, to preserve a test's unscoped proxy for "my
   system removed something".
3. **`PACKETS.md` and `docs/packets/AUTH-005.md` are this packet's own row and record.** No file outside
   `apps/web/src/**`, `test/**` and these two documents is in the diff.
4. Nothing under the packet's no-touch list moved: `packages/render-three/**`, `packages/audio/**`,
   `packages/shared/**`, `packages/content/**`, `renderer-setup.ts`, `gltf-character.ts`. `authorityStateCue` is
   imported from `renderer-setup.ts`, not edited. `packages/shared/**` is Architecture's (D-813) and "contracts
   produced or changed" stays *none* — the cue consumes `snapshot()`, `IRenderer` and `IPhysics` exactly as they
   already are — so **no CR-8-4 was filed**.

## Findings

- **F-A — the shell has no namespace rule for shell-owned effect entities.** This packet picked `fx.` because
  `char.` and `prop.` carry content claims and `patrol.` / `authority.` would trip a real guard. Nothing in
  `apps/web` or the canon names a prefix for entities the shell draws per frame, so the next cue owner picks one
  again. Flag for Architecture; deciding it is not this packet's call.
- **F-B — the beacon is geometry, not the authority's sight cone.** `inSightCone` (AUTH-003) is the semantic
  answer and the machine that owns it is still not constructed by this shell (CR-7-1), so there is no cone to
  ask. A student walking between the monitor and Roger flips the beacon, which is a defensible reading of
  "blocked" and the one an `IPhysics` line can support. When a later packet wires the real machine, the beacon's
  *source* should switch to the cone's verdict while `fx.authority_sight_beacon`, its constants and its tests
  stay put. Related: no `onlySemanticTags` filter is applied, because `apps/web` authors no `semanticTag` on the
  bodies it creates — a tag filter today would filter everything away.
- **F-C — `renderer.calls.removed` is a shared surface, and "it grew" is no longer evidence.** Deviation 2 is one
  instance; any later case that infers *its own* system's removals from the unscoped array inherits the trap.
  A prefix-scoped helper on `packages/testing`'s `MockRenderer` would fix the class at the source;
  `packages/testing/**` is not this packet's to touch, so the scoping stays local to the crowd file.
- **F-D — the cue is outside the quality-tier conversation.** It draws whenever an authority is on screen — one
  thin box and one small beacon per frame — without consulting `resolveQualityTier`. Whoever owns tiers should
  decide whether `fx.authority_*` belongs in a low-tier cut. Flagged, not decided.
- **F-E — nobody has watched this on a real screen.** `pnpm test:e2e` is 26 green and no spec asserts a single
  `fx.authority_*` pixel, so "readable in the world" is evidenced at descriptor level (colour, size, position,
  label) in node, not in rendered pixels — the same gap AUTH-004's F-4 recorded for its chip, now inherited by a
  second surface. A browser-level assertion needs a pixel or screenshot probe over the hallway, which is a bigger
  ask than this packet's owned paths allow.
- **F-F — the `idle` slot in the size table is unreachable from `boot()` today.** `AuthorityState` is
  `"patrol" | "suspicious" | "chase" | "return"` (`events.ts:31`); `idle` is AUTH-004's chip vocabulary for "a
  monitor on screen whose route has no state to report" (`authorityStateCue(state: AuthorityState | "idle" |
  null)`, `renderer-setup.ts:1361`), and `boot.ts` always hands the cue a `snapshot().state`. So the `idle`
  entry — smallest disc, `0.35 m` — exists for a caller that has a body but no route state, and only the pure
  layer's tests can select it. If a real waiting state arrives, the table already has the slot and the colour
  already comes from the chip.




