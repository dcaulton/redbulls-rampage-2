# `e2e/` — the browser gate

Two specs, eleven tests, one real Chromium-class browser pointed at the **built** game.
[smoke.spec.ts](smoke.spec.ts) is SMOKE-001's gate for 08:446 ("Playwright smoke passes on WebGL2 fallback")
and [character-assets.spec.ts](character-assets.spec.ts) is RNDR-005's gate, reconciled by PLY-005 row 13, for
the served character tree and what the shell says about the characters it is drawing.

```bash
pnpm build && pnpm test:e2e     # → 11 passed (~15s)
pnpm exec playwright test --grep "cutscene"   # one test
pnpm exec playwright test --grep "character"  # the RNDR-005 spec
pnpm exec playwright show-report artifacts/playwright-report
```

`pnpm test:e2e` starts its own server (`playwright.config.ts` `webServer`: `vite preview` over
`apps/web/dist`, `--host 127.0.0.1 --strictPort`, port 4173 or `RBR2_E2E_PORT`), so **`pnpm build` must have
run first** — `reuseExistingServer` is on locally, which means a stale `dist` can be what the gate tested.
When in doubt, build again.

## The eleven assertions

| Test | What it proves |
| --- | --- |
| boots to a WebGL2 frame backed by a real Rapier world | `?renderer=webgl2` honoured, first frame painted, physics alive, no console errors |
| the fixed loop drives simulation ticks and render frames separately | tick rate ≠ frame rate (07:84-85) |
| Roger is simulated by real Rapier: gravity integrates on the fixed step | the player capsule actually falls, in metres, on the fixed step |
| the HUD is real DOM and mirrors simulation state off the bus | `packages/ui` mounted in the real page and reacting to bus events |
| the debug overlay carries backend and quality identity when asked for | `?debug=0` overlay contents |
| the debug overlay can be switched off, and is on without being asked | overlay default-on and the flag that disables it |
| a cutscene freezes the simulation, and a real click on the HUD skip button resumes it | ticks stop during a cutscene and a real click reaches the HUD handler |
| every committed character file answers at the app's own base url | the five urls `characterAssetPaths` builds resolve against the built app, byte for byte against the committed root — byte length and bytes, never `response.ok()` (WRLD-005 **F-3**: the preview server answers an unknown path with the SPA shell) — and the manifest's ids are exactly the characters boot binds, so a placed record cannot quietly arrive without an asset |
| a booted page names its character visuals on the debug overlay | `?renderer=webgl2&quality=low&debug=1` reaches `loop-started` and the `chars:` segment is the renderer's own counts — since PLY-005 row 13 those are the pack's bound characters (`2 rigs · 2 instances`, read from the content records, not typed in), with no fallback name; a renderer that cannot answer suppresses the segment rather than printing counts |
| a booted page fetches its own characters and builds every one from the served bytes | the page's own requests under `/assets/characters` are exactly each bound character's `_body_base` glb and `_binder` sidecar, `characterVisualReport()` answers 2 rigs / 2 instances / 0 fallbacks, and the panel prints the same words — RNDR-005's manual step 2 with nothing hand-sent |
| an unreachable character tree names every bound character instead of falling back silently | `/assets/characters/**` aborted: the page still boots to a real frame, `characterVisualReport()` names both bound assets with a non-empty reason and detail at zero instances, and the panel's `chars:` segment carries the fallback count and the first name — the half that lets the row above assert zero (PAL-1's named risk) |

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

One worker, no retries, video off (traces instead, `trace: "retain-on-failure"`): the tick and freeze
assertions are timing assertions, and two browsers on one CPU make them lie. Full reasoning is in
[playwright.config.ts](../playwright.config.ts) and [tools/ci/README.md](../tools/ci/README.md).

## What this gate does **not** cover

Roger cannot be walked, and no prank can be pulled, because boot's loop registers only physics and heat —
there is no input adapter and no prank executor to drive. That is recorded as a **coverage gap** in
[docs/packets/SMOKE-001.md](../docs/packets/SMOKE-001.md), not as a skipped test, and it closes when Wave 3
wires input and pranks into the loop.
