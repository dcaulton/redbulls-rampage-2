# TASK PACKET: GRND-001 — Rapier WASM adapter stub + character capsule + WebGL2 smoke boot

**Status: drafted by the Architecture agent, awaiting human approval.** Owned
paths include a Physics-workstream directory, which needs explicit sign-off
(08:418, overlap rule 08:82).

## Packet ID

GRND-001 (Wave 1 order 3). Depends on: ARCH-002 (interfaces v0 have existed
since ARCH-001).

## Workstream

Architecture / App Boot, with a **Physics overlap**: this packet owns
`packages/physics-rapier/**` for its duration. No other Wave 1 packet touches
that directory, so there is no concurrent owner to displace.

## Objective

Prove the two hardest platform facts early: Rapier's WASM actually loads and
steps a character capsule in the browser bundle, and the app boots to a real
WebGL2 context. Cheap to test now, expensive to discover later.

## Owned files / paths

- `packages/physics-rapier/**` (adapter, WASM load path, tests, `package.json`)
- `apps/web/**` (physics wiring in the composition root, boot error screen)
- `packages/testing/**` (only if a `FakePhysics` conformance pass is needed)
- `package.json`, `pnpm-lock.yaml` (adds `@dimforge/rapier3d-compat`),
  `apps/web/vite.config.ts` (WASM asset handling)

## No-touch files / paths

- `docs/context/**` (08:417)
- `packages/shared/**` — interfaces exist; any gap is a change request, not an
  edit (08:84)
- `packages/render-three/**` (RNDR-001), `packages/game-core/**` (CORE-001),
  `packages/ui/**`, `packages/audio/**`, `packages/input/**`,
  `packages/cutscene/**`, `packages/content/**`
- `deploy/**` (DEPLOY-001)

## Context docs to read

- Required: `07_TECH_ARCHITECTURE.md` (D-702 Rapier-via-WASM baseline, boundary
  table 70-77, boot sequence ~135, failure rule 399, acceptance 565/581)
- Lead/architecture also: `08_AGENT_WORKFLOW.md`

## Canon references

- **D-702** — Rapier via WASM, selected as baseline.
- 07:24-25 — game-core must not import Rapier; adapters own vendor code.
- 07:74 — `physics-rapier` may import shared + game-core interfaces + Rapier;
  must not import three, ui, or content JSON directly.
- 07:399 — "If Rapier WASM fails, show a clear error screen and do not pretend
  the game is running."
- 07:565 — "Physics adapter loads Rapier WASM and steps a character controller."

## Contracts consumed

- `IPhysics`, `PhysicsOptions`, `CharacterDesc`, `RigidBodyDesc`,
  `ColliderShape`, `BodyKind`, `MovementIntent`, `RayHit`, `QueryFilter`,
  `CollisionEvent`, `TriggerEvent`, `PhysicsStatus`, `DEFAULT_GRAVITY`,
  `DEFAULT_FIXED_STEP_HZ` from `@rbr2/shared`.
- `EntityId` brand from `@rbr2/shared/ids`.

## Contracts produced or changed

- **No** changes to `packages/shared`. The adapter implements the existing
  `IPhysics` verbatim; if a method proves unimplementable as specified, this
  packet stops and files a shared-interface change request (08:84-89).
- Exports from `@rbr2/physics-rapier`: `createPhysics(): IPhysics`,
  `PHYSICS_BACKEND = "rapier"`, `NotImplementedError`.

## Content IDs touched

- None. No zone/prop/prank/cutscene/bark ids. The capsule is created by the boot
  shell with a synthetic `EntityId`, not a content record.

## Deliverable

- `RapierPhysics implements IPhysics` — real Rapier world, `init()` loading
  WASM, `step()`, `createCharacter()`, `createBody()`, `removeBody()`,
  `applyMovementIntent()`, `raycast()`, `drainCollisionEvents()`. Anything this
  packet does not implement must throw a named `NotImplementedError` rather than
  return fake success.
- WASM strategy recorded in comments: `@dimforge/rapier3d-compat`
  (base64-embedded, no separate `.wasm` fetch) vs raw `.wasm` asset. Default
  plan `-compat`, because it removes a Vite asset-path failure mode from the
  boot shell.
- Debug overlay gains a physics line: backend, body count, step Hz.
- Boot failure screen for WASM load failure per 07:399.
- Unit tests (node, no DOM): adapter conforms to `IPhysics`; capsule falls under
  gravity and rests on a fixed floor; `raycast` hits it.
- Integration test: boot with `FakeRenderer` + real `RapierPhysics` yields a
  settled capsule and a populated debug line.
- Fixes in `packages/physics-rapier/src/index.ts`, which currently cites a
  nonexistent `05_CHARACTER_AND_CONTROLS.md` and an owner `PHYS-001` absent from
  the Wave 1 table.

## Acceptance tests

- Unit: Rapier steps in node without a DOM; capsule falls, lands on a fixed
  cuboid, position stable across 30 ticks.
- Integration: `boot()` with fake renderer + real physics reports a WebGL2-or
  WebGPU renderer backend and `rapier` physics with body count 1.
- Content validation: n/a (no content JSON added).
- Manual/smoke: `pnpm dev` → canvas shows the boot view, debug overlay shows
  `physics: rapier · bodies 1 · 60 Hz`, screenshot attached to the PR.

## Definition of done checklist

- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests added and passing
- [ ] Content validation passes (n/a)
- [ ] Build passes (bundle must carry the WASM path)
- [ ] Container build passes (n/a)
- [ ] Playwright smoke passes (n/a — gate still skips; SMOKE-001 owns it)
- [ ] Debug labels added for new entities
- [ ] Docs updated via change request only
- [ ] Smoke screenshot attached
- [ ] No-touch paths untouched
- [ ] No new canon invented

## Scope budget

2 hours — largest packet so far and the first with a real third-party
dependency. Split into GRND-001a (adapter + node tests) and GRND-001b (boot
wiring + overlay + error screen) if it overruns.

## Notes / open questions

- **Capsule size is not canon.** `PLAYER_CAPSULE = { radius: 0.35,
  halfHeight: 0.6 }` sits in the ARCH-001 stub citing
  `05_CHARACTER_AND_CONTROLS.md`, which does not exist (docs run 00-09 and 05 is
  `CONTENT_AND_SCHOOL_MAP.md`). No context doc gives capsule dimensions. This
  packet keeps the numbers as clearly-labelled tuning placeholders and files a
  context change request rather than inventing a citation.
- **Crouch-slide proportions** will change the capsule at runtime. Not this
  packet; recorded so CHAR-001 and the CORE packets do not re-litigate base size.
- **Gravity** `DEFAULT_GRAVITY = y -24` in shared is an ARCH-001 placeholder
  tuned for arcade feel, not canon.
- **Question for the human:** construct Rapier eagerly at boot or lazily behind
  capability detection? Plan: eager, with the 07:399 error screen on failure,
  since physics is not optional.
- **Dependency check (done at drafting time):**
  `@dimforge/rapier3d-compat@0.21.0` and `three@0.187.0` both resolve on npm
  from this machine, so neither packet is blocked on the registry.

