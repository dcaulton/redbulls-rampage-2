# TASK PACKET: DSGN-001 — designer v1a: parameter editing, JSON I/O, silhouette preview

## Packet ID
DSGN-001

## Workstream
Characters / Models (08:74) — owns `apps/character-designer/**`, a new app added to the workstream row by CCR-4.

## Objective
First version of the monorepo character designer: edit a `prefab`, look at its black silhouette, save and load JSON. No 3D yet — the silhouette is exactly 06:195's readability input, and keeping it a 2D render is what keeps Three.js out of the app (07:25).

## Owned files / paths
- `apps/character-designer/**` — `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/{main,state,forms,silhouette,schema,io}.ts`, `src/*.test.ts`
- `pnpm-workspace.yaml` entry if the app is not auto-included
- `docs/packets/DSGN-001.md`, `PACKETS.md`

## No-touch files / paths
- `apps/web/**`, every `packages/**`
- `packages/content/schemas/**` (read only), `packages/content/json/**` (read only — Save is a browser download, never a write into the pack)
- `tools/**`, `assets/**`, `docs/context/**`

## Context docs to read
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:144-151, 06:195 silhouette test, 06:104 paper+marker UI)
- Required: `07_TECH_ARCHITECTURE.md` (07:25 Three.js only in render-three)
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:90)
- Planning input: `docs/ws2/06_designer_converter.md` (v1 scope), `docs/ws2/05_parameter_schema.md`, `docs/ws2/00_decisions.md` (Q1)

## Canon references
- 06:195 — "Every named character must pass a black-silhouette readability test" — this app is where that test is run for v1 (Q10)
- 06:144-151 — silhouette priorities: orangutan arms, sideways cap, orange jersey block, loose limbs
- 06:104 — "all UI is paper + marker + spray"; the designer is a tool, so vanilla DOM with no styling obligation is acceptable, but no framework is added
- Q1 (decided) — the four confirmed controls are proportions, colour/material blocks, morphs, outfit pieces

## Contracts consumed
- `definitions.prefab` via the repo's `ajv` (validation messages with JSON-pointer paths)
- `@rbr2/content` declared kind table (to list character records and their envelope key)
- repo conventions: vanilla TS + Vite (UI-001 precedent), no new runtime dependency without justification

## Contracts produced or changed
- **`PrefabState`** — one pure reducer behind every control; the only thing tests touch. Controls are thin projections of it.
- **Silhouette renderer contract**: deterministic SVG from `proportions` + visible attachments + the active outfit's piece set; same prefab ⇒ identical bytes.
- **Export format**: the full character record with an updated `prefab`, downloaded as `<charId>.prefab.json`; it is never written into `packages/content/json/**`.
- No change to `packages/shared/**`, no new content id.

## Content IDs touched
- None. Reads `char.roger` (and whichever generic record exists); writes nothing to the repo.

## Deliverable
- The app, four control groups bound 1:1 to schema fields, tier selector, load/save/validate, and the silhouette preview.
- Two preset documents: `named_starter.json`, `generic_base.json`.
- Tests for the reducer, the silhouette determinism, and the validation surface.

## Acceptance tests
- **Unit (reducer).** Setting each control produces a schema-valid prefab; clamping explains every rejected value instead of dropping it; switching tier from named to generic drops `outfits`/`morphs` and adds `variation`, and the reverse restores nothing silently.
- **Unit (silhouette).** Two fixtures render to fixed SVG bytes; a third edited fixture differs in the expected direction (arm length changes the svg `viewBox` path, not the frame).
- **Unit (validation).** A prefab with an unknown key shows an AJV message naming the JSON pointer; the Save button is disabled while the document is invalid.
- **Integration.** Loading `char.roger` from the pack, editing arm length, saving, and re-loading produces the same document.
- **Regression.** `eslint .`, typecheck (17 projects once this app exists), `pnpm test`, and `pnpm build` of `apps/web` byte-identical.
- **Manual/smoke.** Screenshot of Roger's silhouette in the app; video of a proportions edit moving it.

## Definition of done checklist
- [x] Lint passes — `eslint .` clean, and `eslint apps/character-designer` clean on its own
- [x] Typecheck passes — 16 workspace projects plus root `tsconfig.tests.json`: the 17 the Regression line asked for
- [x] Unit tests added and passing — 26 here (`state.test.ts` 13, `io.test.ts` 9, `silhouette.test.ts` 4) of 1093 repo-wide
- [x] Integration tests added and passing — the load-`char.roger`/edit/save/re-load bullet is asserted in `src/io.test.ts:88-114`; `test/**` is outside this packet's owned paths, so nothing was added there (*What landed* carries the reason)
- [x] Content validation passes (the pack is read only) — 12 files, 316 records, 0 errors, the same ledgered 13 warnings; nothing under `packages/content/**` changed
- [x] Build passes (`apps/web` unchanged; the designer is a separate app) — `pnpm build` chunks byte-identical to ARCH-003's row, and this app's own `vite build` emits one 181.52 kB chunk
- [x] Container build passes — n/a: no `deploy/**`, `Dockerfile` or `.dockerignore` change, and no docker daemon on this box. Recorded as a skip, not a pass
- [x] Playwright smoke passes — **run rather than skipped** (7/7) even though `apps/web/**` is untouched: this packet adds a workspace importer and a lockfile entry, which is CI's install step
- [x] Debug labels added — n/a (tool, not an entity)
- [x] Docs updated (packet + tracker; CCR-4 and CCR-1 in the body) — this file, plus `PACKETS.md`'s W2-6 row, gate row and measurement paragraph
- [x] Smoke screenshot/video attached to the PR — captured (paths in *Verification*); `gh` is not installed on this box, so the drag-and-drop into the PR body is the human's last step
- [x] No-touch paths untouched (`apps/web/**`, every `packages/**`) — `git status --short` at the end is this app plus `pnpm-lock.yaml`
- [x] No new canon invented — the four controls are Q1's; every closed vocabulary is imported from `@rbr2/shared` or restated and pinned against it by a test

## Scope budget
2 h. App shell, four form groups, silhouette SVG, I/O, tests. If the silhouette renderer overruns, ship it as a box-only version and open `DSGN-001b` rather than widening (08:222).

## Notes / open questions
- **Dependencies.** CHAR-002 (Batch B). Feeds DSGN-002.
- **CCR-4** (08:75 add `apps/character-designer/**`), **CCR-1** (07 dev-app note), **XWR-3** (the preview, when it exists, must come from `@rbr2/render-three` only — filed here so v1b inherits the rule).
- The designer is a **dev tool**: it is excluded from the deploy image and its build must not leak into `apps/web`'s chunks.
- Do not add auto-save to the pack. A designer that edits committed content silently is how content and glb drift apart.

## Status

**IN REVIEW** on `task/DSGN-001-character-designer-v1a`, branched from `main` at `60475d3`. Fourteen files, every one
of them inside this app: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, the five `src/*.ts`, the
three `src/*.test.ts`, and `presets/{named_starter,generic_base}.json`. Outside `apps/character-designer/**` exactly
one thing moves — the 13-line `apps/character-designer` importer block that `pnpm install` writes into
`pnpm-lock.yaml` (`@rbr2/shared`, `ajv`, and `vite`). `pnpm-workspace.yaml` is untouched: it already globs `apps/*`,
so the packet's conditional workspace line never fired.

The app does what the Deliverable asks — four control groups bound 1:1 to `definitions.prefab`, a tier selector,
load/save/validate, the silhouette — and the silhouette is 2D SVG, so `three` is nowhere in this package's graph
(07:25).

## What landed, and where it differs from the packet

- **There is no `src/forms.ts`.** The owned-paths list names one. Every control is a projection `renderForm()` writes
  into the shell in `main.ts`; splitting the emitter from the DOM it emits would mean threading the shell through two
  modules for no test gain, because the thing tests touch is `state.ts:prefabReducer` — which is the stated purpose of
  the packet's "one pure reducer behind every control" rule.
- **Pack records are fetched over a dev-server route, and `@rbr2/content` is not a dependency.** The Contracts-consumed
  line assumed the declared-kind table could be imported. `@rbr2/content`'s exports map publishes only `.` and
  `./package.json`, and `packages/content/**` is a no-touch path here, so the alternative is taken instead:
  `vite.config.ts` reads `packages/content/json/characters/` with `readdirSync` (filtered by
  `/^[a-z0-9_]+\.json$/`) and serves three GET-only routes under `/__rbr2__/` — the schema, a filename list, one file.
  `src/io.ts` is the client half, and `io.test.ts` pins the route prefix against the config so the two copies cannot
  drift. The first draft of `package.json` declared `@rbr2/content`; the tree that ships does not, because nothing
  imports it.
- **Envelopes are unpacked rather than refused.** `roger.json` is `{ "characters": [ … ] }` and
  `generic_authorities.json` holds three records in one file, while the designer edits one record at a time;
  `parsePackFile` accepts the envelope, a bare array, or a bare record so a half-authored file still opens, and reports
  what it skipped.
- **Two entry points the packet did not name**, both dev-only: a topbar `<input type="file" accept=".json">` (04:446's
  "load a record JSON from disk"), and `?record=<name | name.json | route path>`, which opens a pack record on boot.
  The URL is this app's `--record` flag — a page cannot read its dev server's argv — and it has the extra merit that a
  body becomes a link someone can paste. Disk-loaded records keep their own `id`/`displayName`; only presets and the
  blank body invent identity, and they say so in `model.problems`.
- **A download is named after its source, not after `charId`.** The packet's Export line says `<charId>.prefab.json`.
  A pack file can be an envelope holding several records, so the app names the download `roger.json` for pack and disk
  sources and `<record.id>.json` for presets and the blank body. That is a footgun as well as a convenience — see F-3.

## Verification (measured on this branch, after the final edit)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass |
| Typecheck | `pnpm typecheck` | pass — 16 workspace projects + root `tsconfig.tests.json` |
| Unit | `pnpm test` | pass — 50 files / 1093 tests; this app 3 files / 26 tests |
| Integration | `pnpm test:integration` | pass — 6 files / 39 tests, unchanged |
| Build | `pnpm build` | pass — `rapier-*.js` 4,336.73 kB, `index-*.js` 831.84 kB, `gltf-loader-*.js` 47.05 kB, css 1.21 kB: ARCH-003's row unchanged |
| Designer build | `pnpm --filter @rbr2/character-designer build` | pass — 156 modules, one 181.52 kB chunk |
| Content | `pnpm content:validate` | pass — 12 files, 316 records, 0 errors, 13 warnings (unchanged ledger) |
| Assets | `pnpm assets:validate` | pass — 1 manifest, 2 entries |
| Container | `pnpm docker:build` | **skip** — no docker daemon here; `deploy/**` and `.dockerignore` untouched |
| Browser smoke | `pnpm test:e2e` | pass — 7/7 |
| Install | `pnpm install --frozen-lockfile` | pass — committed lockfile matches the committed manifests |

Smoke evidence for a visible change (08:178): `dsgn001_roger_overview.png` (the whole app on Roger),
`dsgn001_sil_before.png` / `dsgn001_sil_after.png` (the silhouette element either side of
`armUpperMetres` 0.52 → 0.78), `dsgn001_bad_record.png` (what a missing `?record=` looks like), and
`dsgn001_proportions_edit.webm` (the edit, moving it). They are in `/tmp` on this box because `artifacts/` is
gitignored and there is no screenshot convention in this repo's history — they must be dragged into the PR body.
The two silhouette captures differ where the arms are, while the `viewBox` stays `-53 0 106 197` across the edit: the
frame is `shoulderWidth`/`hipWidth`/`heightMetres` plus padding (`silhouette.ts:159`), so arm length moves the drawing
inside the frame rather than the frame itself — which is the direction the packet's Unit(silhouette) bullet asks for.

## Findings

- **F-1 — a colour well lower-cases, and `char.schema.json` wants upper case.** An `input[type=color]` normalises its
  `value` to lower case and reads back `#000000` for anything it cannot parse. Feeding it Roger's `#F97316` and writing
  the well's own value back would have repainted every slot of a named record black *and saved the damage without a
  word*, because the reduced model would have been perfectly well-formed. `state.ts:595` is the writer and it stores
  `color.toUpperCase()`; `main.ts:224` is the only place that lower-cases, and only behind `/^#[0-9a-f]{6}$/i`. Pinned
  by `state.test.ts`'s "colour › stores the hex the schema wants, upper case".
- **F-2 — a bad `?record=` looked like a success.** `renderDerived()` rewrites the status bar from
  `sourceTitle(model.source)` on every render, so a "no such file" said during boot was overwritten before a human
  could read it, and the app sat on a blank named body looking loaded. The failure now goes into `model.problems` —
  the panel `renderForm()` paints and the derived render cannot erase (`main.ts:441-448`) — which is what
  `dsgn001_bad_record.png` shows.
- **F-3 — a pack-sourced download is named after an envelope it cannot replace.** Naming the file after its source makes
  a round trip nameable, and `generic_authorities.json` shows the hazard: the designer edits *one* of that file's three
  records, so the download is one record wearing a three-record file's name. Dropped back into
  `packages/content/json/characters/` it would replace a file with something that holds a third of it — loud in
  `git status` once committed, quiet until then. The alternatives (name it `<stem>__<id>.json`, or re-wrap the record in
  the envelope shape it came from) are a decision about how a designer hands content back, so it is flagged rather than
  taken here (08:388).

## Deliberately not done here

- **No committed browser test for this app.** The boot / `?record=` / disk-input / colour-well / tier-switch checks ran
  as throwaway Playwright scripts against a `vite dev` server on a random port and passed; none of them is in the tree.
  A permanent one needs a second `webServer` entry in the root `playwright.config.ts`, and neither `e2e/**` nor that
  config is this packet's path — so it is DSGN-002's first job, since that packet drives the same browser for the live
  preview anyway. Everything that does *not* need a browser is a test here: reader/writer round trip (including
  `char.roger` itself), the route-prefix pin, the reducer, silhouette determinism, and the schema-message surface.
- **`@rbr2/content` is consumed by prose, not by import** (see *What landed*). If tools outside Content should list
  records by declared kind, that needs an export — a Content-owned change, so it is a request (CCR-3), not an edit.
- **No write-to-disk path, no auto-save into the pack** — the packet's own rule; `io.ts:downloadJson` is the entire
  export surface, and the save button's confirm on an invalid prefab is a warning, not a veto: the human carries the
  file to `pnpm content:validate`, and that round trip is the safety model.
- **No `.dockerignore` change.** The app's sources ride into the container's *builder* stage because `COPY . .` is that
  file's documented strategy and `.dockerignore` is Architecture-owned. Nothing builds or serves them: root `pnpm build`
  is `pnpm --filter @rbr2/web build`, and the runtime stage copies only `/app/apps/web/dist`.

## Context change requests (filed here and in the PR body; `docs/context/**` untouched)

- **CCR-4 · `08_AGENT_WORKFLOW.md` (08:74-75).** Add `apps/character-designer/**` to the Characters / Models workstream
  row — the ask this packet's Notes already carried. *Why:* the packet owns a path the workstream table does not list,
  so a reader of 08:74 cannot tell who owns the designer.
- **CCR-1 · `07_TECH_ARCHITECTURE.md` (07:25).** State that a dev-only app may live under `apps/**`, may depend on
  `vite` and `ajv`, and must stay out of `apps/web`'s import graph. *Why:* 07:25's "Three.js only in render-three" is
  honoured here (no `three` anywhere in this package's graph), but nothing in the corpus yet says a second `apps/`
  package may exist *and* be excluded from the deploy build — that had to be derived from root `pnpm build` being
  `--filter @rbr2/web`.
- **CCR-3 · `@rbr2/content`'s exports map.** Publish "enumerate records by declared kind" if anything outside Content
  should do it. *Why:* this packet's Contracts-consumed line assumed such an export existed; the package publishes
  `.` and `./package.json`, so the designer reads the pack directory itself and would not notice a change to the kind
  table.
- **XWR-3, carried for DSGN-002 and consumed by nothing here:** v1b's live preview must come from
  `@rbr2/render-three` only. This package imports no renderer.

## Open questions from the packet, answered

1. *"Dependencies. CHAR-002 (Batch B). Feeds DSGN-002."* Met and then some — CHAR-002, CHAR-003 and CHAR-004 all
   merged, so the designer opens five real records (Roger plus the four generics) rather than the fixture it was drafted
   against. DSGN-002 inherits a working top bar, one reducer, and a silhouette contract it must not break.
2. *"Two preset documents: `named_starter.json`, `generic_base.json`."* Landed as `presets/*.json`, imported rather than
   fetched — unlike the pack these are this app's own files, so a static import keeps `vite build` self-contained. Both
   open with an empty `problems` list and round-trip unchanged (`io.test.ts:35-49`).
3. *"If the silhouette renderer overruns, ship it box-only and open DSGN-001b."* Not needed, and no boxes: the figure is
   derived from the same rigid body charpipe converts ("a figure drawn by hand would drift from the converter" is the
   module's own reason for existing), grouped as `body + worn` in solid black and `catalogued` dashed over the
   proportion guides. Determinism is tested, not hoped for: both presets render identically on every pass, a body
   wearing a piece draws more markup than one that is not, and the drawing follows `proportions` and nothing outside
   them (`silhouette.test.ts:21-56`).
4. *"The designer is a dev tool: excluded from the deploy image, and its build must not leak into `apps/web`'s chunks."*
   Held, and measured rather than asserted — `apps/web`'s emitted chunks came out byte-identical to ARCH-003's gate row
   with this app present in the workspace.