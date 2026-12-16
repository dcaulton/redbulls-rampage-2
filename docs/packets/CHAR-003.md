# TASK PACKET: CHAR-003 — Roger named-tier prefab

## Packet ID
CHAR-003

## Workstream
Characters / Models (08:74) — owns `packages/content/json/characters/**`.

## Objective
Fill `char.roger.prefab` with numbers derived from 06:144-151 and nothing else: orangutan arms, sideways cap, orange jersey block, loose limbs, apron kitchen-only, backpack carried. Every value is traceable to a canon line or to the placeholder capsule the record already carries.

## Owned files / paths
- `packages/content/json/characters/roger.json`
- `docs/packets/CHAR-003.md`, `PACKETS.md`

## No-touch files / paths
- `packages/content/schemas/**`, `packages/content/src/**`, `packages/shared/**`, `apps/**`
- `packages/render-three/**`, `tools/**` (incl. `tools/charpipe/**`), `assets/**`
- `packages/content/json/characters/generic_*` (CHAR-004 owns them), `docs/context/**`

## Context docs to read
- Required: `docs/context/02_CHARACTERS.md` (02:44-46 identity, 02:60-70 appearance, 02:523 model stage)
- Required: `docs/context/06_AUDIO_AND_VISUAL_STYLE.md` (06:144-151 Roger, 06:195 silhouette test)
- Required: `docs/context/03_CORE_LOOP.md` (03:32 spawn outfit and carried backpack)
- Also: `docs/context/07_TECH_ARCHITECTURE.md` (07:269-276), `docs/context/09_ACCEPTANCE_AND_RISKS.md` (09:76-78)
- Planning input: `docs/ws2/05_parameter_schema.md` (worked example), `docs/ws2/00_decisions.md`

## Canon references
- 06:144-151 — "orange Bears jersey, black sideways cap, orange jumpsuit underneath, apron only in the kitchen, backpack carried"; silhouette priorities: orangutan arms, sideways cap, orange jersey block, loose limbs
- 02:68 — "Color identity: Orange and black"
- 02:66 — apron only for kitchen work; D-203 keeps it out of the default outfit
- 03:32 — Roger starts with the backpack carried and the default outfit
- 02:523 / 06:195 — the placeholder stays `modelStage: "placeholder"` until the silhouette test passes
- GRND-001 (`apps/web/src/boot.ts`, `packages/physics-rapier/src/backend.ts:25`) — the 1.9 m capsule is the stance; the visual must fit inside it

## Contracts consumed
- `definitions.prefab` as CHAR-002 lands it (closed vocabularies; `additionalProperties: false`)
- `char.roger.stance` (capsule 0.35 m radius / 0.6 m half-height / mass 1.8) as the sizing anchor
- `char.roger.outfits` / `carriedItems` already in the record — the prefab's `attachments` and `outfits` must agree with them, not replace them
- `packages/render-three/src/entity-visuals.ts:63-72` — capsules are measured tip-to-tip, so a 1.9 m visual fills the collider

## Contracts produced or changed
- `char.roger.prefab` becomes the reference named-tier prefab other packets read (designer fixtures, `charpipe` fixtures, silhouette tests).
- No schema change, no shared interface, no new content id.

## Content IDs touched
- `char.roger` only. No new record; no reference from any zone, prop or manifest.

## Deliverable
- One `prefab` block: `tier: "named"`, `rig: "biped_v1"`, 13 proportions, 7 slots, 4 morphs at 0, 3 attachments (cap + backpack visible, apron not), 2 outfits (`default_school`, `kitchen_apron`).
- A packet-table in this doc mapping every number to the 06:144-151 / 03:32 line it comes from.
- No `.glb`, no code, no tool changes.

## Acceptance tests
- **Content validation.** `pnpm content:validate` exits 0, 7 files, 0 errors, same 1 warning; Roger's prefab validates against `definitions.prefab`.
- **Unit (pack, added to `pack.test.ts`).** `proportions.heightMetres` ∈ [1.7, 1.9]; `(armUpper + armLower) ≥ 1.25 × (legUpper + legLower)`; `armRadius ≥ 1.6 × legRadius`; slots include `skin, jersey, jumpsuit, cap, shoe, backpack, apron`; jersey `#E64100`-family orange and cap near-black; `morphs` all 0; apron `visible: false`; `outfits` has exactly one `default` (`default_school`); `animationClips` untouched and still 33.
- **Regression.** `pnpm test` +cases, `pnpm test:integration` 24/4, `eslint .`, typecheck, `pnpm build` chunks unchanged.
- **Manual/smoke: none** — nothing renders yet; the designer (DSGN-001) is where a human looks at it.

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests passing (unchanged)
- [ ] Content validation passes
- [ ] Build passes (chunk set unchanged)
- [ ] Container build passes — n/a
- [ ] Playwright smoke passes — n/a
- [ ] Debug labels added — n/a (record exists, label unchanged)
- [ ] Docs updated (packet + tracker; context docs via CCR-2 only)
- [ ] Smoke screenshot/video — n/a, nothing visible; DSGN-001 will produce the silhouette
- [ ] No-touch paths untouched
- [ ] No new canon invented — every number cites a line; where 06 is silent (exact metres), the value is a proportionally-scaled placeholder and is labelled as such

## Scope budget
1 h. Pure data: one file, one validation run, ~6 assertions.

## Notes / open questions
- **Dependencies.** CHAR-002 (Batch B). Blocks CHRP-002 (needs one real prefab) and RNDR-002.
- **CCR-2** (06: turn the silhouette-token prose into a metres rule the schema can cite) goes in the PR body.
- The silhouette test (06:195) is performed by the designer's SVG (DSGN-001), not by this packet (Q10); `modelStage` stays `placeholder` here — promotion is its own packet (Q11).
- Do not tune the numbers to make the first `charpipe` output "look better"; the builder is deterministic and the designer is where iteration belongs.