# Architecture, as built

This is the map of the code that exists on `main`. The **canon** architecture is
[07_TECH_ARCHITECTURE.md](context/07_TECH_ARCHITECTURE.md) — it says what the design must be; this file
says what was built against it. Where they differ, this file names the packet or finding that explains
why. For the difference between "built" and "running", see [STATE_OF_THE_GAME.md](STATE_OF_THE_GAME.md).

## The one rule worth memorising

`pnpm lint` enforces the package dependency rule (07 "Dependency rule") via `no-restricted-imports` in
[eslint.config.js](../eslint.config.js). It is why every package is independently testable in `node`,
and it is deliberately strict:

| Where | May import | Why |
| --- | --- | --- |
| `packages/shared/src` | nothing from `@rbr2/*` | The contract package is a leaf. If `shared` can import an adapter, every boundary below becomes optional. |
| `packages/*/src` | `@rbr2/shared` **only** | So `game-core` cannot reach Three.js and `physics-rapier` cannot reach the renderer. Missing interface? File a change request — do not reach into another package. |
| `tools/*/src` | `@rbr2/shared` **only** | Offline tools validate data; they do not run the game. |
| `apps/web/src` | `@rbr2/shared` **plus the root export** of an admitted adapter package | The composition root is the only place that knows concrete adapters exist. |
| `apps/**/*.{test,spec}.ts`, `test/**` | the above plus `@rbr2/testing` | Test doubles must never ship. |
| anywhere | — and never a relative import across `packages/`/`apps/`/`tools/` | Cross-package relative imports are an error; import through `@rbr2/<name>`. |

The admitted list for `apps/web` is explicit and dated in that config: `@rbr2/physics-rapier`
(GRND-001b), `@rbr2/game-core` (CORE-001b), `@rbr2/render-three` (RNDR-001b), `@rbr2/ui` (UI-001),
`@rbr2/cutscene` and `@rbr2/content` (CUT-001). A deep import (`@rbr2/game-core/src/core/heat`) stays
an error even for an admitted package — reaching past the root export hides real boundary breakage.
When you need a new edge, the honest move is a change request in the PR body, not an eslint disable.
`packages/shared` is Architecture's alone (D-811).

## Shape of the system

```
                  ┌──────────────────────────────────────────────┐
                  │ apps/web — composition root                  │
                  │ main.ts: DOM, dev flags, boot() call         │
                  │ boot.ts: builds everything, owns both loops  │
                  └──┬────────┬────────┬────────┬────────┬───────┘
                     │        │        │        │        │
              ┌──────▼──┐ ┌───▼────┐ ┌─▼──────┐ ┌▼─────┐ ┌▼────────┐
              │ render- │ │physics-│ │ game-  │ │  ui  │ │cutscene │
              │ three   │ │ rapier │ │ core   │ │ (HUD)│ │+ pause  │
              └────┬────┘ └───┬────┘ └───┬────┘ └──┬───┘ └────┬────┘
                   │          │          │         │          │
                three.js  rapier3d    (none)    (none)     (none)
                   │      -compat-wasm           │
                   └──────────────┬──────────────┘
                                  ▼
                  ┌───────────────────────────────┐
                  │ packages/shared               │  interfaces + types only
                  └───────────────────────────────┘  imports nothing

  offline — never imported by the browser build:
    tools/charpipe          ► assets/characters/*.glb + *_binder.json
    tools/content-validate  ◄ packages/content/json/** ► tools/asset-manifest
    tools/dev-fixtures (dev-only)   tools/ci (shell/mjs gates)
```

`packages/audio` (18 lines) and `packages/input` (22 lines) belong in the adapter row and are empty
placeholders. `packages/testing` is reachable only from the root `test/` project.

## Two clocks, one frame callback

[apps/web/src/boot.ts](../apps/web/src/boot.ts) is the entire runtime, and it keeps two loops apart on
purpose.

**The fixed simulation loop** (`createFixedLoop`, game-core) runs at 60 Hz (`DEFAULT_FIXED_STEP_HZ`, which
must equal `world.timestep`, D-708) with an accumulator. Today it ticks **two** systems, each wrapped in
the cutscene pause gate:

| System | Comes from | Per tick |
| --- | --- | --- |
| `physicsSystem` | `apps/web/src/renderer-setup.ts` over `@rbr2/physics-rapier` | Reads movement intent (there is none — no input adapter), steps Rapier |
| `heat` | `@rbr2/game-core` | Decays heat on the 180 s cooldown, emits `heat.changed` / `heat.capped` |

**The render frame callback** (`onFrame`) does one render per animation frame, interpolated
(`info.alpha`) against the last tick, and is deliberately *not* gated by the pause — the HUD, the overlay
and the cutscene timeline stay live while sim time is frozen:

1. if a device-loss recovery is in flight, the frame is held rather than pushed at a dead device;
2. otherwise read the player's authoritative transform, `createOrUpdateEntity(playerRenderEntity(…))`,
   build `frame = { tick, alpha, camera }`, then `renderer.update(frame)` and `renderer.render(frame)`;
3. `renderOverlay(…)` rebuilds the debug line through game-core's formatter;
4. `hud.frame()` — popups, prompts and subtitles are display state, so they expire per frame, never per
   tick (UI-001 note 7);
5. the cutscene timeline steps here too, because a cutscene is exactly what freezes sim time.

The camera is **render-side** state the sim never sees (game-core note 7): boot derives it from the player
transform each frame. Re-describing the entity every frame is what feeds the adapter's interpolation
buffer; geometry only rebuilds when a descriptor key actually changes
(`packages/render-three/src/entity-visuals.ts`).

**The camera seam is two-way as of `ARCH-004` (D-715, D-728).** `IRenderer.sendCameraCommand` is the control
half: named deltas — `yaw`, `pitch`, `zoom`, `setPreset`, and deliberately no roll, because 07:221 caps
camera freedom at yaw/pitch/distance — which the renderer applies to its own rig and clamps with its own
policy; the shared contract names the presets, never their numbers. `IRenderer.raycastScene` is the query
half, and it is optional: it answers in the *scene* frame about what Three.js actually drew, which physics
cannot report because collider proxies and drawn geometry are different sets (a zone floor that renders
nothing has no collider, and a collider inside a wall that renders a wall is the case that matters).
Absent `raycastScene` means "this renderer has no occlusion" — a reportable state, not a bug — and a caller
with no camera does not ask. *(Reconciled 2026-12-21 by `WRLD-004`: `RNDR-004` (PR #43, `fd88551`) and `PLY-003`
(PR #44, `30c1d3e`) are both merged, so the "while `RNDR-004` is unclaimed" clause is history — boot no longer
derives and pushes camera state, the renderer owns the framing, and `apps/web` only emits commands.)* The seam
exists so camera input can be built and tested early: `PLY-003` built its half on
`task/PLY-003-camera-orbit-input` — `apps/web/src/camera-gestures.ts` turns a left-button drag into
`yaw`/`pitch` and the wheel into `zoom`, and emits raw deltas so the rig keeps every clamp. `IPhysics` gained
the matching read-back trio — `getTransform`, `getVelocity`, `status` — so a render-side rig can follow the
player without reaching into the sim, which closes the contract request `GRND-001b` filed.

**Pause is structural, not a boolean.** `createSimulationGate(() => !cutscene.simulationPaused)` wraps the
*system entries* handed to the loop. No gameplay system reads a `paused` flag, and `packages/cutscene`
never learns what Rapier is. That is how a cutscene stops the world without buying a cross-package
dependency.

## Everything talks through one bus

`createEventBus()` is built near the top of `boot()` and handed to the save service, the heat system, the
HUD, the cutscene manager and the renderer notice. Systems communicate by emitting named events from
`GameEventMap` ([packages/shared/src/events.ts](../packages/shared/src/events.ts)) — `player.*`,
`interaction.*`, `prank.*`, `heat.*`, `score.*`, `authority.*`, `busted.*`, `zone.*`, `cutscene.*`,
`audio.*`, `save.*`, `renderer.deviceLost` — and it is not possible to emit an event with an untyped
payload.

The practical consequence for a newcomer: **a feature can be finished and invisible because nobody emits
its event.** `score.awarded` has a type, a HUD listener, and no producer.

## The seams — how you test a game in `node`

`boot(deps)` takes every heavyweight as an override: `createRenderer`, `createPhysics`, `backendLoaders`,
`capabilityProbe`, `saveStore`, `hudSurface`, `cutsceneDefinitions`; `GameHandle.start(overrides)` takes
`now` / `requestFrame` / `cancelFrame` / `fixedStepMs`. That is why 1,339 lines of `boot.test.ts` run under
`vitest` with no browser, no GPU and no WASM, and why
[test/boot-rapier-physics.test.ts](../test/boot-rapier-physics.test.ts) boots the real composition against
fake adapters.

Two rules keep those seams honest:

- `packages/ui` never touches `document`. The app passes `createDomSurface(#ui-root)`; the HUD's tests run
  against an in-memory surface.
- `packages/cutscene` never imports the content pack. `main.ts` hands it `SHIPPED_CUTSCENES` as data, so
  the timeline under test is the *shipped record*, not a fixture.

**To add a system**: implement `FixedLoopSystem` (`name`, `tick(dt)`) in the package that owns it, emit
typed events, then construct it in `boot()` and add it to `gatedSystems` — plus a `boot.test.ts` case
proving it ticks, and an `onSystemError` story if it can fail. Nothing in `packages/*` has to know the
others exist.

## The pipelines

**Character models** (Wave 2 — offline, deterministic, content-driven):

```
packages/content/json/characters/<name>.json   (char record + optional `prefab`)
        │  tools/charpipe: prefab → 16-node rigid assembly → glTF 2.0 binary + binder map
        ▼
assets/characters/<name>/<name>_body_base.glb  +  <name>_binder.json  +  manifest.json
        │  pnpm assets:validate  (reads the bytes back: nodes, skin, joints, morph targets, no degenerate triangles)
        ▼
@rbr2/render-three: CharacterAssetLibrary · httpCharacterAssetSource · bindCharacter · GLTFCharacter
        ▼
        ✗  nothing in apps/web consumes it, and assets/ is not a Vite publicDir — STATE_OF_THE_GAME.md
```

The designer reaches the same converter through a **dev-server route**
(`POST /__rbr2__/character-preview/build`, [apps/character-designer/vite.config.ts](../apps/character-designer/vite.config.ts))
instead of importing `charpipe` into its bundle — the dependency rule forbids that edge, and `pnpm build`
never builds the designer.

**Content data**:

```
packages/content/schemas/*.schema.json  ◄── 12 JSON files under packages/content/json/
        │  pnpm content:validate — ajv, 7 schemas, 316 records, cross-reference checks
        ▼
@rbr2/content exports the record kinds and frozen data (SHIPPED_CUTSCENES)
        ▼
apps/web → exactly one import (SHIPPED_CUTSCENES). Zones, props, world flags: unused.
```

**Deploy**: `pnpm build` → `apps/web/dist` → multi-stage Dockerfile → nginx as uid 101 → k8s base +
overlays. Built and verified locally; nothing pushed or applied. See
[deploy/README.md](../deploy/README.md).

## What is built, what is wired

| Package | src / test lines | Reached from `apps/web`? |
| --- | --- | --- |
| `shared` | 1,064 / 646 | Yes — types everywhere |
| `render-three` | 3,740 / 3,615 | Yes, but only the backend + hallway stub + primitive path. glTF, attachments, morphs, VFX ledger, zone roots: unused |
| `physics-rapier` | 878 / 747 | Yes, one body (the player). `createBody`, `raycast`, `queryShape`: unused |
| `game-core` | 3,131 / 4,331 | Partially — loop, bus, heat, save, overlay formatter. Authority machine and prank executor: unused |
| `ui` | 1,591 / 915 | Yes — HUD mounted; three of five readouts starved |
| `cutscene` | 1,008 / 1,081 | Yes, and unreachable (nothing triggers a cutscene) |
| `content` | 171 / 134 | One constant |
| `audio` | 18 / 0 | No |
| `input` | 22 / 0 | No |
| `testing` | 947 / 121 | No — and it must stay that way |

Counts refreshed by `ARCH-004`, which grew `shared`'s camera and physics-read-back contracts,
`render-three`'s camera rig and scene-query half, and `testing`'s renderer double — the last of those now
has its own test file, which is why `testing` stopped reading `/ 0`.

## Where to go for the details

- [07_TECH_ARCHITECTURE.md](context/07_TECH_ARCHITECTURE.md) — canon: the boot sequence (07:131), the
  dependency rule, bundling policy, error handling (07:399), the renderer abstraction.
- [08_AGENT_WORKFLOW.md](context/08_AGENT_WORKFLOW.md) — path ownership (08:63-90) and packet rules.
- [RUNNING.md](RUNNING.md) for commands, [STATE_OF_THE_GAME.md](STATE_OF_THE_GAME.md) for what runs.
- Per-directory READMEs: [apps](../apps/README.md) · [packages](../packages/README.md) ·
  [tools](../tools/README.md) · [assets](../assets/README.md) · [test](../test/README.md) ·
  [e2e](../e2e/README.md).
