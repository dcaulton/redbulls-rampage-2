# 05 — Parameter schema sketch (`prefab`)

First cut, to be authored inside `char.schema.json` as `definitions.prefab` by `CHAR-002`. Every set that is
"closed" below has no escape hatch on purpose: a closed vocabulary is what makes a shared generic base and a
deterministic glb possible.

## Field list

| Field | Type / bounds | Named | Generic | Notes |
| --- | --- | --- | --- | --- |
| `version` | const `1` | ✓ | ✓ | bump only with a migration |
| `tier` | enum `named`\|`generic` | ✓ | ✓ | drive eligibility, not art |
| `rig` | const `biped_v1` | ✓ | ✓ | one part hierarchy for the whole game |
| `proportions` | object, all keys | ✓ | ✓ | metres, body space; generic entries must be identical across records |
| `slots` | array ≥1, unique `name` | ✓ | ✓ | must contain `skin` |
| `morphs` | object, 4 keys | ✓ (all 4) | — (defaults) | `squash`, `stretch`, `blink`, `mouth_open`, each 0..1 |
| `attachments` | array | ✓ ≥1 | ✓ (catalog, all `visible:false`) | cap / hair / apron / backpack |
| `outfits` | array | ✓ ≥1 incl. one `default` | forbidden | piece subsets per context |
| `variation` | object | forbidden | ✓ | the generic menu |

## `proportions` keys (all required, all `number`, all > 0 unless noted)

`heightMetres`, `shoulderWidthMetres`, `hipWidthMetres`, `torsoHeightMetres`, `torsoDepthMetres`,
`headRadiusMetres`, `armUpperMetres`, `armLowerMetres`, `armRadiusMetres`, `legUpperMetres`, `legLowerMetres`,
`legRadiusMetres`, `footLengthMetres`, `bellyMetres` (≥ 0 — 0 is a legal flat constitution).

Consistency rule the converter enforces: `heightMetres` must fall inside
`legUpper + legLower + torsoHeight + 2·headRadius` ±10%, and outside that window is an error rather than a silent
re-scale. (`torsoDepth` is front-back depth only; it feeds the torso box, not the height sum.)

Note: 14 keys, not 13. `torsoHeightMetres` is required because the rigid `torso` node in CHRP-001 is a box
that needs a height; the earlier draft's height rule leaned on depth by mistake.

## Closed vocabularies

- `slots[].name`: `skin`, `hair`, `eye`, `jersey`, `jumpsuit`, `cap`, `shoe`, `apron`, `backpack`.
- `slots[].color`: `^#[0-9A-Fa-f]{6}$`. Optional `roughness`, `metalness` ∈ [0,1]; defaults come from
  `ENTITY_MATERIAL_STYLE` (0.85 / 0) so the look matches today's primitives.
- `attachments[].piece`: `cap`, `hair`, `apron`, `backpack`; `part`: `head`, `torso`; `socket`: `top`, `back`,
  `front`; `slot`: one declared slot name; `visible`: boolean.
- `outfits[].name`: `^[a-z][a-z0-9_]*$`; `wornWhen`: `default` | `kitchen` (02:66).
- `morphs`: exactly `squash`, `stretch` (target `torso`), `blink`, `mouth_open` (target `head`). Adding a fifth morph
  is a post-v1 change (§07 Q5).

## `variation` (generic only)

```json
"variation": {
  "heightScaleRange": [0.85, 1.15],
  "girthRange": [0, 0.15],
  "varySlots": ["jersey", "jumpsuit", "shoe"],
  "attachSets": [["hair"], ["cap"], ["cap", "backpack"]],
  "maxVariants": 6
}
```

`varySlots` must be a subset of declared slots minus `skin`; `attachSets` may only reference declared attachment
pieces; `maxVariants` (1..16) is what `RNDR-002` uses to cap distinct material clones.

## Tier matrix (what `CHAR-002` must enforce)

| Rule | named | generic |
| --- | --- | --- |
| own `proportions` | unique per record | shared base, identical across records |
| own glb | one per record | one per `rig`, never per record |
| `morphs` | all four keys | omitted or all-zero |
| `attachments` | declares visibility | catalog only, all hidden |
| `outfits` | required | forbidden |
| `variation` | forbidden | required |

## Worked example (named, trimmed to structure)

```json
"prefab": {
  "version": 1,
  "tier": "named",
  "rig": "biped_v1",
  "proportions": {
    "heightMetres": 1.78, "shoulderWidthMetres": 0.46, "hipWidthMetres": 0.36,
    "torsoHeightMetres": 0.52, "torsoDepthMetres": 0.30, "headRadiusMetres": 0.19, "bellyMetres": 0.02,
    "armUpperMetres": 0.34, "armLowerMetres": 0.32, "armRadiusMetres": 0.085,
    "legUpperMetres": 0.30, "legLowerMetres": 0.28, "legRadiusMetres": 0.075,
    "footLengthMetres": 0.20
  },
  "slots": [
    { "name": "skin", "color": "#8C5A33" },
    { "name": "jersey", "color": "#E64100" },
    { "name": "jumpsuit", "color": "#E64100" },
    { "name": "cap", "color": "#151515" },
    { "name": "shoe", "color": "#202020" },
    { "name": "backpack", "color": "#2C4A7A" },
    { "name": "apron", "color": "#F2F0EA" }
  ],
  "morphs": { "squash": 0, "stretch": 0, "blink": 0, "mouth_open": 0 },
  "attachments": [
    { "piece": "cap", "part": "head", "socket": "top", "slot": "cap", "visible": true },
    { "piece": "backpack", "part": "torso", "socket": "back", "slot": "backpack", "visible": true },
    { "piece": "apron", "part": "torso", "socket": "front", "slot": "apron", "visible": false }
  ],
  "outfits": [
    { "name": "default_school", "wornWhen": "default", "pieces": ["cap", "backpack"] },
    { "name": "kitchen_apron", "wornWhen": "kitchen", "pieces": ["cap", "backpack", "apron"] }
  ]
}
```

## Rules that make this schema worth having

1. **JSON is the only authoring format.** No importer, no `.blend`, no binary source — one tool turns this into glb.
2. **Closed sets, not free text,** for everything the converter or renderer must branch on.
3. **Metres, Y-up, +Z forward, origin between the feet,** matching `RenderPrimitive` capsules (`entity-visuals.ts`
   measures tip-to-tip).
4. **`prefab` is optional on the record,** so every record shipped before `CHAR-002` keeps validating.
5. **`silhouette` / `colorIdentity` stay prose tokens** (06:195's readability summary); the prefab is the machine
   form. No new pack rule binds them in v1 — that is Q10.
