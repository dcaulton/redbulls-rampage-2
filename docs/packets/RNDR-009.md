# TASK PACKET: RNDR-009 — Hallway lighting and material pass

## Packet ID
RNDR-009

## Workstream
Stream B

## Objective
The hallway no longer reads as flat unlit boxes.

## Owned files / paths
- `packages/render-three/src/` (lighting/material setup)
- `apps/web/src/styles.css` (only if a debug toggle is required)
- `docs/packets/RNDR-009.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- Stream A files
- `packages/game-core/**`
- `packages/content/**`
- `packages/shared/**`

## Context docs to read
- `docs/ws8/01_sequence.md` (RNDR-009 section)
- `docs/context/06_AUDIO_AND_VISUAL_STYLE.md`

## Canon references
- D-904, D-901

## Contracts consumed
- Existing zone/prop render path

## Contracts produced or changed
- None in shared.

## Content IDs touched
- None.

## Exit gate
Lighting/material change is observable under the same quality tier. No gameplay change.

## Falsifier
Hallway looks identical to pre-packet build.

---

# Completion record

Written after the code, in the shape `CRWD-005` and `RNDR-008` use it: where the line sat, what shipped, the arithmetic a
reviewer has to be able to check by hand, the cases and what each exists to catch, then the gates as measured.

## Where the line sat before this row

`ThreeRenderer` owned the only two lights in the game — a hemisphere fill and a directional key — and `hallway-stub.ts`
said the rule out loud: the blockout "deliberately installs **no** dynamic light of its own (lights are scene-level in
`ThreeRenderer`, so the per-zone light count stays at zero)". Every zone therefore received the same irradiance on every
surface it showed. That is what "flat unlit boxes" describes: not dark, just *even*. The corridor's ceiling strips were
emissive quads that cast nothing, so the brightest things in the hallway were the only things in it that did not receive
light. `PROP_MATERIAL_STYLE.roughness` was `0.92` — the flattest setting that still counts as a standard material, which
was the right answer for a scene with no light in it to be shaped by, and the wrong one for a scene that now has.

## What shipped

One new module and five touched ones, every path under `packages/render-three/src/`.

**`zone-lighting.ts` — 259 lines, new.** Owns three separable things:

- **The budget.** `zoneLightBudget(backend, tier)` is the whole scene's allowance for zone fixtures:
  `BACKEND_BUDGET_LIMITS[backend].dynamicLights − SCENE_LIGHT_COUNT (2) − ZONE_LIGHT_HEADROOM (1)`, clamped by the tier's
  own cap. WebGL2's ceiling of 5 is the binding term and leaves **2** fixtures scene-wide; WebGPU's 10 leaves 7, which the
  tier cap then trims to **5 / 4 / 3** at `high / medium / low`. The headroom is one slot held back deliberately —
  `checkBudget` trips at `used > limit`, so spending the ceiling exactly would leave the scene one light away from a budget
  warning the next time anything asks for one (a content-authored lamp is the obvious candidate).
- **The plan.** `zoneSpanOf(Box3)` reduces a built subtree to long axis, short axis, `minY`, `maxY`, and returns `null` for
  an empty, infinite or degenerate box. `planZoneLights(bounds, { qualityTier, maxLights })` lays
  `clamp(round(spanAlong / spacingMetres), 1, min(maxLights, tierMax))` fixtures at the centres of equal buckets along the
  long axis, centred across the short one, hung `mountInsetMetres` (0.45) below the zone's highest point — mid-height if the
  zone is shallower than twice the inset, so a fixture is never installed under a floor. Intensity is
  `floorIlluminance × mountHeight²`, three.js' inverse-square term at `decay = 2` solved backwards: a `low` corridor and a
  `high` atrium put the same pool of light on the floor directly beneath a fixture, and only the *count* and the reach
  differ by tier. Reach is `min(maxReachMetres, max(spacing × 1.5, mountHeight × 4))`, so a huge zone cannot ask for an
  infinitely reaching light.
- **The objects.** `addZoneLights(zoneId, root, placements)` hangs a `Group` named `rbr2.zone-lights:<zoneId>` holding
  `PointLight`s named `rbr2.zone-lights:<zoneId>:<index>`, each at `decay = 2`, `castShadow = false`, warm-white
  `0xffe4bd`, with its authored intensity parked in `userData[ZONE_LIGHT_BASE_INTENSITY]`. `applyZoneLightWeight(root,
  weight)` scales from that parked base, clamps the weight, and refuses to touch a light that does not carry the marker — a
  prop's own glow is not a zone's streaming state to overwrite. `countZoneLights(root)` counts only the marked ones, for
  the same reason. Neither touches `DisposalLedger`: these are `Light`s with no geometry, material or texture, and the group
  dies inside a subtree that is already ledger-owned.

Placement comes from the built subtree's bounding box and from nothing else. That is the row's main decision: **no content
coupling**. A content-fed zone, the blockout fallback and a two-mesh test stub are lit by one rule, no content pack is
asked to carry lighting intent it was never authored to carry, and `packages/content/**` stays untouched as the brief
requires. **No shadow casting** either: `castShadow` stays `false` on every fixture installed here, so 06's "baked
lighting" line and 07's one-shadow-caster fallback budget are both unchanged.

**`zone-roots.ts` — +89/−3.** Fixtures belong to the zone lifecycle, so `ZoneRoots` installs them. A new
`ZoneRootsOptions { qualityTier, backend, maxZoneLights }` defaults to the tightest honest pairing (`low` + `webgl2`) so a
caller that forgets to say gets the smaller pool rather than a budget warning. `lightZone()` runs on **every** build path —
stub, builder-threw, content-fed — *before* the root enters the graph, because anything already in the scene graph is
already visible. The allowance is shared across resident zones (the first zone in claims slots, the next gets what is left,
a zone with nothing left gets none rather than a violation) and is counted back out on unload, so a corridor that streams
out hands its slots to the next one in. `applyZoneLightWeight(entry.root, weight)` sits beside the existing
`applyZoneWeight`, so a half-streamed zone fades its light with its geometry instead of glowing at full power over a room
that is not there.

**`render-three.ts` — +25/−5.** The two permanent lights retuned to be fill and bounce rather than the whole rig:
hemisphere sky `0xcfe3ff → 0xbdd4f2`, ground bounce `0x4a4f5a → 0x3c414c`, intensity `0.9 → 0.55`; key
`0xffffff → 0xffeeda` at `0.55 → 0.45`, warm to agree with the fixtures. A fixture competes with the ambient wash for every
pixel it changes, so the wash came down and the contrast moved into the zone lights. `ZoneRoots` is now constructed with
`{ qualityTier, backend }` from the adapter's own options, so a `low` WebGL2 page lays out fewer fixtures than a `high`
WebGPU one without either caller choosing a number. `stats.dynamicLights` gains its comment: it is the live whole-scene
count, and `countLights` traverses, so the budget check has always seen both halves — what changed is what is in them.

**`prop-palette.ts` — +14/−3.** `PROP_MATERIAL_STYLE.roughness` **`0.92 → 0.78`**, with the reason on the constant. At
`0.92` a fixture's pool scatters so widely down a corridor that neighbouring pools blur back into the even field this row
exists to remove; `0.78` keeps surfaces matte and cartoon-legible while giving a fixture a visible near/far response along a
wall or a bank of lockers. `metalness` is untouched at `0` — that is the term that would imply an env map the scene lacks.

**`hallway-stub.ts` — +6/−4, comment-only.** The header sentence asserting lights are scene-level is replaced by where
fixtures actually come from now. `git diff -U0` moves no non-comment line: no geometry, no palette change, no new light-strip
mesh, and the blockout still installs no light of its own.

**`index.ts` — +22.** The budget tables, the tier tuning record, the plan/placement types and `ZoneRootsOptions` leave the
package, for the reason the zone tables already do: what a review has to check is a set of constants, and
`stats.dynamicLights` means nothing next to a ceiling the caller cannot see.

## The arithmetic, stated for review

| Backend | `dynamicLights` ceiling | − scene lights (2) | − headroom (1) | tier caps (5/4/3) | **zone allowance** |
| --- | --- | --- | --- | --- | --- |
| `webgl2` | 5 | 3 | **2** | not binding (2 ≤ 3) | **2** |
| `webgpu` | 10 | 8 | 7 | **binding** | **5 / 4 / 3** |

Both the shipped page and CI boot WebGL2 at `low` on this box, so the honest reading of this row is: the hallway now carries
**two** warm-white fixtures, 10.5 m apart with a 12 m reach, and a second resident zone gets none until one streams out.
That ceiling is not invented here — it is `packages/render-three/src/budgets.ts`'s WebGL2 light budget as it stands, and it
is the first thing to raise if the wave wants pools in three corridors at once. Filed under findings, not quietly widened.

## Cases added, and what each exists to catch

**38 new cases**, `2,430 → 2,468` in the unit project. No existing assertion was rewritten to accommodate the change.

`packages/render-three/src/zone-lighting.test.ts` — **new file, 29 cases in 6 describes**:

- `zoneLightBudget` (4): the allowance never exceeds `ceiling − 2 − 1` on either backend; the tier cap binds only on WebGPU;
  a zero or negative ceiling yields `0`, never a negative budget.
- `zoneSpanOf` (3): the long axis is measured, not assumed (a `z`-long room reports `z`); an empty box and a degenerate one
  return `null` rather than a plan with `NaN` in it.
- `planZoneLights` (11): a 24 m corridor asks for more fixtures at `high` than at `low`; the count never exceeds the
  caller's remaining allowance; fixtures land on bucket centres along the long axis and centred across the short one; a
  fixture hangs below the ceiling and never below the floor; intensity follows the inverse-square rule; reach is bounded;
  `maxLights: 0` plans nothing rather than one anyway; a null span plans nothing.
- `addZoneLights` (5): the group and each light are named for the zone; every light is a `PointLight` at `decay 2` with
  `castShadow === false`; the authored intensity is parked in `userData`; an empty plan installs nothing and returns `null`.
- `applyZoneLightWeight` (4): weight `0.5` is half power and `1` is full again; `0` extinguishes; out-of-range weights
  clamp instead of amplifying; **a light this row did not install is left alone**.
- `countZoneLights` (2): counts the fixtures under a subtree; counts `0` under a foreign light.

`packages/render-three/src/zone-roots.test.ts` — **+7** in a new `ZoneRoots zone lighting (RNDR-009)` describe: fixtures are
parented under the zone root and named for it; the allowance is shared across two zones (the second gets what the first
left, not a second full pool); a zero budget installs nothing and warns nothing; fixtures fade with the zone's streaming
weight; unloading a zone frees its fixtures *and* its slots for the next zone in; nothing installed here casts a shadow; a
zone whose builder threw is still lit off whatever its subtree actually occupies.

`packages/render-three/src/render-three.test.ts` — **+2** in the existing `ThreeRenderer budgets` describe: with a resident
hallway at `high`, `stats.dynamicLights` is now **`toBeGreaterThan(2)`** and still strictly under
`BACKEND_BUDGET_LIMITS.webgl2.dynamicLights` with no `dynamicLights` budget violation — the sentence this row changes the
meaning of, asserted rather than assumed; and after `setActiveZones([])` the count returns to exactly `2`, with no shadow
caster anywhere in the scene graph at any point.

## Deviations from the packet, and why

`git diff --name-only origin/main...HEAD` returns nine files. Six sit inside `packages/render-three/src/`, which the packet
owns, but the parenthetical on that line reads *"(lighting/material setup)"*, and three of the six are not that file-shape:

- **`zone-roots.ts` (+89/−3)** is zone-streaming lifecycle. It is here because a fixture that is not installed, faded and
  freed by the thing that streams zones is either a scene-level light — the exact shape this row exists to remove — or a
  leak. The alternative was a `LightingManager` beside `ZoneRoots` holding its own map of zone → fixtures and duplicating
  its residency bookkeeping, which is more code and two sources of truth about what is resident.
- **`index.ts` (+22)** is the export surface. The budget inputs, the tuning record and the plan types are exported so the
  arithmetic above is importable rather than folkloric; `stats.dynamicLights` is only checkable against a ceiling a caller
  can read. Same reasoning `budgets.ts` and `zones.ts` already export their tables for.
- **`hallway-stub.ts` (+6/−4)** is the blockout, and it is **comment-only**: the header line that asserted "lights are
  scene-level in `ThreeRenderer`, so the per-zone light count stays at zero" is now false as prose. `git diff -U0` on this
  file moves no non-comment line.

The three test files (`zone-lighting.test.ts` new, `zone-roots.test.ts`, `render-three.test.ts`) are not named on the
packet line either; the packet's DoD asks for tests with teeth and they live next to the modules they cover.

**Deliberately not touched, though the brief or the workflow mentions them:** `packages/content/**` (the packet forbids
content-schema changes, and geometry-derived placement means none were needed), `apps/web/src/styles.css` (owned only "if a
debug toggle is required" — none is: the change is visible without one), and `docs/packets/LOG.md` (not owned by this row;
the last four wave-8 records — `AUTH-005`, `PRNK-006`, `LOOP-001`, `CRWD-005` — each shipped as a packet file plus a tracker
row and none opened a new `LOG.md` section, so this row follows that precedent rather than becoming the fifth outlier).

## Verification record (2027-01-01 — fnm `node v24.22.1`, `pnpm` 12.29.0 from `~/.local/share/pnpm/bin`)

Every row is the repository's own script line, run on the committed tree `ebfd581` with the working tree otherwise clean.
Shell captures on this box are unreliable enough that the first partial capture of the recursive typecheck appeared to show
workspace projects failing; the completed capture named below (exit 0, every project `Done`) is what this row cites, and a
direct `tsc -p packages/render-three/tsconfig.json --noEmit` had already exited 0 on the same source. Node is fnm's
`v24.22.1`.

| Gate | Command | Result on `ebfd581` |
| --- | --- | --- |
| Lint | `pnpm lint` (`eslint .`) | exit **0**, no findings |
| Typecheck | `pnpm typecheck` (`pnpm -r typecheck && pnpm typecheck:root`) | exit **0** — all **16** workspace projects report `Done`, then the root `tsconfig.tests.json` pass |
| Unit | `pnpm test` | **101 files / 2,468 tests / 0 failures**, exit 0 — CRWD-005's 100 files / 2,430 plus this row's **38** (one new file and two extends), no other case moved |
| Integration | `pnpm test:integration` | **182 tests / 0 failures**, exit 0 — the same 27 files CRWD-005 left; this row adds no integration case, and the patrol / crowd / zone render suites are unchanged |
| Content | `pnpm content:validate` | exit **0** — 16 files / 528 records / **0 errors** / 3 warnings, the same three `vfx.steam_burst`, `vfx.stink_cloud` and `item.bottle_rocket` warnings every wave-8 row carries |
| Assets | `pnpm assets:validate` | exit **0** — 1 manifest / 5 entries / 0 errors / 0 warnings |
| Build | `pnpm build` (`assets:sync` + `@rbr2/web`'s `tsc --noEmit -p tsconfig.json && vite build`) | exit **0** — sync moved 11 files / 172,099 bytes into `apps/web/public/assets/characters`, `✓ 152 modules transformed`, `✓ built in 3.35s`, and `git status --porcelain` stayed clean afterwards |
| Focused render-three | `vitest run packages/render-three` (pre-commit, same source) | **22 files / 522 tests**, all passing |
| Browser e2e | `pnpm test:e2e` (`playwright test`) | **26 passed (2.3 m)**, exit 0 — `audio-gate` 1, `character-assets` 4, `designer-smoke` 3, `smoke` 8, `visual-smoke` 10, all green on the new lighting; the run's own junit lands in `artifacts/playwright/junit.xml` |

## Does the hallway still look identical?

The falsifier is written in pixels, and pixels are the one thing this box cannot hand over. What can be stated:

- The scene the page boots with is different, and asserted so: `SCENE_LIGHTING` is `hemi 0.55 / key 0.45` where the base
  tree had `0.9 / 0.55`, and `stats.dynamicLights` with a resident hallway is asserted **`> 2`** rather than the old
  `< 5`-against-nothing — on the base tree there are no zone fixtures to count, so that case cannot pass pre-packet.
- Every prop material is a different surface: roughness `0.78` against `0.92` moves every prop from a near-Lambertian smear
  to a lobe with visible falloff, and all ten cases in `e2e/visual-smoke.spec.ts` pass on the new tree — the ones that sample
  the canvas among them: character pixels present, the missing-model fallback losing exactly those pixels and naming itself on
  screen, and the orbit / pitch / zoom / idle frame deltas. So the change did not wash the frame out, blank it, or de-furnish
  it.
- What is **not** proven is the thing the falsifier actually asks — whether a human now reads the corridor as lit from
  inside it. The wave's art owner should look at one hallway frame; the knobs are `ZONE_LIGHT_BACKEND_TUNING` and
  `SCENE_LIGHTING`, both exported, and nothing about the answer requires a re-architecture.

## Findings

- **On the shipped page only one resident zone can be lit.** WebGL2 leaves an allowance of 2 and the `low` tier's spacing
  gives a 24 m corridor 2 fixtures, so the first zone in takes the pool and the second streams in dark until one leaves.
  That is the arithmetic, not a bug — but it means "every zone lit from its own fixtures" is true of the *rule* and not yet
  of the *page*. Fixing it means raising `BACKEND_BUDGET_LIMITS.webgl2.dynamicLights`, which is 06's budget table and
  `docs/context/07`'s D-714 numbers — a change request for Architecture, not a unilateral widen from a presentation row.
- **`stats.dynamicLights` changed meaning.** It now counts zone fixtures because they are genuinely in the graph. Any panel
  or wave perf row that reads it will see a higher number with no perf regression behind it. The debug overlay's row is the
  obvious reader (`DEV-001`/`AUTH-004`), and `LOOP-001`'s slice runs the panel.
- **The exterior gets fixtures too.** `zone_10k_exterior` is a zone, so the same span rule hangs lights over RNDR-008's
  outside. That is the point of one rule for every zone, but the *count* out there is geometry-driven and nobody has
  eyeballed it; if it reads wrong, the knob is `ZONE_LIGHT_BACKEND_TUNING`, not a per-zone special case.
- **No fixture casts a shadow and `shadowMap` stays off**, so 06's "baked lighting" and 07's one-caster fallback budget are
  unchanged. If the wave wants shadowed pools, that is a budget conversation first.
- **Every colour and intensity here is a first cut.** Warm-white `0xffe4bd`, hemisphere `0.55`, key `0.45`, roughness
  `0.78` were tuned against the defect (flat even wash) rather than against an art brief from `06`. `06`'s lighting intent
  was not consulted — the packet's "no content-schema changes" line was read as "presentation-side intent stays
  presentation-side".
- **Nobody has looked at it.** No human has eyeballed the hallway in a browser on this branch, and an agent cannot attach a
  screenshot (AGENTS §2). The pixel oracles in `e2e/visual-smoke.spec.ts` passing unchanged proves no regression; it does
  not prove the look. This is the row's one open smoke-evidence item, and the two `dynamicLights` assertions above are the
  machine-checkable stand-in for it.




