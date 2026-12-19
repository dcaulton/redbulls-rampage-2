# TASK PACKET: WRLD-002 — Boot consumes the content pack instead of hard-coded world arrays

## Packet ID

WRLD-002

## Workstream

**Gameplay / shell integration** — `apps/web` boot wiring. Wave 3, sub-wave 3A, order 2
(`docs/ws3/01_sequence.md` §2). This packet unblocks 3A; nothing else in 3A depends on `ARCH-004`,
so it may be developed in parallel with it.

## Status / wave position

**IMPLEMENTED — ready for review, not merged.** Branch `task/WRLD-002-boot-content`, based on `main`
at `1f54d74` (the `ARCH-004` merge; the packet was drafted against `e82eb3c`, and the merge it now
sits on changed `apps/web/src/boot.test.ts` around it, not inside it). Per-gate numbers are in
**Verification on the branch** at the foot of this file. Three things are still open: the `?debug=1`
screenshot an agent cannot attach (its text evidence is recorded), human approval, and the
`semanticTag` acceptance line, which this packet cannot meet — see finding 1.

## Objective

Right now the world the player stands in is assembled from hard-coded arrays in
`apps/web/src/renderer-setup.ts` (`bootActiveZones`, fed to `renderer.setActiveZones` in `boot.ts`),
while the zones and props that actually exist live in `packages/content/json/` and reach the runtime
only as the `main_hall` cutscene. That is why the renderer and physics can disagree without anyone
noticing (`docs/ws3/README.md` §2.1). After this packet, boot builds zones, props and characters from
the shipped content pack, and the hallway stub is a labelled fallback rather than the world.

## Owned files / paths

- `apps/web/src/boot.ts` — the load-and-bind path (declared Architecture touch; see borrows).
- `apps/web/src/renderer-setup.ts` — `bootActiveZones` becomes a parameter, not a module constant.
- `apps/web/src/boot-quality.ts` — only if the fallback decision needs a quality flag.
- Root-project tests: `test/boot-content.test.ts` (new), plus updating any boot test that asserts
  the hard-coded zone list.
- `docs/packets/WRLD-002.md`, `PACKETS.md`.

### Declared borrows (not owned, touched with reason)

| Path | Owner | Why |
| --- | --- | --- |
| `apps/web/src/boot.ts`, `apps/web/src/renderer-setup.ts` | Architecture (shell) | Boot is the composition root; its owner is Architecture, and `docs/STATE_OF_THE_GAME.md:209` already records that "whoever adds a subsystem edits `boot.ts`". This packet is that "whoever", declared rather than accidental. |
| `packages/content/src/index.ts` | Content | Adding exported typed accessors `SHIPPED_ZONES`, `SHIPPED_PROPS`, `SHIPPED_CHARACTERS` next to the existing `SHIPPED_CUTSCENES` (`packages/content/src/index.ts:168`), which is the pattern that already exists. No json records change. |

## No-touch files / paths

`packages/game-core/**`, `packages/physics-rapier/**`, `packages/shared/**`,
`packages/render-three/**`, `packages/input/**`, `packages/cutscene/**`, `packages/ui/**`,
`packages/content/json/**`, `packages/content/schemas/**`, `tools/**`, `assets/**`, `deploy/**`,
`docs/context/**`, `e2e/**`.

## Context docs to read

- Required: `docs/context/07_TECH_ARCHITECTURE.md` ("Content architecture"; boot as composition
  root), `docs/context/05_CONTENT_AND_SCHOOL_MAP.md`, `docs/context/08_AGENT_WORKFLOW.md`.
- Also: `docs/ws3/README.md` §2.1 and §2.3, `docs/ws3/00_decisions.md` **D-733, D-734**, and the
  CUT-001 note at `packages/content/src/index.ts:157-167` about how shipped records reach `boot()`.

## Canon references

D-002 and D-004 (West Ridge Middle, the main hall as built); 01:18-24 (the school's fabric);
D-708 (content is authored as JSON and validated); D-040 (nothing hardcoded). Wave 3-local: D-733,
D-734.

## Contracts consumed

`@rbr2/content`'s `ContentRecordKind` registry and JSON records (zones, props, characters); the
existing `SHIPPED_CUTSCENES` accessor pattern. `IRenderer.setActiveZones(zones)` and
`RenderEntity` from `packages/shared`.

## Contracts produced or changed

None in `packages/shared`. Adds `@rbr2/content` exports: `SHIPPED_ZONES`, `SHIPPED_PROPS`,
`SHIPPED_CHARACTERS` (frozen raw records, same shape and freeze discipline as `SHIPPED_CUTSCENES`).
Behaviour: boot's world input becomes content-derived.

## Content IDs touched

Read, not edited: the `zones/`, `props/` and `characters/` records for `main_hall` / `main_office`
(including `prop_main_hall_lockers_01`, the subject of `WRLD-001`).

## Deliverable

Boot loads zones/props/characters from the content pack, hands zones to `setActiveZones` and props to
the render/physics path built by `WRLD-001`; `buildHallwayMainStub()` is reachable only when content
fails to load, and the overlay says which path ran; overlay lines `content: zones N / props M /
chars K` (or `content: FALLBACK stub`); this file with measured gates.

## Acceptance tests

- **Unit (`@rbr2/content`):** the three new accessors are frozen, non-empty, and every record carries
  a `id` and a `semanticTag` its schema declares.
- **Unit (`apps/web`, root project):** given a fake content pack, boot passes its zones to
  `setActiveZones` in the order given and creates one render entity per prop; given an empty pack,
  boot falls back and the overlay state reports the fallback (assert on the state object, not the
  rendered string); boot never throws on either path.
- **Integration:** `pnpm test:integration` green, and its world/zone assertions read the content
  pack rather than a copy of the boot array (if one asserts the hard-coded count, that is the test
  this packet is meant to fix).
- **Content validation:** `pnpm content:validate` green, same record count as before (this packet
  edits no records).
- **Manual/smoke:** `pnpm dev` at `?debug=1` — overlay reads `content: zones … / props …`, **not**
  `FALLBACK`; the main hall still renders. Attach one screenshot.

## What actually got built

Four files in `apps/web`, two in `packages/content`, one new root test — the packet's shape, with two
deliverables resolved differently than written and one owned path needing nothing.

- **`apps/web/src/boot.ts`** — `BootOptions.contentZones / contentProps / contentCharacters`. Boot
  derives the renderer's zone list from the pack, places each prop from its own AABB, and names what it
  loaded:
  `content-loaded: zone.hallway_north_1, zone.north_entrance + player capsule; content pack: 2 zones,
  26/26 props placed, 5 characters`. The three inputs are **required** in the type and defaulted to
  `[]` at read: a caller that forgets one fails the typecheck instead of booting a quiet half-world.
- **`apps/web/src/main.ts`** — the only place that names the shipped records (`contentZones:
  SHIPPED_ZONES`, `contentProps: SHIPPED_PROPS`, `contentCharacters: SHIPPED_CHARACTERS`).
  `DEFAULT_BOOT_ZONE_ID` survives only as the fallback's zone id inside `bootActiveZones`.
- **`apps/web/src/renderer-setup.ts`** — `packZoneIds()` (reads `id` only, keeps `zone.*` strings, pack
  order, first occurrence wins), `bootActiveZones(contentZones, savedZoneId)` (the pack's zones, the
  saved zone — else the pack's first — at weight 1 and the rest at weight 0; the hallway stub only when
  the pack has nothing usable), `planPropEntities()` → `{ entities, unusable }` (a prop becomes a box
  `RenderEntity` only when it has a usable id and a `bounds` AABB whose max exceeds its min on every
  axis; size from the span, transform at the **bounds centre**, never the ground `position`), and
  `withContentSegment()` (swap one overlay segment, leave the rest of the line alone).
- **`packages/content/src/index.ts`** — `SHIPPED_ZONES` / `SHIPPED_PROPS` / `SHIPPED_CHARACTERS`, frozen
  arrays of the pack's own records in ascending file-name order, read through one narrow `packRecords()`
  helper that neither validates nor defaults. `index.test.ts` (extension of the declared `index.ts`
  borrow) pins that each accessor is frozen and non-empty, that every record carries the `id` /
  `displayName` / `debugLabel` its schema requires, and that ids are unique and carry their kind's
  content-id prefix — the prefix is read from `CONTENT_RECORD_KINDS` rather than re-typed, because the
  character kind is `character` while its prefix is `char`.
- **`test/boot-content.test.ts`** (new; the owned "root tests" bucket, 8 tests) — `MockRenderer` +
  **real Rapier** (`createPhysics` deliberately not injected, so "props are not bodies yet" is a measured
  claim) over three packs: the shipped pack (`setActiveZones` gets exactly the pack's ids in pack order,
  exactly one zone at weight 1, one render entity per prop, `bodyCount` 1, overlay
  `content: zones 2 / props 26 / chars 5`, `save:` still on the line); a synthetic one-zone pack whose
  prop's ground anchor differs from its bounds centre (asserts the centre is used); and synthetic props
  with no bounds and with zero volume on x (both reported in `· 2 props unplaceable` and named in the
  boot log rather than given a default box). Plus the save's claim on the world — a seeded
  `progress.currentZoneId` from the pack gets weight 1 while the pack's order is untouched — and the empty
  pack → `content: FALLBACK stub`, `content-loaded: FALLBACK:`, and `loop-started` on both paths.

**Skipped owned path:** `apps/web/src/boot-quality.ts` needed no change — `resolveQualityTier` picks the
tier from device detection, the `?q=` flag and the save, and never named a zone or a prop, so there was
no hard-coded world to delete there.

**Deliverable wording:** the packet says `buildHallwayMainStub()` becomes reachable only when content
fails; that function lives in `packages/render-three/src/hallway-stub.ts` (No-touch) and is untouched.
What changed is the shell's *zone choice*: `hallway.main` is named as the active zone only when the pack
supplies nothing usable, and when it is, both the overlay and the boot log say so (D-723's "no silent
hallway fallback" is satisfied by naming the fallback, not by deleting the stub — deleting it is 3B's,
after real geometry exists).

**Declared deviations** (AGENTS.md §2 — listed, not folded in): `apps/web/src/main.ts` (composition root;
nothing else can hand boot the pack without boot importing `@rbr2/content`, which the Non-goals forbid),
`packages/content/src/index.test.ts` (its subject is the declared borrow), and `docs/packets/LOG.md`
(AGENTS.md §3 convention, not in this packet's owned list).

**Prediction that did not come true:** the packet expected `test/boot-smoke.test.ts` to assert the
hard-coded zone list. It does not, and it needed no change; the only boot test asserting zone ids is
`apps/web/src/boot.test.ts`.


## Definition of done

Full list in `docs/packets/TEMPLATE.md:60-73`. This packet's specific bars: lint, typecheck, unit,
build, `pnpm content:validate`, `pnpm test:integration`, `pnpm test:e2e` unchanged at 7/7; the
hallway-stub call site reduced to a fallback branch with a test proving it; **no new module-level
world constants in `apps/web`** (that is the point of the packet); no-touch compliance including the
two declared borrows.

Measured on the branch by running each command in turn (raw transcripts went to `/tmp/gates.log` and
`/tmp/overlay.log`, which are ephemeral — the numbers below are the record, and the persistent evidence
is the PNG in `artifacts/WRLD-002/`):

- [x] Lint passes — `pnpm lint` exit `0`, no output
- [x] Typecheck passes — `pnpm -r typecheck` 16 projects `Done`, `tsc --noEmit -p tsconfig.tests.json`
      no errors
- [x] Unit tests added and passing — **54 files / 1,197 tests** (+3 over main's 1,194 as recorded by
      ARCH-004; the three are the accessor cases in `packages/content/src/index.test.ts`), none removed
- [x] Integration tests passing — **7 files / 47 tests** (+1 file, +8 tests over ARCH-004's 6/39)
- [x] Hallway stub reduced to a fallback branch with a test proving it — `bootActiveZones` returns the
      stub only when `packZoneIds` finds nothing; `test/boot-content.test.ts` proves the fallback still
      boots and labels itself, and `apps/web/src/boot.test.ts` (test renamed to *cold-boots with idle
      heat, an empty save and a labelled content fallback*) asserts `content: FALLBACK stub`
- [x] No new module-level world constants in `apps/web` — the only module-level constants in
      `renderer-setup.ts` are `DEFAULT_BOOT_ZONE_ID`, `DEFAULT_CHASE_CAMERA`, `OVERLAY_SEGMENT_SEPARATOR`
- [x] `pnpm content:validate` — 12 files / 316 records / **0 errors** / 13 warnings, exit `0`; the same
      thirteen ledgered warnings ARCH-004 recorded, none new
- [x] Build passes — 5 chunks, `✓ built in 1.77s`; `index` 862.67 kB raw / 228.48 kB gzip (ARCH-004:
      834.55 / 220.91), `rapier3f-compat` 872.02, `three.webgpu` 717.31, `gltf-loader` 106.61,
      `style.css` 3.37
- [x] `pnpm test:e2e` unchanged at **7/7** (10.1s) — the smoke's overlay assertions are per-segment
      `toContain`, so the new `content:` segment is additive, not a change to a frozen expectation
- [ ] Container build — n/a per 08 §9.1
- [ ] Manual `?debug=1` check — evidence gathered, screenshot must be attached by a human: real Chrome
      (channel `chrome`, the SwiftShader switches from `playwright.config.ts`) against `vite preview` over
      `apps/web/dist` at `?renderer=webgl2&debug=1`, 28 ticks in, zero page errors, PNG at
      `artifacts/WRLD-002/wrld002_debug_overlay.png` (probe log beside it; `artifacts/` is gitignored per
      `.gitignore:15`, so a human must drag the PNG into the PR), overlay verbatim:
      `webgl2/medium ticks 28 fps 73 step 16.7ms listeners 10 frame 13.7ms frames 16 hitches 1/-1t
      physics: rapier · bodies 1 · 60 Hz zone: none heat: 0/0.00 score: n/a authorities: none
      content: zones 2 / props 26 / chars 5 save: ok · empty`
- [x] Debug labels — no new records; the overlay names pack counts, unplaced props name their ids, and
      the fallback names itself
- [x] Docs updated — this file, `PACKETS.md`, `docs/packets/LOG.md`
- [x] No-touch paths untouched — `git diff --name-only main...HEAD` lists only the files above; declared
      borrows are `apps/web/src/boot.ts`, `apps/web/src/renderer-setup.ts`, `packages/content/src/index.ts`
- [x] No new canon invented — `git --no-pager diff --name-only main...HEAD -- docs/context/` empty
- [ ] Human approval — normal review; this packet touches no `packages/shared/**`, so 08:417's
      Architecture/Systems sign-off is not the bar

## Verification on the branch

Evidence, not intention:

| Acceptance | What was run | Result |
| --- | --- | --- |
| Zones/props/characters come from the pack; a new record changes world objects without touching `apps/web` | `test/boot-content.test.ts` "the shipped pack" | 2 zone ids (`zone.hallway_north_1`, `zone.north_entrance`), 26 prop entities, 5 characters; boot carries no prop/character literal |
| The save decides where the player stands, the pack decides what exists | `test/boot-content.test.ts` "weights the zone the save names" | a seeded `progress.currentZoneId` gets weight 1; pack order and the other zone's weight 0 unchanged |
| Hallway stub reachable only as fallback, labelled | `test/boot-content.test.ts` "a pack that supplies nothing" + `apps/web/src/boot.test.ts` | overlay `content: FALLBACK stub`, boot log `content-loaded: FALLBACK:`, `loop-started` still reached |
| Debug overlay reports the right lines | e2e "boots the real app to a started loop with a correct debug overlay" + the Chrome probe above | overlay carries `content: zones 2 / props 26 / chars 5` and keeps `save: ok · empty` |
| All gates green | the commands in Definition of done, run in order on the branch | lint / typecheck / unit / integration / content:validate / build / e2e all exit `0` |
| Asset manifest untouched (not a packet path, run as a sanity gate) | `pnpm assets:validate` | pass — 1 manifest / 2 entries / 0 errors / 0 warnings |
| `semanticTag` on records | — | **not met**: no content schema or record declares the field (finding 1) |

Findings worth a reviewer's time:

1. **`semanticTag` is not met, and cannot be met from this packet.** The field lives in the physics and
   render layers (`RigidBodyDesc.semanticTag`, `packages/physics-rapier/src/rapier-physics.ts:56`;
   `userData.semanticTag`, `packages/render-three/src/render-three.ts:916`), and both of those files carry
   a comment saying nothing *authors* it until WRLD-001's prop records. No content schema or record
   declares it — `grep -rn semanticTag packages/content` hits only this packet's accessor-test comment. So
   the Acceptance line "every record carries an `id` and a `semanticTag` its schema declares" lands
   half-true: ids are asserted (presence, uniqueness, kind prefix), tags are not. `WRLD-001.md:64` already
   declares the `prop.schema.json` / `json/props/*.json` borrow that adds the field under D-734; authoring
   a tagged record from 3A would pre-empt Content's call.
2. **The overlay's `content:` slot is reused, not a new field.** `formatDebugOverlay`
   (`packages/game-core/src/core/debug-overlay.ts`, No-touch) owns the segment list and prints the
   validator's count for `contentErrors`, which boot passes as `null` → `none`. `boot.ts` substitutes its
   own text into that slot with `withContentSegment` rather than printing a second line. The first draft
   substituted everything from that segment onwards and silently dropped `save: ok · empty` — caught by
   `apps/web/src/boot.test.ts`; the Chrome probe above is the second lock on it.
3. **Props are render boxes, not bodies.** All 26 shipped props reach `setEntities`, sized from their
   `bounds` span and positioned at the bounds centre rather than the ground `position` — a door anchored at
   `y 0` with bounds spanning `y 0…2.6` is buried to its middle otherwise, and `test/boot-content.test.ts`
   pins that rule with a synthetic prop whose anchor and centre differ. A record with no usable id, or a box
   with no volume on some axis, goes to `PropEntityPlan.unusable`: printed as `· N props unplaceable` on the
   overlay and named id-by-id in the boot log, never defaulted into a grey cube at the origin. The physics
   segment still reads `bodies 1` (the player capsule) — colliders are WRLD-001's, and real prop geometry
   (meshes, materials, `yawRadians`, per-zone streaming) is WRLD-004's.
4. **The `zone:` overlay segment still reads `none` at boot**, because boot feeds it from
   `save.progress.currentZoneId` (pre-existing, deliberately: it should follow `setCurrentZone`). Naming
   the boot zone in the envelope is WRLD-001 / DOM-005's seam — flagged, not changed.
5. **The pack now rides in the JS bundle by import**: the `index` chunk grows +28.1 kB raw / +7.6 kB gzip
   (834.55 → 862.67 kB). Moving pack bytes out of the main chunk is WRLD-005's asset-serving question —
   flagged, not decided.

## Scope budget

4 hours. If boot needs more than a load-and-hand-off function, stop: geometry generation belongs to
`WRLD-004`, physics bodies to `WRLD-001`.

## Notes / open questions

- `boot.ts` is the most-touched file in the repo (`docs/STATE_OF_THE_GAME.md:209`). Keep this diff
  small, and land it before `WRLD-001` and `WRLD-004` touch the same function.
- Content records are raw JSON (`Record<string, unknown>`). This packet may add a narrow read helper
  in `@rbr2/content` but must not grow a parser or a schema — that is the Content workstream's.
- If a shipped prop record lacks a position or size the shell needs, that is a **finding** for the
  Content owner; do not synthesise defaults in the shell to paper over it.
- Character asset serving (`WRLD-005`) stays out deliberately; characters appearing is 3C's proof.