# TASK PACKET: CHAR-004 — Generic tier: shared base + variation slots

## Packet ID
CHAR-004

## Workstream
Characters / Models (08:74) — owns `packages/content/json/characters/**`.

## Objective
Two generic record files whose `prefab` is one shared base rig plus a closed variation menu, so 06:189's "generic teachers, hall monitors, VP/principal, students … shared skeletons, low-cost reactions" is data rather than prose.

## Owned files / paths
- `packages/content/json/characters/generic_students.json` (new)
- `packages/content/json/characters/generic_authorities.json` (new)
- `docs/packets/CHAR-004.md`, `PACKETS.md`

## No-touch files / paths
- `packages/content/json/characters/roger.json` (CHAR-003 owns it), every schema, `packages/content/src/**`
- `packages/shared/**`, `apps/**`, `packages/render-three/**`, `tools/**`, `assets/**`, `docs/context/**`

## Context docs to read
- Required: `02_CHARACTERS.md` (02:22-34 roster, 02:60-70 appearance, 02:523 model stage)
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:142-196 named cast and 06:189 generic cast, 06:375-400 budgets incl. 06:394 NPC caps)
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:90)
- Planning input: `docs/ws2/05_parameter_schema.md` (variation block), `docs/ws2/00_decisions.md` (Q6)

## Canon references
- 06:189 — generic cast: teachers, hall monitors, VP/principal, students; shared skeletons, low-cost reactions
- 06:195 — the silhouette test is **named-only**; generic records carry no silhouette promise
- D-201 (02:7) — exactly one `playerCharacter: true` pack-wide; every generic record is `false`
- 02:74-91 — generic cast is a backdrop; no interaction or animation needs are promised for it
- 06:394 — 24 / 16 skinned-NPC caps; one shared asset is how those caps are affordable

## Contracts consumed
- `definitions.prefab` (CHAR-002), `definitions.prefabVariation` in particular
- The `char.` kind row in `@rbr2/content` (`prefix: "char"`, envelope key `characters`, one file may carry several records)
- `tools/content-validate` pack rules, including debug-label uniqueness and the one-player rule

## Contracts produced or changed
- **The generic base becomes a real contract:** every generic record's `proportions` and `slots` must be byte-identical to the shared base, because `CHRP-001` emits one glb per `rig`, never per record. The pack test in this packet is what pins it.
- `variation.maxVariants` becomes the number `RNDR-002` caps material clones with (Q6: one record per role + runtime `variantIndex`).
- No schema change, no shared interface, no new prefix.

## Content IDs touched
- New: `char.generic_student`, `char.generic_teacher`, `char.generic_hall_monitor`, `char.generic_principal`
- Debug labels: `GENERIC_STUDENT`, `GENERIC_TEACHER`, `GENERIC_HALL_MONITOR`, `GENERIC_PRINCIPAL` (pack-wide uniqueness grows to 34)
- No `zone.` / `prop.` / `flag.` / `manifest.json` reference is added; no zone spawns a generic character yet.

## Deliverable
- Two files, four records, each `tier: "generic"`, `playerCharacter: false`, `authority` true only for teacher/hall monitor/principal, `modelStage: "placeholder"`.
- Identical `proportions` + `slots` across all four (the shared base), and a `variation` block each: `heightScaleRange` ⊆ [0.85,1.15], `girthRange` ⊆ [0,0.15], `varySlots` ⊆ declared slots − `skin`, `attachSets` drawn from `{hair}`, `{cap}`, `{cap, backpack}`, `maxVariants` 1..16.
- No `morphs` opinions beyond the shared defaults, no `outfits` (canon gives generics none), no animation clips beyond the shared set, no new identity prose.

## Acceptance tests
- **Content validation.** `pnpm content:validate` → 9 files, 0 errors, 1 warning (`item.bottle_rocket`); `kindCounts` carries `char: 5`.
- **Unit (pack).** Four generic records exist with distinct ids and labels; their `proportions` and `slots` arrays are deep-equal across records; `varySlots` ⊆ slots − `skin`; `attachSets` ⊆ declared attachment pieces; `maxVariants` ∈ [1,16]; none sets `playerCharacter`; the one-player rule still finds exactly one claimant (Roger).
- **Regression.** `pnpm test` +cases, `pnpm test:integration` 24/4, `eslint .`, typecheck, `build` chunks unchanged.
- **Manual/smoke: none** — nothing renders and no zone spawns a generic yet.

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests passing (unchanged)
- [ ] Content validation passes (9 files, 0 errors)
- [ ] Build passes (chunk set unchanged)
- [ ] Container build passes — n/a
- [ ] Playwright smoke passes — n/a
- [ ] Debug labels added — four new labels, format and uniqueness asserted
- [ ] Docs updated (packet + tracker; context docs via CCR-2)
- [ ] Smoke screenshot/video — n/a
- [ ] No-touch paths untouched
- [ ] No new canon invented — `role` restates 06:189; ages stay absent; no streets or names are invented

## Scope budget
1.5 h. Two data files, ~8 assertions.

## Notes / open questions
- **Dependencies.** CHAR-002 (Batch B). Feeds CHRP-002 (generic glb) and CHRP-003.
- **CCR-2** (06: name the generic variant menu — `heightScaleRange`, `girthRange`, `varySlots`, `attachSets`, `maxVariants`) goes in the PR body. **XWR-1** (`variantIndex` in the renderer state channel) is filed, not applied.
- Two files, not seven per-character files: 07:269-276 lists `generic_authorities.json` and `generic_students.json` as *file* names, and one shared base is cheaper to validate.
- The shared base is a **proportion + slot** identity, not a look: per-variant colour is runtime, so do not bake six palettes into the record.