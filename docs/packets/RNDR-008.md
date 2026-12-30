# RNDR-008 — the exterior is named placeholder geometry, not a background colour

**Decision:** `D-771` (`docs/ws6/00_decisions.md:185-239`) · **Wave 6, order 4** (`docs/ws6/01_sequence.md:127-164`)
**Branch:** `task/RNDR-008-placeholder-exterior`, cut from **`main` at `90b4043`** (= `origin/main` at cut time) ·
code commit **`1d9856c`** (7 files, +948/−1)
**Spec source:** `docs/context/05_CONTENT_AND_SCHOOL_MAP.md:364` — the row that already promises "placeholder
skybox/backdrop".

## Objective

`D-771:206-212` books two objects — one flat ground plate under the north facade and the lobby's perimeter, and
one large inward-facing surface behind and around it — carrying "a two-stop vertical gradient derived from
`SCENE_BACKGROUND_COLOR` at the low tier and a softer horizon at the high tier (the existing `qualityTier`
seam)". Before this packet the only exterior in `packages/render-three` was the clear-colour assignment at
`render-three.ts:487`. The packet's whole claim is that turning north at the doors shows plate, horizon and a
defined edge rather than a flat colour (`01_sequence.md:152-153`).

## Where the line sits today

Three lines of the shipped game touch this, and only two were written here.
`apps/web/src/renderer-setup.ts` (`createRendererAdapter`) is the only place in the repository that sets the
shell's renderer options — RNDR-005 sets the character placement there for the same reason, and the exterior
joins it. `packages/render-three/src/render-three.ts` owns the scene graph and the `qualityTier` the builder
needs, so the option and the mount live there. `render-three.ts:487`'s `SCENE_BACKGROUND_COLOR` assignment is
**Architecture's and stays**: the comment above it already names `05:364` and says a caller without exterior
geometry still sees it.

## What changed

### `packages/render-three/src/exterior.ts` — the builder (new)

- **`RENDERER_EXTERIOR_NAMES`** — exactly three names, one per object: `root: "rbr2.exterior"`,
  `ground: "placeholder.ground_plate"`, `backdrop: "placeholder.backdrop"`. The root carries the adapter's
  `rbr2.` prefix because it is a direct child of `rbr2.scene`, sibling of `rbr2.zones`; the two children use the
  bare `placeholder.` path. `render-three.ts` mounts the builder's own group rather than wrapping it, so there is
  one name per object and no literal in the adapter (`01_sequence.md:138-139`'s requirement).
  `exterior.test.ts` pins all three spellings and the count, so renaming one is a build failure rather than a
  silent visual change.
- **The ground plate** — one `Mesh`: `PlaneGeometry(EXTERIOR_GROUND_EXTENT_M, EXTERIOR_GROUND_EXTENT_M, 1, 1)`
  (**200 m**, square, centred on the camera with the rest of the exterior) with `geometry.rotateX(-Math.PI / 2)`
  — flattened in the *geometry*, not the mesh transform, so `localToWorld` on the plate means what it says — at
  `y 0`, with
  `MeshStandardMaterial({ color: EXTERIOR_GROUND_COLOR, roughness: 1, metalness: 0 })`.
  `EXTERIOR_GROUND_COLOR` is **`0x2b3340`** and is deliberately *not* derived from the seed: the plate is the
  surface that has to be tellable apart from the sky it meets — the horizon is only a horizon if the two surfaces
  disagree — and it is the surface D-771:212 expects art direction to replace first, so it gets a constant of its
  own rather than a third multiplier. `receiveShadow` stays `false`: the plate is outside every per-zone shadow
  map (D-634) and must not silently change one.
- **The backdrop** — one `Mesh`: an open-ended `CylinderGeometry` — **radius `EXTERIOR_BACKDROP_RADIUS_M` = 80
  m**, height `EXTERIOR_BACKDROP_TOP_Y_M − EXTERIOR_BACKDROP_BASE_Y_M` = **0.4 × radius = 32 m**,
  `EXTERIOR_BACKDROP_SEGMENTS` = **48** vertical segments and one height segment — drawn from the inside
  (`side: BackSide`) and unlit (`MeshBasicMaterial`, `fog: false`). Unlit is load-bearing: the two stops are a
  colour spec, not a lighting spec, and a lit sky would answer the scene's two `SCENE_LIGHTING` lights with a
  gradient nobody authored. The mesh sits at the cylinder's midpoint, so its local `y` spans `[0, 32]` in world
  terms and the two rims are the only vertex rows. The radius is far-plane arithmetic — see the follow bullet.
- **The gradient is vertex colours, not a texture.** `paintBackdropGradient` writes a `color` attribute onto the
  cylinder: the lighter stop at `EXTERIOR_BACKDROP_HORIZON_Y_M` = **`y 0`** (the lower rim *is* the horizon) and
  the darker stop at `EXTERIOR_BACKDROP_ZENITH_Y_M` = **`y 32`** (the upper rim), lerped between them. A texture
  would be a new asset and `D-771:214-215` forbids one. Because the cylinder has one height segment, both
  authored stops land on rim rows and survive into the frame unblended — the first cut of
  `EXTERIOR_BACKDROP_BASE_Y_M` was `−0.27 × R` at the 300 m radius first drafted here, which buried the horizon
  stop 81 m under the plate and left the
  pixels a player actually sees a 40 % blend toward the zenith stop; `exterior.test.ts` now pins that a vertex
  exists at world height zero so that cannot come back.
- **The stops are derived, per tier, from the seed.** `EXTERIOR_BACKDROP_STOP_MULTIPLIERS`:
  `Record<QualityTier, { zenith, horizon }>` — low `1.34 / 2.05`, medium `1.42 / 2.4`, high `1.5 / 2.75` — and
  `exteriorGradientStops(tier)` scales `SCENE_BACKGROUND_COLOR` (`0x1b2130`) **per sRGB channel**, clamping each
  channel at `0xff` so no tier can wrap one to magenta. On the current seed that is zenith → horizon: low
  `0x242c40 → 0x374462`, medium `0x262f44 → 0x414f73`, high `0x293248 → 0x4a5b84`. The arithmetic is done on the
  hex rather than on a `THREE.Color`, because a `Color` is stored in three's linear working space once
  `ColorManagement` is on (r182) and the numbers have to stay re-computable from the two exports by anything that
  wants to check a pixel. What rises with the tier is the **contrast of the horizon**, not the palette — a tier
  that changed the *look* would turn TRUE-4's high and low screenshots into two different placeholders.
- **Geometry is a budget statement.** Every dimension is a named constant carrying its reason. The whole exterior
  is **exactly two renderables and zero textures at every tier** — one quad and one 48-segment tube — which is
  what makes it safe to ship before the camera can look anywhere else.
- **Nothing here is interactive, by mechanism rather than intent.** `collectSceneQueryTargets`
  (`render-three.ts:904-921`) tests visibility and mesh-ness and never `userData`, so what keeps the plate out of
  a scene query is where it hangs: `raycastScene()` walks `[zoneRoot, entityRoot]` and the exterior is under
  neither. That is the whole reason the plate can be 200 m across without becoming the floor of the game.
  `exterior.test.ts` additionally pins that no node in the built subtree carries `userData`, so the day someone
  puts a `semanticTag` on a placeholder, that becomes a decision with a test on it.
- **`disposePlaceholderExterior`** detaches the root and disposes both geometries and both materials exactly
  once; it is idempotent and tolerates `null`. There are no textures to release, because there are none.

### `packages/render-three/src/render-three.ts` — the wiring

- `ThreeRendererOptions.placeholderExterior?: boolean` (`:259`), consumed strictly as `=== true` at `:518` —
  **the package default stays off**, for the reason RNDR-005 gives for `characterVisualPlacement`:
  `sceneRenderables()` is a budget proxy a dozen existing assertions pin to exact numbers, and
  `apps/character-designer`'s preview harness counts `sceneGraph().children` positionally
  (`preview-runner.ts:122`). An always-on placeholder would have meant editing those assertions to admit it,
  which is how a real regression learns to hide.
- The exterior root joins **after** the standing roots (`:510-521`): the scene's six standing children are added
  first and the exterior is added last, so a caller reading `sceneGraph().children` positionally sees the same
  first six it always did. It is built synchronously in the constructor rather than on first render, because
  D-771:216-217 want the honest fallback to be "a boot-screen state", which only works if there is a moment at
  which the exterior either exists or does not.
- **The exterior follows the camera — framing, not placement.** `render()` puts
  `this.exterior.root.position.set(this.camera.position.x, 0, this.camera.position.z)` before the draw: x/z only,
  and `y` stays 0, because the plate is the ground plane and a plate that rode the camera's height would stop
  being the surface every other height in the scene is measured against. This is the packet's one substantive
  correction, found in review rather than by a gate. The first cut stood an origin-centred wall at 300 m against
  `CAMERA_FAR = 120` (`camera-rig.ts:30`), which draws **nothing from any position**: the gradient ships
  invisible, the plate's visible edge becomes the far plane — the artefact D-771:222-223 forbids — and lint,
  typecheck, unit, integration and build all stay green because no test in this repository owns a camera. Two
  facts chose the fix. A wall wide enough to enclose ~170 m of `05`'s Rodeo Drive from the origin is by
  definition wider than the frustum, and one narrow enough to fit the frustum is one the player walks out of, so
  the wall has to travel with the eye. And the invariant now pinned in `exterior.test.ts` —
  `EXTERIOR_BACKDROP_RADIUS_M + CAMERA_DISTANCE_MAX < CAMERA_FAR`, 80 + 12 < 120 — is only a claim about the wall
  *in front of the frame* while the group is centred on the eye; `render-three.test.ts` pins the follow against
  the rig's own camera rather than a hand-placed one, so a change to the chase rig cannot outrun it. The
  consequence is a constraint for the next packet, not a defect: this plate is deliberately not world-aligned, so
  nothing on it can be measured against a facade, and the real ground under the doors is `CONTENT-003`'s.
- `SCENE_BACKGROUND_COLOR`'s assignment (`:487`) stays and is documented as the **last resort** D-771:215-217
  make it: the pixels above the backdrop's rim, and everything a caller who leaves the option off still sees.
  D-771:216-217 want the missing-exterior state to be a boot-screen state, not an exception path, so it is not
  deleted and nothing throws without it.
- `sceneRenderables()` adds `countVisibleRenderables(this.exterior.root)` (`:1109`): exactly **+2** when enabled,
  **0** when disabled, so a lost placeholder fails the same count assertion a lost prop would instead of being
  visible only in a screenshot.
- `raycastScene()`'s target list is untouched (`[zoneRoot, entityRoot]`, `:914`) — the load-bearing detail of
  mounting a 200 m plate that follows the camera.
- `getStats().placeholderExterior` reports `{ enabled, renderables }` (`:1049-1051`), the askable half of
  D-771:218-219, and `renderables` is the same count already folded into `sceneRenderables()`, not a second
  measurement of it.
- `dispose()` calls `disposePlaceholderExterior(this.exterior)` and nulls the field (`:717-721`) — there, and not
  through `disposeSubtree(this.zoneRoot, …)`, because the exterior was never under the zone root.

### `packages/render-three/src/index.ts`

One explicit named-export block — the builder, the disposer, `exteriorGradientStops`, the geometry constants, the
multiplier table, `RENDERER_EXTERIOR_NAMES` and four types — with a comment saying why: what a review has to
check (what the two objects are called, how far the plate reaches, what the stops actually are) is a set of facts
about constants, and a caller that has to re-derive them from the scene graph ends up asserting against a copy of
the implementation. Declared as **DEV-1**.

### `apps/web/src/renderer-setup.ts` — the game opts in

`createRendererAdapter`'s options gain `placeholderExterior?: boolean`, spread as
`...(options.placeholderExterior === false ? {} : { placeholderExterior: true })` — on for the game unless a
caller explicitly asks for the void back — and the only caller that does ask today is the app test that pins the
void state, so the escape hatch is real without being a mode anything ships. It is defaulted *here* rather than in
the package for the same reason RNDR-005 sets the character placement here: D-771's claim is about **the game's**
opening view (`01_sequence.md:152-153`), and `apps/web` is the game. `apps/character-designer` is untouched and
keeps the package's off default. Declared as **DEV-3**.

### Tests

- **`packages/render-three/src/exterior.test.ts`** (new file, 18 tests, four `describe`s):
  - `RENDERER_EXTERIOR_NAMES` — three names and no fourth (a fourth entry would mean a third object D-771 does
    not authorise), the `rbr2.` prefix on the root and the bare `placeholder.` path on the two children.
  - `exteriorGradientStops` (5) — both stops re-derived from the seed with the scaling rule **written out again
    in the test** rather than calling the function, so the assertion is against the rule and not against the
    implementation's own output; no channel of any tier exceeds `0xff`; the horizon stop is always the lighter one,
    "which is what makes it a horizon"; contrast rises low → medium → high and the low tier keeps the flattest pair
    (the seam D-771:209-210 asks for, expressed as softness rather than palette); and every tier the shared
    `QualityTier` type allows has an entry, so a missing key cannot fall back to `low` unnoticed.
  - `buildPlaceholderExterior` (9) — exactly the two booked objects under one named root, `countVisibleRenderables`
    = 2, and both names resolving from the root alone (that is how the debug overlay and a screenshot review find
    them); the plate's bounds are ±100 m in x/z with `y` exactly 0 and an identity mesh transform; half the plate's
    extent exceeds the backdrop radius, so the wall, not the plate, is what ends first, **and the radius plus
    `CAMERA_DISTANCE_MAX` sits inside `CAMERA_FAR` with the plate's far corner behind the wall** — the arithmetic
    that decides whether D-771's gradient reaches the screen at all, sourced from `camera-rig.ts` and not restated;
    the plate's colour equals
    `EXTERIOR_GROUND_COLOR` and differs from the seed and from **every tier's two stops**, with `roughness 1`,
    `metalness 0`, `receiveShadow === false`; the cylinder is `openEnded` and its material `BackSide` with
    `vertexColors`; **every vertex walked** — those at world `y 0` carry the horizon stop, those at the rim carry
    the zenith stop, and both rows must be non-empty, because a gradient stop with no vertex on it is a stop nobody
    can see; no node in the subtree carries `userData`; the root is a plain, unattached `Group`.
  - `disposePlaceholderExterior` (2) — the exact set of four disposals (two geometries, two materials), each
    exactly once, with the root detached; `null` and a second call tolerated.
- **`packages/render-three/src/render-three.test.ts`** (+8 tests in one new `describe("ThreeRenderer placeholder
  exterior")`; no existing assertion edited): option off leaves the scene graph, the budget and the stats alone;
  option on mounts one named root holding the two named objects **after the standing roots**; the cost is exactly
  two renderables and does not disturb an entity's count; `getStats()` reports it, which is how the overlay and a
  PR screenshot agree it is on; the gradient comes from the **adapter's** `qualityTier`, not a default of the
  builder's own; the exterior is invisible to `raycastScene()` — "which is what keeps the plate from being the
  ground"; the root rides the camera's x/z and never its y, asserted across two different framings and against
  `renderer.camera` itself rather than a hand-placed camera, "so a change to the chase rig cannot quietly outrun
  this"; teardown detaches and disposes it, leaving no orphan behind.
- **`apps/web/src/renderer-setup.test.ts`** (+3 tests in one new `describe("placeholder exterior")`): the shell
  mounts one exterior root holding the two named objects per adapter — and the same test pins the other half of
  the shell's decision, that `{ placeholderExterior: false }` yields **zero** exterior renderables and no
  `rbr2.exterior` node at all, since the two numbers being different is the point; the exterior costs the shell
  exactly two draw calls and it is the placeholder, not zone geometry, that the budget sees; `dispose()` removes
  the root and a rebuilt adapter gets a fresh one (`01_sequence.md:143-144`).

## Explicitly not done

- No facade, sky texture, stars, weather, sun, trees, time of day, parallax and **no diorama** — `D-771`'s "not"
  list (`00_decisions.md:230-233`) and `01_sequence.md:146`. `CONTENT-003` owns the north facade (`05:364`).
- No fog, post-processing, colour-grading or `WebGLRenderer` setting changes. The backdrop's material is
  explicitly `fog: false` so a later fog packet has to opt the exterior in deliberately.
- No content JSON, no schema, no `kind` values, no assets — not even a gradient texture. The gradient is vertex
  colours precisely so that no new asset is introduced (`D-771:214-215`).
- No gameplay, physics or collision wiring; `packages/shared/**` untouched; `SCENE_BACKGROUND_COLOR` not deleted.
- No `apps/character-designer` change and no existing budget assertion edited: those files are outside this
  packet's owned paths, and the package's off default is what keeps them green.

## Verification

Gates were run on the final tree — after the camera-relative correction, not before it.

| Command | Result |
| --- | --- |
| `pnpm vitest run packages/render-three` | green — the packet's own exit gate; `exterior.test.ts` 18 tests, `render-three.test.ts`'s exterior `describe` 8 tests |
| `pnpm vitest run apps/web/src/renderer-setup.test.ts` | green — including the three exterior tests and the `false` void case |
| `pnpm lint` (`eslint .`) | exit 0 |
| `pnpm typecheck` | exit 0 (every workspace + `tsconfig.tests.json`) |
| `pnpm test` | **96 files / 2,272 tests passed**, exit 0 — `main` at the cut (`90b4043`, PRNK-004's merge) was 95 files / 2,243 tests, so this packet is one new file and 29 tests, and no existing assertion was edited |
| `pnpm test:integration` | **23 files / 153 tests passed**, exit 0 |
| `pnpm test:e2e` | **25 tests passed**, exit 0 — re-run after the camera-relative change; `shell-open-world-harness.spec.ts`'s `exteriorOn ? 2 : 0` assertion is the mechanical half of TRUE-4 |
| `pnpm build` | green — `✓ built in 5.43s`, exit 0 |
| TRUE-4 walked | **not by this agent** — turning north at the doors and seeing plate, horizon and a defined edge is a human act; the two screenshots (`01_sequence.md:152-153`) are still owed, high tier and low, and an agent cannot attach either |

The 29 are 18 in `exterior.test.ts`, 8 in `render-three.test.ts` and 3 in `renderer-setup.test.ts`; the last two of
them — the frustum arithmetic and the camera-follow — arrived with the camera-relative correction, which is why
every number in the table was re-run rather than reused.

## Deviations

Four. All declared with the diff, none of them a gate the author chose to skip.

- **DEV-1 — `packages/render-three/src/index.ts`** is not in `01_sequence.md:26`'s owned-paths row for this packet.
  It gains one named-export block so the two object names, the gradient stops and the geometry constants are
  assertable facts rather than things a caller re-derives from the scene graph.
- **DEV-2 — `PACKETS.md` and `docs/packets/LOG.md`** are outside the owned paths: the row and log entry that every
  merged packet in `main` has. Bookkeeping only, no code, no spec.
- **DEV-3 — `apps/web/src/renderer-setup.ts`**: the sequence names its **test** (`:143-144`), not the file. The
  game's default lives in the file because the claim being witnessed is about the game's opening view, and putting
  it in the package instead would have meant editing other workstreams' budget assertions to admit two more
  renderables. `apps/character-designer` is untouched and keeps the package's off default.
- **DEV-4 — the exterior is framed, not placed.** `D-771:206-212` describes both objects relative to the facade
  ("under the north facade and the lobby's perimeter… behind and around it"). What is built is centred on the
  camera and travels with it, because a facade-anchored wall large enough to sit behind and around the ~170 m of
  street in `05` stands outside `CAMERA_FAR = 120` and so draws nothing at all. If the intent was literally
  world-anchored, the fix is not smaller geometry — it is a larger far plane or an actual skybox, and
  `packages/render-three/src/camera-rig.ts`, which owns `CAMERA_FAR`, is not this packet's file. This is the one
  call in the packet a reviewer should overrule.

## Notes and open questions

- **Where the sizes come from.** `D-771` names two objects and a colour rule and gives no dimensions; `05:364`
  sizes the *facade* (120 × 24 m) and `05:223-225` the block (~170 m of street), neither of which is the exterior.
  The one canonical dimension that bears on this is the camera's frustum, so that is the only size written as
  arithmetic and pinned by a test (`radius + CAMERA_DISTANCE_MAX < CAMERA_FAR`). Every other number is a named
  constant carrying its reason, sized so the two objects read as a plate and a wall at the chase camera's framing,
  and each is a one-line diff for whoever art-directs them.
- **Colours want art review.** `EXTERIOR_GROUND_COLOR` (`0x2b3340`) is the only stop in the packet not derived from
  `SCENE_BACKGROUND_COLOR`, and the per-tier multiplier table (`1.34 / 2.05` → `1.5 / 2.75`) is tuned so the low
  tier stays flat and the high tier's horizon reads as a horizon. Neither is a canon value.
- **`CONTENT-003` inherits a constraint.** This plate deliberately does not stay put in the world, so nothing can be
  measured against it, and there is still no world-aligned ground under the doorway. Whoever lands the north facade
  owns that surface; when it arrives, this plate either shrinks to what the facade leaves uncovered or is retired
  alongside the facade's own ground.
- **No automated TRUE-4 proxy was added.** The e2e suite has pixel sampling (`e2e/helpers`) and
  `shell-open-world-harness.spec.ts` already asserts the exterior's renderable count both ways, but no harness here
  renders the north view and judges its pixels, and building one would have been a second, larger claim about what
  the placeholder is supposed to look like. Said out loud rather than smuggled in.
- **Does the overlay need to say so?** `getStats().placeholderExterior` answers the question; nothing in the HUD
  asks it yet. That is `RNDR-003`'s surface, not this packet's.