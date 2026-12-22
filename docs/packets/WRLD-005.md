# TASK PACKET: WRLD-005 — the committed character tree is the tree the shell serves, and both ends name the same character ids

## Packet ID

`WRLD-005` — this file, `docs/packets/WRLD-005.md`. Row 11 of sub-wave 3C (first row) in
[`../ws3/01_sequence.md`](../ws3/01_sequence.md), whose Delivers column is the whole brief: *"the committed
`assets/characters/` tree mirrored into `apps/web/public/assets/characters/`; `assets:validate` covers the served
tree and the manifest ↔ record id tie"* — PAL-1, PAL-5.

## Workstream

**Content + Architecture** in the sequence table, and the split is the same one `D-736` names: the *bytes* are
Content's (`assets/characters/`, committed by `CHRP-003` as `c223e7d`), the *serving* is the shell's, and the rule
connecting them is Architecture's. The packet therefore adds no content, no renderer code and no shared contract —
it adds one tool module, three root scripts, two ignore rules, two CI steps, and the tests that tie them together.

It gates everything downstream in 3C: `RNDR-005` (row 12) fetches through `httpCharacterAssetSource`, `PLY-005`
(row 13) binds `char.roger`, `RNDR-006` (row 14) is the visual smoke. `01_sequence.md:127` is explicit about the
ordering — *"a 404 discovered at packet 13 costs a day."*

## Status / wave position

**Implemented and locally green on `task/WRLD-005-serve-character-assets`**, cut from `main` at `eb6f2b3`
(`WRLD-004`'s merge, PR #45). Measured on the final tree: unit **69 files / 1 545 tests** (+1 file / +18 tests over
the cut's 68 / 1 527 — the new file is `tools/asset-manifest/src/sync.test.ts`) · integration **15 files / 99
tests** (+1 file / +9 tests — the new file is `test/character-assets-serve-consistency.test.ts`) · `pnpm lint` exit
0 · `pnpm typecheck` exit 0 · `pnpm build` exit 0 with **every chunk identical in size to `main`'s** (`index`
917.63 kB raw / 243.65 kB gz) · content 12 / 446 / 0 errors / 13 warnings (inherited) · assets **1 / 2 / 0 errors**
on the committed root **and** 1 / 2 / 0 errors on the served root · e2e **7 / 7**. The container gate was **not
run**: this box has no `docker` CLI (see V-1). Implementation and packet docs land in **`c92c1c6`** (13 files) with the
verification-record follow-ups in the docs commit after it, both pushed to `origin`; the PR is handed over as a compare
link plus the finished body rather than opened, because this box still has no `gh` CLI and no `GITHUB_TOKEN`
(AGENTS §1's known gap).

## Objective

Make the character bytes that have been committed since `CHRP-003` reachable in a browser, deterministically and
from one source of truth. Concretely: a `WRLD-005`-owned script mirrors `assets/characters/` into the web shell's
Vite `publicDir` (`D-736`: *"by a small script owned by WRLD-005 (no symlink, because CI checkouts differ)"*), the
existing manifest validator is run against the **served** root as well as the committed one, and the
manifest-asset ↔ content-record tie that `D-734` decreed ("*asserted with a test rather than by eye*") is asserted
across the two trees rather than inside one of them.

## Grounding — what the source actually did (read 2026-12-22, `main` at `eb6f2b3`)

| # | Claim, at source | What it forced here |
| --- | --- | --- |
| 1 | `docs/STATE_OF_THE_GAME.md:105` — *"Model assets \| 2 `.glb` files, 64,844 bytes — **never fetched at runtime**"*; item 6 of what is next at `:125` is "Put `assets/characters/` behind a Vite `publicDir`". | The defect is reachability, not authorship. Nothing in `assets/` needed to change. |
| 2 | `docs/ws3/00_decisions.md:195-206` (**D-736**) — copy by a `WRLD-005`-owned script, **no symlink**, and `httpCharacterAssetSource({ baseUrl: "/assets/characters" })` is the only production source. | A real copy step, wired where serving happens (`dev`, `build`, CI), not a symlink or a manual note. |
| 3 | `docs/ws3/00_decisions.md:175-183` (**D-734**) — a character record's `char.*` id *is* its asset id (`assets/characters/<stem>/`) and its render entity id; "both `assets/characters/manifest.json` and the character records must stay in step, which `WRLD-005` asserts with a test rather than by eye". | The tie is asserted across three namespaces: `@rbr2/content` records, manifest asset ids, binder `sourceRecords`. |
| 4 | `assets/characters/` on disk: 5 files, 68 831 bytes — `manifest.json` (228 B, **2** entries), `roger/roger_body_base.glb` (32 448 B) + `roger/roger_binder.json` (1 848 B), `generic_hall_monitor/generic_hall_monitor_body_base.glb` (32 396 B) + `…_binder.json` (1 911 B). | 2 assets serve **5** shipped character records: `char.roger` alone, the other four through the generic body. "Exactly once, never twice" is the assertion with teeth here. |
| 5 | `packages/render-three/src/gltf-character.ts` — `httpCharacterAssetSource({ baseUrl })` already exists and derives `<name>/<name>_body_base.glb` + `…_binder.json` from a `char.<name>` id, asserted in `gltf-character.test.ts:505-580`. | The path grammar is **someone else's, already tested**. This packet must not re-decide it — it asserts the bytes land where that grammar points. |
| 6 | `apps/web/vite.config.ts` — `publicDir` is the default (`apps/web/public`), `preview.port 4173`; `public/**` is copied into `dist/` verbatim. | `publicDir` + the base url are one rule: `apps/web/public/assets/characters/<p>` ⇄ `/assets/characters/<p>`. Both spellings are named constants, and a test checks they still agree. |
| 7 | `tools/asset-manifest/src/manifest.ts` — the validator takes a root argument, walks it for `manifest.json`, and reports `{ root, skipped, skipReason, manifests, entryCount, issues }` with `manifests` **relative to the root it was given**. | `pnpm assets:validate apps/web/public` is the served-tree gate with **zero validator changes**; the expected `manifests` value is `"assets/characters/manifest.json"` — the url path, four segments, seen from the other end. |
| 8 | Root `package.json` — `dev` and `build` were bare `pnpm --filter @rbr2/web …`; `assets:validate` existed, no sync verb did. | The sync has to be **inside** `dev` and `build`, or someone forgets it. `D-736`'s own Cost line anticipates "one `predev`-style sync step". |
| 9 | `deploy/docker/Dockerfile:38-50` — one `COPY . .`, then `pnpm install --frozen-lockfile`, `pnpm content:validate`, `pnpm build`; the runtime stage copies `apps/web/dist`. `.dockerignore` already ignores `dist/` so an image cannot serve a bundle the container never built. | `RUN pnpm build` now lays the served tree inside the image, so the **host** copy must be excluded from the context — the same lie as a copied `dist/`, one stage earlier. |
| 10 | `.github/workflows/ci.yml` — Install, then lint / typecheck / unit / integration / build, then `pnpm test:e2e` against `vite preview`. | Sync must run **immediately after install**, or the integration gate, the build and the browser smoke each read a directory that does not exist. |
| 11 | `apps/web/public/` contains no committed files at all (`git ls-files apps/web/public` → empty). | The served copy must stay **derived and ignored**: committing it creates the second source of truth `D-736` exists to prevent. |
| 12 | `SHIPPED_CHARACTERS` in `packages/content` (5 records) is reachable from a root integration test without a boundary violation; `@rbr2/render-three` is **not** (`eslint.config.js` import-boundary block for `test/**`). | The tie test reads the content pack directly and **re-derives the path grammar locally** rather than widening an allow-list that is Architecture's to widen. |

## Owned files / paths

- `tools/asset-manifest/src/sync.ts` + `sync.test.ts` — new. The mirror engine and its CLI (three verbs).
- `tools/asset-manifest/package.json` — the three package verbs (`serve`, `link-assets`, `check-served`).
- `tools/asset-manifest/src/index.ts` — one added `export * from "./sync.ts"`.
- `package.json` (root) — `assets:sync` / `assets:link` / `assets:check`, and `dev` / `build` prefixed with `pnpm assets:sync &&`.
- `.gitignore` — the served copy of the character assets is ignored.
- `.dockerignore` — the same directory excluded from the build context.
- `.github/workflows/ci.yml` — two steps after Install: sync, then the served-tree pair (`assets:check`, `assets:validate apps/web/public`).
- `test/character-assets-serve-consistency.test.ts` — new integration file.
- `docs/packets/WRLD-005.md` — this file, plus `PACKETS.md` row 11 and this packet's `docs/packets/LOG.md` entry.
- `docs/STATE_OF_THE_GAME.md` — **one line** of the arithmetic table, the Model-assets line **DEV-4** declares. Nothing
  else on that page.

## No-touch files / paths

`packages/shared/**` (Architecture-owned), `packages/content/**` including `packages/content/json/**` and
`SHIPPED_CHARACTERS` (read, not edited), `assets/**` (the committed tree — read, never written by this packet),
`packages/render-three/**` (the asset-source seam is `RNDR-005`'s), `apps/web/**` other than reading
`vite.config.ts`, `deploy/**` including `Dockerfile` and `nginx.conf`, `e2e/**`, `playwright.config.ts`,
`vite.config.ts`, `eslint.config.js`, every lockfile, `docs/context/**` (read only), `docs/ws3/**`,
`docs/ARCHITECTURE.md`, and every other `docs/packets/*.md`. `PACKETS.md`, `docs/packets/LOG.md` (AGENTS §3) and the one
`docs/STATE_OF_THE_GAME.md` line in Owned paths are this packet's only doc edits outside its own file — all three
declared under **DEV-4** below.

## Canon references

| Citation | Status | Where it actually comes from |
| --- | --- | --- |
| **D-734** | real, load-bearing | `docs/ws3/00_decisions.md:175-183` — content id = asset id = render entity id; the tie is asserted by test |
| **D-736** | real, load-bearing | `docs/ws3/00_decisions.md:195-206` — served from `publicDir`, copied by a `WRLD-005` script, no symlink |
| **D-735** | real, quoted | `docs/ws3/00_decisions.md:185-193` — "the glb tree has to be *served* (D-736)" is *why* this row precedes `RNDR-005` |
| PAL-1 / PAL-5 | canon, quoted | `docs/ws3/README.md:26` ("See me…") and `:30` ("Two characters, no pipeline debt") |
| `PACKETS.md` row 11 / `01_sequence.md:121` | verbatim | the Delivers column this packet is judged on |
| `01_sequence.md:127` | verbatim | "*a 404 discovered at packet 13 costs a day*" — the ordering rationale |

No decision id was invented here, and no `D-40x` id is reused for a Wave-3 decision (`PLY-003` **F-4** catalogue).

## Deliverable — what was built, and why this shape

**D1 — one module owns both spellings of the same tree.** `tools/asset-manifest/src/sync.ts` exports
`ASSET_SUBTREE = "characters"`, `ASSET_ROOT_REL = "assets"`, `PUBLIC_DIR_REL = "apps/web/public"` and
`SERVED_ASSET_ROOT_REL = "apps/web/public/assets/characters"`, plus `committedAssetRoot()` / `servedAssetRoot()`.
`defaultRepoRoot()` resolves from `import.meta.url`, not `process.cwd()`, so the root scripts work from any cwd —
and a wrong segment there is a green tool syncing into a directory nobody serves, so the served-root test asserts
`SERVED_ASSET_ROOT_REL === PUBLIC_DIR_REL + "/" + ASSET_ROOT_REL + "/" + ASSET_SUBTREE` and that both roots resolve
from the module rather than the caller's cwd.

**D2 — three verbs, one engine** (`runSync`). `syncCommittedCharacterAssets()` copies — `D-736`'s "no symlink,
because CI checkouts differ". `linkCommittedCharacterAssets()` (`pnpm assets:link`) lays **hard** links: same
mirror semantics, same report, only the inode type differs, and `hardlinkFile` *refuses to fall back to a copy* when
the link is impossible, because two trees that can drift apart silently are exactly what this module exists to
prevent. `--fail-on-change` writes nothing and reports drift — the gate verb. CLI grammar
`[sourceRoot] [--to <dest>] [--link] [--fail-on-change]`: no source root → mirror the committed `assets/characters`
subtree; one given → mirror that directory itself (`subtree: "."`), which is how a one-model scratch tree would use it.

**D3 — a destination is only ever a mirror, never a second author.** `placeAsset` leaves a target that already holds
these bytes alone (`sameFile`; an unchanged file keeps its inode, so a second run changes nothing down to mtimes),
`prune()` deletes destination files the committed tree no longer has, so a retired asset cannot keep being served,
and `IGNORED_DEST_SEGMENTS` (`node_modules`, `dist`, `.DS_Store`) are neither mirrored, pruned, nor reported as
drift. A missing source subtree is a hard failure rather than an empty successful sync.

**D4 — the sync runs where serving happens, not in a README.** `dev` and `build` are
`pnpm assets:sync && pnpm --filter @rbr2/web …`; CI and the image (`RUN pnpm build`) therefore get the same step for
free. The cost is the one `D-736` priced: 5 files / 68 831 bytes, and the final `pnpm build` reports *built in 2.93 s*
with every chunk identical in hash and size to `main`'s.

**D5 — the served copy is derived, so it is ignored everywhere it could masquerade as source.** `.gitignore` and
`.dockerignore` both gain `apps/web/public/assets/`. The git half is grounding row 11 (`apps/web/public/` is not
committed at all): committing the copy would create the second source of truth `D-736` exists to prevent. The docker
half is grounding row 9: the image lays the tree itself during `pnpm build`, so shipping the host's copy would let
an image serve bytes the container never built — `.dockerignore`'s existing `dist/` rule, moved one stage earlier.

**D6 — CI order: lay the tree, prove the tree, then read the tree.** Immediately after Install, before lint:
`pnpm assets:sync`, then `pnpm assets:check` **and** `pnpm assets:validate apps/web/public`. The ordering is not
cosmetic — the integration gate, the build, `vite preview` and the browser smoke all read that directory, and a
404 discovered at row 13 costs a day (`01_sequence.md:127`).

**D7 — the served-tree gate is the validator that already existed, given a different root.** `manifest.ts` takes a
root argument and reports `manifests` **relative to that root**, so `pnpm assets:validate apps/web/public` yields
`1 manifest(s), 2 entry(s), 0 error(s)` with `manifests: ["assets/characters/manifest.json"]` — the url path, seen
from the other end. Zero validator changes; the packet's only edit to `src/index.ts` is `export * from "./sync.ts"`.

**D8 — the tie is proved across the two trees, not inside one.**
`test/character-assets-serve-consistency.test.ts` (9 tests) runs the **real CLI** into a temp tree shaped like the
app's public dir and never writes `apps/web/public`, so it is safe in parallel and needs no pre-existing served copy
(a fresh clone is green — V-3). It asserts: byte-for-byte equality of all 5 files against the committed tree; every
manifest entry answerable at the url `httpCharacterAssetSource` will ask for; every entry has a sibling binder naming
the same asset id; every one of the 5 shipped `char.*` records covered **exactly once** through binder
`sourceRecords`; Roger is one record and one body while the other four share the generic tier; the served copy
validates as an asset root, not merely as bytes; a drifted served byte is refused **and named**; the default
destination points at the app's `publicDir`; and the sync is wired into the scripts CI, the image build and the dev
server all run. The `<name>/<name>_body_base.glb` grammar is **re-derived locally** in the test rather than imported
from `@rbr2/render-three`, because `eslint.config.js`'s import-boundary block for `test/**` does not allow it and
that allow-list is Architecture's to widen, not this packet's (grounding row 12).

## Acceptance tests

| # | Row-11 clause | Gate that proves it |
| --- | --- | --- |
| A1 | "`assets/characters/` served from `publicDir`" | `pnpm assets:sync` lays 5 files / 68 831 B into `apps/web/public/assets/characters`; `pnpm build` then copies them into `dist/assets/characters/**`, and `vite preview` answers all five urls with **200** at the committed byte lengths (V-3) |
| A2 | "`assets:validate` covers the served tree" | `pnpm assets:validate apps/web/public` → 1 manifest / 2 entries / **0 errors**, exit 0, as text and as `--json` (V-1, V-4) |
| A3 | "…and the manifest ↔ record id tie" | Integration tests 2–5 — *answers every manifest entry at the url the renderer will ask for*, *sibling binder that names the same asset id*, *covers every shipped character record exactly once through `sourceRecords`*, *keeps roger one record and one body* — D-734's "with a test, not by eye" |
| A4 | determinism / no second source of truth | `pnpm assets:check` green after `assets:sync`; sync unit tests *changes nothing on a second run, down to the modification times*, *prunes what the committed tree no longer has*, *lays hard links, never symlinks*, *fails instead of quietly copying when the hard link is impossible*; integration test *refuses a drifted served copy and names the file* |
| A5 | the ordering row 11 exists for | CI steps and both root scripts asserted from the files themselves by integration test 9, *is wired into the scripts CI, the image build and the dev server all run* |
| A6 | nothing else broke | lint / typecheck exit 0, unit 69 / 1 545, integration 15 / 99, content 12 / 446 / 0 errors, build exit 0 with unchanged chunk sizes, e2e 7 / 7 |

## Verification record

Every row names the log it was read out of, per `PLY-003` **F-3**. Logs are on this box under `/tmp/`.

### V-1 — the gate battery, on the final tree

| Gate | Command | Result | Log |
| --- | --- | --- | --- |
| Lint | `pnpm lint` | exit **0** | `w005_final_battery.log:2` (also `w005_gates3.log:2`) |
| Typecheck | `pnpm typecheck` | exit **0** | `w005_final_battery.log:37`. An earlier battery read `typecheck_exit=1` (`w005_gates.log:52`) on the pre-fix `sync.ts`; that red is what caught the `noUncheckedIndexedAccess` narrowing gap, and it stays in the record rather than being edited out |
| Sync unit | `pnpm exec vitest run tools/asset-manifest/src/sync.test.ts` | **1 file / 18 tests passed**, exit 0 | `w005_syncunit3.log:6-7, 52`. The filter must be given from the repo root — the root vitest config owns `include`, so running it from inside `tools/asset-manifest` matches nothing and exits 1 (`w005_syncunit_final.log:4-6`) |
| Unit | `pnpm test` | **69 files / 1 545 tests passed**, exit 0 | `w005_final_battery.log:395-396, 3631` — the 18 sync tests are the `sync.test.ts` cases enumerated at `:1607` |
| Integration | `pnpm test:integration` | **15 files / 99 tests passed**, exit 0 | `w005_final_battery.log:81-82, 317` (also `w005_gates3.log:32-35`) |
| New integration file, alone | `pnpm exec vitest run --config vitest.integration.config.ts test/character-assets-serve-consistency.test.ts` | **1 file / 9 tests passed**, exit 0 | `w005_fresh2.log` |
| Content | `pnpm content:validate` | 12 packs / 446 records / **0 errors** / 13 warnings (the inherited 13; none added), exit 0 | `w005_gates3.log:286` |
| Assets — committed root | `pnpm assets:validate` | 1 manifest / 2 entries / **0 errors** / 0 warnings, exit 0 | `w005_gates3.log:291` |
| Assets — **served** root | `pnpm assets:validate apps/web/public` (and `--json`) | same numbers, exit 0; `manifests: ["assets/characters/manifest.json"]` | `w005_forward.log:5, 18` |
| Drift gate | `pnpm assets:check` | `asset check: 5 file(s), 68831 byte(s) -> …/apps/web/public/assets/characters`, exit 0 | `w005_forward.log:22` |
| Build | `rm -rf apps/web/dist && pnpm build` | exit **0**; the `asset sync: 5 file(s), 68831 byte(s)` line runs first (`w005_final_battery.log:3635`) and `dist/assets/characters/roger/` comes out at **32 448 + 1 848 B**; chunks byte-identical to `eb6f2b3`'s — `index-BLJPGnN4.js` **917.63 kB / 243.65 kB gz**, `three.webgpu-CBVwDtkF.js` 744.41 / 208.85, `rapier-tMBXwmGl.js` 4,336.73 / 1,645.19 (`:3643-3647`). Wall clock *5.59 s* in the battery (`:3653-3654`), *2.93 s* standalone (`w005_build_final.log`). **No new chunk, no bundle weight** — the assets are copied, not bundled | `w005_final_battery.log`, `w005_build_final.log` |
| Container | `pnpm docker:build` | **not run** — no `docker` CLI on this box; what was done instead is V-4 | — |
| Browser smoke | `pnpm test:e2e` | **7 passed**, exit 0 — twice on the final tree, *11.3 s* and *8.8 s* | `w005_e2e_recheck.log:14, 20` and `w005_docs_final.log:315-326`; `w005_e2e.log:14-15` is an earlier clean pair, and `w005_gates3.log:299`'s `e2e_exit=129` is this box's standing SIGHUP flake. `e2e/smoke.spec.ts` untouched |

**Re-run after the last docs-only commit** (`c92c1c6` + the two hash lines): `pnpm lint` exit 0
(`w005_docs_final.log:2`), `pnpm typecheck` exit 0 (`:37`), integration **15 / 99** exit 0 (`:66-67, 302`), e2e
**7 passed** exit 0 (`:325-326`), and unit **69 / 1 545** exit 0 standalone (`w005_uf.log:75-76, 3311`) — the
`unit_exit=129` at `w005_docs_final.log:311` is that same flake, and the standalone re-run is the measurement, per
**F-6**.

### V-2 — coverage delta against the cut (`eb6f2b3`)

Unit **68 files / 1 527 tests → 69 / 1 545** (+1 file / +18 tests — `tools/asset-manifest/src/sync.test.ts`).
Integration **14 files / 90 tests → 15 / 99** (+1 file / +9 tests — `test/character-assets-serve-consistency.test.ts`).
No existing test file was edited, and no test was deleted or skipped.

### V-3 — the bytes, at both ends

- **Laid**: `asset sync: 5 file(s), 68831 byte(s) -> …/apps/web/public/assets/characters`.
- **Built**: after `rm -rf apps/web/dist`, `dist/assets/characters/` holds `manifest.json` **228 B**,
  `roger/roger_body_base.glb` **32 448 B**, `roger/roger_binder.json` **1 848 B**,
  `generic_hall_monitor/generic_hall_monitor_body_base.glb` **32 396 B**, `…_binder.json` **1 911 B** — the
  committed sizes, unmutated (`w005_build_final.log`).
- **Served**: `vite preview` on `:4181` off that `dist` answers every one of those five paths with
  `http=200` and `bytes=` the same five numbers (`w005_curl2.log`); an earlier pass recorded the full response
  headers — `Content-Length: 228 / 32448 / 1848 / 32396 / 1911` — for the same five paths (`w005_curl.log`).
  The **control did not behave as expected**: an unknown asset url (`/assets/characters/roger/MISSING.glb`) came back
  `http=200` as well, because `vite preview` answers unmatched paths with the SPA shell. A status code is therefore
  not evidence that an asset exists — the byte length (or the content type) is, and that is **F-3**, aimed straight at
  `RNDR-006`'s oracle.
- **Fresh clone**: with `apps/web/public/assets/characters` deleted, the integration file is **9 / 9 green** and
  then `pnpm assets:sync` + `pnpm assets:check` come back green (`w005_fresh2.log`) — the tests do not assume a
  served tree, only a committed one. The earlier `w005_fresh.log` run failed 1 / 9, and that failure was this
  packet's own wrong expectation (`manifests: ["manifest.json"]` instead of `["assets/characters/manifest.json"]`)
  — the **test** was corrected, not the validator (**F-2**).

### V-4 — CI, image and git wiring (read, not executed where said so)

- `.github/workflows/ci.yml`: `Install` → **`Serve the committed character assets` (`pnpm assets:sync`)** →
  **`Served character asset tree is the committed tree`** (`pnpm assets:check` + `pnpm assets:validate apps/web/public`)
  → Lint → Typecheck → unit → integration → build → e2e. Nothing that reads `apps/web/public` runs before the tree is laid.
- `deploy/docker/Dockerfile` (read at `:38-50`, **not executed**): the image runs `pnpm install --frozen-lockfile`,
  `pnpm content:validate`, then `pnpm build` — and root `pnpm build` is now `pnpm assets:sync && pnpm --filter
  @rbr2/web build`, so the image lays the served tree itself and `apps/web/dist/assets/characters/**` is what the
  runtime stage copies. `.dockerignore` carries `apps/web/public/assets/` so the host copy cannot ride in on
  `COPY . .` and impersonate the container's own output.
- `.gitignore` carries `apps/web/public/assets/`; `git status --ignored` shows `!! apps/web/public/assets/` and
  `git ls-files apps/web/public` is **0 files** on this branch, exactly as it was on `main`.

### V-5 — what this packet does **not** claim

- It does **not** claim the renderer loads a `.glb`. Nothing under `packages/render-three/**` changed, and
  `grep -rn "httpCharacterAssetSource\|assets/characters" apps/web/src e2e` finds no caller — `httpCharacterAssetSource`
  still has no production consumer. `RNDR-005` (row 12) owns the `deps.characterAssetSource` seam, `PLY-005` (row 13)
  owns the binding, `RNDR-006` (row 14) owns the "Roger is visible" assertion.
- It does **not** claim PAL-1 or PAL-5. What it claims is the precondition both of them need: the bytes are at the url
  the asset source will ask for, and they are the committed bytes.
- It does **not** claim the container serves them. `pnpm docker:build` was not run here (no `docker` CLI), and
  `deploy/nginx.conf` was not read into this record as evidence of anything — V-4 is a read-through of the build path,
  not a request against a running container (**N1**).
- It does **not** claim `assets/characters/` is complete or final content — `ART-001` / `CONTENT-001` own that schema,
  and `assets:validate` still prints "(final manifest schema is owned by ART-001 + CONTENT-001)".

## Definition of done (08:166-183)

- [x] Lint passes — `pnpm lint` exit 0 (V-1).
- [x] Typecheck passes in strict mode — `pnpm typecheck` exit 0 across every workspace and the root test project (V-1).
- [x] Unit tests are added and passing for new logic — 18 new tests in `tools/asset-manifest/src/sync.test.ts` over the
      engine, the three verbs, the CLI grammar and the root constants.
- [x] Integration tests are added and passing where the packet touches cross-system behavior — 9 new tests in
      `test/character-assets-serve-consistency.test.ts` over committed tree ↔ served tree ↔ content records.
- [x] Content validation passes if JSON content, schemas, or content IDs changed — no content or schema changed;
      `pnpm content:validate` still 12 / 446 / 0 errors / the inherited 13 warnings.
- [x] Asset manifest validation passes on **both** roots — 1 / 2 / 0 errors committed, 1 / 2 / 0 errors served.
- [x] Build (`pnpm build`) passes — exit 0, unchanged chunk hashes (V-1).
- [ ] **Container build passes if `deploy/**` or build config changed** — **not met**: `.dockerignore` and the root
      build script are build config, and this box has no `docker` CLI, so the gate cannot be run here. V-4 is the
      read-through; the human, or CI on a runner that has Docker, must close it — and **N1** asks whether the container
      script should also curl the served path so that gate proves the whole way.
- [x] Playwright smoke passes if the packet affects boot, renderer selection, game loop, or gameplay — it affects none
      of those, and `pnpm test:e2e` is 7 / 7 anyway, with `e2e/smoke.spec.ts` untouched.
- [x] Debug labels exist for any new interactable, entity, zone hook, or content record — none added; this packet
      creates no entity, and the overlay is unchanged.
- [x] Docs: needed context-doc changes noted here; **no `docs/context/*` edits** — see **N2** / **N3** for the two
      non-context docs a human may want updated.
- [ ] **Smoke evidence attached for any visible change** — **not met by an agent**: nothing visible changes until
      `RNDR-005` draws something, and a screenshot of an unchanged page would be theatre. The evidence an agent *can*
      attach is textual and is in V-3: five `http=200` lines carrying the committed byte counts, plus the
      SPA-fallback control that shows a status code on its own proves nothing (**F-3**).
- [x] No-touch compliance — the diff is thirteen files: the ten this packet's code and packet record need, plus
      `PACKETS.md` and `docs/packets/LOG.md` (AGENTS §3) and the one `docs/STATE_OF_THE_GAME.md` line. Those three are
      declared as **DEV-4**; every other path in the repo is an empty diff, and `docs/context/**` is untouched.
- [x] No invented canon — the Canon references table is the whole set; D-734 / D-735 / D-736 / PAL-1 / PAL-5 all
      resolve to real lines, and no new decision id was minted.
- [x] Commit and PR hygiene — conventional commits suffixed `[WRLD-005]`, branch cut from `main` at `eb6f2b3`, pushed,
      and the PR body handed over complete (AGENTS §1: this box still cannot open the PR itself).

## Deviations

**DEV-1 — the packet file was written after the code, not immediately before pickup.** `PACKETS.md` and
`01_sequence.md` have a specified-but-undrafted slot's file written "immediately before pickup". On this branch the
code, its tests and the CI wiring went first and this file was written last, so its Status and Verification sections
are measurements of a finished tree rather than predictions of an intended one. The Grounding table was read off
`main` at `eb6f2b3` before the first edit and has not been back-filled, but the order departs from the stated process
and is declared rather than argued away.

**DEV-2 — four files row 11's text does not name changed to make the row true.** The Delivers column names the serve
script and the validate gate. Shipping only those two would leave the sync unrun by default, so `.gitignore`,
`.dockerignore`, root `package.json` (three verbs plus the `dev` / `build` prefixes) and `.github/workflows/ci.yml`
also changed, and the tool package gained three scripts and one `index.ts` re-export. All are listed as Owned paths
above. Nothing under `packages/**`, `apps/web/**`, `deploy/**`, `e2e/**` or `docs/context/**` moved.

**DEV-3 — `pnpm dev` and `pnpm build` now do something they did not do before, for every workstream.** Both root
scripts are prefixed with `pnpm assets:sync`. Any branch cut from this merge sees a new line in its build output and a
new ignored directory under `apps/web/public/`. Measured cost: one extra process and 68 831 bytes per run; the web
build stays at 2.93 s with unchanged chunk hashes. The alternative — a manual step — is exactly what `D-736`'s Cost
line prices as the failure mode.

**DEV-4 — three files outside this packet's own file were reconciled.** `PACKETS.md`'s Wave-3 status paragraph still
read *"Nine Wave 3 packets are merged … and `WRLD-004` picked up on the branch that is rewriting this sentence"*, row 10
still counted *"two boxes stay unticked on purpose: the PR, and the human clip"*, and `docs/packets/LOG.md`'s `WRLD-004`
heading and closing paragraph still said *"pushed; PR pending tooling"* and *"**the PR is not opened**"* — all false since
PR #45 merged as `eb6f2b3`, the commit this branch is cut from. Row 10, that paragraph, row 11, `WRLD-004`'s heading and
closing paragraph in `docs/packets/LOG.md` plus this packet's new entry there, and the one Model-assets line of
`docs/STATE_OF_THE_GAME.md`'s arithmetic table (which that file's own "How to keep this page honest" rule says moves with
the packet that moves it) are updated here, in the pattern of `WRLD-004` **DEV-6** and the `INP-001` / `PLY-004`
reconciliations. `docs/context/**` is untouched; no other `docs/packets/*.md` changed.

## Findings

**F-1 — the shipped-then-fixed CLI bug, and why green tests did not catch it.** `sync.ts`'s first version filtered
`!startsWith("--")` to find positional arguments, so `--to /tmp/dest` read as *two* positionals and `/tmp/dest` became
the **source root**: `pnpm … sync.ts --to <dest>` tried to mirror the destination into itself and served nothing,
failing only with `source subtree "." not found under /tmp/dest`. The unit suite was green over it, because no test
passed `--to`. `positionalArgs()` now speaks for the one value-taking flag, and the regression test is named for
the bug (*"treats --to's value as the destination, not as a second source root"*). The lesson is about flag coverage,
not this flag: a flag no test passes is a flag that does not exist until a script breaks.

**F-2 — the validator's `manifests` paths are relative to the root it was given, so the served root prints
`assets/characters/manifest.json`, not `manifest.json`.** Writing the served-tree assertion off the committed-root
output produced a red test on the first try (`w005_fresh.log`: 1 failed / 8 passed) — this packet's bug, not the
validator's, and the test was corrected rather than the report shape. Anyone else writing a served-root assertion will
hit the same wall; the sentence about it belongs in `docs/RUNNING.md`, which is outside this packet's paths (**N3**).

**F-3 — `vite preview` answers unmatched urls with the SPA shell and status `200`, so "the fetch returned ok" is not
an asset assertion.** `curl` of `/assets/characters/roger/MISSING.glb` returned `http=200` (the `index.html` shell),
while the five real assets returned `http=200` **with the committed byte lengths**. A browser-side check that asserts
only `response.ok()` — the shape most likely to be written under `RNDR-006` (row 14) — would pass in a world where
Roger's glb does not exist. The assertion has to be on byte length or content type. Flagged for that packet, not
decided here.

**F-4 — the served tree is invisible in a diff, by design.** It is git-ignored, so a reviewer of this PR cannot see
the five files; the gate outputs in V-1 and V-3 are the evidence. A later change to `assets/characters/` should be
reviewed by running `pnpm assets:check`, because its diff will look like only `assets/**` moved.

**F-5 — `assets:link` exists and nothing uses it.** Hard links halve the disk cost of the served copy and share the
engine, and `hardlinkFile` refuses to fall back to a copy so a link failure is loud. It is deliberately *not* wired
into `dev` / `build`: two names for one inode means a tool that edits the served file in place edits the **committed**
asset. Copy stays the default until someone needs the space.

**F-6 — this box is flaky in the same ways it was for `WRLD-004`, and the exit code is never the evidence.** Three
`_exit=129` (SIGHUP) drops across this packet's batteries — `unit_exit` in the first, `e2e_exit` in the third
(`w005_gates3.log:299`), `unit_exit` again in the docs-only re-run (`w005_docs_final.log:311`) — each re-run standalone
to the green numbers now in V-1, and one earlier `typecheck_exit=1` that was a real bug rather than the flake and stays
recorded as such. The habit this forces is the one `PLY-003` **F-3** already states: name the log per row, and prefer a
standalone re-run's numbers over a battery's exit code. A shell that reports failure while its own redirected log prints
`1545 passed` is a measurement instrument with a known defect, and reporting the defect beats reporting the number.

## Notes / open questions — flagged, not decided

- **N1 (the container gate).** `pnpm docker:build` could not be run here. Should `tools/ci/docker-build.sh` (or CI on a
  Docker runner) also start the image and fetch `/assets/characters/manifest.json`, so the container gate proves the
  whole path from committed bytes to nginx response instead of trusting this packet's read-through? That is a
  deploy-side decision and `deploy/**` is outside these paths.
- **N2 (`docs/context/**` — a request, never an edit, 08:417).** `01_sequence.md` §4 states row 11 as one deliverable.
  If a reviewer wants the served-tree drift gate (`assets:check`) recorded as its own acceptance line, the sequence doc
  should carry it; this packet only implemented it.
- **N3 (`docs/RUNNING.md`).** Its asset-pipeline section should gain `assets:sync` / `assets:link` / `assets:check`,
  the fact that `dev` and `build` now run the sync, and **F-2**'s root-relative-report note. Untouched here because the
  file is outside this packet's paths.
- **N4 (scorecard staleness, wider than this packet).** Only the Model-assets line of `docs/STATE_OF_THE_GAME.md`'s
  arithmetic table was updated (**DEV-4**). Neighbours in the same table have been stale since their own packets merged
  — "Content JSON … 316 records — **none of it reaches the browser**" long after `WRLD-002` made boot read the pack
  (it is 446 records now), and the merge count. DEV-4 is not licence to rewrite that page; the rest needs its own
  packet or a human pass.
- **N5 (what `RNDR-005` inherits).** Nothing here proves the served bytes are reachable *through the app's own base
  url in a browser* — `httpCharacterAssetSource` still has no caller (V-5). The first caller should re-run the five-url
  check in-page with **F-3**'s byte-length oracle, rather than treating V-3 as a permanent guarantee.
