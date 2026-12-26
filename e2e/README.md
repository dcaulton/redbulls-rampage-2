# `e2e/` — the browser gate

Five specs, twenty-five tests, one real Chromium-class browser: four specs pointed at the **built** game,
and [designer-smoke.spec.ts](designer-smoke.spec.ts) pointed at the designer's **dev** server because that
is the only server that can host the route the designer paints with.
[smoke.spec.ts](smoke.spec.ts) is SMOKE-001's gate for 08:446 ("Playwright smoke passes on WebGL2 fallback"),
[character-assets.spec.ts](character-assets.spec.ts) is RNDR-005's gate, reconciled by PLY-005 row 13, for the
served character tree and what the shell says about the characters it is drawing,
[audio-gate.spec.ts](audio-gate.spec.ts) is AUD-001's gate for the user-gesture rule a `node` test cannot
reach, and [visual-smoke.spec.ts](visual-smoke.spec.ts) is RNDR-006's gate for the things none of them can
see: a character *in the rendered frame*, the camera obeying its own gesture maths and its own clamps, the
fixed loop leaving an untouched rig alone, and Roger's capsule stopping at a wall instead of through it.

[designer-smoke.spec.ts](designer-smoke.spec.ts) is DSGN-003's gate for the tool itself: the evidence
panel (D-766), the turntable's readout and steps, and the walk/run/crouch pose hold (ALIVE-6). It reads
`window.__designer`, which the designer writes on every painted frame, and it is the one spec whose
`baseURL` is not the game's.

```bash
pnpm build && pnpm test:e2e                        # → 25 passed (~2 min; 22 won the build, 3 the designer)
pnpm dev:designer                                  # the designer's own dev server, by hand (5174)
pnpm exec playwright test --grep "cutscene"        # one test
pnpm exec playwright test --grep "character"       # the RNDR-005 spec
pnpm exec playwright test e2e/visual-smoke.spec.ts # RNDR-006's ten gates on their own
pnpm exec playwright test e2e/designer-smoke.spec.ts # DSGN-003's three, on the designer dev server
pnpm exec playwright test --grep "camera|wall"     # its gesture and collider cases
pnpm exec playwright show-report artifacts/playwright-report
```

`pnpm test:e2e` starts its own servers (`playwright.config.ts` `webServer`): `vite preview` over
`apps/web/dist` (`--host 127.0.0.1 --strictPort`, port 4173 or `RBR2_E2E_PORT`), so **`pnpm build` must
have run first** — `reuseExistingServer` is on locally, which means a stale `dist` can be what the gate
tested; and `vite dev` for the designer on port 4174 (or `RBR2_E2E_DESIGNER_PORT`), which needs no build
because the designer is never built (07:25). The dev server is not laziness: the build route the page
paints through lives in `configureServer`, and `vite preview` has no `ssrLoadModule` to serve it — under
preview the panel says `binder failed` on a perfectly healthy app. When in doubt, build the game again.

To open the designer by hand, `pnpm dev:designer` (root script; it is
`pnpm --filter @rbr2/character-designer dev`) starts the same server on the app's own port, 5174 — 5175
if that one is taken. The gate keeps 4174, so a dev server left running beside it never steals the port
the spec is pointed at.

## The twenty-five assertions


### [`smoke.spec.ts`](smoke.spec.ts) — SMOKE-001's seven

| Test | What it proves |
| --- | --- |
| boots to a WebGL2 frame backed by a real Rapier world | `?renderer=webgl2` honoured, first frame painted, physics alive, no console errors |
| the fixed loop drives simulation ticks and render frames separately | tick rate ≠ frame rate (07:84-85) |
| Roger is simulated by real Rapier: gravity integrates on the fixed step | the player capsule actually falls, in metres, on the fixed step |
| the HUD is real DOM and mirrors simulation state off the bus | `packages/ui` mounted in the real page and reacting to bus events |
| the debug overlay carries backend and quality identity when asked for | `?debug=0` overlay contents |
| the debug overlay can be switched off, and is on without being asked | overlay default-on and the flag that disables it |
| a cutscene freezes the simulation, and a real click on the HUD skip button resumes it | ticks stop during a cutscene and a real click reaches the HUD handler |
### [`character-assets.spec.ts`](character-assets.spec.ts) — RNDR-005's four

| Test | What it proves |
| --- | --- |
| every committed character file answers at the app's own base url | the five urls `characterAssetPaths` builds resolve against the built app, byte for byte against the committed root — byte length and bytes, never `response.ok()` (WRLD-005 **F-3**: the preview server answers an unknown path with the SPA shell) — and the manifest's ids are exactly the characters boot binds, so a placed record cannot quietly arrive without an asset |
| a booted page names its character visuals on the debug overlay | `?renderer=webgl2&quality=low&debug=1` reaches `loop-started` and the `chars:` segment is the renderer's own counts — since PLY-005 row 13 those are the pack's bound characters (`2 rigs · 2 instances`, read from the content records, not typed in), with no fallback name; a renderer that cannot answer suppresses the segment rather than printing counts |
| a booted page fetches its own characters and builds every one from the served bytes | the page's own requests under `/assets/characters` are exactly each bound character's `_body_base` glb and `_binder` sidecar, `characterVisualReport()` answers 2 rigs / 2 instances / 0 fallbacks, and the panel prints the same words — RNDR-005's manual step 2 with nothing hand-sent |
| an unreachable character tree names every bound character instead of falling back silently | `/assets/characters/**` aborted: the page still boots to a real frame, `characterVisualReport()` names both bound assets with a non-empty reason and detail at zero instances, and the panel's `chars:` segment carries the fallback count and the first name — the half that lets the row above assert zero (PAL-1's named risk) |

### [`audio-gate.spec.ts`](audio-gate.spec.ts) — AUD-001's one

| Test | What it proves |
| --- | --- |
| the debug line waits for a gesture, a click opens the gate, and Chrome never complains | a real Chromium tab reports the warning-free `audio:` segment while nobody has touched the page, a real click moves the `AudioContext` from `suspended` to `running` (01:293's "clicks first, asserts `running` second"), and no autoplay complaint is logged — the browser half of the gate that `packages/audio/src/audio-adapter.test.ts` cannot answer |

### [`visual-smoke.spec.ts`](visual-smoke.spec.ts) — RNDR-006's ten

Nothing here stores an image. The pixel gates screenshot a **box**, decode it in the page, and count; the rest
read numbers off the page's own seams (`renderer.getCameraState()`, `characterVisualReport()`,
`physics.world.getTransform()`, `loop.stats.ticks`) and compare them with constants cited from the packages that
own them. Reasoning and measured floors: [docs/packets/RNDR-006.md](../docs/packets/RNDR-006.md).

| Test | What it proves |
| --- | --- |
| the debug overlay is real DOM, not a canvas label | `#rbr2-hud` is the node boot mounted, still the same element after a frame, and its text carries the backend and tier |
| a character is in the frame, not just in the scene graph | a `320×480` box over the figure holds thousands of warm (non-background) pixels and 120+ distinct colours while a control box 200 px above the centre holds under 1 500 / 400 — the pair is the claim, and both are printed with the assertion (06:290-300: counted statistics, never golden screenshots) |
| pulling the asset source away takes the character out of the frame | identical geometry on a page whose `.glb` urls abort: warm **below** the floor above, `characterVisualReport().instances === 0`, two named fallbacks, boot still `loop-started` and still ticking — "assets gone" and "app broken" stay different results (06:310) |
| the named fallback is legible on screen | the overlay's `chars:` segment reads `… 0 rigs · 0 instances · 2 fallbacks (` and names the first asset id, and `report().messages` carries a `character-visuals:` line per id |
| a left-drag swings the rig by the authored amount | `Δyaw === -Δx × 0.25°/px` to 1e-6 in both directions, and the reverse drag returns yaw to the start |
| a vertical drag tilts the rig and the clamp holds | `Δpitch === Δy × 0.25°/px` to 1e-6, and a long drag saturates at the rig's own `+1.15` / `-0.15` rather than at a number typed into the test |
| the wheel zooms by the metres it scrolled, and stops dead at the rig's own limits | 100 wheel px moves the rig `0.5 m` to 1e-6 without disturbing yaw or pitch; notched scrolls then reach the rig's `2.5` and `12` and hold there |
| an idle camera holds the frame it was left with | two reads 120 ticks after a gesture agree to 1e-6 on yaw, pitch and distance |
| walking north stops at the north wall, measured against the wall's own numbers | teleported to `z = -18` and walked with `KeyW`: the capsule rests at `bounds.max.z + 0.35` ±0.05 m (wall bounds read from `packages/content/json/props/`, radius from `physics-rapier`), never inside the wall, no side-slide, and no creeping over 600 further ticks |
| the WebGPU backend boots an app, or this browser cannot offer one | its own browser process with `--enable-unsafe-webgpu`; `navigator.gpu.requestAdapter()` decides whether the gate runs, and when it does the boot report has to say `loop-started` / `webgpu` / `low`. Then it watches the loop: if the loop reaches 240 ticks the page must have produced no errors at all, and if the loop stops short the page must have said why in GPU terms, with the stall annotated onto the run (RNDR-006 **F-9** — software WebGPU boots this app and then freezes it). A browser with no adapter **skips** with the probe's JSON as the reason; a probe that throws **fails**, because "no WebGPU" and "the gate broke" must not print the same result |
### [`designer-smoke.spec.ts`](designer-smoke.spec.ts) — DSGN-003's three

The designer is dev-only (07:25), so this is the one spec that does not want a built artifact; it runs
against `vite dev` on 4174 and reads `window.__designer`, the page's own frame-published global. Nothing
here types a number the page could disagree with: the stage states, the degrees and the pose `applied`
flag all come from the preview's `stats()` after a paint.

| Test | What it proves |
| --- | --- |
| the designer paints a frame and every stage reports what it actually saw | a canvas with non-zero client size, `__designer.diagnostics.frames > 0` (ALIVE-6's proxy), and `schema` / `record` / `binder` all `ok` on Roger — the panel's `ok`, not the test's assumption (D-766) |
| the turntable resets to 0° and its ±15° steps land on exact, wrapped degrees | 0 → 15 → 30 → 15 → 0 through `+15°`, `−15°`, `Reset`, then a step from a forced 345° wraps to 0°, with the `<output>` readout and `yawDegrees` polled until they agree — a click snapshots before `onFrame` repaints otherwise. The last leg resumes the idle spin and asserts both halves the same way: `spinning` is polled until `true`, and the angle must leave the 345° it resumed from, because a button that only relabelled itself would pass a flag check and leave the readout dead still |
| a held pose survives frames, and clicking its chip again releases it | `data-pose="walk"` sets `pose.id === "walk"` and `pose.applied === true` on the rig, keeps both across a later frame, and a second click returns `id` to `null`; a chip whose id differs from `applied` would be a pose the panel claimed and nothing wrote |

**Read before "fixing" a red designer run:** the readout, the pressed states and `__designer` are written
in `onFrame` by `previewControls.sync()` and `publishDesigner()`, not by the click handler. A finished
`page.click()` is therefore not a finished assertion — poll every reading, `turntable.spinning` included:
the first CI run of this spec went red on exactly that, reading `spinning` as `false` on a page whose
next frame published `true` (finding 6 in [the packet](../docs/packets/DSGN-003.md)). And remember the
idle auto-spin turns the page on its own until the first `step`, `reset` or drag pauses it.

## Three things that make this gate fragile — read before "fixing" a red run

1. **The browser is the host's Chrome** (`channel: "chrome"`), not a Playwright download, because this
   workspace never fetched Playwright's browsers and not every machine can reach the download host. Set
   `RBR2_E2E_CHANNEL=` (empty) to use Playwright's own Chromium, which then requires
   `pnpm exec playwright install chromium`.
2. **WebGL2 comes from software rendering** — `--use-gl=angle --use-angle=swiftshader
   --enable-unsafe-swiftshader --ignore-gpu-blocklist`. `?renderer=webgl2` is an *authoritative* request in
   [dev-flags.ts](../apps/web/src/dev-flags.ts): boot refuses to substitute another backend and shows the
   07:399 error screen instead. That is deliberate — a gate that quietly tested WebGPU would be measuring
   nothing — but it means a Chrome update can turn this red with nothing in the repo having changed.
   `--enable-unsafe-swiftshader` became mandatory in Chrome M137 for exactly this reason.
3. **A blocked request does not name itself in `message.text()`.** The last character test aborts
   `/assets/characters/**`, and Chromium surfaces that as a console error whose text is the generic
   `Failed to load resource: net::ERR_FAILED` — the url is only in `message.location().url`. So
   [character-assets.spec.ts](character-assets.spec.ts) filters console errors by *location* and keeps the
   page's own `character:` diagnostics by text. A filter written against `text()` alone either swallows the
   blocked tree or reports unrelated network noise as a missing fallback — which reads exactly like the
   fallback regression it is not.

## Five more things before "fixing" a red `visual-smoke` run

1. **Every visual case pins `?quality=low` as well as `?renderer=webgl2`.**
   `lowQualityCharacterAssets()` (`apps/web/src/quality.ts:29`) keys off the **auto-detected** tier, not the
   URL's `?quality=`, and a desktop Chrome auto-detects `high` — which swaps `roger_high.glb` in under the
   pixel assertions. The pin is what keeps the files predictable, and the first gate asserts the tier the boot
   report claims so the pin cannot silently detach from the page.
2. **The camera cases refuse pointer lock, and that is deliberate.** `camera-gestures.ts:260` requests the
   lock on `pointerdown` when `pointerLockAvailable()`; headless Chrome **grants** it, and Playwright's
   synthetic mouse then reads as zero movement (RNDR-006 **F-1**). `refusePointerLock()` makes
   `requestPointerLock` reject, which drives the adapter's ordinary mouse-translation path — a real supported
   mode of the shipped controller, not a fake. Replacing it with raw `page.mouse.move()` does not "test the
   real path": it measures F-1's zero and looks like a broken camera.
3. **Zoom clamps are reached in notches.** `camera-gestures.ts:96` drops gesture pixels past `1200` per tick,
   so one enormous `page.mouse.wheel(0, 3000)` measures *that cap* (`6.0 m` of travel, settling at `8.5`) and
   not the rig's `12 m` limit. The clamp legs scroll 600 px at a time with ticks of the loop between them.
4. **The slow cases carry their own timeouts, and the walk really is slow.** Walking 5.5 m into a wall under
   SwiftShader plus two settle waits is ~11 s of wall clock here; the config's 90 s is a *boot* budget, so the
   walk and WebGPU cases set 240 s. Raising `playwright.config.ts`'s timeout to "fix" one of them slows every
   red run in the repo instead.
5. **A green WebGPU gate on this machine is not evidence that the WebGPU backend renders.** Chrome's software
   WebGPU (`--enable-unsafe-webgpu` over SwiftShader) boots this app — `loop-started`, `backend: webgpu`,
   `qualityTier: low` — presents a handful of frames, and stops the loop there while the page throws
   `createBuffer … too large for the implementation when mappedAtCreation == true`. The gate knows the
   difference and takes its stall branch: the error is required, and the annotation says how many ticks it got.
   A red on this case therefore means either the loop stalled **silently** (a real regression: the backend died
   without telling anyone) or the app failed to boot at all — not "the rasteriser got worse". Do not "fix" it
   by demanding 240 ticks unconditionally; that is what this branch exists to avoid (RNDR-006 **F-9**).

One worker, no retries, video off (traces instead, `trace: "retain-on-failure"`): the tick and freeze
assertions are timing assertions, and two browsers on one CPU make them lie. Full reasoning is in
[playwright.config.ts](../playwright.config.ts) and [tools/ci/README.md](../tools/ci/README.md).

## What this gate does **not** cover

No prank can be pulled: boot's loop registers physics, heat and — since Wave 3 wired it — input, but nothing in
[boot.ts](../apps/web/src/boot.ts) registers a prank executor, so there is nothing for a test to pull. That
stays a **coverage gap** in [docs/packets/SMOKE-001.md](../docs/packets/SMOKE-001.md), not a skipped test.

The sentence here used to say Roger cannot be walked either. RNDR-006's north-wall case presses `KeyW` on a real
page and walks him into a wall, so that half was removed in the commit that contradicted it — un-wire the input
adapter, boot's move adapter, or the wall's collider, and that test goes red, which is the point
([docs/packets/RNDR-006.md](../docs/packets/RNDR-006.md) **DEV-1**).

The pixel gates prove **presence, not motion**: they measure one settled frame. That "the quality tier changes
the render", "a rig animates", and "a prank lands on screen" are all un-proven here — the first is flagged in
RNDR-006 Notes 2, the other two have no row yet.
