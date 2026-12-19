# TASK PACKET: ARCH-004 — Shared contracts: `CameraCommand` + `sendCameraCommand`, optional `raycastScene`, `IPhysics` read-back

## Packet ID

ARCH-004

## Workstream

Architecture / shared contracts (`packages/shared/**`). This is the wave's only packet allowed to
edit `packages/shared`, and it needs **human approval before implementation starts**
(`docs/packets/TEMPLATE.md:46`, decision D-738).

## Status / wave position

**PLANNED — not started.** Written before implementation (08:93). Wave 3, sub-wave 3A, order 1
(`docs/ws3/01_sequence.md` §2). Branch `task/ARCH-004-camera-contract`, based on `main` at
`e82eb3c`. Neither `RNDR-004` nor `PLY-003` may start before this merges.

## Objective

Give the renderer a camera *control* surface and a scene *query* surface, so Wave 3's camera work can
be driven by input instead of hard-set each frame; and put the physics *read-back* on the interface
so a movement system in `game-core` can legally read where its character ended up. Today `IRenderer`
(`packages/shared/src/renderer.ts:224-241`) exposes `setCameraState` and nothing else camera-shaped;
`CameraCommand` does not exist anywhere in the tree; there is no way to ask the renderer what stands
between two points in its own scene. On the physics side `IPhysics`
(`packages/shared/src/physics.ts:81-101`) has no `status` / `getTransform` / `getVelocity`, so the
composition root widens the type locally (`apps/web/src/boot.ts:125-129`) and GRND-001b's change
request stays open (`docs/packets/CORE-001.md:362-364`). Four additive changes: the command union,
the method that carries it, an optional ray, and the read-back trio.

## Owned files / paths

- `packages/shared/src/renderer.ts` — new `CameraCommand` union, `IRenderer.sendCameraCommand`,
  optional `IRenderer.raycastScene`, four optional `CameraState` fields.
- `packages/shared/src/physics.ts` — `status()`, `getTransform(id)`, `getVelocity(id)` onto
  `IPhysics`; `PhysicsStatus`'s "debug helper" doc-comment corrected (D-739).
- `packages/shared/src/renderer.test.ts`, `packages/shared/src/physics.test.ts` — shape and
  discrimination tests for the new members.
- `packages/render-three/src/render-three.ts`, `packages/render-three/src/camera-rig.ts` — the
  minimum implementation that makes the interface honest: `sendCameraCommand` validates and applies
  to the rig, `raycastScene` answers against the scene graph. **Preset behaviour, occlusion policy
  and the follow spring are `RNDR-004`'s, not this packet's.**
- `packages/physics-rapier/src/rapier-physics.ts` — no behaviour change expected; the three methods
  exist (`:191`, `:286`) and this packet only proves they satisfy the widened interface.
- `docs/ARCHITECTURE.md` §6 — retire the "camera collision deferred" note; record the two renderer
  methods, and mark GRND-001b's read-back request closed here.
- `docs/packets/ARCH-004.md`, `PACKETS.md`.

### Declared borrows (not owned, touched with reason)

| Path | Owner | Why |
| --- | --- | --- |
| `packages/testing/src/mock-renderer.ts` | Testing | It implements `IRenderer`; a required method is a compile break. It gains `sendCameraCommand` recording commands into a readable array, plus an optional stub `raycastScene`. |
| `packages/testing`'s physics double | Testing | Same reason: it implements `IPhysics`. It already answers `getTransform` / `getVelocity` / `status` for `boot.test.ts`; this makes that contractual rather than incidental. |
| `apps/web/src/boot.ts`, `apps/web/src/renderer-setup.ts` | Architecture (shell) | Call-site compile fixes, and `boot.ts:125-129`'s `PhysicsWorld` intersection collapses to `type PhysicsWorld = IPhysics` so existing importers keep working. No behaviour change: boot must not yet send camera commands. |

## No-touch files / paths

`packages/game-core/**`, `packages/input/**`, `packages/content/**`, every `packages/shared/src/*`
module other than `renderer.ts` and `physics.ts`,
every other `packages/physics-rapier/src/*` file, `packages/cutscene/**`, `packages/ui/**`,
`assets/**`, `tools/**`, `deploy/**`, `docs/context/**` (read-only, 08:417), `e2e/**`.

## Context docs to read

- Required: `docs/context/07_TECH_ARCHITECTURE.md` (camera and renderer boundaries; the package
  boundary that keeps `game-core` off `@rbr2/physics-rapier`), `docs/context/08_AGENT_WORKFLOW.md`,
  `docs/context/06_AUDIO_AND_VISUAL_STYLE.md` (framing).
- Also: `docs/ARCHITECTURE.md` §6, `docs/ws3/00_decisions.md` **D-726, D-727, D-728, D-730, D-738,
  D-739**, `docs/ws3/README.md` §2.2 and §2.2b.

## Canon references

D-401, D-402, D-403 (framing; "mouse controls the camera only"); D-410 (head height); D-420 (follow
spring); D-431 / D-434 / D-443 (occlusion); D-406 / D-407 (no settings menu, dev-only switch).
Wave 3-local: D-726, D-727, D-728, D-730, D-738.

## Contracts consumed

None new. `CameraState`, `IRenderer`, `Vector3` already live in `packages/shared`; the ray reuses
`RayHit` and `QueryFilter` from `packages/shared/src/physics.ts:52-63` rather than minting a second
hit type.

## Contracts produced or changed

- `type CameraCommand = { kind: "yaw"; deltaYaw: number } | { kind: "pitch"; deltaPitch: number } |
  { kind: "zoom"; deltaDistance: number } | { kind: "setPreset"; presetId: CameraPresetId }`.
- `type CameraPresetId = "over_shoulder" | "classic" | "close" | "wide"` — the four names from
  D-726. Their **values** (offsets, distances) live in `render-three`, not in shared.
- `IRenderer.sendCameraCommand(command: CameraCommand): void` — required.
- `IRenderer.raycastScene?(origin, dir, maxDistance, filter?): RayHit | null` — optional; absence
  means "this renderer has no occlusion", which `RNDR-004` must report, not hide (D-728).
- `CameraState` gains `presetId?`, `shoulderOffset?: Vector3`, `headHeight?: number`,
  `followStiffness?: number`.
- `IPhysics` gains `status(): PhysicsStatus`, `getTransform(id): Transform`,
  `getVelocity(id): Vector3` (D-739). Both adapters already implement them; the interface catches up.
- No renames, no removals, no save or replay format change. **Shared change: requires the approval
  named in the Workstream section.**

## Content IDs touched

None. `CameraPresetId` values are renderer data, not content ids.

## Deliverable

The shared type changes on both interfaces; a minimal `render-three` implementation (accepts
commands, applies the existing rig clamps, raycasts the scene graph it built); `MockRenderer` records
commands; `boot.ts`'s local `PhysicsWorld` intersection reduced to an alias; the overlay gets an
`occlusion: available|unavailable` line plumbed far enough for `RNDR-004` to read;
the `docs/ARCHITECTURE.md` §6 deferral note retired and GRND-001b's request marked closed; this file
updated with measured gate numbers.

## Acceptance tests

- **Unit (`packages/shared`):** each `CameraCommand` variant is constructible and discriminated by
  `kind`; `isCameraPresetId` accepts exactly the four names.
- **Unit (`packages/render-three`):** `sendCameraCommand({kind:"yaw"})` changes rig yaw and clamps
  at the rig's limit; `pitch` clamps and never introduces roll; `zoom` clamps inside the current
  distance bounds; `setPreset` switches distance and pitch to the named preset's values; a
  non-finite delta or unknown preset is dropped without mutating the rig; `raycastScene` hits a box
  the renderer built, returns `null` over empty space, and respects a `QueryFilter` exclusion.
- **Unit (`packages/testing`):** `MockRenderer.cameraCommands` records in send order.
- **Unit (`packages/shared` + adapter):** `IPhysics`'s new members type-check against
  `RapierPhysics` with no cast — the existing `rapier-physics-adapter.test.ts` assertions on
  `getTransform` must pass **unedited**, which is how this packet proves it changed no behaviour.
- **Integration:** `pnpm test:integration` green at the same test count — nothing is wired into boot
  behaviour here, and the diff should show that.
- **Content validation:** n/a, no content touched.
- **Manual/smoke:** `pnpm dev` at `?debug=1` — the scene must look exactly as it did before this
  packet, which is the correct outcome for a contract packet; the overlay reads
  `occlusion: available` on WebGL2. One screenshot as evidence of "no visual change".

## Definition of done

Full list in `docs/packets/TEMPLATE.md:60-73`. This packet's specific bars: lint, typecheck, unit,
build, `pnpm test:integration`, and `pnpm test:e2e` unchanged at 7/7 (the existing smoke tests must
not notice this packet); no-touch compliance; **human approval recorded on the PR** before merge.

## Scope budget

4–5 hours. A contract packet: the cost is the fake and call-site ripple, not the types.

## Notes / open questions

- The `PhysicsWorld` alias collapse is the only *deletion* in this packet, and it is a deletion of a
  documented workaround, not of a contract: the intersection's members move onto `IPhysics` in the
  same commit. If a reviewer would rather `boot.ts` keep its alias verbatim, say so at approval time
  rather than mid-PR.
- `raycastScene` is optional on purpose (D-728). If the reviewer wants it required, that is a
  one-line change here and a re-take of D-728 — it should not be discovered mid-PR.
- `CameraPresetId` in shared while preset *values* sit in `render-three`: if a later packet wants
  presets authored as content JSON, this type and that schema must move together. Flagged, not
  solved here.
- `QueryFilter` was written for physics bodies. If its fields turn out to fit scene tags badly, that
  is a **finding** for a human, not a licence to fork the type in this packet.