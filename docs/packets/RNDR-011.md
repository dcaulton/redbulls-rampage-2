# TASK PACKET: RNDR-011 — Hallway visible from courtyard

## Packet ID
RNDR-011

## Workstream
WS8 Amendment — Stream A

## Objective
The hallway the player can see from the courtyard contributes pixels.

## Owned files / paths
- `packages/render-three/src/zone-roots.ts` (only if the weight rule itself must change; prefer shell)
- `apps/web/src/renderer-setup.ts` or `apps/web/src/boot.ts` (active-zone weight list)
- `docs/packets/RNDR-011.md`
- `PACKETS.md` (this row)

## No-touch files / paths
- `packages/content/json/**` (file CR-8A-2 if a field is required)
- `packages/shared/**`
- Stream B files (prop JSON, audio, character tint)

## Context docs to read
- `docs/ws8-amend/01_sequence.md` (RNDR-011 section)
- `docs/ws8-amend/00_decisions.md` (D-A01)
- `packages/render-three/src/zone-roots.ts` (weight 0 = invisible)

## Canon references
- D-A01, 07 content loading

## Contracts consumed
- `setActiveZones({ zoneId, weight })`

## Contracts produced or changed
- None in shared.

## Content IDs touched
- Reads `zone.north_entrance` and `zone.hallway_north_1`. No edits.

## Exit gate
From the courtyard the hallway is visible. Test asserts hallway weight > 0 when boot zone is courtyard.

## Falsifier
Hallway remains weight 0 and contributes no pixels.

---

# Completion record (written after the code, 2027-01-01)

Branch `task/RNDR-011-hallway-visible-from-courtyard`, cut from `main` at **`318632a`** — `git rev-parse
HEAD main origin/main` were all three equal to it before this row's first commit, so the PR base is plain
`main` and nothing here stacks on an unmerged branch. Everything above this line is the packet's pickup
brief; everything below is filled from the gates that actually ran.

## What shipped

One behaviour change, in the shell, in the file the packet owns.

**`apps/web/src/renderer-setup.ts`**

- `ADJACENT_ZONE_WEIGHT = 1` — a new exported constant carrying its reason.
- `adjacentZoneIdsOf(contentZones, zoneId)` — a new exported helper that reads a zone record's
  `connections[].toZoneId` and answers with the ids it names. It trusts nothing: an absent or malformed
  `connections` block answers "no neighbours" instead of throwing, a non-`zone.*` target is dropped for the
  same reason `packZoneIds` drops one, a self-edge is ignored, and a repeated edge folds into its first
  occurrence.
- `bootActiveZones(...)` now returns the list in three blocks — **the boot/current zone first at weight 1,
  then the shipped zones that zone's own `connections` name at `ADJACENT_ZONE_WEIGHT`, then every other
  shipped zone at weight 0**. A connection to an id the pack never shipped is skipped rather than listed,
  because `ZoneRoots.load` has no stub for it and would spend a warning to render nothing.

Unchanged on purpose: the no-usable-zone fallback (still the labelled hallway stub, one entry at weight 1),
`apps/web/src/boot.ts` and `apps/web/src/boot-zone.ts` (the resolution ladder is untouched),
`packages/render-three/**` (weight 0 = invisible stays the rule; this packet feeds it better input),
`packages/content/**` (empty diff — no JSON, no schema), `packages/shared/**` (empty diff — `ActiveZone`
was not widened).

## Decisions, and the alternatives refused

- **The neighbour rides at weight 1, not a partial fade.** `zone-roots.ts`'s `applyZoneWeight` treats
  anything below its opaque threshold as a cross-fade: `transparent = true`, `depthWrite = false`. For a
  zone streaming in that is right; for a corridor the player is looking at it means the hallway's lockers
  show through its own far wall, so "contributes pixels" would be true of a pixel counter and not of the
  image. `01_sequence.md` allows either ("1.0 is fine; a partial weight is acceptable if the fade is
  visible"); this takes the first option.
- **Adjacency is the pack's fact, not a table in the shell.** Nothing in `apps/web` names
  `zone.hallway_north_1`. The edge is read off `zone.north_entrance.json`'s `connections`, which
  `packages/content`'s validator already requires to be explicit and bidirectional.
- **`CR-8A-2` was not needed and was not filed.** No content field had to be authored: `zone.schema.json`
  already makes `connections[]` a required field whose items carry `toZoneId`. The no-touch list's "file
  CR-8A-2 if a field is required" branch simply did not trigger.
- **`weight === 1` is no longer a unique marker of "the zone the player is in"; order is.** Four readers ask
  that question with `find((zone) => zone.weight === 1)` — `crowdBlockForActiveZone` and
  `patrolBlockForActiveZone` in this file, and boot's zone label and its `zones:` segment. `bootActiveZones`
  keeps the convention by **ordering**: the player's zone is always the first entry, so the first
  `weight === 1` match is still the player's zone, and it can no longer be whichever zone `@rbr2/content`
  concatenated first — the same accident `boot-zone.ts`'s header records as WRLD-006's reason for existing.
  Anyone who re-sorts this list, or leads it with a neighbour, breaks the crowd seed, the patrol route and
  both overlay labels. A follow-up that wants to drop the ordering dependency should ask Architecture for a
  role on `ActiveZone` in `packages/shared` rather than invent a second weight scale here.
- **The exit gate is asserted without naming the hallway.** The new test derives the expected neighbours from
  the shipped zone record, so if Content moves the doors the expectation moves with it and the code has to
  follow.

## Verification record — gates on the final tree

Every command below ran with this box's Node on `PATH`
(`export PATH="/home/dcaulton/.local/share/fnm/node-versions/v24.22.1/installation/bin:$PATH"`), because a
bare `npx`/`pnpm` in this shell cannot find `node`.

| Gate | Command | Result |
| --- | --- | --- |
| Focused unit | `vitest run --config vitest.config.ts apps/web/src/renderer-setup.test.ts` | **116 passed** (the file's 107 cases on `main` plus this row's 9; no inherited assertion edited) |
| Full unit | `vitest run --config vitest.config.ts` | **101 files / 2 486 tests passed** (+9 over the pre-row tree, no other case moved) |
| Focused integration | `vitest run --config vitest.integration.config.ts test/boot-content.test.ts test/boot-zone-resolution.test.ts` | **2 files / 17 tests passed** after the two files' order assertions were rewritten — V-1 |
| Full integration | `vitest run --config vitest.integration.config.ts` | **27 files / 182 tests passed** — the same 27 / 182 `CRWD-005`'s row records; no file added, none deleted |
| Lint (whole repo) | `pnpm lint` → `eslint .` | exit **0**, no diagnostics (the four changed files were also linted on their own: exit 0) |
| Typecheck | `pnpm typecheck` → `pnpm -r typecheck && tsc --noEmit -p tsconfig.tests.json` | exit **0** — every workspace project incl. `@redbulls-rampage/web`, plus the root test project |
| Content validation | `pnpm content:validate` | exit **0** — 16 files / 528 records / **0 errors** / 3 warnings (the inherited `vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket` three; none added — `packages/content/**` is an empty diff) |
| Build | `pnpm build` → `pnpm assets:sync && pnpm --filter @rbr2/web build` | exit **0** — asset sync 11 files / 172 099 bytes, `✓ 152 modules transformed`, `✓ built in 3.36 s`, only the pre-existing large-chunk warnings; `index` 1 078.17 kB raw / 295.23 kB gz |
| Asset manifest | `pnpm assets:validate` | **not run** — nothing here touches an asset, the manifest, or the served tree |
| Browser smoke | `playwright test e2e/smoke.spec.ts e2e/visual-smoke.spec.ts` then `playwright test e2e/designer-smoke.spec.ts` | **18 passed (2.0 m)** and **3 passed (2.7 s)**, 0 failures — plus the 7 specs that got green in the first `pnpm test:e2e` attempt before it died. All 26 specs in `e2e/` were observed green at least once; no single invocation of the full suite completed here — V-4 |
| Container | `pnpm docker:build` | **not run** — `deploy/**` and build config untouched; no `docker` CLI on this box |

`pnpm test` and `pnpm test:integration` *are* the two full-suite commands in the table above (the root
scripts expand to `vitest run --config vitest.config.ts` and `vitest run --config
vitest.integration.config.ts`), so those two rows are the package-script gates, not a narrower substitute.
The three root scripts that were not run as scripts before the commit — `pnpm lint`, `pnpm typecheck`,
`pnpm build` — were run on the committed tree afterwards and are green, and `git status --porcelain` stayed
empty afterwards, so the asset sync touched no tracked file.

**V-1 — two integration files' assertions were rewritten, and had to be.** `test/boot-content.test.ts`
pinned "the pack's zones, in pack order, with exactly one weighted"; `test/boot-zone-resolution.test.ts`
pinned `weighted(zones) === [the one weighted zone]` in four places. Both became false statements about the
world by this packet's design, so they were rewritten to the weaker true claims plus the new ones: every
shipped zone still declared exactly once, the tail behind the leader still in pack order (which is what
keeps "nothing in `apps/web` sorts a zone" testable), the leader is the boot/current zone at weight 1, the
first `weight === 1` entry is that leader, and the boot zone's own `connections` are not at weight 0.
Nothing was deleted and no case was retired.

**V-2 — crowd and patrol semantics re-checked, not assumed.** `crowdBlockForActiveZone` and
`patrolBlockForActiveZone` both ask `find((zone) => zone.weight === 1)`. With the current zone guaranteed to
be the first entry, both still pick the player's zone; `test/crowd-boot-render.test.ts` (10) and
`test/patrol-boot-render.test.ts` (11) pass unedited inside the 182.

**V-3 — the fallback paths survived on purpose.** No pack → one labelled-stub entry at weight 1; a pack of
one zone with no connections → that one zone at 1 and nothing else. Both are asserted in the new describe
block, as is the rule that a neighbour the pack never shipped is skipped rather than listed.

**V-4 — the browser gate, honestly.** Playwright browsers were **not installed on this box**
(`~/.cache/ms-playwright` did not exist); `pnpm exec playwright install chromium` was run to make the gate
runnable at all — a machine-side action, no repo change (DEV-5). A single `pnpm test:e2e` invocation never
completed here: three attempts died with **129 (SIGHUP)** partway through the suite, because this terminal
kills a running foreground command as soon as the next one is issued — the same failure `WRLD-004` and
`RNDR-009`'s rows record. What was observed instead, across detached runs, is **every spec in the suite
green at least once**: `playwright test e2e/smoke.spec.ts e2e/visual-smoke.spec.ts` → **18 passed (2.0 m)**;
`playwright test e2e/designer-smoke.spec.ts` → **3 passed (2.7 s)**; and the first full `pnpm test:e2e`
attempt reported **7 specs green** (`audio-gate` 1, `character-assets` 4, `designer-smoke` 2) before its
SIGHUP. That is all **26** specs `e2e/` holds, 0 failures reported anywhere — but the suite has still never
been green in one uninterrupted run on this box, so whoever merges this row owes it one.

**V-5 — no visible-evidence capture.** The exit gate is "from the courtyard the hallway is visible". What
this packet proves is the weight list (`zone.hallway_north_1` leaves 0) and the renderer rule that a zone at
or above `zone-roots.ts`'s opaque threshold draws its meshes opaque with depth writes on. Nobody has looked
through the game's window at the courtyard and watched the hallway; no screenshot or clip is attached,
because an agent on this box cannot capture one. The human clip is owed.

## Deviations from the packet (five, all declared with the diff)

- **DEV-1 — `apps/web/src/renderer-setup.test.ts`** is not in the owned-paths list, which names only the
  source file. It is the file the new behaviour is assertable in, and the exit gate's second sentence ("Test
  asserts hallway weight > 0 when boot zone is courtyard") cannot be met anywhere else.
- **DEV-2 — `test/boot-content.test.ts`** was not booked as owned. Its pack-order assertion became a false
  statement about the world as a direct consequence of the objective; see V-1.
- **DEV-3 — `test/boot-zone-resolution.test.ts`**, same reason: four `weighted(zones)` assertions rewritten,
  the helper's contract comment updated, nothing deleted.
- **DEV-4 — `PACKETS.md` beyond this row's cell.** The WS8 Amendment section's standing sentence asserts
  "every row is `PLANNED`… No code has been written for any row in this amendment", which this branch makes
  untrue; it is corrected to name this row's state. No other row's cell was touched.
- **DEV-5 — `pnpm exec playwright install chromium`** on the machine, to make the browser gate runnable
  (V-4). A machine-side action: no repo file, no lockfile change.

## Notes and open questions (flagged, not decided — 08:388)

- **A `PACKETS.md` claim this packet falsifies elsewhere.** Wave 3's flagged note says "`bootActiveZones`
  still hands the renderer exactly one zone at weight 1 (`apps/web/src/renderer-setup.ts:38-44`)". It no
  longer does. That note's own point — "no packet in this wave makes the game cross a zone boundary" — is
  unaffected, and the note is not this packet's row, so it stands unedited.
- **A wider stale-row sweep is owed and was deliberately not done here.** Reading
  `git log --merges --first-parent origin/main` for this row — the tracker's own rule — shows several Wave 7
  and Wave 8 rows still reading "IMPLEMENTED — committed and pushed, PR not opened" whose PRs have since
  merged (#88 `VIS-001`, #90 `AUTH-005`, #91 `PRNK-006`, #92 `CUT-003`, #93 `LOOP-001`, #94 `CRWD-005`, #95
  `RNDR-009`, #97 `CHAR-005`). Reconciling them is `CLEAN-001` / `CLEAN-003` sized work; folding it into a
  renderer packet is exactly the "while I was here" edit AGENTS §2 forbids. Named here so it is not lost.
- **`docs/packets/LOG.md` gets no entry.** Its newest entry is `CUT-003`; `LOOP-001`, `CRWD-005`,
  `RNDR-009` and `CHAR-005` all shipped without one. This row follows the five branches in front of it rather
  than restarting a practice nobody is keeping — flagged in case the practice is meant to be live.
- **Is one weight for "here" and "next door" enough?** With `ADJACENT_ZONE_WEIGHT = 1` the renderer cannot
  tell the two apart, so nothing yet fades a neighbour as the player turns away. If that art call arrives it
  needs a role on `ActiveZone` (`packages/shared`, Architecture-owned — a request, not an edit) or a second
  scale, not a magic number in `bootActiveZones`.
- **Two-hop neighbours stay at 0.** With today's two-zone pack the distinction is invisible; when a third
  zone ships, `zone.hallway_north_1`'s own `connections` will decide whether the courtyard's far end stays
  dark.
- **Debug identity.** This packet adds no interactable, entity, zone hook or content record, so it adds no new
  debug label. The existing overlay lines still read correctly: `zone: <id>` asks the first-`weight === 1`
  question (V-2) and `zones: N active / M weighted` counts neighbours by design.

## Definition of done, as this row reached it

- [x] Boot-active zone list gives the boot zone's connected neighbour a weight > 0.
- [x] The hallway's zone root becomes visible; weight 0 zones stay invisible (unchanged rule).
- [x] Player/current zone remains first `weight === 1` entry (V-2).
- [x] Unit + integration tests pass; content validation untouched and still 0 errors.
- [x] No `packages/content/json/**` and no `packages/shared/**` edits.
- [x] `CR-8A-2` not required — `connections[].toZoneId` already exists in `zone.schema.json`.
- [x] Branch cut from `main`, committed, pushed.
- [ ] PR opened — **not done**: no `gh` CLI and no `GITHUB_TOKEN` on this machine (AGENTS §1 known gap). The
      compare link and the finished PR body are handed over in the return message instead.
- [ ] Screenshot/clip of the hallway from the courtyard — **not done**: an agent on this box cannot capture
      one (V-5). Human evidence owed.
- [ ] One uninterrupted `pnpm test:e2e` — **not done** on this box (V-4).
