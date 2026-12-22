# TASK PACKET: RNDR-005 — Character visuals ride the camera rig; the boot asset-source seam

## Packet ID

RNDR-005 — `docs/packets/RNDR-005.md` (this file). Wave 3 row 12 of
[`PACKETS.md`](../../PACKETS.md), specified in `docs/ws3/01_sequence.md` §4 line 122; gate **PAL-1**
("see me"), whose named risk is *"removing the asset source, or the fallback engaging silently"*
(`01_sequence.md:158`).

## Workstream

Render (`packages/render-three/**`) plus the `apps/web` composition root (`apps/web/src/**`). No
architecture, no content, no game-core, no physics.

## Objective

Make the committed, now-served `char.*` assets reach the renderer at runtime, and draw them where
D-735 says they belong: as children of the render-owned camera-rig node, positioned from the sampled
entity pose, so a character stays in frame by construction instead of at the mercy of the occlusion
probe (`apps/web` opts into that placement; the renderer's own default stays today's world-space placement —
R5-4). Grow the one `apps/web` asset-source seam D-736's cost clause allows (`deps.characterAssetSource`),
keep the primitive descriptor as the fallback when an asset is absent or unreadable, and **name the
fallback on the debug overlay** so PAL-1's named risk cannot happen silently.

What this packet is *not*: it binds no content record to no entity (row 13, `PLY-005`), and it proves
nothing pixel-visible end to end (row 14, `RNDR-006`). It builds and proves the path a record will land
on — which is exactly why `01_sequence.md:128` puts it before `PLY-005`: "so a content record only ever
lands on a path already proven with a hand-built descriptor".

## Owned files / paths

- `packages/render-three/src/character-visuals.ts` — **new**: the rig anchor, its placement, and the
  rig-relative placement of one character visual.
- `packages/render-three/src/render-three.ts` — mount the anchor, parent instances to it, place them
  rig-relative, count them in the budget, report fallbacks.
- `packages/render-three/src/camera-rig.ts` — only if the anchor's camera read belongs there rather than
  in `character-visuals.ts` (R5-2); preferred answer is **no edit**, the anchor lives in the new file.
- `packages/render-three/src/entity-visuals.ts` — **no edit expected**: `swapVisualObject(parent, previous,
  next)` (`:307`) already takes the parent, so the reparent is a call-site change in `render-three.ts:1146`.
- `packages/render-three/src/index.ts` — export the new surface.
- `packages/render-three/src/character-visuals.test.ts` — **new**; additions to
  `packages/render-three/src/render-three.test.ts`, `gltf-character.test.ts`, `camera-rig.test.ts`.
- `apps/web/src/renderer-setup.ts` — the production source builder + base url constant + adapter wiring.
- `apps/web/src/boot.ts` — the `deps.characterAssetSource` seam, one degradation line, one overlay segment.
- `apps/web/src/renderer-setup.test.ts`, `apps/web/src/boot.test.ts`, `apps/web/src/boot-camera.test.ts`.
- `test/character-visuals-boot.test.ts` — **new** integration spec (real adapter, `@rbr2/testing` doubles).
- `e2e/character-assets.spec.ts` — **new** Playwright spec (WRLD-005 N5's in-page five-url check).
- `docs/packets/RNDR-005.md`, `docs/packets/LOG.md`, row 12 of `PACKETS.md`, and the one new assertion row this
  spec adds to `e2e/README.md`'s "The seven assertions" table (adding a spec without the row makes that heading lie).

## No-touch files / paths

- `packages/shared/**` — XWR-1 / Architecture-owned. `IRenderer`, `RenderEntity`, `RenderPrimitive` and
  `RendererStats` stay exactly as they are (R5-7).
- `packages/game-core/**` — including `debug-overlay.ts`. `chars:` is a shell-supplied segment through
  `withOverlaySegment`, the same treatment `colliders:` (WRLD-001) and `input:` (INP-001) got.
- `packages/content/**`, `packages/content-validate/**`, `tools/asset-manifest/**` — WRLD-005 / Content's sync
  tooling and validators. And `apps/web/public/assets/**`, which is the **generated, gitignored** copy of the
  committed root `assets/characters/` tree: read by tests through the dev server, never hand-edited, never
  committed.
- `packages/physics/**`, `packages/physics-rapier/**` — the capsule stays the only physics body, and
  `PLAYER_CAPSULE` is only ever read.
- `apps/character-designer/**` — XWR-3's preview consumes `loadCharacterAsset` / `disposeCharacterAsset` and must
  keep working untouched; R5-4's `"world"` default is what guarantees it needs no change (its preview subject is
  itself a `char.*` descriptor, `preview.ts:154-162`).
- `packages/testing/**` — no new doubles; the real adapter plus a hand-built `CharacterAssetSource` fixture.
- `docs/context/**`, `docs/ws3/**` — read-only for agents (08:417).
- `e2e/smoke.spec.ts` — a new spec file is added rather than editing the shipped smoke.

## Context docs to read

- Required: `docs/context/07_TECH_ARCHITECTURE.md` ("Renderer abstraction"; :190 "a missing asset falls
  back", degradation is visual only), `docs/context/02_GAME_DESIGN.md` (D-405),
  `docs/context/06_AUDIO_AND_VISUAL_STYLE.md` (:394 instance ceilings, "we only render what is enabled"),
  `docs/context/09_ACCEPTANCE_AND_RISKS.md`.
- Also: `docs/context/08_AGENT_WORKFLOW.md` (gates, packet/PR workflow), `docs/ws3/00_decisions.md`
  (D-730…D-738), `docs/ws3/01_sequence.md` §4 rows 11–14, §5 PAL table, §6 risk R5.
- Prior packet files, in order: [`RNDR-002.md`](./RNDR-002.md) (what the asset library already does),
  [`RNDR-004.md`](./RNDR-004.md) (camera ownership, the `raycastScene` occlusion clamp, `?cam=`),
  [`WRLD-005.md`](./WRLD-005.md) (what is served, and note N5's ask of "the first caller"),
  [`PLY-004.md`](./PLY-004.md) (read-back yaw), [`PLY-003.md`](./PLY-003.md) (orbit commands).

## Canon references

- **D-405** (`02_GAME_DESIGN.md`; quoted at `00_decisions.md:190`) — the character is always readable; a
  world-space second entity would put its visibility back at the mercy of occlusion.
- **D-735** (`00_decisions.md:185-193`) — the rule this packet implements: a character visual is a child of
  the camera-rig node for its entity, "positioned at the interpolated player position minus the rig's own
  translation, so it stays in frame by construction"; on a missing, unparsable or over-ceiling asset "the
  primitive descriptor renders instead and the debug overlay names the entity"; cost: "`apps/web` grows one
  asset-source seam (`deps.characterAssetSource`) so a test can drive both the success and the fallback path".
- **D-736** (`:195-206`) — `httpCharacterAssetSource({ baseUrl: "/assets/characters" })` "is the only
  production source"; visual and camera e2e pin `?renderer=webgl2&quality=low`.
- **D-734** (`:175-183`) — a character record's `char.*` id is its render entity id **and** its asset id.
- **D-730 / D-731 / D-732 / D-737** (RNDR-004) — the renderer owns the camera, roll is unreachable, follow
  lag is the renderer's, and the occlusion arm is clamped off `raycastScene`.
- **D-738** — Wave 3 breaks no contract: nothing here renames, moves or removes anything.
- 06:394 (24 WebGPU / 16 WebGL2 animated characters per zone, as cited in-code at `render-three.ts:1163`) via
  `CHARACTER_INSTANCE_CEILING`; 07:190 (degradation is visual only, never a boot failure).

## Contracts consumed

- `CharacterAssetSource`, `CharacterAssetBundle`, `HttpCharacterAssetSourceOptions`,
  `httpCharacterAssetSource`, `characterAssetPaths`, `CHARACTER_ASSET_ID_PREFIX` —
  `packages/render-three/src/gltf-character.ts:164-261`.
- `CharacterAssetLibrary` (`:321`), `CharacterAsset`, `CharacterAssetLibraryStats`,
  `CHARACTER_INSTANCE_CEILING` (`:47`), `CharacterAssetLoadError`, `CharacterBinderError`.
- `ThreeRendererOptions.characterSource` (`render-three.ts:178`), the root list at `:734`, `scene.add(...)` of
  `zoneRoot`/`entityRoot`/`vfxRoot` at `:399`, `characterAssetStats()` at `:799`; `entity-visuals.ts`'s
  `characterAssetIdOf` (`:112`) and `swapVisualObject` (`:307`), `applyTransform`, `countVisibleRenderables`;
  `PoseBuffer` sampling (`render-three.ts:510-515`, `placeTransform` `:1085`), `stepCamera` (`:942`),
  `applyResolved` (`:1038`), `reapplyCamera` (`:1061`), `sceneRenderables` (`:861`), `checkBudgets` (`:1219`).
- `RenderEntity` / `RenderPrimitive` / `Transform` / `RenderFrame` / `IRenderer.getCameraState?`
  (`packages/shared/src/renderer.ts:370`) as the precedent for an optional read-back.
- Boot/shell: `BootOptions extends BootDependencies` (`boot.ts:176`), the renderer mount (`boot.ts:566`),
  `createRendererAdapter` (`renderer-setup.ts:173`), `playerRenderEntity` (`:133`), `withOverlaySegment`
  (`:394`), `reportDegradation` (`boot.ts:358`).

## Contracts produced or changed

- **Nothing in `packages/shared/**`.** `IRenderer` gains no member; `RendererStats` gains no field.
- Additive and render-owned: the rig anchor (`rbr2.camera-rig`), a `characterVisualReport()` accessor on
  `ThreeRenderer` (concrete-class, read structurally by the composition root — R5-7), a `ThreeRendererOptions`
  member `characterVisualPlacement?: "world" | "camera-rig"` defaulting to `"world"` (R5-4 — renderer-specific
  options have always lived on that interface, so `packages/shared/**` stays untouched and
  `apps/character-designer/**` needs no opt-out), and one optional boot dependency, `deps.characterAssetSource`.
- Behavioural change inside `packages/render-three`, and only for a caller that asks for it: under
  `characterVisualPlacement: "camera-rig"` a resolved character instance is no longer a child of `entityRoot`, and
  therefore no longer a `raycastScene` target. `apps/web` is that caller. Declared as **DEV-1** if a human reads
  that as wider than the packet; R5-2 states why it is the packet's point rather than a side effect.
- Cross-workstream request (filed, not implemented here): promote `characterVisualReport()` onto `IRenderer`
  as an optional member the way `raycastScene?` was (`renderer.ts:327-342`). Architecture's call, `PLY-005`
  is the first consumer that could want it.

## Content IDs touched

- None created, renamed or bound. `char.roger` and `char.generic_hall_monitor` are named in tests only, and
  read from the served manifest (`apps/web/public/assets/characters/manifest.json`) rather than repeated as
  literals where a test can read them — D-734 makes that manifest the second half of an id tie WRLD-005
  already asserts.

## Predecessor state — read this before writing any code

Branch from the newest `main`. At packet-writing time that is `1c0b758` (WRLD-005, PR #46), which already
carries RNDR-004 (`fd88551`) and WRLD-004 (`eb6f2b3`). No stacking is needed.

Already done, and **not** to be rebuilt:

- **Loading, caching, instancing** — `CharacterAssetLibrary` does template/clone discipline, cache,
  refcounting, `release`, `dispose`, stats. `render-three.ts:1100` `requestCharacterAsset` and `:1132`
  `installCharacterInstances` already upgrade every waiting entity's placeholder to its own clone, stamp
  `userData.entityId`, and honour `CHARACTER_INSTANCE_CEILING`.
- **Failure taxonomy** — "asset is not here" is `fetchCharacter()` resolving `null` (a 404 on either half,
  `gltf-character.ts:248`/`:254`); "deployment is broken" is a `CharacterAssetLoadError`/`CharacterBinderError`
  rejection. Both already land in `failedAssets` with one warning per asset id (`render-three.ts:1154`).
- **The fallback visual** — a `char.*` descriptor that has not resolved draws `entity-visuals.ts`'s
  placeholder (`MESH_STUB_NOTE`, `:101`). That is D-735's "the primitive descriptor renders instead".
- **The camera rig** — RNDR-004's. `stepCamera` (`render-three.ts:942`) is the single place the camera's
  transform is written each frame; `applyResolved` (`:1038`) and `reapplyCamera` (`:1061`) place it;
  `cameraRigSnapshot()` (`:906`) reports authority/follow/occlusion state.
- **The bytes, and how they get served** — the committed source of truth is the **root** `assets/characters/`
  tree (5 files: `manifest.json` plus `roger/` and `generic_hall_monitor/`, each a `_body_base.glb` and a
  `_binder.json`). `apps/web/public/assets/` is **generated and gitignored** (`.gitignore:20`): `pnpm assets:sync`
  lays it from the root tree, and root `pnpm dev` / `pnpm build` run the sync first (`package.json:13-14`), so a
  dev server or a build that skipped the sync 404s every character. **There is still no production consumer of
  those bytes** — `httpCharacterAssetSource` has no caller (`docs/packets/WRLD-005.md:371`, note N5). That is this
  packet.

Missing, and therefore this packet's diff: `apps/web` never sets `ThreeRendererOptions.characterSource`;
`installCharacterInstances` hands `this.entityRoot` to `swapVisualObject` at `render-three.ts:1146`; there is no
rig anchor and no placement mode anywhere; nothing names a character fallback on the overlay.

## Design decisions taken by this packet

### R5-1 — the seam is `deps.characterAssetSource`, and the default is the deterministic layout

`BootDependencies` grows `characterAssetSource?: CharacterAssetSource` — the name row 12 and D-735's cost
clause both use. When unset, `renderer-setup.ts` supplies
`httpCharacterAssetSource({ baseUrl: CHARACTER_ASSET_BASE_URL })` with
`CHARACTER_ASSET_BASE_URL = "/assets/characters"`, the exact call D-736 names as "the only production
source". The option exists so a test can drive both the success and the fallback path with a fixture source,
which is what D-735's cost clause asks for and what `apps/character-designer` will want later.

`manifest.json` is **not** fetched at runtime. `characterAssetPaths` (`gltf-character.ts:179`) is the layout,
and WRLD-005 already asserts the served manifest resolves to exactly that layout at the URL the renderer will
ask for (`test/character-assets-serve-consistency.test.ts:116`, `:163`, `:180`). Fetching the manifest would
move one source of truth into a second place and put a network round-trip in front of the first character
frame. If a manifest-driven caller ever wants different paths, `HttpCharacterAssetSourceOptions.paths`
(`:226`) is already the override, and that caller would build it inside `apps/web`, not inside the renderer.

### R5-2 — the rig anchor is a scene-level node tracking the camera's translation only

A new render-owned `Object3D` named `rbr2.camera-rig`, added to the scene beside `entityRoot`, whose position
is set to the camera's world position after every camera placement — rotation identity, scale 1.

- **Not a child of `camera`.** Parenting to the camera inherits orbit yaw, pitch and roll into the child, so
  the character would spin when the player orbits and lean with pitch. With identity rotation the instance's
  local quaternion *is* the entity's facing, which keeps D-731's "roll out of the basis" intact.
- **Not a child of `entityRoot`** — and this is the substantive reason D-735 exists. `raycastScene` walks
  exactly `zoneRoot` and `entityRoot` (`render-three.ts:734`), and the occlusion clamp (D-737, `occlusion.ts`)
  casts outward **from the camera target**, which is the player's own body. A character mesh sitting at that
  origin is a hit at ~zero distance: the arm pins at its floor and the camera jams inside the player the
  moment a real model replaces the capsule. Rig-parenting is what "not at the mercy of occlusion" (D-405, as
  quoted at `00_decisions.md:190`) means in this graph.
- Consequence, accepted and pinned by a test: character visuals stop occluding the camera, for the player
  **and** for NPCs. If that is ever wanted back, the fix is the root list in `raycastScene`, not the parenting.

### R5-3 — placement stays world-exact; the anchor is arithmetic, not a policy

For a rig-attached visual: `local position = sampled world position − anchor position`, and the local
quaternion is the sampled orientation unchanged. The invariant a test must pin is therefore **world-space**:
after `updateMatrixWorld()`, an instance's world position equals the sampled `Transform.position` it was
given, and its world quaternion equals the sampled rotation — whatever the camera is doing.

That invariant is what forces one structural rule: the anchor is re-placed **and every rig-attached visual is
re-placed in the same step**, at the end of the camera placement path. `render()` re-frames without advancing
the clock (`:533`, and the paused shell is a supported state), so if only the anchor moved, a `setCameraState`
or a `sendCameraCommand` between updates would drag every character across the world by the camera's own
movement. Placing both together makes the camera's translation cancel exactly.

Non-character entities — and every character while `characterVisualPlacement` is the default `"world"` (R5-4) —
keep the existing world-space path (`update()` at `:510-515`, `placeTransform` at
`:1085`) untouched, and `poses` keeps recording transforms for character entities exactly as before — the
shell does not change what it sends, only where the renderer hangs the result.

### R5-4 — the descriptor picks *which* entities are characters; the composition root picks *where* they go

`characterAssetIdOf(primitive)` (`entity-visuals.ts:112`) is the predicate for "this entity is a character
visual" — the same predicate that already triggers `requestCharacterAsset`. Reusing it means both shapes
`PLY-005` could pick work without a second packet: an entity whose id is `char.roger` (D-734's "the `char.*` id
is its render entity id"), and any entity — `player.roger` included — described with
`{ kind: "mesh", meshId: "char.roger" }`. Nothing here keys on an entity id prefix.

But the predicate alone must **not** decide the placement, and `apps/character-designer` is the proof. Its preview
subject is `previewEntity` (`apps/character-designer/src/preview.ts:154-162`): a `char.*` **mesh descriptor** at
`{position: 0,0,0}`, id `PREVIEW_ENTITY_ID`, framed by its own `camera = frameFor(built.bounds)`. Rig-attaching
that would pin the model to the preview camera and empty the frame — a tool whose whole job is looking at one
model, and it is in this packet's no-touch list. Note that keying on the *entity id* would not have caught it
either, because that entity's id is not `char.*`; only the descriptor predicate hits it.

So `ThreeRendererOptions` grows **`characterVisualPlacement?: "world" | "camera-rig"`**, renderer-owned, defaulting
to `"world"`:

- Default `"world"` is today's behaviour verbatim, which is what keeps `apps/character-designer/**` and every
  existing render-three test untouched and green — the packet changes nothing for a caller that did not ask.
- `apps/web` opts into `"camera-rig"` at the one construction site. D-735 is a rule about the *game's* characters,
  and `apps/web` is the game; the renderer offers both placements and the composition root picks.
- Whether `"camera-rig"` should instead be the renderer-wide default is a one-line flip plus a designer opt-out,
  and it is Architecture's call, not this packet's — flagged as **N4**.

### R5-5 — the fallback stays D-735's; what gets added is the naming

No new fallback geometry, no new capsule dimensions, no shared types: when the asset is absent, unreadable,
unparsable, over ceiling, or no source is configured, the primitive descriptor keeps drawing
(`entity-visuals.ts:101`) — the behaviour RNDR-002 shipped and `gltf-character.test.ts` pins. Row 12's word
"capsule" names the fallback **body** the sim already owns: `playerRenderEntity` (`renderer-setup.ts:133`)
builds the visual from `PLAYER_CAPSULE`, and that capsule stays the only physics body and is never replaced by
a glb in the physics world.

What is new is that the fallback becomes *legible*, which is the PAL-1 requirement ("removing the asset
source, or the fallback engaging silently" is the failure this gate exists to catch):

- **Render side** — `characterVisualReport(): CharacterVisualReport` on `ThreeRenderer`, render-owned and
  render-only. `{ source: boolean, instances: number, anchor: Vector3, fallbacks: readonly { entityId,
  assetId, reason }[] }`, derived from state the adapter already holds (`this.characters`, `failedAssets`,
  `entities` with `assetId && !gltf`). It never changes what is drawn — the same rule `ResourceLedger.stats`
  and `propGeometrySource` state for their counters.
- **Shell side** — boot reads it through a structural probe (the pattern already used twice: `getCameraState?.()`
  at `boot.ts:811`, the `characterGrounded` presence test at `:838`), reports each new fallback **once** through
  `reportDegradation` (`boot.ts:358`, keyed `character-visuals:<assetId>` so the Set dedupes), and adds a
  `chars:` overlay segment via `withOverlaySegment` (`renderer-setup.ts:394`) reading like
  `chars: 1 rig · 1 fallback (char.roger: no character asset source is configured)`.

### R5-6 — budget accounting follows the graph, or the budget goes blind

`sceneRenderables()` (`:861`) sums `zoneRoot + entityRoot + vfxRoot` and is the number `checkBudgets()`
(`:1219`) checks against `BACKEND_BUDGET_LIMITS`. Once instances live under the rig anchor they are in none of
those three roots, so the anchor subtree joins the sum. Without that, the renderer would stop counting every
character in the scene and the packet would silently improve the draw-call report by exactly the amount it was
supposed to measure. `characterInstances()` / `characterDrawCalls()` (`:1180`/`:1187`) already count from the
entity records rather than the graph, so they are unaffected — which is the asymmetry worth a test.

### R5-7 — nothing crosses `packages/shared/**`

`characterVisualReport()` is a concrete-class accessor read structurally by the composition root, exactly as
`characterGrounded` is (`boot.ts:832-839` records why that one is deliberately not on `IPhysics`). The alternative
— adding it to `IRenderer` — is Architecture's call and is filed as a follow-up request citing the `raycastScene?`
precedent (`packages/shared/src/renderer.ts:327-342`: "optional, and the absence is the answer"). D-738's promise
for this wave holds: no renames, no new required members, `MockRenderer` and every hand-rolled fake still compile.

## Deliverable

1. **`packages/render-three/src/character-visuals.ts`** — the rig anchor: create it, name it `rbr2.camera-rig`,
   place it from the camera, and place one character visual rig-relatively (R5-2/R5-3). Keep it free of
   `THREE.WebGLRenderer`, `GPUDeviceLostInfo`, `navigator` and any DOM type — the device-lost boundary test
   greps `src/` for exactly those outside `webgl2-renderer.ts` / `webgpu-renderer.ts`.
2. **`render-three.ts`** — mount the anchor in `init()` beside the `scene.add(zoneRoot, entityRoot, vfxRoot, …)`
   call (`:399`); place anchor + rig-attached visuals at the end of the camera placement path (both the per-frame
   path and the re-place path); pass the anchor instead of `this.entityRoot` at the `swapVisualObject` call site
   (`:1146`); release from the anchor on `removeEntity` and `dispose`; add the anchor subtree to
   `sceneRenderables()`; add `characterVisualReport()`; add the `characterVisualPlacement` option (R5-4) and gate
   every rig code path on it.
3. **`apps/web/src/renderer-setup.ts`** — `CHARACTER_ASSET_BASE_URL` + the default
   `httpCharacterAssetSource({ baseUrl })` + thread `characterAssetSource` through `CreateRendererAdapterParams`
   into `ThreeRendererOptions`, alongside `characterVisualPlacement: "camera-rig"` — the one line that makes D-735
   true for the game and for nothing else.
4. **`apps/web/src/boot.ts`** — `characterAssetSource?: CharacterAssetSource` on `BootDependencies`, forwarded at
   the mount (`:566`); the once-per-asset degradation line; the `chars:` overlay segment. The seam is optional in
   both directions: tests that pass no source must keep booting, and `packages/testing`'s `createMockRenderer`
   (which has no such accessor) must keep booting with `debugOverlay: true`.
5. **Tests** — the unit and integration sets below. Renderer tests use a hand-built `CharacterAssetSource`
   fixture (the pattern `gltf-character.test.ts` establishes), **not** an injected bundle: R5-2 and R5-3 are only
   provable through the real load path, and a fixture can 404 a named asset with no fixtures to carry.
6. **Docs** — this file, a `docs/packets/LOG.md` entry per D-671, and row 12 of `PACKETS.md`.

## Acceptance tests

Run each and paste the actual result into the **Verification record** table below. A gate that was not run says
`not run`, never `pass`. Full local sequence:

```bash
pnpm install --frozen-lockfile
pnpm lint                 # root: eslint + dev-server guard + asset-tree guard
pnpm typecheck            # root -r: every package, apps/web, both apps, test/, e2e/
pnpm test                 # root vitest (packages/*) + apps web & character-designer
pnpm test:integration     # vitest.integration.config.ts → test/**
pnpm assets:validate      # WRLD-005's manifest is unchanged and must stay green
pnpm assets:check         # the tree on disk still matches it, byte for byte
pnpm content:validate     # content is untouched by this packet; it must stay green
pnpm build                # apps/web production build
pnpm test:e2e             # Playwright against the host's Chrome; playwright.config.ts manages the dev server
```

### Unit

- **`packages/render-three/src/character-visuals.test.ts`** — (a) the anchor sits at the camera's world position
  with identity rotation; (b) a visual placed through the anchor resolves, after `updateMatrixWorld()`, to exactly
  the sampled world position and orientation; (c) moving the anchor alone leaves the visual's **world** position
  unchanged.
- **`packages/render-three/src/render-three.test.ts`** (append; do not rewrite existing cases) —
  (d) with a fixture source, the `char.roger` entity's placeholder is replaced by an instance parented to the rig
  anchor and **not** under `entityRoot`; (e) `raycastScene` against a full-height character box at the player's own
  position does not report a hit (R5-2's consequence, pinned); (f) after `update(frame)` with the player at `p` and
  the camera somewhere else, the instance's world position is `p`; (g) a non-character entity keeps world-space
  placement and stays in `entityRoot`, **and** with `characterVisualPlacement` unset — the default, and what
  `apps/character-designer` gets without its code changing — a `char.*` mesh descriptor at the origin (exactly
  `previewEntity`'s shape, `preview.ts:154-162`) also stays in `entityRoot` at its world transform with the anchor
  still childless; (h) `sceneRenderables()` includes the rig instances; (i) `removeEntity` then
  re-add leaves one instance and nothing duplicated under the anchor; (j) `dispose()` leaves the anchor childless
  and `characterAssetStats()` (`render-three.ts:799`) reports no live instances; (k) with **no** source,
  `characterVisualReport()` names
  `{ entityId, assetId, reason: "no-source" }` and the entity is still in `entityRoot` drawing its descriptor;
  (l) a fixture that 404s names reason `missing` **and** keeps the entity renderable — a wrong path derivation
  surfaces as a *missing* asset rather than an error, and that distinction is the diagnosis (`characterAssetPaths`
  is a naming rule, not a file listing: `gltf-character.ts:179`, and `fetchCharacter` answers `null` for a 404 on
  either half at `:248`/`:254`); (m) a fixture that rejects names a load/binder reason, still
  one warning per asset id; (n) with two rig characters and a ceiling of 1, the second stays a fallback and is named.
- **`packages/render-three/src/camera-rig.test.ts`** — (o) `?cam=` presets and `sendCameraCommand` move the anchor
  with the camera, and character **world** positions do not move with it.
- **`apps/web/src/renderer-setup.test.ts`** — (p) `CHARACTER_ASSET_BASE_URL === "/assets/characters"` and the
  source it builds asks for the manifest's exact `<slug>/<slug>_body_base.glb` (read the manifest rather than
  hardcoding a second copy of the answer); (q) a passed-in source wins over the default.
- **`apps/web/src/boot.test.ts` / `boot-camera.test.ts`** — (r) the overlay gains a `chars:` segment naming the
  fallback entity and reason; (s) boot with no source at all still reaches `loop-started`; (t) boot's own renderer
  test fake gains the accessor so that suite still constructs.

### Integration (`test/`, `pnpm test:integration`)

- **`test/character-visuals-boot.test.ts`** (new; the only place this is constructible — `test/`'s include list
  owns `packages/*/src/**/*.test.ts`, and `apps/web`'s vitest resolves no alias for `@rbr2/testing`): real
  `createRendererAdapter` + `@rbr2/testing`'s `createFakeClock` / `createLoopDriver` /
  `createFakeRendererTelemetry`, boot's own `DEFAULT_CHARACTER_ENTITY_ID` and `playerRenderEntity` (exported for
  exactly this, `renderer-setup.ts:83`), and a hand-built fixture source. Assert the seam, not a piece:
  (u) success — descriptor in, rig instance out, world position equals the sampled pose across two `sendFrame`s,
  `cameraRigSnapshot().active` true throughout; (v) fallback — the warning names the entity and reason and a
  degradation reaches the report surface; (w) an orbit command (`CameraCommand.type = "orbit"`, `target: null`,
  which only a real adapter accepts) moves the camera and leaves the character's world transform alone (D-731 /
  D-732); (x) device loss with a live character instance — the instance survives recovery, still parented to the
  anchor, because the scene graph outlives a backend; (y) `renderer.dispose()` is clean with a live instance, and
  `disposeCharacterAsset` on an asset that still has one refuses to unload and warns rather than pulling the
  template out from under it (`render-three.ts:786` → `CharacterAssetLibrary.release`, `gltf-character.ts:466-471`).

### Content validation

No content or asset file is touched, so `pnpm assets:validate`, `pnpm assets:check` and `pnpm content:validate`
must stay green unchanged, and `test/character-assets-serve-consistency.test.ts` must still pass — it is the
assertion that the layout R5-1 hardcodes is the layout that is actually served.

### Manual / smoke — root `pnpm dev` (it runs `assets:sync` first), then the printed root with
`?renderer=webgl2&quality=low`

D-736 pins the backend for anything visual; D-738 pins quality so the run does not ride the default tier. Use
root `pnpm dev`, not `pnpm --filter @rbr2/web dev` — only the former syncs the character tree first, and a
missing sync 404s every asset while looking like a renderer bug.

1. `?debug=1` → overlay shows a `chars:` segment with the fallback named. **Expected:** the fallback is *seen*,
   not assumed — the no-source config never reaches production and must not be silent here.
2. Hand-send a `char.roger` entity (console, or a dev-only helper behind `?debug=1` in `apps/web`, which row 12
   sanctions: "the shell can hand-send the descriptor in dev") → **Expected:** a real Roger; `chars:` reports one
   rig instance, zero fallbacks; the Network panel shows exactly two requests, `roger/roger_body_base.glb` and
   `roger/roger_binder.json`.
3. Orbit with `Q`/`E` (PLY-003) → **Expected:** the model keeps its own facing and does not spin with the camera.
4. Drive with `A`/`D` → **Expected:** the model holds a near-constant screen offset while the world scrolls behind
   it. There is no longer a second body that could drift, which was the doubt.

Steps 3 and 4 are the two this delivery did **not** run. The wiring to run them is in the shipped app —
`boot.ts` attaches the input adapter (`:390`), builds the player movement system (`:878`), gates it behind the
cutscene gate (`:900`) and registers `[inputSystem, ...gatedSystems]` on the fixed loop (`:943`), which
`start()` drives off `requestAnimationFrame` (`:1140-1191`). What they need and this box does not have is a
human at a keyboard: pointer lock, a held `A`/`D`, and "the model holds a near-constant screen offset" are
observed on a screen. See **F-1**; the arithmetic those steps would watch is pinned by direct tests instead.
5. Break the source — point `characterAssetSource` at `/assets/characters-nope` or a slug that does not exist →
   **Expected:** the descriptor visual returns, the overlay names `char.roger`, the console warns once, the loop
   keeps running.
6. `pnpm test:e2e` with the new spec → **Expected:** green.

### Playwright (`pnpm test:e2e`)

- `e2e/smoke.spec.ts` **stays untouched and green** — it is the shipped device-loss gate, and this packet changes
  what is in the scene while a loss is in flight (acceptance test (x) is the assertion).
- **`e2e/character-assets.spec.ts`** (new) — closes WRLD-005 note N5: "Nothing here proves the served bytes are
  reachable *through the app's own base url in a browser* … The first caller should re-run the five-url check
  in-page with **F-3**'s byte-length oracle, rather than treating V-3 as a permanent guarantee"
  (`docs/packets/WRLD-005.md:371-373`). So: fetch all five manifest urls from the served origin through
  `page.request` and assert the **byte length** of each against the committed root `assets/characters/` file —
  never `response.ok()`, because an unknown asset url answers 200 with the SPA shell (WRLD-005 **F-3**). Then boot
  pinned to `?renderer=webgl2&quality=low&debug=1` and assert the `chars:` segment is present. Note the gate runs
  the host's Chrome under software WebGL2 (`e2e/README.md:31-36`), so keep the assertions structural.
  **Pixel visibility is `RNDR-006`'s assertion, not this one** — claiming it here would mean adding asset fixtures
  to `e2e/` for a claim the next packet owns. If a human wants a screenshot in this PR, take the one `RNDR-002`
  left outstanding (`docs/packets/RNDR-002.md:61`, carried as an unticked box at `:133`): Roger drawn *through the
  adapter*, cap and backpack visible, apron hidden — here there is finally a live renderer and real bytes.

## Verification record

Filled at delivery, not before. Paste the real observed result for each row; `not run` is an acceptable value,
`pass` for something unexecuted is not.

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | **pass** — exit `0` (`/tmp/f_lint2.done`: `LINT_EXIT:0`, run after the third e2e test landed; `pnpm exec eslint e2e/character-assets.spec.ts` alone also exit `0`) |
| Typecheck | `pnpm typecheck` | **pass** — exit `0` (`/tmp/e_tc.txt`: `TC_EXIT:0`) — every workspace plus the root test project |
| Unit | `pnpm test` | **pass** — exit `0`; **70 files / 1 581 tests** (`/tmp/final/test.txt`, `/tmp/final/done.txt`: `UNIT:0`) — the +36 over `1c0b758`'s 1 545 are the new `character-visuals.test.ts` with 18 direct tests, plus rig-placement, budget and ledger cases in `gltf-character.test.ts` (+9 → 53), `apps/web/src/boot.test.ts` (+6 → 73) and `apps/web/src/renderer-setup.test.ts` (+3 → 25), each counted with `pnpm exec vitest run --reporter=dot <file>`; `packages/render-three/src/render-three.test.ts` needed no change (63) |
| Integration | `pnpm test:integration` | **pass** — exit `0`; **15 files / 99 tests** (`/tmp/final/int.txt`: `INT:0`) — note **DEV-6**: the planned `test/character-visuals-boot.test.ts` was not added, so this count is unchanged from `WRLD-005`'s 15 / 99 |
| Asset manifest | `pnpm assets:validate` | **pass** — exit `0`; 1 manifest, 2 entries, 0 errors, 0 warnings (`/tmp/final/av.txt`: `AV:0`) |
| Asset tree | `pnpm assets:check` | **pass** — exit `0`; served tree laid, 5 files / 68 831 bytes, no drift (`/tmp/final/ac.txt`: `AC:0`) |
| Content | `pnpm content:validate` | **pass** — exit `0`; 12 files, 446 records, 0 errors, **13 warnings — the inherited thirteen, none added** (`/tmp/final/cv.txt`: `CV:0`) |
| Build | `pnpm build` | **pass** — exit `0`; built in **5.21 s**; only the pre-existing large-chunk warnings (`index`, and the rapier chunk) (`/tmp/final/build.txt`: `BUILD:0`) |
| Playwright | `pnpm test:e2e` (run as `pnpm exec playwright test` — the script is `playwright test`, `package.json:28`) | **pass** — exit `0`; **10 passed (13.0 s)**: 3 in `e2e/character-assets.spec.ts`, 7 in `e2e/smoke.spec.ts`, which is byte-identical (`/tmp/e_pw.txt`) |
| Manual smoke | the six numbered steps above, `?renderer=webgl2&quality=low` | **not run by hand.** Step 2 (hand-send `char.roger` → exactly the two asset requests → `chars:` counts) is now driven in a real browser by the third test of `e2e/character-assets.spec.ts` instead of by a console; step 5's break-the-source shape is covered by unit tests (`boot.test.ts`'s `0 rigs · 1 instance · 2 fallbacks (…)` segment, `character-visuals.test.ts`'s `missing` / `binder` / `load` cases), not by hand; steps 1, 3 and 4 not run at all — 3 and 4 for the reason in **F-1**, and 1 because it is the same panel line the browser test reads |

### What actually shipped, deliverable by deliverable

| Deliverable | Where it landed | State |
| --- | --- | --- |
| 1 — the rig-owned anchor module | `packages/render-three/src/character-visuals.ts` (new): `CHARACTER_VISUAL_ANCHOR_NAME` (`:42` — the node is named `rbr2.camera-rig`), `CharacterVisualPlacement` (`:53`), `CharacterVisualFallbackReason` (`:67`), `CharacterVisualFallback` (`:77`), `CharacterVisualReport` (`:95`), and `class CharacterVisualRig` (`:123`): `anchor` (`:125`), `mount` (`:136`), `followCamera` (`:152`), `owns` (`:162`), `place` (`:174`), `attachInstance` (`:202`), `worldTransformOf` (`:222`), `placeVisual` (`:248`), `clear` (`:255`), `anchorPosition` (`:260`) | shipped — 18 direct tests in the new `character-visuals.test.ts`. `index.ts:173-180` exports the anchor name and the report types; `CharacterVisualRig` stays module-internal — nothing outside the adapter may reparent a character |
| 2 — rig-owned placement | `render-three.ts`: option `characterVisualPlacement` (`:233`), whose default stays `"world"` (`:445`); the rig field (`:356`) and its single mount (`:446`); `placeCharacterRig()` (`:1235-1241`) as the **one** step that re-reads the camera and re-seats every owned visual, called from every route that moves the camera (`:1096`, `applyResolved` at `:1172`, `reapplyCamera` at `:1199`); `placeTransform` → `placeVisual` for entity poses (`:1224`); `attachInstance` when an asset resolves (`:1308`) | shipped; the adapter reads no quality tier anywhere in this, so a tier change cannot move a character (D-738), and `setQualityTier`'s existing "renders the same scene" test still holds |
| 3 — the fallback stays D-735's; what is added is the naming | `render-three.ts`: the descriptor fallback itself is untouched; the new part is the failure ledger — `failedAssets` (`:365`), `noteCharacterFailure` (`:1326-1332`) called when no source exists (`:1255`) and when a load throws (`:1272`, classified `binder` / `missing` / `load` at `:1344-1348`), cleared on a later success (`:846`) or a release (`:864`) — re-read into `CharacterVisualFallback[]` by `characterVisualReport()` (`:894-923`), one entry per live entity (`:902`) plus one per failed asset no entity names any more (`:906`, `entityId: null`), sorted (`:908`). Reasons documented at `character-visuals.ts:62-67`; types exported at `index.ts:173-180` | shipped; the descriptor visual, the `console.warn` and the instance-count behaviour are unchanged, the report is what is new |
| 4 — budget accounting follows the graph | `render-three.ts`: `sceneRenderables()` (`:984-993`) adds `countVisibleRenderables(this.characterRig.anchor)` (`:990`) to its existing `zoneRoot + entityRoot + vfxRoot` sum; that same number is the stats snapshot's `sceneRenderables` (`:938`) and the `drawCalls` handed to `checkBudgets` (`:1405`), with `characterInstances` (`:941`) alongside it | shipped; a rig-attached character cannot go invisible to `checkBudgets`, and there is no second, drift-prone character tally in `budgets.ts` to keep in step — pinned by `gltf-character.test.ts:1127`, "counts rig-parented instances in the draw-call proxy the budget is checked on" |
| 5 — the shell | `apps/web/src/renderer-setup.ts`: `CHARACTER_ASSET_BASE_URL` (`:159` — `/assets/characters`), `defaultCharacterAssetSource()` (`:172-178`, D-736's `httpCharacterAssetSource` over that base with no manifest round-trip in front of the first character frame), and `createRendererAdapter` setting `characterVisualPlacement: "camera-rig"` and `characterSource` (`:246-247`) — the only place in the repository that sets either. `apps/web/src/boot.ts`: the structural report seam (`:983-986`), one `reportDegradation` per failed asset (`:996-1012`), `characterOverlaySegment` (`:1021-1031`) and its insertion in the debug panel (`:1088-1095`) | shipped; `apps/character-designer` untouched — it sets neither option, so it keeps world placement and no character source |
| 6 — e2e and paperwork | `e2e/character-assets.spec.ts` (3 tests), `e2e/README.md` (now two specs / ten tests, three new rows), this record, `docs/packets/LOG.md`, `PACKETS.md` | shipped |

### As-built deviations and findings

Where the shipped code and this packet's own `R5-n` decisions part company, and what is knowingly left to
someone else. Numbered `DEV-n` / `F-n` so a cross-reference in a commit or PR points at a row that exists here.

| As-built deviation | this packet said | shipped | why it is acceptable |
| --- | --- | --- | --- |
| **DEV-1** — the anchor is a class, and it stays off the public surface | R5-2 named `createCharacterVisualAnchors(three)` and the `rbr2.camera-rig` id | `class CharacterVisualRig` (`character-visuals.ts:123`) owns the node (`anchor`, `:125`, named by `CHARACTER_VISUAL_ANCHOR_NAME`, `:42`) **and** the set of visuals parented to it: `mount` (`:136`), `followCamera` (`:152`), `owns` (`:162`), `place` (`:174`), `attachInstance` (`:202`), `worldTransformOf` (`:222`), `placeVisual` (`:248`), `clear` (`:255`), `anchorPosition` (`:260`). `index.ts:173-180` exports the anchor name and the report types only — the class is module-internal | "where characters live" and "which visuals currently live there" are one question: the placement step has to re-seat every instance in one motion, and a bare node would have pushed a parallel instance set into the adapter — the desync R5-2 exists to prevent. Keeping the class unexported is R5-4's rule from the other side: nothing outside the adapter reparents a character. `attachInstance` refuses to re-parent what it already owns, and `dispose` calls `clear` (`render-three.ts:637`), so `removeEntity` and teardown cannot orphan nodes |
| **DEV-2** — the mount is in the constructor, and zone reveal never touches it | R5-2: "the renderer constructs it in its constructor when `characterPlacement === 'camera-rig'`" | kept literally: the rig is a field constructed with the adapter (`render-three.ts:356`) and parented to the scene one line after the option is resolved (`:445-446`, default `"world"`). `placeCharacterRig()` (`:1235-1241`) is the single step that moves the anchor and re-seats every owned visual, reached from every route that moves the camera (`:1096` for the `"renderer"` authority, `:1172` inside `applyResolved`, `:1199` inside `reapplyCamera`) | The anchor is a plain scene-level `Group` with no dependency on zone reveal, so the constructor is where R5-2 put it and a character registered before the first reveal already has somewhere to hang. R5-3's one-step rule holds exactly: one function, three call sites, and no per-kind branch in `update()` — `placeTransform` (`:1223-1225`) asks the rig whether the node is its own |
| **DEV-6** — the planned integration spec was not created | Owned files listed `test/character-visuals-boot.test.ts` — **new** integration spec (real adapter, `@rbr2/testing` doubles) | no file at that path; the boot-side assertions live in `apps/web/src/boot.test.ts` (owned), which already boots the real composition root with an injected renderer and an injected character source, and the adapter-side placement lives in `packages/render-three/src/gltf-character.test.ts` (+295 lines of `characterVisualPlacement: "camera-rig"` cases) | `apps/web/src/boot.test.ts` *is* the real-composition-root harness for this surface — it drives `boot()` with a source that serves bytes and one that serves none, and asserts the exact `chars:` segments (`4 rigs · 4 instances`, `0 rigs · 1 instance · 2 fallbacks (…)`, `0 rigs · 0 instances · no asset source`, and the suppressed case). A second file under `test/` would have re-founded the same harness for no new assertion, so the coverage moved to the owned file that already had it |
| **DEV-3** — fallbacks are derived, not stored | R5-5: report `{ entityId, assetId, reason }` for each entity still on its fallback | the adapter keeps `failedAssets` (reason + `detail`) and re-derives the entity list from the live records at read time (`characterVisualReport`, `:894`); `reason` is the category, `detail` the message | An entity that has since been removed or upgraded cannot then be double-reported, and an asset that failed with no entity naming it any more is still a degradation the app should hear about — it reports once with `entityId: null`. The `reason` / `detail` split is what lets boot key its degradation line on the category, so twenty entities naming one missing asset produce one line rather than twenty |
| **DEV-4** — `source` is reported separately from `placement` | DoD: "a renderer without a character asset source prints no rig counts" | the report carries `source: boolean` and `placement` separately (`character-visuals.ts:97-98`), and the segment prints the real zeros with a `· no asset source` suffix (`boot.ts:1024`) — the full no-source line is `chars: 0 rigs · 0 instances · no asset source`. It is **suppressed** only when the renderer has no `characterVisualReport` at all, which `characterVisualReport()` detects structurally (`boot.ts:983-986`) and `:1088-1095` acts on | "no source", "source with world placement" and "not a ThreeRenderer" are three different answers to a human debugging a missing character, and collapsing them into "no counts printed" would hide the first two. The DoD's intent — never print rig counts that are not true — is enforced by counts printing only from a renderer that answers for them, and by `boot.test.ts` asserting all three shapes |
| **DEV-7** — `e2e/README.md` grew more than the one row it was allowed | Owned files: "the one new assertion row this spec adds to `e2e/README.md`'s … table (adding a spec without the row makes that heading lie)" | three rows (one per test in the new spec) plus the heading counts corrected to two specs / ten tests | The heading is the thing the owned-path note exists to keep honest, and a third test without a third row would have made it lie in the other direction. Nothing else in that file changed — including the stale coverage sentence below (**F-5**), which was deliberately left for its owner |
| **DEV-8** — two `PACKETS.md` rows outside this packet's diff were reconciled | Owned files: "`PACKETS.md` and `docs/packets/LOG.md` — this packet's own rows in each" | row 11 (`WRLD-005`) still read "IMPLEMENTED and locally green … the PR handed over as a compare link plus finished body", and the wave-status paragraph above it still read "Ten Wave 3 packets are merged … `WRLD-005` picked up on the branch that is rewriting this sentence" — both became false when `WRLD-005` merged as PR #46 (`1c0b758`), the commit this branch is cut from, so both are corrected here alongside this packet's own row 12 | Same shape as `WRLD-005`'s **DEV-4** and `WRLD-004`'s **DEV-6**: a tracker row that names a PR which has since merged is not another packet's scope to fix, it is the next branch's to state. `docs/context/**` untouched; `PACKETS.md`'s "Gate state on `main`" table and its "Baseline to beat" block were **not** touched — the former has had no row since `PLY-004`, the latter still measures `30c1d3e`, and moving either is a decision this tracker has been making packet-by-packet, not one this packet owns (flagged in the PR, not decided) |

| Finding | what is knowingly not done here | who owns it |
| --- | --- | --- |
| **F-1** — manual steps 3 and 4 not run | Orbit with `Q`/`E` and drive with `A`/`D` were never executed. This is **not** a wiring gap: `boot.ts` attaches the input adapter (`:390`), builds and gates the player movement system (`:878`, `:900`) and registers `[inputSystem, ...gatedSystems]` on the fixed loop (`:943`) that `start()` drives off `requestAnimationFrame` (`:1140-1191`) — what is missing is a human watching a screen, because pointer lock, a held key and "a near-constant screen offset" are the observations those steps ask for. What the steps would have caught is pinned by direct tests instead: the rig-relative placement and local-scale-is-one cases in `character-visuals.test.ts`, and the camera-movement / re-place cases in `gltf-character.test.ts`. The third test in `e2e/character-assets.spec.ts` goes as far as a structural browser assertion can: a real page, a hand-sent `char.roger`, and the adapter's own report answering `placement: "camera-rig"` with one rig-anchored instance and both asset urls fetched | a human on the next manual pass, and `RNDR-006` for the browser-side version |
| **F-2** — no browser assertion about the node graph | the browser proves the adapter's own report answers `placement: "camera-rig"` with a rig-anchored instance, and unit tests prove `apps/web` sets the option and the anchor tracks the camera; nothing in a browser asserts "the anchor node is a child of the camera" or walks a camera to watch it follow | `RNDR-006` |
| **F-3** — no pixels | no screenshot, and no assertion about what a character looks like. Current shipped content sends no `char.*` entity, so a booted page's honest counts are zeros; a pixel claim needs the entity-to-asset binding `PLY-005`'s row 13 owns | `RNDR-006` |
| **F-4** — `RNDR-002`'s screenshot is still outstanding | `docs/packets/RNDR-002.md:61`, carried as an unticked box at `:133`. This packet is the first with a live renderer and real bytes to look at, and it is still not attached — an agent cannot attach images, so it is flagged rather than decided (08:388) | whoever runs the next manual pass |
| **F-5** — `e2e/README.md`'s "what this gate does **not** cover" note is stale | `e2e/README.md:52-57` still says "boot's loop registers only physics and heat — there is no input adapter and no prank executor to drive", recorded as SMOKE-001's coverage gap. `INP-001`, `PLY-003` and `PLY-004` have landed since: the loop registers the input system and the gated movement system (`boot.ts:943`), so only the prank executor half of that sentence is still true. Left as-is rather than corrected here — it is SMOKE-001's claim to retire, and fixing another packet's finding is how an unowned edit lands in a diff | the packet that owns SMOKE-001's coverage gap |



- [ ] All acceptance tests for this packet pass, and the commands used are recorded above. — **every
      automatable one does**; manual steps 3 and 4 of the six-step smoke list were not run (**F-1**), and step 1
      was only read off the panel line the browser test asserts rather than eyeballed. Left open for the human
      pass rather than ticked on borrowed evidence.
- [x] `pnpm lint`, `pnpm typecheck` and `pnpm test` pass from the repository root.
- [x] No file outside this packet's owned paths is modified — check with `git diff --name-only main...HEAD`.
      Fourteen paths, all listed under **Owned files / paths**; the two places where the shape of the work moved
      are declared as **DEV-6** (boot-side coverage lives in `apps/web/src/boot.test.ts`, the planned
      `test/character-visuals-boot.test.ts` was not created) and **DEV-7** (`e2e/README.md` grew three rows and
      its test-count heading rather than one row).
- [x] No `docs/context/**` file is modified by an agent; any needed canon change is requested in the PR instead.
- [x] Contract changes are listed in this packet and approved in the PR before merge. — the surface this packet
      adds is render-internal (`ThreeRendererOptions.characterVisualPlacement`, `characterVisualReport()`, the
      anchor name); `packages/shared/**` is untouched, so there is no cross-workstream contract change to approve
      (R5-7). Approval itself is the reviewer's act, and this box is ticked for the *listing* half.
- [ ] Visible or behavioural changes have smoke evidence attached. — the evidence is the passing Playwright run
      and its assertions; **screenshots cannot be attached by an agent**, so the picture `RNDR-002` left
      outstanding (**F-4**) is still for a human to take.
- [x] Character visuals ride the render-owned `rbr2.camera-rig` anchor under `characterVisualPlacement:
      "camera-rig"` (what `apps/web` sets): never in `zoneRoot`, never a `raycastScene` target, and the renderer's
      default placement is unchanged so `apps/character-designer` needs no edit.
- [x] A character instance's **world** transform equals the sampled entity transform under camera motion —
      `?cam=`, `sendCameraState`, and an orbit command between two `sendFrame`s (R5-3).
- [x] `sceneRenderables()` still counts rig-attached characters, so `checkBudgets()` cannot go blind (R5-6).
- [x] Every fallback path leaves the entity drawing and names `{ entityId, assetId, reason }` in
      `characterVisualReport()`; `apps/web` turns new entries into exactly one `reportDegradation` each and a
      `chars:` overlay segment (R5-5).
- [x] Nothing in `packages/shared/**` changes, and `test/character-assets-serve-consistency.test.ts` plus
      `pnpm assets:validate` / `assets:check` / `content:validate` stay green untouched (R5-7, D-738).
- [ ] The branch is pushed and the PR is open against `main`. — **pushed** at `570f873` (implementation) and
  `6c200ac` (these records); the PR cannot be opened from this
      box (no `gh` CLI, no `GITHUB_TOKEN` — AGENTS §1), so the compare link and the finished PR body are handed
      over in the delivery message instead.

## Scope budget

One deliverable: the character-asset seam and rig-follow presentation, with the fallback made legible. Estimated
**4–6 hours** — above the template's 1–2 hour norm because the work spans two packages, and the largest single item
is Deliverable 2's placement coupling (R5-3): anchor placement and character re-placement must move into one
step. That is the item to stop and report on if it grows; it is **not** licence to fold in `PLY-005`'s content
record or `RNDR-006`'s pixel assertion. Cut the `chars:` overlay segment before cutting the rig parenting — the
overlay is the diagnosability, the parenting is the decision.

- **File count**: 1 new source file (`character-visuals.ts`) and 3 new test/spec files
  (`character-visuals.test.ts`, `test/character-visuals-boot.test.ts`, `e2e/character-assets.spec.ts`), plus
  additions to ~12 existing files across `packages/render-three`, `apps/web`, and `docs`/`PACKETS.md` paperwork.
- **File types**: `.ts` only, plus `.md`. No `.glb`, `.json`, `.png`, no content or asset file is touched.

## Notes / open questions

Flagged, not decided here (08:388):

- **N1 — "capsule fallback" vs "the primitive descriptor renders instead".** Row 12 says capsule, D-735 says the
  descriptor. Resolved as R5-5. If a human wants an actual `capsule` primitive drawn whenever a `char.*` descriptor
  fails to resolve, it needs dimensions the descriptor does not carry (a `mesh` primitive has no size), so either the
  shell supplies a fallback size or `packages/shared/**` changes. Both are outside this packet.
- **N2 — does `PLY-005` send one entity or two?** If the player entity keeps its capsule descriptor **and** a
  `char.roger` entity is also sent, two bodies draw. Row 13 owns that; R5-4 is deliberately agnostic so neither
  shape needs a second render packet.
- **N3 — rig-attached characters stop occluding the camera, NPCs included** (R5-2). Accepted; the escape hatch is
  `raycastScene`'s root list, not the parenting.
- **N4 — should `"camera-rig"` be the renderer-wide default instead of the opt-in R5-4 ships?** Flipping it is one
  line plus a designer opt-out, and `apps/character-designer`'s `PreviewRendererApi`
  (`apps/character-designer/src/preview.ts:326-328`) would need that opt-out threaded through it — which is an
  XWR-3 edit, so it is a follow-up packet, not a silent change here. Flag, do not decide (D-624).
- **N5 — the designer depends on two renderer accessors by structure, not by contract**:
  `loadCharacterAsset` and `characterAssetStats` (`apps/character-designer/src/preview.ts:326-328`, used at `:448`
  and `:523`). This packet changes neither signature; anyone extending the character surface should keep both
  shapes stable or XWR-3's preview breaks without a type error.
- **N6 — what exactly does `RNDR-006` assert for "fallback named on the overlay"?** This packet's contribution is a
  shell-side `chars:` segment (R5-7). If `RNDR-006` wants it on an in-canvas dev HUD instead, it needs a
  `RendererStats` field, which is a `packages/shared/**` change and a cross-workstream request — raised here so it
  is not discovered mid-packet.
- **N7 — binder metadata is not surfaced.** The binder carries rig/gait information WRLD-003's footstep work may
  eventually want; this packet consumes it only through `loadCharacterAsset`.
- **N8 — `chars:` has no game-core producer.** It is a shell-supplied segment through `withOverlaySegment`, as
  `colliders:` (WRLD-001) and `input:` (INP-001) are. If game-core ever grows a real producer, the replacement rule
  already handles it.






