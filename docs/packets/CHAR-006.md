# TASK PACKET: CHAR-006 — Role colour and fidelity-open draw path

## Packet ID
CHAR-006

## Workstream
WS8 Amendment — Stream B

## Objective
Player, monitor, and students are visually distinct. Draw path accepts any served glTF.

## Owned files / paths
- Character draw / material path in `packages/render-three` and/or `apps/web/src/renderer-setup.ts`
- `docs/packets/CHAR-006.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `assets/characters/**` (tint in code; do not replace glTF)
- Stream A files
- `packages/content/json/characters/**` (file CR-8A-3 if a field is required)
- `packages/shared/**`

## Context docs to read
- `docs/ws8-amend/01_sequence.md` (CHAR-006 section)
- `docs/ws8-amend/00_decisions.md` (D-A03)
- `docs/packets/VIS-001.md`

## Canon references
- D-A03, D-804

## Contracts consumed
- Character asset source, existing role or id

## Contracts produced or changed
- None in shared. Tint map is package-local.

## Content IDs touched
- Reads existing character ids. No record edits.

## Exit gate
Three roles visually distinct. Loader has no poly-count filter.

## Falsifier
All bodies share one material, or loader rejects higher-poly glTF.

## Where the line sat before this row

Three roles, one paint job. Roger (`char.roger`), the hall monitor (`char.generic_hall_monitor`) and the three
`char.generic_student_*` bodies all reach `IRenderer` as `primitive: { kind: "mesh", meshId: "char.*" }`, and the
colour a character would have honoured — `RenderEntity.color` — is ignored for glb entities by a decision that is
documented rather than forgotten (`entity-visuals.ts`'s RNDR-002 note): an instance's materials are the asset's,
shared by every entity of that kind, and tinting one entity "would mean cloning a material set per entity —
precisely the cost WS2 Q6's one-shared-generic-body rule exists to avoid". ARCH-003 had already put the replacement
field on the contract — `RenderEntity.visualState.slots`, `Partial<Record<CharacterSlotName, number>>`, with the rule
that an unnamed slot "never falls back to `RenderEntity.color`" (`packages/shared/src/renderer.ts`) — and
`packages/shared/src/renderer.test.ts` proved the *contract* lets two entities naming one asset wear two colours.
Nothing between that test and a `Material` ever implemented it: the field was read by nobody in the render path.

So on a served page all three roles drew in whatever charpipe committed. The monitor and the students share the same
generic slot set, which means the only thing telling a monitor from a student was which end of the corridor it was
standing at, and the labelled fallback capsule a deployment without the `.glb` tree draws (D-735) painted every role
in one placeholder grey. The second half of the falsifier was already false: the triangle-count rejection the
pre-amendment loader carried was retired before this packet, and `binder.triangles` survives as reported data
(`gltf-character.ts:106`, `:162`) with no reader that treats it as a bound — `character-budget.ts` counts
*instances*, not polygons. That half needed a gate, not a change.

## What shipped

Two behaviours and one seam between them: the shell decides **who** a body is, the renderer paints **what a
descriptor named**. `packages/render-three` still has no notion of a role — a mock deployment and a shipped one stay
on one renderer.

- **`apps/web/src/renderer-setup.ts`** — `CharacterRole` (`"player" | "authority" | "student"`),
  `CHARACTER_ROLE_SLOT_COLORS` (player `{ jersey: 0xf2c230, jumpsuit: 0x2b3a67, backpack: 0xa32b37 }`, authority
  `{ jersey: 0x2f6fb0 }`, student `{ jersey: 0x8fa254 }`), `CHARACTER_ROLE_FALLBACK_COLORS` (each role's `jersey`,
  behind `CHARACTER_FALLBACK_COLOR_DEFAULT`), `characterRoleSlots()` (a fresh copy per call) and
  `characterRoleVisualState()` (`undefined` for a role that names nothing — never `{}`, because rule 3 of
  `CharacterVisualState` is that omission is the default). Each of the four descriptor builders now carries its role:
  `playerCharacterRenderEntity` → player, `patrolCharacterRenderEntity` → authority (mesh **and** capsule route),
  `crowdCharacterEntities` → student (mesh **and** capsule route), `placedCharacterEntities` →
  `placedCharacterRole(record)`. That last call is the packet's only role *inference* and it reads content's own
  words, not a name pattern: `playerCharacter === true` → player, else a record tagged `crowd` → student, else
  authority.
- **`packages/render-three/src/entity-visuals.ts`** — `characterSlotColorOf(slots)` is the reader for the shared
  field: known slot names only, integers only, `0 <= value <= CHARACTER_SLOT_COLOR_MAX` (`0xffffff`), invalid entries
  dropped rather than thrown, an emptied map answered as `undefined` ("no tint", not "empty tint"), and the output a
  copy rather than the descriptor's own object. `tintOf(entity)` sits beside `stanceOf` for the same reason
  `stance` does: `applyEntityVisual` returns early for a character instance, so the adapter's
  `createOrUpdateEntity` is what refreshes it, and `EntityVisual.tint` holds it until the instance arrives.
- **`packages/render-three/src/gltf-character.ts`** — `characterSlotNames(binder, materials)` pairs a sidecar's
  `slots[].materialIndex` with the material list positionally (`null` for a material the sidecar does not name, and
  the list stays positional when the sidecar names an absent material rather than shifting later names into its
  place), `CharacterAsset.slotNames` carries that pairing, and `CharacterSlotTinter` paints one instance's named
  slots by replacing a *named* material with a recoloured **clone on that mesh** and leaving every other mesh on the
  shared one. Geometry is never cloned; the asset's own materials are never recoloured. Clones are instance-owned and
  deliberately not `ResourceLedger.adopt()`ed — the ledger frees at teardown, by which time a tinted crowd body is
  long gone. `release(root)` unwinds one entity (materials restored, clone disposed), `clear()` covers a teardown
  that never walked the entities, and `tintedMaterialCount` is the number a crowd test can bound.
- **`packages/render-three/src/render-three.ts`** — the queue and the hand-off: `createOrUpdateEntity` records
  `visual.tint` on every describe and applies it when an instance already exists, `installCharacterInstances`
  applies it at the upgrade (the descriptor normally arrives *before* the `.glb` resolves), `removeEntity` releases
  before the instance count is reported gone, and `dispose()` clears the clones that outlived their entities.

The one subtle rule, because it is what a re-describe used to break: once a body is tinted, `Object3D.material`
reports the **clone**, which is not in `asset.materials`. Slot lookup and re-cloning therefore go through the stored
source material (`this.overrides.get(object).source`), not the live one — a lookup that trusted the live material
would answer "this mesh names no slot" for a body correctly wearing a colour, the second describe of an entity would
strip what the first one painted, and the role colour would blink at the frame rate. `createOrUpdateEntity` runs for
every entity the shell re-sends, so that is the common path, not a corner.

**Which slots get tinted is read off the five committed binders, not off the nine-name vocabulary.** `jersey` is the
only slot that is both present and drawn on every shipped body: `cap`, `hair` and `backpack` are attachments whose
`defaultVisible` is `false` on the monitor and the students, so tinting one buys a material clone that paints
nothing, and `skin` is off-limits (`char.schema.json`'s `varySlots` omits it — the shared base keeps one skin).
`jumpsuit` is Roger's alone, which is why he is the only role with more than one tinted slot. One generic slot per
generic body is also the clone budget talking: 06:189 charges a material clone per varying slot, and the WebGL2
ceiling is `CHARACTER_INSTANCE_CEILING` instances, so three tinted slots on a full crowd is 3× the clones for a read
one jersey settles by itself.

## Cases added, and what each exists to catch

Eighteen cases in the three files the packet owns a path in. No pre-existing assertion was edited.

| Gate | File | Exists to catch |
| --- | --- | --- |
| Slot reader 1 | `entity-visuals.test.ts` | The 24-bit integers the contract documents, endpoints `0` and `0xffffff` included — the values a correct descriptor really carries. |
| Slot reader 2 | `entity-visuals.test.ts` | Every value that is not a colour and the slot beside it that is: `"#f2c230"` (CSS), `0x2b3a67 + 0.5` (an unrounded lerp), `-1` (a sentinel), `0x1000000` (one bit past the field), `NaN`, `null`, `"0xf2c230"`, `true`. `Color.setHex` swallows all of them and draws a colour nobody authored, so the reader keeps only `apron: 0x8fa254` from that mess. |
| Slot reader 3 | `entity-visuals.test.ts` | A slot name a binder has no material for (`"shirt"`) is dropped, not thrown, and an all-invalid map answers `undefined` — the "no tint" answer, not an empty tint. This is the packet's negative case. |
| Slot reader 4 | `entity-visuals.test.ts` | The reader's output is its own object: mutating the descriptor's `slots` afterwards cannot change a tint already handed to the renderer (`CharacterVisualState`'s "no consumer writes back" rule, applied to the consumer most likely to be tempted). |
| Slot reader 5 | `entity-visuals.test.ts` | No tint for a descriptor that never named one, including the stance-only and morph-only states every pre-CHAR-006 descriptor already sends. |
| Tinter 1 | `gltf-character.test.ts` | `characterSlotNames` pairs a sidecar's `slots[].materialIndex` with the materials by index, answering `null` for an unnamed material — and staying positional when the sidecar names a material the body does not have, because shifting later names up one place is a wrong colour on the wrong part rather than a missing one. |
| Tinter 2 | `gltf-character.test.ts` | The pairing survives onto `CharacterAsset.slotNames`, and a loaded instance is wearing those exact material **objects** (identity, not equality — the tinter looks a slot up by object identity). |
| Tinter 3 | `gltf-character.test.ts` | The packet's falsifier head-on: two instances of one asset wearing gold and navy at once, the asset's own material still at its committed hex, an unnamed slot still shared by reference, and the two bodies sharing every `BufferGeometry`. Exactly two clones alive. |
| Tinter 4 | `gltf-character.test.ts` | Re-applying the same look — the path every re-describe takes — keeps the same clone, one clone alive, `dispose` never called, and does **not** strip the tint through the live-material lookup described above. A changed colour replaces one clone with one clone; withdrawing the slot restores the shared material and frees the clone. |
| Tinter 5 | `gltf-character.test.ts` | Ownership: `release()` frees one instance's two clones and restores its materials while the body beside it keeps both of its colours; `clear()` then frees the leftovers a teardown never walked. |
| Tinter 6 | `gltf-character.test.ts` | The seam through a real `ThreeRenderer`: two entities described with two colours while still placeholder boxes, both tinted once their bodies land; `removeEntity` disposes exactly that body's clone and leaves its sibling; `dispose()` frees the one that outlived its entity. |
| Tinter 7 | `gltf-character.test.ts` | The packet's second falsifier: a binder declaring **484,000** triangles loads, builds every node, reports the number back as data, and produces no warning matching `/triangle\|polygon\|poly/`. Nothing in the package filters by poly count, and this is the gate that keeps it that way. |
| Role 1 | `renderer-setup.test.ts` | Each role's descriptor carries its tint on the route the glTF body reads (`visualState.slots`), with the crowd deliberately on one `jersey`. |
| Role 2 | `renderer-setup.test.ts` | "Visually distinct" asserted about paint, not about constants: Euclidean RGB distance over **100** for all three pairs (the binding pair is gold against olive), and the same distance measured on the three descriptors the shipped builders actually return. |
| Role 3 | `renderer-setup.test.ts` | The D-735 route: with every asset id `null` — no served `.glb` tree, `visualState` ignored by the capsule — all three roles still arrive in their own colour (`playerRenderEntity` for the player, the capsule halves of the other two builders). |
| Role 4 | `renderer-setup.test.ts` | `placedCharacterRole` classifying by content: a `crowd`-tagged record is a student, an untagged one an authority, a `playerCharacter` record placed by nothing. Every id in the case is invented, so a colour keyed to `char.generic_hall_monitor` would fail here. |
| Role 5 | `renderer-setup.test.ts` | The role table is copied into each descriptor, never shared: two calls hand out different objects, and writing into one changes neither the other nor `CHARACTER_ROLE_SLOT_COLORS`. |
| Role 6 | `renderer-setup.test.ts` | Deciding a role mutates nothing — the crowd member array, the content records, or the caller's `Transform` all survive `JSON.stringify`-identical. |

## Verification record

Run on this tree: branch `task/CHAR-006-role-colour-fidelity-open`, cut from `origin/main` at **`5ad81e6`**
(`VIS-003`'s merge, PR #100, which `git merge-base --is-ancestor origin/main HEAD` confirms is an ancestor of `HEAD`),
so the PR base is plain `main` and nothing here stacks on an unmerged branch. `pnpm` on this box is Corepack's
(`corepack enable --install-directory /tmp/rbr2bin`, pnpm 12.29.0) and Node is `/tmp/node-v24.24.0-linux-x64`.

| Gate | Command | Result |
| --- | --- | --- |
| Focused unit | `pnpm exec vitest run --config vitest.config.ts renderer-setup.test entity-visuals.test gltf-character.test` | **3 files / 212 passed**, exit 0 — 122 + 30 + 60 |
| Full unit | `pnpm test` | **101 files / 2 518 tests passed**, exit 0 — `CUT-004`'s 101 / 2 500 plus **+18**, which is exactly the table above: per-file counts move 116 → 122, 25 → 30, 53 → 60 and no other file moved |
| Full integration | `pnpm test:integration` (`vitest run --config vitest.integration.config.ts`) | **27 files / 182 tests passed**, exit 0 — `CUT-004`'s and `VIS-003`'s number, unmoved; no file under `test/` was edited |
| Browser | `pnpm test:e2e` (`playwright test`) | **26 passed (2.2 m)**, exit 0 — the whole suite, including all four `e2e/character-assets.spec.ts` cases and `visual-smoke`'s "the frame the WebGL2 backend paints contains a character, in pixels" |
| Lint | `pnpm lint` (`eslint .`) | exit **0** |
| Typecheck | `pnpm typecheck` (`pnpm -r typecheck`, then `tsconfig.tests.json`) | exit **0** across 16 projects plus the root test project |
| Content | `pnpm content:validate` | exit **0** — 16 files, 573 records, 0 errors, the same three inherited `vfx.steam_burst` / `vfx.stink_cloud` / `item.bottle_rocket` warnings; no record moved |
| Assets | `pnpm assets:validate` | exit **0** — 1 manifest, 5 entries, 0 errors, 0 warnings |
| Build | `pnpm build` (`assets:sync` + `@rbr2/web` `tsc --noEmit` + `vite build`) | exit **0**, `✓ built in 6.41s`; the only warning is the inherited chunk-size one (`rapier` 4.3 MB) |
| Docker | `pnpm docker:build` | **not run** — no docker daemon on this box, and `deploy/**` is untouched |

**Smoke evidence, and what is missing from it.** This is a visible change and an agent can attach neither a screenshot
nor a clip, so the honest record is what was *measured* rather than *seen*: three different `jersey` values leave the
shell, survive the descriptor, and end up as three different `Material.color` values on three different objects that
still share one geometry — asserted in `gltf-character.test.ts` against real `MeshStandardMaterial`s. What is owed and
cannot be produced here is the two-minute human pass: open the served page at `?renderer=webgl2&quality=low`, walk the
corridor, and confirm Roger reads gold, the monitor navy and the students olive at a glance rather than by their
posture. The number that pass would want is `tintedMaterialCount` — the tinter's own count of live material clones
(`packages/render-three/src/gltf-character.ts`) — which the unit cases assert against but the debug panel does not print;
a panel line would land in `apps/web/src/debug-panel.ts`, outside this packet's owned paths, so none was added here.

## Deviations from the brief

**None.** The brief owns "the character draw / material path in `packages/render-three` **and/or**
`apps/web/src/renderer-setup.ts`", and the code diff is exactly those two — **7 files, +973 / −20** in commit
**`af416ad`**; the branch adds this file and the `PACKETS.md` row on top of that. `git diff --name-only
origin/main...HEAD` names nothing else — `assets/characters/**` untouched (the tint is code; the committed `.glb` /
`_binder.json` tree is byte-identical), `packages/content/**` untouched (so `CR-8A-3` was never needed: role reads off
the `crowd` tag and the `playerCharacter` flag that already exist), `packages/shared/**` untouched (so
`visualState.slots` is *consumed*, not changed, and `ARCH-003`'s contract stands as written), and no Stream A file
appears in the diff.

## Notes / open questions

| ID | Note | Status |
| --- | --- | --- |
| **F-1** | The fallback capsule keeps the role, but only because `RenderEntity.color` is the fallback's *only* colour channel; the mesh route needs nine. This row sets both for the same subject, which is right for a role and wrong for anything finer — a per-slot look on a fallback deployment cannot be expressed, and will keep degrading silently to one hue. Only worth a contract change if fallback fidelity starts to matter; `D-735` calls the fallback a degraded route on purpose | flagged, not decided |
| **F-2** | "Visually distinct" here is a colour distance over 100 (Euclidean in sRGB; the cube diagonal is ~441). A player at a real monitor is a better judge than that number, and no case here can say whether gold and olive are confusable for a colour-blind player. The palette is a design call, not a render call — three hexes now live in one table in `renderer-setup.ts` precisely so design can move them | flagged for design |
| **F-3** | Nothing in `e2e/` asserts a role's colour — not in pixels, not in a read-back. The browser suite is green with the tint removed and green with it in. Closing this needs a renderer read-back seam (`RendererHandle`, Architecture-owned) or a pixel fixture that knows where each role stands; both reach outside this packet's owned paths, and it is the same hole `CRWD-004` **F-1** and `PLY-007`'s note 7 recorded for counts and stances | flagged, not decided |
| **F-4** | `placedCharacterRole` defaults a placed record to **authority**. That is true of this pack — every placed record not tagged `crowd` is the monitor — and it becomes a loud wrong answer the day content places a bystander, which will walk the corridor wearing navy. The fix is a role word on the character record, which is `CR-8A-3`'s shape and content's to grant; the inference sits in one function so a real field can replace it without touching a descriptor builder | flagged for content |
| **F-5** | The tint is per **entity**, and a re-describe repaints it. Nothing today animates a role colour — no fade on a busted monitor, no heat tint — so the queue-and-apply path in `render-three.ts` is written for a need that has not arrived. If it arrives, `EntityVisual.tint` already holds the intent between describes | noted |

## Is it visible in the game?

Yes — it is the point of the packet. On a served page Roger's jersey is gold `0xf2c230`, his jumpsuit navy `0x2b3a67`
and his backpack red `0xa32b37` — all three reach pixels today, because `attach_backpack` is `defaultVisible: true` on
his binder and `jumpsuit` is a body slot rather than an attachment — while the hall monitor's jersey is navy `0x2f6fb0`
and every student's is olive `0x8fa254`, on one slot each, because `cap`, `hair` and `backpack` are switched off on the
four generic bodies. The same three paints reach the labelled fallback capsule on a deployment without the `.glb` tree,
arriving through `RenderEntity.color` instead of `visualState.slots`. Nothing in the pack, the manifest or the asset
tree changed to get there: three hue decisions in one file, and a renderer that still does not know what a hall monitor
is.




