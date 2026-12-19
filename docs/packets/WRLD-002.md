# TASK PACKET: WRLD-002 — Boot consumes the content pack instead of hard-coded world arrays

## Packet ID

WRLD-002

## Workstream

**Gameplay / shell integration** — `apps/web` boot wiring. Wave 3, sub-wave 3A, order 2
(`docs/ws3/01_sequence.md` §2). This packet unblocks 3A; nothing else in 3A depends on `ARCH-004`,
so it may be developed in parallel with it.

## Status / wave position

**PLANNED — not started.** Written before implementation (08:93). Branch
`task/WRLD-002-boot-content`, based on `main` at `e82eb3c`.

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

## Definition of done

Full list in `docs/packets/TEMPLATE.md:60-73`. This packet's specific bars: lint, typecheck, unit,
build, `pnpm content:validate`, `pnpm test:integration`, `pnpm test:e2e` unchanged at 7/7; the
hallway-stub call site reduced to a fallback branch with a test proving it; **no new module-level
world constants in `apps/web`** (that is the point of the packet); no-touch compliance including the
two declared borrows.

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