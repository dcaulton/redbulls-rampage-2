# TASK PACKET: CHAR-002 — Prefab parameter schema v1 + `prefab` block on the character record

## Packet ID
CHAR-002

## Workstream
Characters / Models (08:74). Borrows one WS7 path under 08:82: `packages/content/schemas/char.schema.json` — the same declared borrow CHAR-001 (PR #12) made; see `docs/ws2/00_decisions.md` Q3.

## Objective
Make the visual-parameter contract real: an optional `prefab` object on every `char.*` record, defined once as `definitions.prefab` inside the existing `char.schema.json`, so agents can emit character look as JSON, the existing validator checks it, and `charpipe` and the designer validate against the same shape.

## Owned files / paths
- `packages/content/schemas/char.schema.json` — add `"prefab": {"$ref": "#/definitions/prefab"}` plus definitions `prefab`, `prefabProportions`, `prefabSlot`, `prefabAttachment`, `prefabOutfit`, `prefabVariation`. `additionalProperties: false` throughout. (Borrowed path.)
- `packages/content/json/characters/roger.json` — a minimal, canon-neutral `prefab`, to prove the shape end-to-end. Visual opinions belong to CHAR-003.
- `tools/content-validate/src/schemas.test.ts`, `tools/content-validate/src/pack.test.ts` — new cases only.
- `docs/packets/CHAR-002.md`, `PACKETS.md`.

## No-touch files / paths
- `packages/content/src/**` (kind, prefix, `char.schema.json` row unchanged; no registry change, no sixth schema)
- `packages/shared/**`, `apps/**`, `packages/render-three/**`, `packages/game-core/**`, `packages/physics-rapier/**`
- `tools/asset-manifest/**`, `tools/charpipe/**` (does not exist yet), the other five schemas
- `packages/content/json/{zones,props,world_flags,pranks,cutscenes}/**`, `assets/**`, `docs/context/**`, `.github/**`

## Context docs to read
- Required: `02_CHARACTERS.md` (02:22-34 roster, 02:60-70 appearance, 02:75 movement set, 02:82-91 animation needs, 02:523 model stage)
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:144-151 Roger, 06:142-196 named cast, 06:189 generic cast, 06:195 silhouette test, 06:375-400 budgets)
- Required: `07_TECH_ARCHITECTURE.md` (07:269-276 character records, 07:294-313 validation and content loading)
- Required: `08_AGENT_WORKFLOW.md` (08:74 ownership, 08:82 overlap rule, 08:90 scope budget)
- Planning input: `docs/ws2/05_parameter_schema.md`, `docs/ws2/00_decisions.md`

## Canon references
- D-201 (02:7) — Roger is the player character; the one-player rule already lives in `validate.ts`
- 02:60-70 / 06:144-151 — appearance is described as silhouette and colour blocks, which is what `slots` + `attachments` encode
- 06:189 — generic cast shares skeletons; `tier: generic` turns that into data
- 02:523 — "a placeholder or approved model"; `prefab` never changes `modelStage`
- 07:269-276 — one JSON file per character; no new content kind is introduced

## Contracts consumed
- `@rbr2/content` — `CONTENT_KIND_DIRECTORIES` (`character` row: `prefix: "char"`, schema `char.schema.json`); envelope key and directory must not change
- `tools/content-validate` — `loadContentSchemas`, `schemaForContentId`, `formatSchemaErrors`, `validateContentRoot`
- `char.schema.json` as CHAR-001 shipped it (19 fields, 11 required, `additionalProperties: false`)

## Contracts produced or changed
- **New contract: `definitions.prefab`**, fields as listed in `docs/ws2/05_parameter_schema.md`: `version`, `tier`, `rig`, `proportions` (14 keys, including `torsoHeightMetres`), `slots` (closed 9-name vocabulary), `morphs` (closed 4), `attachments` (4 pieces × 2 parts × 3 sockets), `outfits`, `variation`.
- The `char.` prefix keeps its fifth-schema registration; **`packages/shared/**` is unchanged** — no prefix, id or type is added.
- No new content id; no reference from any zone, prop or manifest.

## Content IDs touched
- `char.roger` — gains a `prefab` block (shape only; CHAR-003 owns the numbers).
- Nothing else. No `zone.*`, `prop.*`, `flag.*` or `manifest.json` record is edited.

## Deliverable
- Six schema definitions as above; one minimally-populated `prefab` in `roger.json`.
- +14..20 cases in `schemas.test.ts`, +2 in `pack.test.ts`; this packet file; one `PACKETS.md` row.
- No assets, no code in `packages/`, no renderer work: the block is data nothing loads yet.

## Acceptance tests
- **Unit (schema).** `char.schema.json` loads; `$id` is still `rbr2://content/schema/char`; `CONTENT_SCHEMA_FILES` is still 5. A bare 11-field record with **no** `prefab` still validates. Roger with a full `prefab` validates. It **rejects**: an unknown key inside `prefab`; `tier` outside `named|generic`; `rig` outside `biped_v1`; `version` ≠ 1; `proportions` missing a key or ≤ 0; a slot `name` outside the closed set; a duplicate slot; a colour not `^#[0-9A-Fa-f]{6}$`; a morph key outside `{squash,stretch,blink,mouth_open}`; a morph value outside [0,1]; an `attachment.piece` outside the closed set; `named` without `attachments`; `named` without a `default` outfit; `generic` without `variation`; `named` carrying `variation`; `generic` without a `skin` slot.
- **Unit (pack).** Roger's `prefab` is cross-checked against its record: every `attachments[].slot` exists in `slots[]`; every `outfits[].pieces` entry is a declared piece; no `prefab` exists without its record.
- **Content validation.** `pnpm content:validate` → 7 files, 0 errors, the same 1 warning (`item.bottle_rocket`); no "no content schema registered" warning.
- **Regression.** `pnpm test` (584 baseline + new cases), `pnpm test:integration` 24/4 unchanged, `eslint .`, 15 typecheck projects + `tsconfig.tests.json`, and `pnpm build` chunk set identical (4,336.73 kB `rapier-*.js` + 797.75 kB app).
- **Manual/smoke: none** — nothing renders. The PR body carries the `content:validate` output and the schema test names.

## Definition of done checklist
- [x] Lint passes (`eslint .` clean)
- [x] Typecheck passes (`pnpm -r typecheck` + `pnpm typecheck:root`)
- [x] Unit tests added and passing (+19 cases: 17 schema, 2 pack)
- [x] Integration tests passing (39 over 6 files, unchanged — see the verification note below on the packet's stale 24)
- [x] Content validation passes (10 files, 0 errors, the same 13 ledgered warnings — see the verification note on the packet's stale 7/1)
- [x] Build passes (chunk hashes unchanged from DEPLOY-001's row)
- [x] Container build passes — n/a, no `deploy/**`
- [x] Playwright smoke passes — n/a, no boot/gameplay change
- [x] Debug labels added — n/a, no new record
- [x] Docs updated (this packet + `PACKETS.md`; context docs via CCR only)
- [x] Smoke screenshot/video attached — n/a, nothing visible
- [x] No-touch paths untouched (`packages/content/src/**`, `packages/shared/**`, `apps/**`, `render-three/**`, `assets/**` unchanged in `git status`)
- [x] No new canon invented — every field is a transcription, cited in its `description`

## Scope budget
2 h. One definition set, one small data edit, ~16 tests. If the definitions pass ~250 lines, split `variation` into a follow-up instead of widening this packet (08:222).

## Notes / open questions
- **Dependencies.** None — Batch A; gates CHAR-003, CHAR-004, CHRP-001 and DSGN-001. Everything downstream validates against the shape fixed here.
- **CCR-1** (07: name the `prefab` block, who validates it, and that one tool is the sole glb producer) and **CCR-3** (02: `Prefab tier` column beside `Model stage`) go in the PR body. `docs/context/**` is never edited.
- `prefab` is optional forever: every record that existed before this packet must keep validating without it.
- `variation` has no named-tier meaning; do not fold it into `proportions`.

## Verification (measured on `task/CHAR-002-prefab-parameter-schema`, branched from `main` at `fc9dce3`)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass — `eslint .` silent, exit 0 |
| Typecheck | `pnpm typecheck` + `pnpm typecheck:root` | pass — 14 projects and `tsconfig.tests.json`, no diagnostics |
| Unit | `pnpm test` | pass — **822** tests / 39 files (`main` is at 803; this packet adds 19) |
| Integration | `pnpm test:integration` | pass — 39 tests / 6 files, untouched by this packet |
| Content | `pnpm content:validate` | pass — 10 files, 243 records, **0 errors**, 13 warnings, 7 schemas |
| Build | `pnpm build` | pass — `rapier-tMBXwmGl.js` 4,336.73 kB + `index-BABwwBF5.js` 822.60 kB, byte-identical filenames to DEPLOY-001's row |
| Assets / Container / e2e | | skip — `assets` stays ART-001's; nothing under `deploy/**`, `apps/**` or the loop moved |

Two things in the content row are the real assertions. Seven schemas load and the `char.` prefix keeps its registration, so the new block is being checked rather than waved through; and the warning count is **still 13** — PRNK-001's ledgered `cue.` / `vfx.` / `bark.` edges — which is what "this packet authored no dangling reference" looks like in this output.

**Where the packet's own acceptance numbers were stale.** They were copied from CHAR-001's row, and PRNK-001, CUT-001, UI-001 and SMOKE-001 have all landed since:

1. "`CONTENT_SCHEMA_FILES` is still 5" — the shipped set is **7**; `prank` and `cutscene` arrived after this packet was written. What this packet actually had to preserve is "no eighth schema file and no registry change", and `packages/content/src/**` is absent from `git diff --name-only`. `schemas.test.ts`'s enumeration case pins the seven names.
2. "584 baseline" → the branch parent is at **803**, and the new total is **822**.
3. "`test:integration` 24/4 unchanged" → **39/6**, a growth SMOKE-001's row already records.
4. "7 files, 0 errors, 1 warning" → **10 files, 243 records, 0 errors, 13 warnings**. The load-bearing halves (0 errors, no "no content schema registered" warning) hold exactly.
5. "app chunk identical at 797.75 kB" → it is **822.60 kB**, which SMOKE-001 attributed to UI-001's HUD and CUT-001's cutscene entering boot's import graph. The stronger and still-true claim is that the emitted chunk *names* are unchanged from DEPLOY-001's run: this packet adds no code to the bundle.

**Two rules the schema cannot state, and where they live instead.** draft-07 can test an array item against a fixed vocabulary but never against a sibling array, so `attachments[].slot` ∈ declared `slots[].name`, `outfits[].pieces` ⊆ declared `attachments[].piece`, `variation.varySlots` ⊆ declared slots minus `skin`, and `variation.attachSets` ⊆ declared pieces are all `pack.test.ts` assertions, together with slot-name uniqueness and the rule that `prefab.outfits` mirrors the record's own `outfits` name-for-name. The `variation` halves run over every record that carries a prefab, so CHAR-004's four generic records are covered the moment they land; Roger exercises the two named-tier halves today.

**Ajv strict mode and `not`.** `loadContentSchemas` builds `new Ajv({ allErrors: true, strict: true })`, and strict mode refuses a subschema that `required`s a key nothing in scope declares in `properties`. That is why the tier rules read `"not": {"properties": {"variation": {}}, "required": ["variation"]}` instead of the shorter `"not": {"required": ["variation"]}`: the empty property schema is the price of the strictness check, not a hole in the constraint. `schemas.test.ts` keeps its "runs ajv in strict mode so a mistyped keyword cannot weaken a schema" case, which is what catches the difference.

**Left to the converter on purpose.** docs/ws2/05:27-29 writes `heightMetres` ≈ `legUpper + legLower + torsoHeight + 2·headRadius` ±10% as "the consistency rule **the converter** enforces", so it is CHRP-001's error to raise, not a pack rule. Roger's numbers already land on the sum exactly (0.4 + 0.4 + 0.6 + 2×0.2 = 1.8 = `heightMetres`), and the schema description cites the rule so a content author is not surprised by a converter failure later.

**Left to CHAR-003 on purpose.** Every slot in Roger's block is `#808080` and his proportions are a generic 1.8 m body. That is shape, not opinion — 06:144-151's orange jersey, sideways cap and `#2C4A7A`-class colour work is CHAR-003's, and it will move these values under the same schema and tests.