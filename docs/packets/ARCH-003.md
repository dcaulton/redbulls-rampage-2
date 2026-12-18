# TASK PACKET: ARCH-003 — `RenderEntity.visualState`: the shared channel for character look

## Packet ID
ARCH-003

## Workstream
Architecture / App Boot (08:70 — owns `packages/shared/**`, CI config, workspace files). This packet **is** the XWR-1 that CHAR-002, CHAR-004 and RNDR-002 filed: `packages/shared/**` may only change under an architecture packet with human approval (08:84, D-811), and this is that packet. No other workstream's file is written.

## Objective
Add one optional, additive field to `RenderEntity` so a character's *presentation* — morph influences, visible attachment pieces, per-slot tint, generic variant index — can travel from content/game code to the renderer without either side reaching into the other's objects. Today a character can only be described by `primitive`, `transform`, `color` and `debugLabel` (`packages/shared/src/renderer.ts:36-45`), so morphs, outfits and per-slot materials cannot be driven at all, and `RenderEntity.color` collapses a nine-slot character into one tint.

## Owned files / paths
- `packages/shared/src/renderer.ts` — the new types plus one optional field on `RenderEntity`. Nothing existing is removed, renamed or retyped.
- `packages/shared/src/renderer.test.ts` — **new** (the package has `ids.test.ts` and `physics.test.ts` as its pattern: vitest, `describe`/`it`/`expect`, value-level assertions).
- `packages/shared/src/index.ts` — only if the barrel needs a line; it already does `export * from "./renderer.ts"` (`index.ts:18`), so most likely **no change**, and no line may be added "for tidiness".
- `docs/packets/ARCH-003.md`, `PACKETS.md`.

## No-touch files / paths
- `packages/shared/src/{ids,events,geometry,physics,audio,input,cutscene,save,boot}.ts` — untouched; no new content prefix, event or id brand.
- `packages/render-three/**` — consumes this contract in RNDR-002; not edited here, not even to make the type fit.
- `packages/game-core/**`, `packages/physics-rapier/**`, `packages/content/**`, `apps/**`, `packages/testing/**`, `packages/ui/**`, `packages/audio/**`, `packages/cutscene/**`, `packages/input/**`
- `tools/**`, root `package.json` / `tsconfig*.json` / `eslint.config.js`, `.github/**`, `assets/**`, `docs/context/**`

## Context docs to read
- Required: `07_TECH_ARCHITECTURE.md` (07:162-198 the `IRenderer` / `RenderEntity` contract and its four rules).
- Required: `08_AGENT_WORKFLOW.md` (08:70 Architecture owns `shared/**`; 08:82 overlap rule; 08:84 and D-811/D-813 shared-interface rule; 08:417 architecture-approval trigger; 08:90 scope budget).
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:104 flat colours and simple materials, 06:144-151 Roger, 06:189 the generic cast, 06:195 the silhouette test, 06:375-400 budgets including the 24/16 NPC caps).
- Required: `02_CHARACTERS.md` (02:60-70 appearance, 02:523 model stage).
- Planning input: `docs/ws2/00_decisions.md` (Q5, Q6, Q10), `docs/ws2/05_parameter_schema.md`, `docs/ws2/07_mobile_risks_crs.md` (the XWR-1 row).

## Canon references
- **07:192-197** — "Render entities are described by shared render descriptors, not Three.js classes"; "Renderer owns quality-tier degradation … but must not change gameplay". A presentation-only state object is exactly that split.
- **06:104** — "flat colours, simple materials": a per-slot tint is a `baseColorFactor`, not a texture. The default look is `ENTITY_MATERIAL_STYLE = { roughness: 0.85, metalness: 0 }` (`packages/render-three/src/entity-visuals.ts:40`), which the schema's optional roughness/metalness may override per slot.
- **06:195** — the black-silhouette readability test; `attachments` is what makes "cap on, apron off" testable rather than prose.
- **02:66 / 03:32 + D-203** — apron only in the kitchen, backpack carried; outfit pieces are a runtime visibility fact, not baked geometry.
- **06:189 + Q6** — the generic cast shares one base; `variantIndex` is the runtime handle into it, not an identity.
- **D-412 / 04:18** — ragdoll is a physics fact, never a render state; `visualState` carries no pose.

## Contracts consumed
- `packages/shared/src/ids.ts` — `EntityId` as-is; nothing added.
- `packages/shared/src/geometry.ts` — `Transform` / `Vector3` as-is.
- The closed vocabularies from `docs/ws2/05_parameter_schema.md`: nine slot names, four attachment pieces, four morph names. They are re-stated in TypeScript because the renderer must type-check without importing a JSON Schema; the schema remains `packages/content/schemas/char.schema.json` (CHAR-002).
- `ENTITY_MATERIAL_STYLE` as the documented default the renderer applies when no override is given (a value, never imported into `shared`).

## Contracts produced or changed
- **`RenderEntity.visualState?: CharacterVisualState`** — one optional field; every existing caller compiles and behaves identically (`apps/web/src/renderer-setup.ts:75`, `packages/render-three/src/render-three.ts:388`, `packages/testing/src/mock-renderer.ts:85` all build `RenderEntity` literals and may omit it).
- New exported names, all additive, each derived from one `as const` tuple so each vocabulary has a single list:

```ts
export const CHARACTER_SLOT_NAMES = ["skin","hair","eye","jersey","jumpsuit","cap","shoe","apron","backpack"] as const;
export type CharacterSlotName = (typeof CHARACTER_SLOT_NAMES)[number];

export const CHARACTER_ATTACHMENT_PIECES = ["cap","hair","apron","backpack"] as const;
export type CharacterAttachmentPiece = (typeof CHARACTER_ATTACHMENT_PIECES)[number];

export const CHARACTER_MORPH_TARGETS = ["squash","stretch","blink","mouth_open"] as const;
export type CharacterMorphTarget = (typeof CHARACTER_MORPH_TARGETS)[number];

export interface CharacterVisualState {
  /** 0..1 per target; an omitted target keeps the binder's initial weight. */
  readonly morphs?: Partial<Record<CharacterMorphTarget, number>>;
  /** Replaces the visible set; omitted keeps `binder.attachments[].defaultVisible`. `[]` is legal. */
  readonly attachments?: readonly CharacterAttachmentPiece[];
  /** 0xRRGGBB per slot; omitted keeps the binder's authored colour. Wins over `RenderEntity.color`. */
  readonly slots?: Partial<Record<CharacterSlotName, number>>;
  /** 0..maxVariants-1; informational, bounds come from the pack's `variation` block. */
  readonly variantIndex?: number;
}

export function isCharacterSlotName(value: string): value is CharacterSlotName;
export function clampMorphInfluence(value: number): number; // NaN -> 0, clamped to [0,1]
```

- **Semantics fixed here, implemented by consumers** — this *is* the contract:
  1. `visualState` is **presentation only**. No consumer writes back into it and no gameplay system reads look from it.
  2. It is meaningful for `kind: "mesh"` only; for `box`/`sphere`/`capsule` it is ignored, never an error (the placeholder capsule must keep rendering).
  3. `slots` wins per slot over `RenderEntity.color`, which stays the coarse tint for primitives. A slot not named in `slots` falls back to the binder colour, **never** to `color`.
  4. `attachments` is a **replace**, not a delta; `[]` means "nothing worn" and is legal (`kitchen` -> apron only).
  5. `morphs` values are clamped by the consumer; the helper exists so renderer and designer clamp identically.
  6. `variantIndex` carries no look of its own in v1 — it is the handle RNDR-002 uses to pick a bounded material-clone set.
- **No event, id brand, content prefix or `GameEventMap` entry is added.** `packages/shared/src/events.ts` is untouched.
- **`IRenderer` is unchanged** — `createOrUpdateEntity(entity)` already receives the whole descriptor; no new method, no signature move.


## Content IDs touched
None. No `char.*`, `zone.*`, `prop.*` or `flag.*` record is read or written; the packet is TypeScript types plus tests.

## Deliverable
- `renderer.ts`: the three `as const` vocabularies, their derived unions, `CharacterVisualState`, `isCharacterSlotName`, `clampMorphInfluence`, and `visualState?: CharacterVisualState` on `RenderEntity` — every new member doc-commented with its 07:192-197 / 06:104 / 06:195 citation, like the fields already there.
- `renderer.test.ts` (**new**, ~10-14 cases): the three vocabularies equal the documented lists in order; `CharacterSlotName` rejects `"cape"`; `clampMorphInfluence(-1) -> 0`, `(2) -> 1`, `(NaN) -> 0`, `(0.5) -> 0.5`; a `RenderEntity` literal **without** `visualState` typechecks and round-trips through `JSON` unchanged; one **with** every `visualState` field typechecks and round-trips unchanged; `attachments: []` is legal and distinct from omission; a full nine-slot `slots` literal compiles without casting.
- One `PACKETS.md` row; this packet file.
- **Explicitly not delivered:** any renderer implementation (RNDR-002), any designer binding (DSGN-002), any pack rule, any doc edit (CCR addendum only).

## Acceptance tests
- **Unit (`packages/shared/src/renderer.test.ts`, new).** Every case above; record the measured `pnpm test` delta, do not invent it.
- **Compile-time.** `pnpm -r typecheck` (15 projects) and `pnpm typecheck:root` (strict, `tsconfig.tests.json`) pass; the type must be usable from a fresh package without importing `@rbr2/content`.
- **Regression.** `pnpm test` (baseline + new file), `pnpm test:integration` 24/4 unchanged, `eslint .` clean, `pnpm content:validate` 0 errors / same warnings, and `pnpm build` chunk set byte-identical (`rapier-*.js` 4,336.73 kB + app 797.75 kB) — `shared` is types-only, nothing may appear in the bundle.
- **Consumer smoke: none by design.** No caller sets `visualState` yet, so nothing visible changes; the PR body carries the two literals (with / without) and names RNDR-002 as the first consumer.

## Definition of done checklist

Measured on `task/ARCH-003-render-entity-visual-state`, branched from `main` at
`b9bd011` (RNDR-002's merge). Full numbers and the three findings are in
**Verification on the branch** at the foot of this file.

- [x] Lint passes (`eslint .` clean — exit 0, no warnings)
- [x] Typecheck passes (every project in `pnpm -r typecheck` reported `Done`, then
      `tsconfig.tests.json` ran clean; 0 `error TS` lines across the whole run. The
      new test file is inside `packages/shared/tsconfig.json`'s `src/**/*.ts`, so
      its `@ts-expect-error` pins are typechecked, not decorative)
- [x] Unit tests added and passing — `renderer.test.ts` is new: **17 cases, 17
      passing**; `pnpm test` moved 46 files / 1050 tests → **47 / 1067**
- [x] Integration tests passing — **39 tests / 6 files**, unchanged (the packet's
      "24, unchanged" predates SMOKE-001; see finding F-1)
- [x] Content validation passes — `pnpm content:validate` exits 0 at **12 files /
      316 records / 0 errors / 13 warnings**, byte-for-byte the CHRP-003 row's
      counts and the same ledgered 13
- [x] Build passes — and the point of this packet held: the chunk set is
      **byte-identical to `main`**, same content hashes (`rapier-tMBXwmGl.js`
      4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js`
      47.05 kB, `index-DsvRwXOX.css` 1.21 kB, 78 modules). `shared` stayed
      types-only; the two new runtime helpers are imported by nothing and appear
      nowhere in the bundle. The packet's "797.75 kB" baseline predates UI-001,
      CUT-001 and RNDR-002 (F-1)
- [ ] Container build passes — n/a, no `deploy/**` change (not run)
- [x] Playwright smoke passes — **not n/a in the end, it was run: 7/7 green**
- [ ] Debug labels added — n/a, no new record or interactable
- [x] Docs updated (this packet + `PACKETS.md`; CCR-1 / CCR-2 addenda are in the PR body)
- [ ] Smoke screenshot/video attached — n/a, nothing visible changes; the PR body
      carries the two contract literals (with / without `visualState`)
- [x] No-touch paths untouched — the **code** diff is exactly two paths, both
      `packages/shared/src/` (`renderer.ts` modified, `renderer.test.ts` new); the commit
      adds only this file and `PACKETS.md`, nothing else.
      `packages/render-three/**`, `apps/**`, `packages/content/**`, `tools/**`,
      `assets/**` and `packages/shared/src/events.ts` are unmodified
- [x] No new canon invented — all three vocabularies transcribed name-by-name and
      order-by-order from `docs/ws2/05_parameter_schema.md` and
      `char.schema.json` (F-3 records where the third and fourth copies live)
- [ ] Human approval recorded — the human chose this packet over DSGN-001 and
      CHRP-004 and approved writing `packages/shared/**` (D-811) before work
      started; the box stays open until they approve the PR, because this packet
      is the one in Wave 2 that must not be self-merged


### Landing state

Work sits on `task/ARCH-003-render-entity-visual-state` (base `b9bd011`), **pushed to `origin`**, and is open
against `main` as **PR #27** — <https://github.com/dcaulton/redbulls-rampage-2/pull/27>. The code diff is the two
`packages/shared/src/` paths listed above; the rest of the branch is this file and `PACKETS.md`.

The first attempt to open it returned 403 *Resource not accessible by personal access token*: the credential stored
on this machine (`credential.helper=store`, a fine-grained PAT) could read the repo and push branches, but had no
*Pull requests: write* permission. Granting that scope resolved it, and `gh` is not installed here, so the PR was
created against the REST API directly.

The GitHub API reports **no check runs** for this branch's head — the repo runs no CI on task branches, so the gate
rows above are the evidence trail, not a green tick on the PR.

**Do not self-merge.** Human approval is required (D-811); the DoD box above stays open until the PR is approved.

## Scope budget
1 h: three tuples, four types, one field, two helpers, one test file. If the tests start wanting to exercise renderer behaviour, stop — that is RNDR-002's job and this packet only pins the shape.

## Notes / open questions
- **Dependencies: none.** Start any time. It unblocks RNDR-002 (Wave 2, W2-9) and DSGN-002's preview data path, and it is deliberately *not* on the CHAR-002 critical path — nothing validates against a TypeScript union. If it lands after RNDR-002, nothing breaks, because the field is optional.
- **This closes XWR-1.** CHAR-002's, CHAR-004's and RNDR-002's XWR-1 rows all ask for this field; the PR body lists all three so they stop being open items.
- **Vocabulary duplication is intentional and single-sourced inside `shared`.** `CHARACTER_SLOT_NAMES` is the one list and the union derives from it. The same nine names exist as an enum in `char.schema.json` because a JSON Schema cannot import TypeScript; drift is caught by CHRP-002's converter tests (reject a name the union accepts but the schema doesn't), never by a cross-package import — `shared` imports nothing internal.
- **`variantIndex` is not a tint.** Per Q6 a generic role is one record; the appearance menu lives in `prefab.variation` and `maxVariants` bounds the renderer's clones. No palette or `variantWeights` field may grow here without another architecture packet.
- **No `DEFAULT_VISUAL_STATE` module constant.** Omission *is* the default; a shared mutable default object would let a consumer mutate state owned by nobody.
- **CCR-1 addendum** (07 renderer section): record that `RenderEntity` carries an optional presentation-only `visualState`, that `slots` wins over `color` for mesh entities, and that morph/attachment/outfit state is render-side only. **CCR-2 addendum** (06 rig vocabulary block): the slot/piece/morph names now have a TypeScript home in `@rbr2/shared` — the "canonical home before a second consumer mints its own" answer.

## Verification on the branch

All measured on `task/ARCH-003-render-entity-visual-state` from `main` at `b9bd011`.

| Gate | Result |
| --- | --- |
| `pnpm lint` | pass — exit 0, `eslint .` silent |
| `pnpm typecheck` | pass — every workspace project `Done`, then `tsconfig.tests.json` clean; 0 `error TS` |
| `pnpm test` | pass — **47 files / 1067 tests** (`main`: 46 / 1050). The +1 file / +17 tests is exactly `packages/shared/src/renderer.test.ts` |
| `pnpm test:integration` | pass — **6 files / 39 tests**, unchanged |
| `pnpm content:validate` | pass — **12 files, 316 records, 0 errors, 13 warnings**, `kinds — chars: 5, cutscene: 1, flag: 1, pranks: 2, props: 26, zones: 2`, 7 schemas — identical to the CHRP-003 row |
| `pnpm assets:validate` | pass — 1 manifest, 2 entries, 0/0 |
| `pnpm build` | pass — chunk set **byte-identical to the RNDR-002 baseline** recorded in `docs/packets/RNDR-002.md` (= `main` here, `b9bd011`): `rapier-tMBXwmGl.js` 4,336.73 kB, `index-BYwpi_4x.js` 831.84 kB, `gltf-loader-BDh1kgPu.js` 47.05 kB, `index-DsvRwXOX.css` 1.21 kB, 78 modules, same chunk-size warning only. Re-run after this file's final edits: same hashes |
| `pnpm test:e2e` | pass — **7/7, run twice (7.8 s, then 8.2 s after the final edits)**, one worker. The packet marks this n/a; it was run anyway, because a contract the renderer will consume is worth proving boot still survives it |
| `pnpm docker:build` | not run — no `deploy/**` change |

`git status --short` at the end is two lines: ` M packages/shared/src/renderer.ts` (+119 −1) and
`?? packages/shared/src/renderer.test.ts` (238 lines). The single deletion is the one-line
`/** Hex color, 0xRRGGBB. */` comment growing the precedence note that `slots` wins over `color`;
no field, name or type was removed.

**The byte-identical build is the acceptance test this packet actually needed.** `shared` is in
every package's import graph, so a runtime change here would move `index-*.js`; identical hashes
across all four chunks say the new helpers tree-shook away and nothing shipped to the browser.

### F-1 — the packet's own acceptance numbers had gone stale while it sat queued

Three of them, the same failure mode CHAR-002 and CHAR-003 recorded: `pnpm test:integration` "24,
unchanged" is 39 tests over 6 files (SMOKE-001's baseline), the build criterion "app 797.75 kB" is
now 831.84 kB plus a 47.05 kB `gltf-loader` chunk that did not exist when this packet was written
(UI-001's HUD and CUT-001's cutscene, then RNDR-002's dynamic `import("./gltf-loader")`), and
"content unchanged" silently means 12 files / 316 records / 13 warnings rather than CONTENT-001's
4 files and 1 warning. Each was reconciled against the merged row that moved it, not re-worded, and
the table above is the current truth.

### F-2 — this packet was supposed to land *before* RNDR-002, and the drift already happened

`docs/ws2/01_sequence.md` Batch E gates RNDR-002 on "the ARCH-003 shared-interface field
(`RenderEntity.visualState`, W2-0)". ARCH-003 was never claimed, RNDR-002 merged anyway (PR #26),
and its code documented the field as though it existed: `packages/render-three/src/entity-visuals.ts:276`
names "`RenderEntity.visualState` (`slots`)" as the only thing able to say *which* part of a
character to tint, and `gltf-character.ts:25` explains that the package declines to bind character
entities to per-instance look "because the shared channel for character look
(`RenderEntity.visualState`) is" another packet's. Both comments pointed at a type that was not in
the repo. This packet lands exactly what they describe — after the consumer, which this packet's own
Notes allow ("If it lands after RNDR-002, nothing breaks, because the field is optional"). RNDR-002 expected
exactly that: its Notes record XWR-1 as "written as `ARCH-003` (W2-0)" and say it "pins the binder's initial
weights and default attachment visibility so nothing is lost if the field lands late"
(`docs/packets/RNDR-002.md`). So the drift cost nothing at runtime — what it left behind is a comment trail that
names a type readers could not find, now repaired by this PR.

What that leaves unpaid, deliberately: `render-three` still keeps binder-shaped types of its own for
morphs and attachments, and `tools/charpipe` keeps `ATTACH_PIECES` / `SLOT_NAMES` / `SOCKET_NAMES`
(`tools/charpipe/src/builder.ts:76-95`). Collapsing them onto `@rbr2/shared` means editing
`packages/render-three/**` and `tools/**`, both no-touch here ("not even to make the type fit").
**Follow-up for the Renderer and Characters workstreams:** have `render-three` read
`RenderEntity.visualState` and take its slot/morph/piece names from `@rbr2/shared`, and have
`charpipe` import the shared tuples instead of restating them.

### F-3 — "drift is caught by the converter tests" is only half true

The Notes claim the schema enum and the TypeScript tuples stay honest through CHRP-002's converter
tests. They do not: `charpipe` validates records against `char.schema.json`, so this file adds a
**third** copy of each vocabulary (`char.schema.json:274` slots, `:323` pieces, `:309-312` morphs;
the charpipe lists; now `@rbr2/shared`). Nothing in CI compares `@rbr2/shared`'s tuples to either of
them, so `shared` could gain a tenth slot name tomorrow and every gate would stay green. All three
vocabularies were checked by hand at authoring time, name-by-name and in order, against
`docs/ws2/05_parameter_schema.md` and the schema, and `renderer.test.ts` pins them as sequences
rather than sets so a future edit on this side is loud. The cheap fix lives outside this packet's
paths: a `tools/charpipe` test importing `@rbr2/shared` and asserting its `SLOT_NAMES` equals
`CHARACTER_SLOT_NAMES` — legal in that direction (`tools/**` may import the contract package), where
`shared` reading the schema would break the leaf-package rule.

Enumerated so the follow-up does not over-collapse: `char.schema.json:274` (`prefabSlotName`, 9) and
`builder.ts:81-91` (`SLOT_NAMES`, 9) are the same vocabulary and should import the shared tuple.
`char.schema.json:387-393` (`varySlots`, 8) is **not** — it is a deliberate subset that drops `skin` because the shared
base keeps one skin and every varying slot costs RNDR-002 a material clone, so whoever "tidies" it into
`CHARACTER_SLOT_NAMES` silently widens every record's clone budget. Same trap on the pieces: `:323` (4) and
`builder.ts:76` (`ATTACH_PIECES`, 4) match, while `builder.ts:94` (`SOCKET_NAMES`, 3) is a *different* axis — where a
piece mounts — with no shared counterpart and no business gaining one, and `builder.ts:104-109` (`MORPH_TARGETS`)
carries part and index alongside the name, which is exactly the mapping `CharacterVisualState.morphs` refuses to
restate. Naming all of this here because "collapse the duplication" read against the wrong four lists would be a
content-behaviour change wearing a tidy-up costume.

### What consumers get, and what none of them do yet

No caller sets `visualState` on `main` or on this branch — the honest state, and the reason nothing
visible changes and no screenshot exists. The contract is ready for RNDR-002's successor: apply
`slots` over the binder's authored colour per slot (an unnamed slot keeps the binder colour and
never falls back to `RenderEntity.color`), treat `attachments` as a replace in which `[]` means
"wears nothing", clamp every influence through `clampMorphInfluence`, and ignore the whole field on
`box` / `sphere` / `capsule` instead of erroring. `variantIndex` stays informational until a pack's
`variation.maxVariants` bounds a material-clone set.



