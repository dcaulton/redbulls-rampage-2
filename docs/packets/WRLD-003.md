# TASK PACKET: WRLD-003 — North-entrance and hallway containment props, plus the validator rules that keep them honest

## Packet ID

WRLD-003

## Workstream

Content (world-structure records) plus `tools/content-validate/`. Gameplay takes these paths as a
declared borrow, because contained traversal is not reachable without them. Wave 3, sub-wave **3A**,
order **4** (`docs/ws3/01_sequence.md` §2). **Depends on `WRLD-001`** (the `semanticTag` field and
the collider mapping).

## Status / wave position

**PLANNED — not started.** Written before implementation (08:93). Branch
`task/WRLD-003-north-entrance-containment`, based on `main` at `e82eb3c`. Wave 3, sub-wave **3A**,
order **4** (`docs/ws3/01_sequence.md` §2) — the wave's **world exit gate**, and it does not gate on
cutscenes.

## Objective

Right now `packages/content/json/props/` holds 6 props in `north_entrance.json` and the
`hallway_north_1` interactables, and **none of them is a floor, wall or rail** — the player walks off
the map in both shipped zones. The shipped pack has exactly two zone records
(`packages/content/json/manifest.json`: packs `core` and `hallway`), both on `floor 1`, joined by one
bidirectional `connections[]` edge, and `bootZoneId` is `zone.north_entrance`. After this packet both
zones *contain* a capsule: a floor slab covering each zone's footprint, perimeter props that block the
openings a player should not slip through, rails wherever a zone's bounds expose a drop, and structure
at each `connections[]` mouth so the north-entrance ↔ hallway link is walked through instead of jumped
over. "Contained traversal of the north entrance and the hallway" becomes a testable phrase instead of
a wish.

What this packet deliberately does **not** do: build stairs between floors. There is no `floor 2` zone
record, so there is nowhere to arrive; the `stair` tag exists in the enum for the hallway stairwell
05:63 names, and until a second-floor zone is authored that flight is a collider with nowhere to go.
Inter-floor travel — the glass walkway included — needs new zone records first, which is Content's
deliverable, not a Wave 3 shell workaround.

## Owned files / paths

- `packages/content/json/props/*.json` — new records (floors, walls, rails, stairs) for
  `zone.north_entrance` and `zone.hallway_north_1`. **Declared borrow below.**
- `tools/content-validate/` — the rules below. **Declared borrow below.**
- `docs/packets/WRLD-003.md`, `PACKETS.md`.

### Declared borrows (not owned, touched with reason)

| Path | Owner | Why |
| --- | --- | --- |
| `packages/content/json/props/*.json` | Content | World-structure records are the only source of containment (D-722); deriving it from `ZoneRecord` bounds in the shell would be the exact thing D-722 rejects, and hard-coding slabs would breach D-040. |
| `tools/content-validate/` | Content | "No invisible walls" (D-211) and "decoration never collides" (D-724) are only real if CI enforces them. The `$comment` in `json/props/north_entrance.json` already anticipates these rules as content's own "CONTENT-002 blockout-geometry" work; if that packet lands first, this packet's validator step shrinks to reviewing what already exists. |

## No-touch files / paths

`packages/shared/**`, `packages/physics-rapier/**`, `packages/render-three/**`,
`packages/game-core/**`, `packages/input/**`, `packages/ui/**`, `packages/cutscene/**`,
`apps/web/**`, `packages/content/src/**` (accessors are `WRLD-002`; `WRLD-001` owns the schema file),
`packages/content/json/zones/**`, `packages/content/json/characters/**`,
`packages/content/json/cutscenes/**`, `assets/**`, `deploy/**`, `docs/context/**`, `e2e/**`.

**No zone record is edited** — zone bounds, connections and spawn points are the contract this
packet must fit, not something it reshapes to make its props fit.

## Context docs to read

- Required: `docs/context/05_CONTENT_AND_SCHOOL_MAP.md` (north-entrance card, hallway card, zone
  list), `docs/context/07_TECH_ARCHITECTURE.md` ("Content architecture").
- Also: `docs/ws3/README.md` §2.1 and §5, `docs/ws3/00_decisions.md` **D-722, D-723, D-724, D-729,
  D-734**, and `docs/packets/WRLD-001.md` (tags and extents).

## Canon references

D-040 (content is the source of the world); D-211 (no invisible walls); D-204 (colliders come from
content extents); D-191/D-197 (north entrance and the hallway are the canon zones; the 19-record
hallway skeleton must not be renumbered). Wave 3-local: D-722, D-723, D-724, D-729, D-734.

## Contracts consumed

The `zone` records' `bounds`, `floor`, `connections[]` and `spawnPoints[]`
(`packages/content/schemas/zone.schema.json`), plus `manifest.json`'s
`bootZoneId: "zone.north_entrance"` and its `zones[]` list, which decide which zones this packet's
containment rules can be strict about; the `prop` schema including `WRLD-001`'s
`semanticTag`; the validator already run by `pnpm content:validate`.

## Contracts produced or changed

- New `prop` records only. No schema change, no record renamed or deleted (D-734).
- New validator rules, all of which must read the *shipped* pack green:
  1. a blockable prop's `bounds` are an absolute world AABB inside its own zone's `bounds`;
  2. no two blockable prop AABBs intersect (the rule `north_entrance.json`'s `$comment` already
     promises);
  3. a prop tagged `decoration` is never blockable and never needs `bounds` (D-724);
  4. containment coverage: for `zone.north_entrance` and `zone.hallway_north_1` only, the zone's
     floor footprint is covered by `floor` props, and every `connections[]` entry has a `stair` or
     `door` prop within reach of its `position`. No new record field is introduced for exceptions — an
     opening that legitimately has no structure yet goes on a named allowlist inside the validator,
     next to the zone exemption list, so both stay visible decisions rather than silent gaps. Zones
     outside those two are exempt by name, and the exemption list is in the validator with a comment
     naming this packet, so widening it is a visible decision too.
- No new or changed contract in `packages/shared`.

## Content IDs touched

New `prop.*` ids only, all namespaced to their zone — e.g.
`prop.floor.north_entrance_slab`, `prop.wall.north_entrance_perimeter_north`,
`prop.rail.north_entrance_mezzanine_edge`, `prop.floor.hallway_north_1_slab`,
`prop.wall.hallway_north_1_perimeter_east`, `prop.stair.hallway_north_1_stairwell` (05:63's stairwell).
No existing id changes, moves, or is deleted (D-734). Exact ids are the implementer's choice as long as
they match `CONTENT_ID_PREFIXES` and never encode geometry a later revision would invalidate.

## Deliverable

The world-structure records for both shipped zones, the four validator rules with fixture-based unit
tests, the exemption/allowlist comments, and this file with measured gates. No shell code, no runtime
code — if this packet finds itself editing `boot.ts`, it has drifted.

## Acceptance tests

- **Unit (`tools/content-validate/`):** the four rules each fail on a minimal bad fixture and pass on
  the shipped pack — a blockable prop outside its zone's bounds, two overlapping blockable props, a
  `wall`-tagged prop with no `bounds`, a zone whose footprint has no covering `floor` prop, and a
  `connections[]` mouth with no `door`/`stair` prop within reach. A `decoration` prop with no bounds
  must pass.
- **Integration (`packages/physics-rapier`, node):** build the world from the *real* shipped records
  for both zones via `WRLD-001`'s mapping, create the player capsule at each `spawnPoints[]` entry,
  step 600 ticks with zero input: the capsule's `getTransform().position.y` stays within
  `[zone.floor − 0.5, zone.bounds.max.y]` and its x/z stay inside the union of the two zones' bounds.
  Then step 600 ticks with a `MovementIntent` aimed at each zone boundary from each spawn: the capsule
  still never leaves that union. **This is the contained-traversal test the wave gate is made of.**
- **Integration (validator + boot parity, `apps/web`):** the number of colliders boot builds from the
  shipped pack equals the validator's count of blockable props, so a record that passes validation and
  silently fails to reach physics cannot hide.
- **Content validation:** `pnpm content:validate` green; the prop record count grows and the zone
  record count stays at 2.
- **Manual/smoke:** `pnpm dev` at `?debug=1`: spawn at the north entrance, walk in all four compass
  directions for ten seconds each, and never fall out of the world; walk the connection into
  `zone.hallway_north_1` and repeat. One screenshot per zone with the overlay showing the collider
  count. (`PLY-002` is what makes "walk" real; if this packet lands after it, use it. If it lands
  before, the physics integration test above is the gate and the smoke check is "the capsule rests on
  the slab instead of falling".)

## Definition of done

Full list in `docs/packets/TEMPLATE.md:60-73`. Specific bars: lint, typecheck, unit, build,
`pnpm content:validate`, `pnpm test:integration`, `pnpm test:e2e` unchanged at 7/7; the declared
borrows acknowledged by the Content owner in the PR review (not just the PR body — these are their
files); no-touch compliance.

## Scope budget

6 hours. Roughly: records 2 h, validator rules and fixtures 2 h, physics containment test 1.5 h,
docs/gates 0.5 h.

## Notes / open questions

- The zone bounds are the only spatial truth in the shipped pack today, and `WRLD-003` is where that
  truth starts to chafe: a zone whose `bounds` are a loose volume around a corridor will need either
  tighter bounds or perimeter props that don't match them. Tighten **props**, not bounds — the bounds
  are consumed by the zone graph and the debug overlay.
- Rule 4's coverage check is deliberately coarse (footprint coverage, not watertight manifold). Boxes
  that overlap in x/z and meet at y count as covered. If a real gap survives the smoke test, add a
  fixture that reproduces it rather than making the rule clever.
- `WRLD-005` (character visuals) and this packet both add content records; if they run in parallel,
  the second one rebases. They do not touch the same files.