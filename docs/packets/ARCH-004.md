# TASK PACKET: ARCH-004 — Shared contracts: `CameraCommand` + `sendCameraCommand`, optional `raycastScene`, `IPhysics` read-back

## Packet ID

ARCH-004

## Workstream

Architecture / shared contracts (`packages/shared/**`). This is the wave's only packet allowed to
edit `packages/shared`, and it needs **human approval before implementation starts**
(`docs/packets/TEMPLATE.md:46`, decision D-738).

## Status / wave position

**IMPLEMENTED on `task/ARCH-004-camera-contract` — awaiting review and the approval named above.**
Written before implementation (08:93). Wave 3, sub-wave 3A, order 1 (`docs/ws3/01_sequence.md` §2).
The branch is based on `main` at `296762d`; `e82eb3c` was the tip when this file was drafted, and
`main` has taken Wave 2's merges since. Gate numbers, the coverage added, and the two places where this
packet's own text did not survive contact with the tree are in **Verification on the branch** at the
foot of this file. Neither `RNDR-004` nor `PLY-003` may start before this merges, and this packet must
not merge until the approval is ticked by a human.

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

Measured on this branch; per-gate numbers are in **Verification on the branch** at the foot of the file.

- [x] Lint passes — `pnpm lint` (`eslint .`) exits 0 and prints nothing
- [x] Typecheck passes — all sixteen projects report `Done` under `pnpm -r typecheck`, then
      `tsc --noEmit -p tsconfig.tests.json` exits 0; 0 `error TS` lines across the whole run
- [x] Unit tests added and passing — **+57 cases, 0 removed**: `pnpm test` is **54 files /
      1,194 tests**, all green, where `main` on the same machine measures 53 files / 1,137
- [x] Integration tests passing at the same count — `pnpm test:integration` **6 files / 39 tests**,
      the number `ARCH-003` recorded. Nothing is wired into boot behaviour: `boot.ts`'s diff is the
      dead `PhysicsWorld` intersection and the imports it stops needing
- [x] The adapter proof held unedited — `packages/physics-rapier/**` does not appear in the diff at
      all, so `rapier-physics-adapter.test.ts`'s existing `getTransform` assertions passing is this
      packet's proof that widening `IPhysics` changed no behaviour
- [x] Content validation — n/a by the packet, run anyway: **12 files / 316 records / 0 errors /
      13 warnings**, the same thirteen ledgered warnings
- [x] Build passes — `apps/web/dist` in 1.96 s, same five chunks as before: `index-C0a524eg.js`
      834.55 kB (220.91 gzip), `three.webgpu-CSlOc8mF.js` 744.41 kB, `rapier-tMBXwmGl.js`
      4,336.73 kB, `gltf-loader-DBSoSog-.js` 47.05 kB, `index-DsvRwXOX.css` 1.21 kB
- [x] Playwright smoke passes — **7/7 green**, unchanged. The shipped build never calls
      `sendCameraCommand`, which is what "the smoke tests must not notice this packet" means
- [ ] Container build — n/a, no `deploy/**` change (not run)
- [ ] Manual smoke at `?debug=1` with a screenshot, and the `occlusion: available` overlay line —
      **not done**. An agent cannot hold a browser session or attach a screenshot, and the overlay
      line is not reachable from here: the overlay's segment list is
      `packages/game-core/src/core/debug-overlay.ts`, which this packet's own No-touch section
      forbids. See finding **F-1** for what is in place for `RNDR-004` instead
- [ ] Debug labels — n/a: no new record, no new interactable (unticked because nothing was added)
- [x] Docs updated — this file, `PACKETS.md`, and `docs/ARCHITECTURE.md` (the camera paragraph and
      the line-count table; see finding **F-2** on the "deferral note")
- [x] No-touch paths untouched — every path in the No-touch section is unmodified. Six paths outside
      the owned/borrowed list are touched and all six are declared as deviations in the PR body:
      `render-three`'s `index.ts` and two test files, `testing`'s `index.ts` and its new double test,
      and `apps/web/src/boot.test.ts`
- [x] No new canon invented — the four preset names, the delta-only command set with no roll, and the
      optional-ray-means-no-occlusion rule are D-726 / D-727 / D-728 / D-730 / D-739 transcribed;
      `docs/context/**` is unmodified
- [ ] **Human approval recorded** — this packet changes `packages/shared/**`, so 08:417 and D-738 make
      approval a precondition rather than a formality. It stays unticked because only a human can tick
      it; it is the reason this PR does not merge itself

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

## Verification on the branch

Node 24, pnpm 12.29, `task/ARCH-004-camera-contract` based on `main` at `296762d`.

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | exit 0, no output |
| Typecheck | `pnpm typecheck` | 16 / 16 projects `Done`, then root `tsconfig.tests.json` exit 0; 0 `error TS` |
| Unit | `pnpm test` | **54 files / 1,194 tests** passed — +57 cases over `main`'s 53 / 1,137, none removed |
| Integration | `pnpm test:integration` | **6 files / 39 tests** passed, the same count as `main` |
| Content | `pnpm content:validate` | 12 files / 316 records / 0 errors / 13 warnings — unchanged, and untouched |
| Build | `pnpm build` | ✓ in 1.96 s, five chunks (sizes in the Definition-of-done list above) |
| Playwright | `pnpm test:e2e` | **7 passed** in 9.1 s — unchanged |
| Browser smoke at `?debug=1` | — | **not run**; see F-1 |

**Where the 57 new cases live** (`main`'s count → this branch's).
`packages/shared/src/renderer.test.ts` (17 → 30): every
`CameraCommand` variant constructible and discriminated by `kind`, `isCameraPresetId` accepting exactly
the four names and rejecting near-misses and empties, the four optional `CameraState` fields, and a fake
that satisfies `IRenderer` while omitting `raycastScene` entirely.
`packages/shared/src/physics.test.ts` (7 → 9): `status()` / `getTransform()` / `getVelocity()` reached
through `IPhysics` with no cast — the `Transform` uses `rotation`, which is what that file's pre-existing
text got wrong and this branch corrected.
`packages/render-three/src/camera-rig.test.ts` (13 → 31): yaw wrapping, pitch and distance clamps,
preset framing switching distance, pitch and offset while preserving heading, non-finite deltas and
unknown presets dropped without touching the rig.
`packages/render-three/src/render-three.test.ts` (46 → 62): the command channel on the adapter, and
`raycastScene` against entity geometry, zone geometry, world-space normals, distance bounds, degenerate
rays, invisible nodes, streamed-out zones, `excludeEntityIds` subtrees, `onlySemanticTags`, VFX exclusion,
non-geometry scene objects, and both new methods rejecting after `dispose()`.
`packages/testing/src/mock-renderer.test.ts` (new file, 8): this packet's "records in send order" bar.
`apps/web/src/boot.test.ts` (39, count unchanged): its `FakeRenderer` gained `sendCameraCommand` and
deliberately
did **not** gain `raycastScene` — the compile-time proof that the optionality is load-bearing.

**Findings.**

- **F-1 — the `occlusion: available|unavailable` overlay line is not in this diff, and this packet
  cannot add it.** The Deliverable asked for that line "plumbed far enough for `RNDR-004` to read", but
  the overlay's segments come from `formatDebugOverlay` over a fixed `DebugOverlayInput` in
  `packages/game-core/src/core/debug-overlay.ts`, and `packages/game-core/**` is in this packet's
  No-touch list. Two ways out, both a human's call: hand `RNDR-004` the `debug-overlay.ts` borrow
  (D-728's "report, not hide" is that packet's duty anyway), or accept the signal as it stands —
  availability is readable at the seam as `renderer.raycastScene !== undefined`, which is everything a
  formatter segment needs. Nothing was smuggled into `packages/shared` to route around the boundary.
- **F-2 — there is no "camera collision deferred" note in `docs/ARCHITECTURE.md` to retire**, and that
  file has no numbered §6. The nearest text is the camera paragraph inside "Two clocks, one frame
  callback", so that paragraph is where the two renderer methods, the optional-ray rule and the
  `IPhysics` read-back trio are recorded, with `GRND-001b`'s contract request marked closed in the same
  breath. The file's package line-count table was refreshed (`shared` 938/383 → 1,064/646,
  `render-three` 3,424/3,188 → 3,740/3,615, `testing` 882/0 → 947/121) with a one-line footnote saying
  why.
- **F-3 — the channel ships; camera authority does not.** `update` and `render` still re-apply
  `RenderFrame.camera`, and `apps/web/src/boot.ts` still derives that state from the player transform
  every frame, so a command is correct until the next frame arrives. `render-three.test.ts` pins that as
  current behaviour rather than asserting behaviour this packet does not have. `RNDR-004` owns settling
  it; moving boot's frame callback here would be the behaviour change this packet's declared-borrow row
  disclaims ("boot must not yet send camera commands").
- **F-4 — `QueryFilter` fitted the scene query, so no fork was needed** (the Notes flagged that risk).
  `render-three` honours both fields: `excludeEntityIds` prunes an entity's whole subtree by id, and
  `onlySemanticTags` filters by the tag `WRLD-001` will carry. That second half is exercised against
  hand-tagged nodes only — no zone stub or primitive entity carries a `semanticTag` yet, so in the
  running game it stays unexercised until `WRLD-001` lands. VFX markers, the two lights and the camera
  are skipped by rule rather than by filter: a marker is translucent with `depthWrite: false` so it is
  never an occluder, and a light is not geometry.
- **F-5 — `packages/testing` has test files now and still no test script of its own.** Not a gap: the
  root unit project's include glob (`packages/*/src/**/*.test.ts`) is what runs the new double test, and
  the suite is green at 54 files. Making `pnpm -r test` cover it is a `packages/testing/package.json`
  change for Testing to own.
- **F-6 — a comment in `packages/physics-rapier/src/index.ts` is now false, and this packet's No-touch
  list forbids fixing it.** Lines 27–31 of that file justify returning `RapierPhysics` rather than
  `IPhysics` by saying `IPhysics` "deliberately does not carry" `status()` and that `PhysicsStatus` is
  "a debug helper, not contract". `ARCH-004` made both statements untrue (`packages/shared/src/physics.ts`
  now declares `status()`). Nothing breaks — returning the concrete class is still valid, and
  `rapier-physics-adapter.test.ts` is green — but the next reader of that file will be told the opposite
  of the contract. It is a five-line comment correction in a Physics-owned file; it should be a
  follow-up packet (or ride `PLY-002`, which owns `physics-rapier` next), not a silent edit here.

  is a **finding** for a human, not a licence to fork the type in this packet.