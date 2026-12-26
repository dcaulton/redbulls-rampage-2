# TASK PACKET: DSGN-003 — the designer paints, and the turntable becomes a control

## Packet ID
DSGN-003

## Workstream
Characters / Models (08:74) — `apps/character-designer/**`, its debug-only Playwright spec, and the
e2e config that can serve it.

## Objective
`apps/character-designer` opens to a painted canvas and a status panel that says why if it does not; its
360° turntable gains a degree readout, a reset and ±15° steps; the preview can be held in walk, run or
crouch so an authored pose can be checked before the game has it. The blank page is diagnosed first and
fixed only once the panel names the cause (D-766).

## Owned files / paths
- `apps/character-designer/src/preview.ts` — readout, reset, step, pose hold
- `apps/character-designer/src/main.ts` — the status panel and the evidence line
- `apps/character-designer/src/diagnostics.ts` and `apps/character-designer/src/diagnostics.test.ts` (new)
- `apps/character-designer/src/preview.test.ts` — only where `previewCamera`'s yaw contract is asserted
  there (pure math, no WebGL)
- `apps/character-designer/package.json` — only if the dev port needs pinning
- `package.json` (root) — one script, `dev:designer`, the name a human types to start the dev server
- `playwright.config.ts` — a second `webServer` on the designer's own port and a spec-level `baseURL`
- `e2e/designer-smoke.spec.ts` (new), `e2e/README.md` (its counts)
- `docs/packets/DSGN-003.md`, `PACKETS.md`

## No-touch files / paths
- `packages/render-three/**`, `tools/charpipe/**` (consumed, never written)
- `packages/shared/**` (Architecture-owned)
- `apps/web/**`, `packages/content/**`, `assets/**`, `docs/context/**`

## Context docs to read
- Required: `docs/ws5/00_decisions.md` — **D-766** (the blank page is diagnosed by the panel, never
  guessed at)
- Required: `docs/ws5/01_sequence.md` §2 order 1 (this packet's objective and exit gate)
- Required: `docs/ws5/README.md` §2 — **ALIVE-6**
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:178, 08:446)
- Required: `07_TECH_ARCHITECTURE.md` (07:25 — this app is dev-only and never built by `pnpm build`)

## Canon references
- 08:446 — the browser gate is Playwright over the app; ALIVE-6's proxy is `frames > 0`
- 07:25 — the designer is a dev tool: `pnpm dev` serves it, `pnpm build` never does
- D-766 — a blank page has no cause an agent may assume; the four readings are the reproduction protocol

## Contracts consumed
- `@rbr2/render-three`'s `createThreeRenderer` with a `characterSource` and `characterAssetStats()`
  (DSGN-002's XWR-3 surface, unchanged here)
- the v1 binder sidecar via `/__rbr2__/character-preview/build` (DSGN-002)
- `char.schema.json` and the character pack over DSGN-001's read-only `/__rbr2__/` GET routes

## Contracts produced or changed
- **`window.__designer`** — a new page-owned, dev-only global: `diagnostics` (schema/record/binder
  readings plus `frames`), `turntable` (`yawDegrees`, `spinning`), `pose` (`id`, `applied`). Written on
  every painted frame and nowhere else, which is what makes "waited for it" mean "a frame reached the
  screen". It is the only interface this packet adds and it is not part of any package.
- No change to `packages/shared/**`, no content id, no schema.

## Content IDs touched
- None. The probe in `Verification` builds `char.preview_probe` in memory and writes nothing.

## Deliverable
- A panel under the canvas with four readings in failure order — `schema`, `record`, `binder` (each
  `pending` / `ok` / `failed` with a human phrase) and `frames` (a count) — and the same evidence as one
  status-bar line.
- The turntable: an integer degree readout in `[0, 360)`, `Reset` to 0°, `±15°` steps, and an
  `Auto-spin` toggle; any explicit move (drag, step, reset) pauses the idle spin.
- Walk / run / crouch pose chips that hold an authored still on the rig and release on a second click.
- `pnpm --filter @rbr2/character-designer build` unchanged in kind: typecheck + Vite build, 0 exit.
- `pnpm dev:designer` at the root — the designer's dev server under a name, instead of a `--filter … exec
  vite …` invocation a human has to remember.
- `e2e/designer-smoke.spec.ts` — three cases on a designer `webServer`, reading the panel's own numbers.

## Acceptance tests
- **Unit.** `diagnostics.test.ts`: a stage is `pending` until work starts, `ok` only after the caller saw
  the thing succeed, `failed` sticky through a retry until a real `pass`; `frames` derived from a count,
  non-finite and negative counts read as zero. `preview.test.ts`: the readout is
  `((yaw × 180/π) % 360 + 360) % 360`; reset returns 0°; ±15° steps land on exact degrees, including the
  wrap at 345°; any move pauses the spin; a held pose id survives two frames and `applied` reports the
  rig rather than the chip.
- **Designer build.** `pnpm --filter @rbr2/character-designer typecheck` and `... build` exit 0.

## Verification methods (literal commands)
```sh
export PATH="$HOME/.local/share/pnpm/bin:$PATH"   # node 24.22.1 / pnpm 12.29.0 live here
pnpm install --frozen-lockfile          # not re-run: no manifest or lockfile change
pnpm lint                               # eslint .  → exit 0
pnpm typecheck                          # all workspace projects + tsconfig.tests.json → exit 0
pnpm test                               # vitest run → 86 files / 1924 tests, exit 0
pnpm --filter @rbr2/character-designer typecheck   # tsc --noEmit → exit 0
pnpm --filter @rbr2/character-designer build       # vite build → 193 modules, exit 0
pnpm test:integration                   # vitest integration config → 20 files / 132 tests, exit 0
pnpm content:validate                   # 15 files / 472 records, 0 errors, 3 warnings → exit 0
pnpm assets:validate                    # 1 manifest / 2 entries, 0 errors, 0 warnings → exit 0
pnpm build                              # assets:sync + apps/web → 131 modules, exit 0 (4.83 s)
pnpm dev:designer                       # root script: `vite` for this app on its own port (5174 free)
pnpm test:e2e                           # NOT here (no Chrome); CI 51956849494 red, 51962193495 green
```

**Dev-route probe (run), through `pnpm dev:designer`.** The root script is
`pnpm --filter @rbr2/character-designer dev`, i.e. `vite` on the app's own `server.port`: 5174 when it is
free, 5175 next, and so on, because the designer's config keeps `strictPort: false` — the gate's 4174 flags
are the only thing that pins a port, and the script deliberately does not copy them. Started that way and
`curl`ed at the URL Vite printed: page 200, `/__rbr2__/char.schema.json` 200, `/__rbr2__/characters` 200
naming `generic_authorities.json` / `generic_students.json` / `roger.json`;
`GET /__rbr2__/character-preview/build` answered 405 with its own `accepts POST only` line, and a `POST`
carrying `roger.json`'s own `prefab` (filed as `char.preview_probe`) answered **200** with a 32,456-byte
glTF body, 20 nodes, 484 triangles and 7 materials. Nothing was written to disk, and the server was
killed afterwards — the next probe on a dead port gets `000`, so the reading above came from this process.

## Verification record (what was actually run, and what was seen)

**The tree these gates measured, and how it is committed.** `f115611` — *feat(designer): report schema,
record, binder and frames beside the canvas* — carries `diagnostics.ts` / `diagnostics.test.ts`,
`preview.ts` / `preview.test.ts`, `main.ts` and `index.html`; `f9a65b4` — *test(e2e): run the designer
smoke gate against its own dev server* — carries `playwright.config.ts`, `e2e/designer-smoke.spec.ts` and
`e2e/README.md`; the record commits are `997a75b`, `6739ff2`, `ff2fcac` and `b01b609`; `8dcc02a` —
*fix(e2e): poll the spin flag after a click, and add pnpm dev:designer* — carries the CI fix, the root
script and these corrections. Every command below ran on that tree, not on a draft;
`git diff --name-only main...HEAD` names exactly those files plus these two documents and the root
`package.json` — twelve in all. Re-run once more on the committed tree: `lint=0`, `typecheck=0`, `test=0`
(86 files / 1,924), designer `tsc=0`, designer `build=0` (193 modules), `git status` clean.

**The rest of the template's gate set, on that same committed tree** (`/tmp/gates5.log`).
`pnpm test:integration` — 20 files / 132 tests, exit 0 (the designer writes no app code, so this is the
regression read: the game's integration suites are unchanged and still green). `pnpm content:validate`
— 15 files / 472 records, 0 errors, 3 warnings, exit 0; the three warnings are the pre-existing dangling
`vfx.steam_burst` / `vfx.stink_cloud` / `item.bottle_rocket` references in the pack, untouched by this
packet. `pnpm assets:validate` — 1 manifest / 2 entries, 0 errors, 0 warnings, exit 0. `pnpm build` —
`assets:sync` (5 files, 68,831 bytes) then `apps/web`'s `tsc --noEmit && vite build`, 131 modules, exit 0
in 4.83 s. Neither content nor assets changed here; those two gates were run because the template asks
for them, and they are green rather than skipped. `pnpm build` builds the *shell*, not the designer:
07:25's rule that the dev-only app is never in that build is unchanged.

**Unit — `pnpm test`.** 86 files / 1924 tests, exit 0. This app carries 6 files / 82 cases: `preview` 29
(12 new), `diagnostics` 15 (all new), `state` 13, `dev-route` 12, `io` 9, `silhouette` 4.

**Designer build.** `tsc --noEmit -p tsconfig.json` exit 0; `vite build` 193 modules, exit 0 (`index.html`
8.15 kB, `index-*.js` 997.88 kB, `three.webgpu` 744.41 kB, `gltf-loader` 47.05 kB; 2.3–2.8 s across runs).

**Lint / typecheck.** `eslint .` exit 0 across root, `packages/**` and `apps/**`; root `tsc -b` exit 0.

**Browser gate — red on CI, fixed, then green.** `playwright.config.ts` lists the designer dev server as a
second `webServer` (port 4174, `reuseExistingServer`) and `designer-smoke` overrides `baseURL` to it. This
machine has no `chrome` channel and an empty `~/.cache/ms-playwright`, so the gate ran on `ubuntu-latest`
against the runner's own Chrome (`.github/workflows/ci.yml`). The first run — CI **51956849494** on
`b01b609` — ended **24 passed / 1 failed**: the turntable case read `__designer.turntable.spinning` on the
line after clicking `data-spin` and got `false`, because `publishDesigner()` writes that object in
`onFrame` (Finding 6). That was the spec asserting a frame nobody had painted yet, not a spin that had
not started. `8dcc02a` polls `spinning` and the angle it resumed from; CI **51962193495** on `8dcc02a`
completed **`success`**, with "Browser smoke (Playwright, WebGL2 on the runner's Chrome)" green and every
other step green beside it (asset sync and check, lint, typecheck, unit, integration, content, assets,
build, the container skip, and both artifact uploads). The paperwork commits after it are docs-only and
re-ran the same gate on the same tree: **51964526887** on `89e96f4` is green in those same twenty steps,
browser smoke among them, so the claim holds at the branch tip as well. That run is the browser gate this
packet claims; this laptop is why the claim is CI's.

**Manual smoke — partially run.** The dev page answers 200 through `pnpm dev:designer`, and the three
content routes and the build route answer as recorded above; there is no browser here to photograph the
canvas, so the "a frame repainted" evidence is the `frames` reading the gate asserts and the unit contract
behind it, not a screenshot.

## Definition of done checklist
- [x] Lint passes — `pnpm lint`, `eslint .` exit 0
- [x] Typecheck passes — `pnpm typecheck` exit 0; the designer's own `tsc --noEmit` exit 0
- [x] Unit tests added and passing — 27 new (12 `preview.test.ts`, 15 `diagnostics.test.ts`), suite green
- [x] Designer build passes — 193 modules, exit 0
- [x] Integration suite passes — `pnpm test:integration` 20 files / 132 tests, exit 0
- [x] Content / asset validation — `pnpm content:validate` (0 errors, 3 pre-existing warnings) and
  `pnpm assets:validate` (0 errors) both exit 0, though neither pack changed
- [x] Root build passes — `pnpm build` (`assets:sync` + `apps/web`) 131 modules, exit 0
- [x] Browser gate run — 25/25 green on CI **51962193495** (`8dcc02a`) and again on **51964526887**
  (`89e96f4`), after CI **51956849494** on `b01b609` went red 24/1 on the spin flag — Finding 6; not
  runnable here for lack of Chrome
- [x] Debug labels added — `window.__designer` plus `data-spin`, `data-reset`, `data-step`, `data-pose`
- [x] Docs updated — this packet, the `PACKETS.md` row, `e2e/README.md`
- [ ] Smoke screenshot/video attached — **not ticked**: CI uploads the gate's artifacts (the run above
  has both browser-smoke uploads), but no agent can attach them to the PR; a human adds one
- [x] No-touch paths untouched — twelve files in the diff: the app's six, `e2e/README.md`,
  `e2e/designer-smoke.spec.ts`, `playwright.config.ts`, the root `package.json`'s one script and these two
  documents; none in `packages/**`, `apps/web/**`, `docs/context/**`
- [x] No new canon invented

## Findings (read these before touching the designer)
1. **The toolchain exists; the `PACKETS.md` rows were wrong about it.** DSGN-001/002 recorded "no
   node/pnpm on this machine" and left their unit boxes unticked. `~/.local/share/pnpm/bin` holds node
   24.22.1 and pnpm 12.29.0 and runs every gate above. It is simply not on `PATH`; export it.
2. **`vite preview` cannot host `/__rbr2__/character-preview/build`.** The route is registered in
   `configureServer`, so `preview` serves the shell and 404s the sidecar, and the page has no document to
   show. `vite dev` is the only server that makes the binder reading reachable.
3. **The readout is repainted by the frame loop, not by the click.** `previewControls.sync()` runs in
   `onFrame`, so a gate that clicks `+15°` and snapshots the `<output>` immediately can still read `0°`.
   The spec polls `window.__designer.turntable.yawDegrees` *and* the `<output>` until they agree.
4. **`previewRootOf` re-descended the same object.** Its first draft recursed into children while
   traversing them, so a two-key node revisited a child until the stack died; the adapter case in
   `preview.test.ts` (127, 126, 125) caught it. The fix visits each object once.
5. **The idle spin starts on.** A page nobody has touched turns, so its first readout is whatever the
   last frame painted. The first explicit move pauses it — which is what makes a compared angle
   comparable.
6. **`turntable.spinning` is frame-published too, and CI proved it.** The first CI run of this spec went
   red one line after `data-spin`'s click: `publishDesigner()` runs in `onFrame`, so that read described
   the frame painted *before* the click and answered `false` on a page whose next frame published `true`.
   Every reading is polled now — `spinning`, and the angle it resumed from — and the case also asserts
   the angle *moves*, because a button that only relabelled itself would pass a flag check and leave the
   readout dead still.

## Deviations (paths the diff touched that the owned list did not name)
1. **`apps/character-designer/index.html`** — the CSS rules for `.preview-controls`, the
   `button[aria-pressed="true"]` rule and `.diagnostics` / `.statusbar .evidence`. Without them the
   controls are an unstyled column and the panel is unreadable; the packet's owned list should have
   named the file.
2. **The designer's `webServer` is `vite dev`, not the "designer preview" the row names** — see Findings
   2. `playwright.config.ts` is owned, so the change is in-scope; the row's wording is what was wrong.
3. **`apps/character-designer/package.json` was not touched.** The port is pinned by the `webServer`
   command's `--port 4174 --strictPort` flags rather than a new `preview` script, which would have been a
   second place to keep the number correct. The convenience script went into the root manifest instead,
   beside the root `dev` it mirrors, and it adds no flag to anything.
4. **`preview.ts` grew a pose table although ANIM-002 owns gait.** The three `POSES` are authored stills
   (`walk`, `run`, `crouch`) built from `GaitPose` joint angles, not a second amplitude/phase model; they
   exist so a silhouette can be held while a hip width or an attachment is judged. A gait *curve* in the
   designer is ANIM-002's packet, not this one.
5. **`main.ts` goes beyond "the status panel and the evidence line".** It also builds the control row, the
   pose chips and `publishDesigner()`. A separate controls module would have been a second file outside
   the owned list.

## Context change requests
- **CCR-6** · `08_AGENT_WORKFLOW.md` at 08:446 · Ask: state that a dev-only app's browser gate is served
  by a *dev* server (a second `webServer` entry), never a preview build · Why: DSGN-002 and DSGN-003 both
  lost time to "the build route 404s under `vite preview`", and the first browser gate on a dev-only app
  reads as a product bug until 08:446 says it.

## Cross-workstream / shared-interface requests
- None. `packages/shared/**` and `packages/render-three/**` are consumed through the surfaces DSGN-002
  already published; no field was added to either.


- **Browser.** `pnpm test:e2e` — the new spec loads `http://127.0.0.1:4174`, finds a canvas with
  non-zero client size and `frames > 0`; the readings are `ok`/`ok`/`ok`; the steps land on 0/15/30/15/0/345;
  a chip holds and releases.
- **Regression.** `pnpm typecheck`, `pnpm test`, `pnpm lint` clean; the game's own e2e cases unchanged.
- **Manual/smoke.** Open the designer dev page, see the character, read the four lines.
