# AUTH-003 — the monitor's sight cone (landed) and the monitor's body (open)

**Status**: **the cone half is implemented, gated and committed** (`8a03ffb`) on
`task/AUTH-003-monitor-body-sight-cone`; **the body half is not built** — no sized authority capsule, no contact
pass, no monitor bump, and the overlay's `cone:` item has no producer (F-1). This file records both halves so the
tracker row and the PR say the same thing.
**Human owner**: Dan
**Source**: `docs/ws5/01_sequence.md` §"order 7 — `AUTH-003`: the monitor's body and the sight cone"
(lines 187–204)
**Depends on**: CORE-002 — `packages/game-core/src/authorities/state-machine.ts`, the decision engine this row
extends, and its `inSight(...)` radius test which the row requires to stay "unchanged underneath" · AUTH-001 —
`authorities/route.ts`'s `PatrolRouteSnapshot.yawRadians`, the facing the body half will feed `setFacing(...)` with
(F-2) · CRWD-003 — `packages/game-core/src/crowd/contact.ts`, whose `crowdColliderShape` is documented at
`contact.ts:115` and `packages/game-core/src/index.ts:283` as **this packet's reuse seam**, and whose
`playerCollider` / `onBump` option shape the body half copies · PLY-004 — the `atan2(dx, dz)` facing convention this
row reuses for `walkTo` rather than inventing a second yaw grammar.
**Blocks**: `PRNK-003` (order 9) — its stop condition 2 is "`PRNK-003` may not start its conditional heat until this
cone lands": the cone this row builds is the cone the fire-alarm heat condition consumes, but it only counts as
landed once it is in `main` (F-3).
**Satisfies**: ALIVE-10's monitor half (the cone part) and ALIVE-12's condition; **D-765**; **CR-5-3** as implemented
(C-1 below answers the Architecture request).
**Written**: at completion of the cone half, per the convention `PACKETS.md:283` records — the spec half is quoted
from `01_sequence.md:187-204`, the *Verification record* is measured after the fact on this branch.

**Branch**: `task/AUTH-003-monitor-body-sight-cone`, cut from `origin/main` at `b70e1f9` (CRWD-003's merge, PR #70 —
the remote's tip and this checkout's `HEAD` at cut time, so no reconciliation is owed). Not stacked on another
packet's branch.

**Owned paths** (`01_sequence.md:193-197`) and what this half touched:
- `packages/game-core/src/authorities/state-machine.ts` (**the cone only**) — touched (+152 lines)
- `packages/game-core/src/authorities/tuning.ts` (`fovDegrees`, one number) — touched (+53)
- "the state-machine suite extended" — `state-machine.test.ts` touched (+190)
- **DEV-1** `packages/game-core/src/authorities/tuning.test.ts` (+49) — not on the row's list; `fovDegrees` is a
  tuned field and this repository tunes through its validator, so the number's grammar (0/400 rejections, 360
  accepted) is gated in the tuning suite, not in the cone suite.
- `packages/game-core/src/authorities/route.ts` ("body") — **not touched**; the body half is open.
- `apps/web/src/renderer-setup.ts` (a different descriptor) — **not touched** (body half).
- `apps/web/src/boot.ts` ("wire the collider") — **not touched** (body half).
- overlay `authorities:` segment (add `cone: 70°`) — **not touched**, because F-1 says a boot print today would
  print a constant, not the machine.

**Stop conditions** (the order's bans and `01_sequence.md:194-196` read as scope law): any change to `inSight(...)`'
answers or the AUTH-002 suspicion path — the cone is a query the machine exposes, and this row adds no call site that
can raise a heat tick · any `packages/shared/**` edit (`AuthorityState` gains nothing, D-813 stays unbooked) · catch,
chase, BUSTED or the grab (`AUTH-002` unbooked) · pathfinding · a heat term on the cone angle (heat scales the
radius; C-4) · a second cone number (the machine reads `fovDegrees` through one port, `sightConeHalfAngleRadians`).

---

## Objective (quoted from the order)

The monitor gets the same sized body as `CRWD-003` (its own authored `stance`) so it cannot be walked through, and
the state machine gains `inSightCone(target)` — radius plus a `fovDegrees` field from the tuning table, measured from
the monitor's facing — as a public method with the existing radius test unchanged underneath.

## Decisions taken in the cone half

- **C-1 (CR-5-3's answer)**: `inSightCone(target, nowSeconds?)` is a **public method on the machine** — same
  `SightTarget` shape and same clock as `inSight`, answering `true` only when the target is (a) within the
  heat-scaled radius and (b) within `fovDegrees / 2` of the machine's facing. Nothing else in the machine calls it;
  escalation stays exactly AUTH-002's, so the cone cannot change a suspicion tick by construction.
- **C-2 (facing lives on the machine, not on the caller)**: a `facingRadians: number | null` field, written by
  `setFacing(radians)` — non-finite input is ignored, in-range input is wrapped to `[-π, π]` — and written by
  `walkTo(...)` from the step's own `atan2(dx, dz)`, so a walking monitor faces where it walks. A target exactly at
  the apex (`dx = dz = 0`) leaves the last heading alone; a machine with **no** facing answers `false` — the cone is
  not a guess at "whatever direction the art happens to point".
- **C-3 (boundary inclusive)**: a target at exactly the half-angle is `true`; the suite pins 35.0° in and 35.1° out
  at 8 m so widening or narrowing the cone moves the gate with it rather than breaking it.
- **C-4 (heat scales reach, never angle)**: `sightHeatBonusPerLevel` continues to stretch only the radius; the cone
  tests against the same scaled radius. `fovDegrees: 360` is *accepted* (validation ceiling) and degenerates to
  radius-only vision — the honest spelling of "see everything around me", and `inSight`'s answer at 360°.
- **C-5 (the machine reports, the shell renders)**: `debug()` gains five cone fields (`facingRadians`,
  `targetBearingRadians`, `targetOffFacingRadians`, `coneHalfAngleRadians`, `targetInSightCone`) so the future
  overlay `cone:` item reads arithmetic the machine already did instead of re-deriving degrees in `boot.ts`
  (D-748's boundary). `setDebugFacing(...)` exists so a test can point the machine without faking a walk.

---

## Verification record — cone half (2026-12-27; node v24.22.1 under `~/.local/share/fnm`; **no `pnpm` on this
box**, so the tools are called through `node_modules/.bin` directly)

| Gate | Command | Result |
| --- | --- | --- |
| Authorities suite | `node_modules/.bin/vitest run packages/game-core/src/authorities/` | **4 files / 105 tests passed** (`b70e1f9`: 83; **+22** — 17 cone cases in the state-machine suite, 5 tuning-table cases) |
| Full unit project | `node_modules/.bin/vitest run --project unit` (JUnit reporter) | **90 files / 2,097 cases / 0 failures / 0 errors** — `b70e1f9`'s 90 / 2,075 (CRWD-003's record) plus this row's 22, nothing moved |
| Typecheck, game-core | `node_modules/.bin/tsc --noEmit -p packages/game-core/tsconfig.json` | exit **0** |
| Typecheck, root test project | `node_modules/.bin/tsc --noEmit -p tsconfig.tests.json` | exit **0** |
| Lint, authorities | `node_modules/.bin/eslint packages/game-core/src/authorities/` | exit **0** |
| Integration | — | **not run**: this half adds no cross-system surface — no `test/**` file, no boot wiring, nothing for an integration seam to observe |
| Content / assets validation | — | **not run**: no content record or manifest row moved |
| Build | — | **not run**: fronted by `assets:sync`, which starts a server on this box (CRWD-003's record says the same) |
| Playwright smoke | — | **not run**: no Chrome on this box |
| `pnpm`-wrapped gates | — | **not run**: no `pnpm` binary here; the underlying vitest / tsc / eslint were run directly, and that is exactly what is claimed above |

The exit-gate cases from `01_sequence.md:201-203` read against this suite: 5 m in front → `true`; 5 m behind →
`false`; 20 m in front (12 m radius) → `false`; the AUTH-002 radius cases are untouched and still pass. The
**monitor-bump clause of the same gate has not been run** — it belongs to the body half.

## Not built — the body half

The order's first sentence (`01_sequence.md:189-190`) and its contact clause (`:204`) are unbuilt: the monitor's
sized capsule (its own authored `stance`), the per-tick resolution against Roger, and its own bump. When it is
picked up, CRWD-003 left the exact seam: `crowdColliderShape({ stance, heightScale })` is exported as
**AUTH-003's reuse seam** (`index.ts:283`), `crowdPairGap` / `crowdPairSeparation` / `crowdContactEpisodes` are the
whole rule, and the shape to copy is `createCrowdSystem`'s `playerCollider` + optional `onBump` — nothing needs to
enter the Rapier world (`test/crowd-boot-render.test.ts` gate 7 keeps it that way for the crowd, and the monitor
has no reason to be the exception). The facing feed is one line once a machine exists in boot: `PatrolRouteSnapshot
.yawRadians` (F-2).

## Findings

- **F-1 (flagged, not decided — 08:388)**: `apps/web/src/boot.ts` never calls `createAuthorityStateMachine` —
  AUTH-002's escalation engine has **no boot instance**, so `inSightCone` has no runtime caller, `setFacing` no live
  feed, and the overlay's `cone: 70°` item (`01_sequence.md:197`) has no machine to read from. This row deliberately
  did not echo a tuning constant onto the panel; the `cone:` item should land with the state machine's boot wiring,
  reading `debug()`. Whether that boot instantiation is AUTH-002's unbooked debt or a follow-up row is the lead's
  call.
- **F-2**: AUTH-001 already ships the facing — `PatrolRouteSnapshot.yawRadians` uses the same `atan2(x, z)`
  convention PLY-004 pinned, and this row's `walkTo` facing matches it, so the body half and the overlay need no new
  angle maths.
- **F-3**: **CR-5-3 is answered yes, as C-1** — a public `inSightCone(target)` on the machine, radius **and**
  tuning-fed half-angle. But it lives on an unmerged branch, so `PRNK-003`'s stop condition 2 ("may not start its
  conditional heat until this cone lands") is satisfied only when this branch is in `main`.
- **F-4**: `fovDegrees: 360` is legal by design and degenerates the cone to `inSight`'s answer; checked against node
  float behaviour (`(360 * Math.PI) / 360 === Math.PI`), so the widest authored value cannot leave a one-arcsecond
  sliver of blindness.

## What this half changes for `main`

`AuthorityStateMachine` gains `facingRadians` / `setFacing(...)` / `inSightCone(...)` and five `debug()` fields;
`AuthorityTuning` gains `fovDegrees` (default **70°**, half-angle 35°, validator ceiling 360°) read through the one
exported port `sightConeHalfAngleRadians`. **No behaviour of AUTH-001's patrol or AUTH-002's perception changes** —
the cone is a query with no call site yet. Nothing in `packages/shared/**`, `docs/context/**`, content, save or the
event bus moved.


