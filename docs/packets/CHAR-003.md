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
- One `prefab` block: `tier: "named"`, `rig: "biped_v1"`, 14 proportions, 7 slots, 4 morphs at 0, 3 attachments (cap + backpack visible, apron not), 2 outfits (`default_school`, `kitchen_apron`).
- A packet-table in this doc mapping every number to the 06:144-151 / 03:32 line it comes from.
- No `.glb`, no code, no tool changes.

## Acceptance tests
- **Content validation.** `pnpm content:validate` exits 0, 7 files, 0 errors, same 1 warning; Roger's prefab validates against `definitions.prefab`.
- **Unit (pack, added to `pack.test.ts`).** `proportions.heightMetres` ∈ [1.7, 1.9]; `(armUpper + armLower) ≥ 1.25 × (legUpper + legLower)`; `armRadius ≥ 1.6 × legRadius`; slots include `skin, jersey, jumpsuit, cap, shoe, backpack, apron`; jersey `#E64100`-family orange and cap near-black; `morphs` all 0; apron `visible: false`; `outfits` has exactly one `default` (`default_school`); `animationClips` untouched and still 33.
- **Regression.** `pnpm test` +cases, `pnpm test:integration` 24/4, `eslint .`, typecheck, `pnpm build` chunks unchanged.
- **Manual/smoke: none** — nothing renders yet; the designer (DSGN-001) is where a human looks at it.

## Definition of done checklist
- [x] Lint passes
- [x] Typecheck passes
- [x] Unit tests added and passing — 7 new cases in `pack.test.ts` (822 → 829 pack-wide)
- [x] Integration tests passing (unchanged: 39 tests / 6 files)
- [x] Content validation passes — 10 files, 242 records, **0 errors**, 13 warnings
- [x] Build passes (chunk set unchanged: `rapier-tMBXwmGl.js`, `index-BABwwBF5.js`)
- [x] Container build passes — n/a
- [x] Playwright smoke passes — n/a
- [x] Debug labels added — n/a (record exists, label unchanged)
- [x] Docs updated (packet + tracker; context docs via CCR-1 and CCR-2 only, both filed below, neither applied)
- [x] Smoke screenshot/video — n/a, nothing visible; DSGN-001 will produce the silhouette
- [x] No-touch paths untouched — one contradiction in this packet's own text, resolved under Findings F-2
- [x] No new canon invented — every number below cites a line, and where 06 is silent the value is labelled a placeholder

## Scope budget
1 h. Pure data: one file, one validation run, ~6 assertions.

## Notes / open questions
- **Dependencies.** CHAR-002 (Batch B). Blocks CHRP-002 (needs one real prefab) and RNDR-002.
- **CCR-2** (06: turn the silhouette-token prose into a metres rule the schema can cite) goes in the PR body.
- The silhouette test (06:195) is performed by the designer's SVG (DSGN-001), not by this packet (Q10); `modelStage` stays `placeholder` here — promotion is its own packet (Q11).
- Do not tune the numbers to make the first `charpipe` output "look better"; the builder is deterministic and the designer is where iteration belongs.

## Status

**IN REVIEW** on `task/CHAR-003-roger-named-tier-prefab`, branched from `main` at `b357b7b` (PR #20,
CHAR-002's merge). Two files moved: `packages/content/json/characters/roger.json` (the `prefab`'s
fourteen measurements and seven slot colours) and `tools/content-validate/src/pack.test.ts` (7 new cases —
see F-2 for why that path is in the diff at all). No schema, no interface, no code, no tool change, no
`.glb`, no new content id, and `modelStage` still reads `placeholder`.

## Packet table — every number to the line it comes from

06 and 02 describe Roger in silhouette words, never in metres, so the body is built from the one hard
number the record already owns: `stance`, whose capsule is `2 × (0.6 + 0.35) = 1.9 m` tip-to-tip and
`0.7 m` across — `packages/render-three/src/entity-visuals.ts:63-72` and Rapier read it the same way.
Everything else is either a ratio against that anchor or a **labelled placeholder**: a proportionally
scaled stand-in for something 06 never measured, marked here so nobody later mistakes it for canon. The
matching assertions are the seven cases at the end of `pack.test.ts`'s shipped-pack block.

### `proportions` — 14 keys

| Key | Value | Where it comes from |
| --- | --- | --- |
| `heightMetres` | 1.75 | **Labelled placeholder.** 06:146 gives an age, not a height. Anchor: the stance capsule's 1.9 m, minus 0.15 m of headroom, because the sideways cap (06:147) hangs off the head node's `top` socket and a visual must fit inside its own collider. Inside this packet's `[1.7, 1.9]` window. |
| `headRadiusMetres` | 0.20 | Unchanged from CHAR-002. Chin-to-crown 0.40 m = 23% of height against a human ~13%: the readable head 06:150 and 06:195 ask for, and what makes the cap part of the silhouette rather than an accessory next to it. |
| `torsoHeightMetres` | 0.60 | Unchanged. Shoulder line to hip line = 34% of height, so the torso is the largest single mass on the body — the "orange jersey block" of 06:150. |
| `torsoDepthMetres` | 0.30 | 0.25 → 0.30 for the ape barrel chest (06:146 "Orangutan"). Depth is deliberately outside the height sum (`char.schema.json:251`), and 0.30 clears the collider's 0.7 m width. |
| `shoulderWidthMetres` | 0.46 | The widest mass in the record (06:150's block). Half of it (0.23) plus arm girth (0.09) = 0.32 ≤ the stance radius 0.35, so arms hanging at rest stay inside the collider. |
| `hipWidthMetres` | 0.30 | Narrower than the shoulders, so the shoulders read as a block rather than the whole body as a barrel. 0.15 + 0.055 = 0.205 ≤ 0.35. |
| `legUpperMetres` | 0.42 | Short legs, deliberately: 06:150's priorities are arms, cap, jersey and loose limbs, and short legs are what make long arms read as long. Thigh longer than shin — the knee sits high on an ape frame. |
| `legLowerMetres` | 0.33 | Legs sum to 0.75 = 43% of height, against a human ~47%. Doubles as the knee-height reference below. |
| `armUpperMetres` | 0.52 | 02:62's "long orangutan arms" as the ratio `char.schema.json:259` says it is: (0.52 + 0.44) / (0.42 + 0.33) = **1.28**, clearing this packet's 1.25 floor where a human body lands near 1.0. |
| `armLowerMetres` | 0.44 | Standing at rest, a hand hangs from the shoulder line (0.75 + 0.60 = 1.35) down 0.96 m and lands its fingertips at 0.39 m — level with the knee (0.33), where a human's stop about 0.20 m above it. That is the ape shape before a single clip plays. |
| `armRadiusMetres` | 0.09 | Arms are the animal's heavy limbs: 0.09 / 0.055 = **1.64**, clearing this packet's 1.6 floor. CHAR-002 shipped both radii at 0.08 — ratio 1.0, a human arm. |
| `legRadiusMetres` | 0.055 | The denominator of that comparison. "Loose limbs" (06:150) reads as thin legs under a heavy upper body, not as two identical cylinders. |
| `footLengthMetres` | 0.24 | **Labelled placeholder** — no document mentions Roger's feet at all. Long and grasping relative to a human's (06:146), and inside the collider footprint: 0.24 ≤ 0.35. |
| `bellyMetres` | 0 | Unchanged. The girth dial belongs to other records: 06:171 gives the heavy build to Fat Freddy and 06:189 makes girth a generic-tier range, while 02:62 gives Roger a loose-limbed silhouette. |

Height consistency, the rule `char.schema.json:234` hands to CHRP-001:
`0.42 + 0.33 + 0.60 + 2 × 0.20 = 1.75 = heightMetres` — exact, so the ±10% window is not being leaned on.

### `slots` — 7 named materials

| Slot | Colour | Where it comes from |
| --- | --- | --- |
| `skin` | `#8C5A33` | 05:86, the ratified planning example. 06:146 gives the species and 02:68 the identity ("Orange and black"); an orangutan's own coat is a **muted** orange, which is what keeps the jersey's bright orange reading as a separate block (06:150). |
| `jersey` | `#E64100` | 02:63 / 06:147 "Orange Chicago Bears jersey", and this packet's own acceptance test names the `#E64100` family. 06 prints no hex; this is the Bears orange 05:87 published. |
| `jumpsuit` | `#E64100` | 06:147 "orange Bears jumpsuit underneath" — the same orange as the jersey, one value, because splitting them into two oranges is a decision no document has made. |
| `cap` | `#151515` | 02:64 / 06:147 "Black baseball cap worn sideways"; near-black, as this packet's acceptance test requires. 05:89's value. |
| `shoe` | `#202020` | **Silence.** No document mentions Roger's shoes. Kept inside 02:68's black half so it cannot break his identity; the literal is 05:90's. Filed as CCR-1. |
| `backpack` | `#2C4A7A` | **Silence.** 02:67, 06:149 and 03:32 give the backpack and the fact that it is carried — never a colour. The value is 05:91's, taken verbatim rather than re-invented. It is the one slot outside 02:68's two-colour identity, so it is flagged for DSGN-001 instead of being quietly rewritten. Filed as CCR-1. |
| `apron` | `#F2F0EA` | **Silence.** 02:66 and 06:148 give the apron and the kitchen-only rule, never a colour; the literal is 05:92's. Off-white puts the record's only light mass in the one context (kitchen) where 06:195's hallway silhouette test is not running. Its tension with 06:157 (white is Mario's palette) and 06:165 (Beulah also wears an apron) is a DSGN-001 question, not a data call. Filed as CCR-1. |

No `hair` slot, though the vocabulary allows one: the only headwear canon gives Roger is the sideways cap
(06:147), and 06:189's hair menu is a generic-tier dial. A hair slot here would be a glTF material nothing
can dress that RNDR-002 would still pay to clone. `roughness` / `metalness` stay absent on purpose — the
slot default is `ENTITY_MATERIAL_STYLE`'s 0.85 / 0, which is what today's primitives already draw with,
and 06 specifies no surface finish for anyone.

### Unchanged from CHAR-002, because the packet asks for exactly that shape

`version` 1, `tier` "named", `rig` "biped_v1"; 3 attachments (`cap@head@top`, `backpack@torso@back`,
`apron@torso@front`); 2 outfits (`default_school` wearing cap + backpack, `kitchen_apron` adding the
apron); 4 morphs, all 0. What is new is that the pairing is now *checked*, not merely present: the default
outfit's pieces must equal the set of `visible: true` attachments, which is 03:32's spawn state read from
the other end, and `carriedItems: ["backpack"]` must agree with the backpack attachment being worn.
`morphs` stay at rest because 06:151's squash/stretch is an animation note, not a resting pose — a non-zero
default would bake a permanent deformation into the `.glb`. `animationClips` is untouched at 33 keys, and
`apron_on` is the beat that makes the kitchen outfit animatable.

## Verification (measured on this branch)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass — no diagnostics |
| Typecheck | `pnpm typecheck` | pass — 14 projects, `tsc --noEmit`, no `error TS` |
| Typecheck (root) | `pnpm typecheck:root` | pass — `tsconfig.tests.json`, no diagnostics |
| Unit | `pnpm test` | pass — **829** tests / 39 files (`main` at 822; this packet adds 7) |
| Integration | `pnpm test:integration` | pass — 39 tests / 6 files, untouched |
| Content | `pnpm content:validate` | pass — 10 files, **242 records**, **0 errors**, 13 warnings, 7 schemas |
| Build | `pnpm build` | pass — `rapier-tMBXwmGl.js` 4,336.73 kB + `index-BABwwBF5.js` 822.60 kB, chunk names identical to CHAR-002's row |
| Assets / Container / e2e | | skip — nothing under `assets`, `deploy/**`, `apps/**` or the runtime loop moved; nothing renders yet |

Two rows carry the real assertions. The content row's warning count is **still 13** — PRNK-001's ledgered
`cue.` / `vfx.` / `bark.` edges plus CORE-005's locker edge — which is what "this packet authored no
dangling reference" looks like here; and the build row's chunk *names* are unchanged, which is what "data
only, nothing entered the bundle" looks like.

## Findings

**F-1 — `docs/ws2/05`'s worked example fails its own consistency rule and this packet's two ratio rules.**
The example at 05:78-84 is captioned "trimmed to structure", and it shows: its `heightMetres` 1.78 sits
against a part-sum of 1.48 (0.30 + 0.28 + 0.52 + 2 × 0.19), **20.3% off** — outside the ±10% window that
same document writes at 05:27-29; its arm-to-leg ratio is 0.66 / 0.58 = **1.14**, under the 1.25 this
packet's acceptance test asks for; its arm-to-leg radius ratio is 0.085 / 0.075 = **1.13**, under the 1.6.
Nothing shipped is wrong (CHAR-002 never copied those numbers), but a record authored from that block
would pass `content:validate` and then be refused by CHRP-001. That is a reason to fix the example before
CHRP-001 or DSGN-001 quotes it, and `docs/ws2/**` is not this packet's path — reported here and in the PR
body, not edited. The colours in that example *are* sound, and this packet took them.

**F-2 — the packet contradicts itself about `tools/**`, and the diff follows the acceptance test.**
"No-touch files" (line 18) lists `tools/**`, while "Acceptance tests" (line 56) requires new assertions in
`pack.test.ts`, which lives at `tools/content-validate/src/pack.test.ts` — the file CHAR-002 owned and the
only place in the repo that reads the shipped pack. The tests win, because a criterion with no assertion
behind it is an eyeball. The touch is one test file: `tools/ci/**`, `tools/asset-manifest/**`, every
non-test file under `tools/`, `packages/content/schemas/**` and `tools/charpipe/**` (still unwritten) are
all absent from `git diff --name-only`.

**F-3 — two of this packet's acceptance numbers were stale, copied from CHAR-001's row.**
"7 files, 0 errors, same 1 warning" → the pack is **10 files / 242 records / 0 errors / 13 warnings**;
"`test:integration` 24/4 unchanged" → **39/6**. "`prefab` validates against `definitions.prefab`" holds
exactly, and so do the two load-bearing halves (0 errors, and no "no content schema registered" warning).
The claims that were right stayed right: `animationClips` is still 33 keys, and the slot list still has
exactly the seven names the acceptance test enumerates — all seven of its assertions are implemented.

**F-4 — the record count moved 243 → 242 and it is this packet's doing, benignly.**
`recordsIn` (`tools/content-validate/src/validate.ts:202-213`) counts every nested object in a file, so
each `slots[]` entry is one "record" in that summary line. Dropping the eighth, `hair`, slot therefore
moved the CLI's figure by one. Nothing pins the number — `report.kindCounts` is still `char: 1` and
`pack.test.ts`'s file list is unchanged — but a reviewer comparing rows would otherwise read it as a lost
record, so it is written down.

## Deliberately not done here

- **The silhouette test itself** (06:195) belongs to the designer's SVG (DSGN-001, per Q10), and
  `modelStage` stays `placeholder`: promotion is its own packet (Q11). Nothing in this branch renders.
- **Enforcing the height-sum rule.** `char.schema.json:234` and 05:27 assign that error to CHRP-001, so it
  is not promoted to a pack rule. The one case in `pack.test.ts` that touches it asserts only that the
  shipped numbers already sit inside the window — CHRP-001 can build its failure path on fixtures instead
  of discovering a content bug, and it may delete that case if it wants sole ownership.
- **Retuning to look better.** The numbers above are the canon-derived ones; iteration belongs to DSGN-001
  (this packet's own Notes). Which is also why the blue backpack and the off-white apron were kept rather
  than recoloured to taste.
- **`roughness` / `metalness`, `bellyMetres`, `hair`:** all left at their defaults or absent, for the
  reasons given next to each in the tables.

## Context change requests (filed here and in the PR body; `docs/context/**` untouched)

- **CCR-1 · `06_AUDIO_AND_VISUAL_STYLE.md` · "Character visual specs" (06:144-151).** Give each named
  character's garments an explicit colour, or state the palette rule that supplies the missing ones.
  *Why:* shoes, backpack and apron have no colour anywhere in the corpus, so CHAR-003 had to lift them
  from a planning sketch (`docs/ws2/05:90-92`) — and that sketch's backpack blue is the one slot in
  Roger's record that sits outside 02:68's "Orange and black". A character record should cite a canon line
  for every material, not a packet's judgement.
- **CCR-2 · `06_AUDIO_AND_VISUAL_STYLE.md` · silhouette prose (06:150) and the readability rule
  (06:195).** Restate the silhouette priorities as measurable rules the schema and pack tests can cite —
  for Roger, arm-length-to-leg-length ≥ 1.25 and arm-radius-to-leg-radius ≥ 1.6, plus the collider-fit
  ceilings. *Why:* "orangutan arms, sideways cap, orange jersey block, loose limbs" is machine-unreadable,
  so those two thresholds — the only numbers in this packet that are not derived from a canon sentence —
  are currently invented by a packet document. `02:62`'s "long orangutan arms" is already cited by
  `char.schema.json:259` *as a ratio* that no context document defines.

## Open questions from the packet, answered

1. *"Dependencies"* — CHAR-002 merged as PR #20 (`b357b7b`), so this was Batch B's first claimable row;
   CHRP-002 and RNDR-002 now have the one real prefab they were waiting on.
2. *"CCR-2 goes in the PR body"* — it is, verbatim above, alongside CCR-1.
3. *"The silhouette test is performed by the designer's SVG"* — confirmed: nothing here promotes
   `modelStage`, and no gate in this branch opens a browser.