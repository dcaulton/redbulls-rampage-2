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
- [ ] Lint passes (`eslint .` clean)
- [ ] Typecheck passes (`pnpm -r typecheck` + `pnpm typecheck:root`)
- [ ] Unit tests added and passing (`renderer.test.ts` new)
- [ ] Integration tests passing (24, unchanged)
- [ ] Content validation passes (`pnpm content:validate` unchanged)
- [ ] Build passes (chunk set unchanged — types only)
- [ ] Container build passes — n/a, no `deploy/**`
- [ ] Playwright smoke passes — n/a, no boot/render/gameplay change
- [ ] Debug labels added — n/a, no new record or interactable
- [ ] Docs updated (this packet + `PACKETS.md`; `docs/context/**` via CCR addendum only)
- [ ] Smoke screenshot/video attached — n/a, nothing visible; the PR body carries the contract literals
- [ ] No-touch paths untouched (`packages/render-three/**`, `apps/**`, `packages/content/**`, `tools/**`, `assets/**`, `packages/shared/src/events.ts` unchanged in `git status`)
- [ ] No new canon invented — every name is transcribed from `05_parameter_schema.md` and 06/02
- [ ] Human approval recorded — this packet is the D-811 approval; the PR is not self-merged

## Scope budget
1 h: three tuples, four types, one field, two helpers, one test file. If the tests start wanting to exercise renderer behaviour, stop — that is RNDR-002's job and this packet only pins the shape.

## Notes / open questions
- **Dependencies: none.** Start any time. It unblocks RNDR-002 (Wave 2, W2-9) and DSGN-002's preview data path, and it is deliberately *not* on the CHAR-002 critical path — nothing validates against a TypeScript union. If it lands after RNDR-002, nothing breaks, because the field is optional.
- **This closes XWR-1.** CHAR-002's, CHAR-004's and RNDR-002's XWR-1 rows all ask for this field; the PR body lists all three so they stop being open items.
- **Vocabulary duplication is intentional and single-sourced inside `shared`.** `CHARACTER_SLOT_NAMES` is the one list and the union derives from it. The same nine names exist as an enum in `char.schema.json` because a JSON Schema cannot import TypeScript; drift is caught by CHRP-002's converter tests (reject a name the union accepts but the schema doesn't), never by a cross-package import — `shared` imports nothing internal.
- **`variantIndex` is not a tint.** Per Q6 a generic role is one record; the appearance menu lives in `prefab.variation` and `maxVariants` bounds the renderer's clones. No palette or `variantWeights` field may grow here without another architecture packet.
- **No `DEFAULT_VISUAL_STATE` module constant.** Omission *is* the default; a shared mutable default object would let a consumer mutate state owned by nobody.
- **CCR-1 addendum** (07 renderer section): record that `RenderEntity` carries an optional presentation-only `visualState`, that `slots` wins over `color` for mesh entities, and that morph/attachment/outfit state is render-side only. **CCR-2 addendum** (06 rig vocabulary block): the slot/piece/morph names now have a TypeScript home in `@rbr2/shared` — the "canonical home before a second consumer mints its own" answer.

