# 02 — Foundation specs

## `CHAR-002` — Prefab parameter schema v1 + `prefab` block on the character record

**Objective.** Make the visual-parameter contract real: an optional `prefab` object on every `char.*` record, with
a draft-07 definition inside `char.schema.json`, so agents can emit character look as JSON, the existing validator
checks it, and `charpipe`/the designer validate against the same shape.

**Owned paths.**
- `packages/content/schemas/char.schema.json` — **borrowed from WS7** (same mechanism/sign-off as CHAR-001); add
  `"prefab": {"$ref": "#/definitions/prefab"}` plus definitions `prefab`, `prefabProportions`, `prefabSlot`,
  `prefabAttachment`, `prefabOutfit`, `prefabVariation`. `additionalProperties: false` everywhere.
- `packages/content/json/characters/roger.json` — a minimal, canon-neutral `prefab`, purely to prove the shape
  end-to-end. Visual opinions belong to `CHAR-003`.
- `tools/content-validate/src/schemas.test.ts`, `tools/content-validate/src/pack.test.ts` — new cases only.
- `docs/packets/CHAR-002.md`, `PACKETS.md`.

**No-touch paths.** `packages/content/src/**` (kind, prefix and `char.schema.json` row unchanged — no registry
change, no 6th schema), `packages/shared/**`, `apps/**`, `packages/render-three/**`, `tools/asset-manifest/**`,
the other six schemas, `packages/content/json/{zones,props,world_flags,pranks,cutscenes}/**`, `assets/**`,
`docs/context/**`.

**Acceptance.**
- `char.schema.json` loads; `$id` still `rbr2://content/schema/char`; `CONTENT_SCHEMA_FILES` still 5.
- Backwards compat: a bare 11-required-field record with no `prefab` still validates.
- Accepts Roger with a full `prefab` (named tier).
- Rejects: unknown key inside `prefab`; `tier` not `named|generic`; `rig` not `biped_v1`; `version` ≠ 1;
  `proportions` missing a key or ≤ 0; slot `name` outside the closed set; duplicate slot; colour not `#RRGGBB`;
  morph key outside `{squash, stretch, blink, mouth_open}`; morph value outside [0,1]; `attachment.piece` outside
  the closed set; `named` without `attachments` or without a `default` outfit; `generic` without `variation`;
  `named` carrying `variation`; `generic` without a `skin` slot.
- `pnpm content:validate` → 7 files, 0 errors, the same 1 warning (`item.bottle_rocket`); no "no content schema
  registered" warning.
- Deltas: `schemas.test.ts` +14..20, `pack.test.ts` +2; `test`, `test:integration` (24), `lint`, `typecheck`
  (15 projects + root) and `build` chunk set unchanged.

**Dependencies.** None. Blocks 2,3,4,5,6.

**Requests.** CCR-1 (07: record the `prefab` block and who validates it), CCR-3 (02: `Model stage` sibling column
`Prefab tier`), plus the borrowed-path sign-off in the PR body.

---

## `CHAR-003` — Roger named-tier prefab

**Objective.** Fill `char.roger.prefab` with numbers derived from 06:144-151 and nothing else: orangutan arms,
sideways cap, orange jersey block, loose limbs, apron kitchen-only, backpack carried.

**Owned paths.** `packages/content/json/characters/roger.json`, `docs/packets/CHAR-003.md`, `PACKETS.md`.

**No-touch paths.** `packages/content/schemas/**`, `packages/content/src/**`, `packages/shared/**`, `apps/**`,
`packages/render-three/**`, `tools/**`, `assets/**`, `docs/context/**`.

**Acceptance.**
- `prefab` validates; `tier: "named"`, `rig: "biped_v1"`.
- `proportions.heightMetres` ∈ [1.7, 1.9] — inside the 1.9 m placeholder capsule (`stance`), so visual and
  collider agree (`entity-visuals.ts:63-72` measures capsules tip-to-tip).
- Readability is structural, not prose: `(armUpper + armLower) ≥ 1.25 × (legUpper + legLower)` and
  `armRadius ≥ 1.6 × legRadius` for "orangutan arms / loose limbs".
- Slots: `skin`, `jersey`, `jumpsuit`, `cap`, `shoe`, `backpack`, `apron`; jersey orange, cap near-black; each
  slot's schema `description` cites its 06 line.
- `morphs`: all four keys at `0`.
- `attachments`: `cap` (visible), `backpack` (visible), `apron` (**not** visible) — 02:66/03:32.
- `outfits`: `default_school` (`default`) and `kitchen_apron` (`kitchen`).
- `animationClips` untouched; `modelStage` stays `placeholder`, with a schema note that promotion needs 06:195's
  silhouette test.
- A packet-table maps every number to a 06 line; `pnpm content:validate` exits 0 with the same warning set; no
  `.glb` in this packet.

**Dependencies.** `CHAR-002`.

**Requests.** CCR-2 (silhouette tokens → metres rule).

---

## `CHAR-004` — Generic tier: shared base + variation slots

**Objective.** Two generic record files whose `prefab` is one shared base rig plus a closed variation menu, so
06:189's "generic teachers, hall monitors, VP/principal, students … shared skeletons, low-cost reactions" is data.

**Owned paths.** `packages/content/json/characters/generic_students.json`,
`packages/content/json/characters/generic_authorities.json`, `docs/packets/CHAR-004.md`, `PACKETS.md`.

**No-touch paths.** `characters/roger.json`, all schemas, `packages/content/src/**`, `packages/shared/**`, `apps/**`,
`packages/render-three/**`, `tools/**`, `assets/**`, `docs/context/**`.

**Acceptance.**
- Records: `char.generic_student`, `char.generic_teacher`, `char.generic_hall_monitor`, `char.generic_principal`
  (06:189's four), each `tier: "generic"`, `playerCharacter: false`, distinct `debugLabel`.
- Every generic record's `proportions` and `slots` are **identical** (the shared base); all difference lives in
  `variation`. Tests pin this, because `CHRP-001` emits one glb per `rig`, not per record.
- `variation`: `heightScaleRange` ⊆ [0.85,1.15]; `girthRange` ⊆ [0,0.15] m; `varySlots` ⊆ slots minus `skin`;
  `attachSets` drawn from `{hair, cap, backpack}`.
- No `morphs` opinion beyond the shared defaults; no `outfits` (canon gives generics none).
- No new identity prose: `role` restates 06:189; ages stay absent.
- `pnpm content:validate` → 9 files, 0 errors, 1 warning; debug-label uniqueness grows to 34.

**Dependencies.** `CHAR-002`.

**Requests.** CCR-2 (name the generic variant menu in 06), `variantIndex` in the renderer state channel (delivered by
`ARCH-003`, W2-0).
