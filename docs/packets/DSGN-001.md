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
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests added and passing
- [ ] Content validation passes (the pack is read only)
- [ ] Build passes (`apps/web` unchanged; the designer is a separate app)
- [ ] Container build passes — n/a unless deploy config changes
- [ ] Playwright smoke passes — n/a; the web app is untouched
- [ ] Debug labels added — n/a (tool, not an entity)
- [ ] Docs updated (packet + tracker; CCR-4 and CCR-1 in the body)
- [ ] Smoke screenshot/video attached to the PR
- [ ] No-touch paths untouched (`apps/web/**`, every `packages/**`)
- [ ] No new canon invented — the four controls are Q1's; nothing is added beyond the schema

## Scope budget
2 h. App shell, four form groups, silhouette SVG, I/O, tests. If the silhouette renderer overruns, ship it as a box-only version and open `DSGN-001b` rather than widening (08:222).

## Notes / open questions
- **Dependencies.** CHAR-002 (Batch B). Feeds DSGN-002.
- **CCR-4** (08:75 add `apps/character-designer/**`), **CCR-1** (07 dev-app note), **XWR-3** (the preview, when it exists, must come from `@rbr2/render-three` only — filed here so v1b inherits the rule).
- The designer is a **dev tool**: it is excluded from the deploy image and its build must not leak into `apps/web`'s chunks.
- Do not add auto-save to the pack. A designer that edits committed content silently is how content and glb drift apart.