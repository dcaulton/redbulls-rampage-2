# State of the game

**Re-measured on `main` at `a8b2cc4`** — `CORE-003`'s merge (PR #81, 2026-12-30) — by `CLEAN-003`. The
previous edition measured `fcce371` (CHRP-004, 2026-12-18) and amended only its input rows for `INP-001`;
**fifty-one first-parent merges have landed on `main` since** (`git rev-list --first-parent --merges
fcce371..origin/main | wc -l`; eighty-one in total). Its headline — a grey hallway, a pale blue capsule,
"decorative geometry with no colliders" — was not lying. It was the failure `D-774` names: a truthful
document describing a build three waves behind, which understates the game that now runs.

Every verdict below names a file, and where a claim is only a test's, it names the test. Where nobody has
watched a thing with eyes, it says that too. Nothing in this file has been watched by a human except what
the browser asserts for it — the boot banner, the console, the overlay rows, the north wall, the camera
frame — and `D-775` keeps that gap named: `TRUE-1` … `TRUE-6` are all still open.

## The short version

**You can play the game's first prank.** `pnpm dev`, open `http://localhost:5173/`, click the page for the
audio-and-pointer gesture, walk Roger up to the fire-alarm pull station, and the chip reads
`E — Fire Alarm`. Press `E` and the alarm's five stages run: bell across the campus, strobe on its own
loop, heat paid **only if the monitor saw you**, score paid into a real accumulator the overlay prints as a
number. `PRNK-004` is what made the key the game binds also the key the prompt asks for; `CORE-003` deleted
the second, undocumented `F` chord. What still does not answer: a PA announcement, a teacher leaving a
classroom, panic in the crowd.

**He starts where the game is.** The boot zone resolves from content (`WRLD-006`) to
`zone.north_entrance`, and the placement is the pack's authored `north_doors` fresh-session spawn —
`x 0, z −6`, facing `yaw 0` — which is +Z: the pack's own convention line reads "+Z is south into the school,
yawRadians 0 faces +Z" (`packages/content/json/zones/north_entrance.json:2`), and `apps/web/src/renderer-setup.ts:203`
holds the renderer to it — capsule centre `y 1.15`, standing on a floor slab whose top is `0.2` —
**placed once before the first tick**, so he is never a falling body that has to be rescued (`PLY-008`).
The slab, the perimeter walls, the entry doors and the bus stop are the zone's own props with real
colliders (`WRLD-003`); the hallway stub survives only as the labelled empty-pack fallback.

**And it stops at the door.** Behind the glass is `RNDR-008`'s placeholder — one ground plate and one
gradient backdrop, nothing else. The school's world is thin at its edges: its two PA speakers and its bus stop
are props with nothing behind them — no system in `packages/game-core` reads a `pa_speaker`, and there is no
bell, no announcement, no bus, no teacher route — and the bus stop stands *inside* the sealed north perimeter
(`docs/ws6/02_change_requests.md:110-111`), which is `CONTENT-003`'s booking (`PACKETS.md:355`). The fire
alarm is the only prank whose wiring reaches from a keypress to a
stage. There are two prank records in the pack; the other one is content and prompt-candidate tests.

**The suite is green, and it is not the page.** All eight gates exit 0 on this tree — `CLEAN-003` ran
`pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm test:e2e`,
`pnpm content:validate`, `pnpm assets:validate`, `pnpm build` (logs kept in `/tmp/clean003-final.*.txt`, per
`AGENTS.md` §4): **2,282 unit tests** in 96 files, **153 integration cases** in 23 files, **26 Chromium e2e
cases** in 2.0 minutes — one attempt died on a Playwright trace-write `ENOENT`, not on an assertion, and both the
re-run of the whole suite and the re-run of that case alone are green — `content:validate` **16 files / 528 records / 0 errors / 3 warnings**,
`assets:validate` **1 manifest / 5 entries / 0 errors**. Those are this run's totals from those commands.
The wave's five rows count the same tree from five different branches: `WRLD-006`'s gate measured
**94 files / 2,209 unit tests** and **22 files / 148 integration tests**, and the four rows after it account
for the two files, seventy-three unit tests and five integration cases this run measures — an edition of this
file that added one row's deltas and called them the wave's would be off by an order of magnitude.
`docs/RUNNING.md`'s CI table was two waves behind (`53 files / 1137 unit tests`); `CORE-003` flagged it
for this packet, and this PR brings it to the numbers above.

## What you actually see when you run it

| You run | You see | What is actually true |
| --- | --- | --- |
| `pnpm dev` → `http://localhost:5173/` | The north entrance: Roger standing on the lobby floor facing into the school, the entry doors behind him, the debug panel open, the notebook HUD at heat 0 / score 0 | The zone is content-authored and collidable (`WRLD-003`, `WRLD-006`); the spawn is the authored point, settled before frame one (`PLY-008`); the HUD's score box mirrors `score.awarded` and the overlay's `score:` slot prints `ScoreSystem.value()` (`SCI-001`, `boot.ts:1367-1372`), not `n/a` |
| Same page, one `W` | He walks south, into the school, and the follow camera keeps its distance | Third-person control with real collisions; the camera's orbit, pitch and zoom limits are pinned in pixels by `e2e/visual-smoke.spec.ts`, which also pins that walking north stops at the wall's own number |
| Same page, walk north to the glass | The entry doors, and behind them a flat plate and a gradient | `RNDR-008`'s labelled placeholder — a ground plate and a backdrop. There is no street, no bus bay, no sky beyond the gradient |
| Same page, walk into the pull station, press `E` | The chip `E — Fire Alarm Pull Station`, then the alarm's stages: bell, lamp, heat, score | `PRNK-004` retired `boot()`'s `F` chord, so the bound `interact` key is the only route in, and `interaction-prompt-system.ts:480-482` sends `{ propId, position }` with no verb at all — the definition's `triggerVerb: "pull"` (`json/pranks/fire_alarm.json:9`) is display copy now. **No e2e spec drives this, and no human has watched it** (`TRUE-3`), and the walk to the station is its own unproven step: the pull station is a `zone.hallway_north_1` prop at `(-1.9, 0, 39.7)` (`hallway_north_1.json:186-199`) that the prompt system offers only because `boot()` builds candidates from all 52 props rather than one zone's (`boot.ts:1446`) |
| Same page, press `` ` `` | The debug panel disappears, and the next page load keeps it hidden | `CORE-003`: the press writes `settings.showDebugOverlay` through the save service, and the saved value outranks `?debug=` on later loads. The rows, the fold and the click target have still never been looked at (`TRUE-1`) |

## What Wave 6 changed, packet by packet

Five code packets — PRs #76 and #78–#81 — plus this file's own cleanup. Each one closed something the
previous edition of this document asserted was broken:

- **`WRLD-006` (#76)** — the boot zone is resolved from content instead of the hard-coded
  `"hallway_north_1"`.
- **`PLY-008` (#78)** — placement is the authored `fresh_session` point, set before the first tick and
  yaw-precise. No more hand-placed capsule that lands on its side (`PLY-004`'s bug).
- **`PRNK-004` (#79)** — the prompt chip and the accept key come from the binding, so the fire alarm answers
  the key the game actually binds. This closed **F-1** (`docs/packets/PRNK-002.md:237`), the mismatch between the prop
  chip's keycap and the definition's `triggerVerb: "pull"`, by making the content verb irrelevant rather
  than by editing content: `InteractionStartRequest` carries `{propId,
  position}`, no verb travels to the executor, and the executor leaves an absent verb unchecked.
- **`RNDR-008` (#80)** — the outside got two named objects, and the first cut of them drew nothing; the
  row is in `docs/packets/LOG.md`.
- **`CORE-003` (#81)** — the debug panel became a saved setting on a real key, and `bootState()` stopped
  describing a free-fall: the spawn above is the other half of that row.
- **`CLEAN-003` (this PR)** — the truth docs stopped describing the pre-Wave-6 build, and `AGENTS.md` §4
  wrote down the scratch-file rule this file's research obeyed (`D-773`).

Wave 6's own ledger is still open on four items: **F-2**, **F-3**, **CR-6-2** (the camera's initial yaw is
not placeable — `CameraInitialFraming` carries `presetId`, `fieldOfViewDeg` and `distance`, no rotation),
and **`TRUE-3`**, the one that matters here: no e2e spec drives the interaction prompt, so nobody has
watched the chip, the `E`, the bell and the heat land in a browser.

## Scorecard

| Thing | Verdict | Evidence |
| --- | --- | --- |
| **Boot reaches a running loop** | **yes, verified in Chromium** | `apps/web/src/boot.ts` returns a `BootResult`; a real rAF driver and a 100-frame wait — `e2e/smoke.spec.ts`, 26 cases green on this tree |
| **`boot()` composes the product** | **yes, verified to `content:validate`** | the boot banner prints zone, colliders, prop and system counts; the pack is 16 files / 528 records / 0 errors / 3 warnings (52 props, 2 zones, 2 pranks, 8 characters) |
| **Player control** | **yes — third-person follow with real collisions** | `packages/player-control`, `apps/web/src/boot.ts`; camera orbit/pitch/zoom limits and a wall stop asserted in pixels by `e2e/visual-smoke.spec.ts` |
| **Where the player starts** | **yes — the authored content spawn, never watched** | `boot-spawn.test.ts` pins `(0, 1.15, −6)` at `yaw 0`; `e2e/smoke.spec.ts` settles him there and names the zone |
| **The boot zone collides** | **yes** | `WRLD-003` static colliders from `collidersFromPropRecords` (`packages/physics2d`); the north-wall stop is measured against the wall's own number |
| **World containment holds** | yes | `WRLD-003` — soft-reposition / clamp / stop-at-bounds, no teleport loops |
| **The outside** | **yes, as a placeholder only** | `RNDR-008` — `packages/render-three/src/exterior.ts` (313 lines): ground plate + gradient backdrop. `D-771` ships the placeholder and stops; the diorama is unassigned and flagged for the human (`docs/ws6/00_decisions.md:222-225`, `:422`) |
| **Standing on the floor** | yes | `PLY-007` grounded stance — heel contacts, feet flat, pelvis height measured |
| **Character renders and animates** | yes, in pixels and in JSON | `VIS-001` moved the *route choice* to the boot seam: `boot()` asks the asset source it hands the renderer whether each body it is about to draw is served, draws the served bytes, and drops to the labelled fallback capsule only on an explicit "not there" — an unanswered probe stays on the glTF route rather than reading as an absent asset. What it chose prints on the `draws:` overlay segment, and an absent asset additionally raises a `character-draw:<entityId>` degradation record with zero renderer entities; crowd bodies stay CRWD-005's call inside the zone renderer. Otherwise unchanged since `CHRP-004`: GLB content bound into `rigs[].clips`, named run key on the loop, `e2e/character-assets.spec.ts` |
| **Camera** | yes, and only the built-in rig | `CameraRig` follow mode, user-input guard, history; **`CR-6-2` open** — no initial yaw contract, so Wave 6's facing claim is Roger's transform, not the camera's |
| **Score** | **yes — a real accumulator, and it prints** | `SCI-001`: `packages/game-core/src/score/score.ts` (98 lines) feeds `boot.ts`'s `scoreState`, which is what the HUD score box renders. A paying prank moves it; nobody has watched one pay |
| **Debug panel** | **yes — a saved setting, not a dev-only flag** | `Backquote` in `packages/input/src/bindings.ts` → `apps/web/src/debug-panel-toggle.ts` → `save.load().settings.showDebugOverlay`; `e2e/smoke.spec.ts` asserts the toggle and that the next load obeys the save, not the URL flag |
| **Input** | yes | `packages/input`: raw events → `IntentSnapshot`; the table is **16 actions, 10 of them bound on 17 sources** (`packages/input/src/bindings.ts` — the overlay prints the counts, and `boot.test.ts:2326` pins the string), pointerlock mouse-look, no legacy WASD |
| **Interactions** | **yes, and the chip finally matches the key** | `PRNK-004`: `keycapLabel` / `keyHint` resolve the bound physical key — `E — Fire Alarm`. `InteractSnapshot.verb` still holds a keycap under a verb-shaped name (owed rename) |
| **Pranks** | one, end to end from a keypress | the fire alarm's five stages (`packages/game-core/src/pranks/executor.ts`, `BellSystem`, the witnessed-heat gate); the second prank record is content and tests |
| **Save persistence** | yes | `packages/save` IndexedDB, schema-checked, versioned, quota-degrades |
| **Loop ticks / EventBus / diagnostics** | yes | `GameLoop`, typed bus with quarantine + replay, `__RBR2__` counters |
| **Crowd / Authority / Clock / Buses / Cutscenes / Barks / Audio / Save+Load flows** | unchanged from the last edition | `packages/crowd`, `npc-authority`, clock and bus systems, `packages/cutscene`, `packages/audio`, `packages/save` — none of them got a Wave 6 packet; the human-verified rows above are the ones that changed |

## The `boot()` composition, since that is where the claims concentrate

The previous edition's four reasons for believing "`boot()` composes the product" all still hold, with two
amendments:

1. **It composes, and it stops hard-coding the world.** The boot zone is resolved from the pack rather than
   written as a string (`WRLD-006`), which is why "the boot zone is the north entrance" can be said at all.
   The prompt path likewise reads the key map instead of guessing a key (`PRNK-004`).
2. **It loads content, and content drives both views.** `loadContentFromPacks(packs, {root: "/content/json/"})`
   yields 16 files / 528 records / 0 errors / 3 warnings — `pnpm content:validate` is a gate, not a promise.
   The 52 prop records feed physics (`collidersFromPropRecords`) and the renderer's prop list
   (`propStubSources`) from the same source, which is why the zone and its contents stopped disagreeing.
3. **It keeps the frame graph correct.** WebGL context built before the renderer is constructed; context
   loss and restore both handled (`apps/web/src/boot.ts`, `packages/render-three/src/context.ts`).
4. **It is honest about degradation.** Every fallback pushes a labelled string into `BootResult.messages`,
   which is what the debug panel renders. `apps/web/index.html` is 60 lines of markup and zero logic.
5. **It has real tests**, and they got sharper in Wave 6: `boot-spawn.test.ts` pins the authored placement
   (`(0, 1.15, −6)`, `yaw 0`, the `north_doors` placement line in the boot record) and `e2e/smoke.spec.ts`
   pins the zone name, the settled position, the overlay's identity rows and the backquote toggle.

One citation in the old edition is now dead: `bootState()`, the symbol it pointed at for the free-fall
(`boot.ts:470-483`), does not exist anywhere in `apps/web/src`, `e2e/` or `test/` on this tree
(`grep -rn bootState apps/web/src e2e test` → no matches). The free-fall and the symbol that described it
are both gone; that claim was verified against the previous tree, not this one.

## The arithmetic

**Eighty-one merges are on `main`, and fifty-one of them landed in the twelve days since this file was last
measured** — roughly four a day. Of those eighty-one, **thirty-four touched `apps/web/src`**
(`git log --first-parent --merges origin/main -- apps/web/src | wc -l` → 34), including `PRNK-004`, the
**seventh** attempt at an interaction prompt that fires and the first that reads the binding rather than
guessing a key. `apps/web/src/boot.ts` is **2,543 lines, of which 1,286 carry a comment marker (51%)** — the
proportion is this project's actual defence: an assertion in a truth doc that disagrees with a comment or a
test in the repo is an arbitration item, not a judgement call. The tracked TypeScript / TSX / CSS tree
measures **50,389 lines excluding `*.test.*`** — that is a size, not a product/test split; the figure still
contains `test/` and `e2e/`.

## What is still missing — and where it is booked

| What | Status | Where it is booked |
| --- | --- | --- |
| A human watching the game run | **open** | `TRUE-1` … `TRUE-6` (`docs/ws6/00_decisions.md`), `08:178`, `D-775` — nothing in this file has been watched, only asserted |
| `TRUE-3` — press `E`, watch the alarm | **open, and nothing drives it** | no e2e spec exercises the interaction prompt; `PRNK-004`'s row says so, and `TRUE-3` is the acceptance evidence for the whole prompt chain |
| The walk from the spawn to the shipped pull station | **unproven** | Roger spawns at `north_doors` (`z −6`, `packages/content/json/zones/north_entrance.json:20-27`) and the pull station is authored into the *other* zone, `zone.hallway_north_1`, at `(-1.9, 0, 39.7)` (`packages/content/json/props/hallway_north_1.json:186-199`) — some 46 m away; the entrance's only authored exit is the connection at `z 10` (`packages/content/json/zones/north_entrance.json:14-19`), and nothing asserts it is walkable. The boot rig that proves the wiring sidesteps all of it with `ZONE_ID = "zone.hallway.test_stage"` (`test/prank-executor-boot.test.ts:67`) and Roger standing four metres from the prop (`:120`) |
| The prank's zone gate, on the page | **inert, not enforcing** | `allowedZones: ["zone.hallway*"]` (`packages/content/json/pranks/fire_alarm.json:11`) is checked only against `save.current().progress.currentZoneId` (`apps/web/src/boot.ts:1424`, whose own comment at `boot.ts:1378-1381` says boot "does not invent a position→zone index"), and nothing in `apps/web` writes that field — `SaveService.setCurrentZone` (`packages/game-core/src/core/save/save-service.ts:167-170`) has no caller outside its own tests — so `zoneOf()` hands `zoneAllowsPrank` an `undefined`, which it answers `true` (`packages/game-core/src/pranks/definition.ts:197`). Every zone-scoped prank is therefore zone-unscoped on the page, and the overlay's `zone:` field reads the same unset value (`boot.ts:2024`) |
| The world outside the door | placeholder only | `D-771` ships one named placeholder and books no facade, sky, weather or diorama (`docs/ws6/00_decisions.md:222-225`); the diorama is flagged for the human, unassigned (`:422`); `docs/ws6/02_change_requests.md:110-111` records `prop.bus_stop.north_01` standing at `z −18`, six metres *inside* the sealed `z −24` north perimeter, which is `CONTENT-003`'s Part A (`PACKETS.md:355`) |
| Dead and mismatched content data | open | `triggerVerb: "pull"` in `packages/content/json/pranks/fire_alarm.json:9` is display copy the executor no longer reads (`D-768`), so it can no longer refuse a start but is still spelled differently from the prop chip; `hallway_nearest_punishment` is an unused spawn use; the three `content:validate` warnings are `vfx.steam_burst`, `vfx.stink_cloud`, `item.bottle_rocket` — content's, not this file's |
| `InteractSnapshot.verb` | holds a keycap under a verb-shaped name | `docs/packets/LOG.md:2044` — may want renaming to `keycap` |
| The camera's initial yaw | not a contract | `CR-6-2` (`docs/ws6/00_decisions.md`) |
| Prank coverage | one prank wired from keypress to stage | **unbooked** — no packet or decision carries a second |
| `docs/packets/PRNK-002.md:237` | still records F-1 as "a content mismatch, not boot", which `D-768` adjudicated the other way | that packet's own file should correct it (`docs/packets/LOG.md:2042`) |
| The last edition's gate evidence, `tmp/ws5-gates-2026-12-26.md` | **a dead citation** — no `tmp/` directory exists in the tree or in git on this branch (`git ls-files tmp` → nothing) | Gate evidence now travels as an excerpt in the PR with the command named, which is `AGENTS.md` §4 / `D-773`; nothing under the repo is a scratch file |

## Closing the gap

The last edition of this file said a player-visible ten-second opening was two or three packets away and
would need a content decision first. Wave 6 spent five packets and a cleanup landing exactly that opening
without the content decision: the zone, the spawn, the prompt key, the placeholder outside, the overlay as a
setting. It bought the doorway. It did not buy what is behind the doorway, and it did not buy anyone
watching.

The remaining gap is small and specific: **look at it**. `TRUE-1` … `TRUE-6` cost a browser and a witness,
not a packet. Behind that sit the world outside the entry glass and a second prank with real wiring.

## The honest version

There is a game here. The one prank the pack ships is wired end to end: a pull station's chip reads its key
off the binding, that key opens the executor's five stages, and a bell, a lamp, heat and points are meant to
follow. None of it has been seen happening, and the walk to it is not the freebie the old text implied: the
station is authored into the *other* shipped zone (`zone.hallway_north_1`, at `z 39.7` — some 46 m south of
the spawn), and no test asserts Roger can cross the authored connection at `z 10` (`packages/content/json/zones/north_entrance.json:14-19`)
to reach it. What is proven is the composition, in a test rig that stands Roger four metres from the prop on a
staged zone (`test/prank-executor-boot.test.ts:67,120`). What exists is the loop's insides plus a doorway.
What is missing is everything outside the doorway, and someone watching any of it happen.

## Appendix — what the `fcce371` edition measured

Kept so the rewrite leaves an audit trail. Each line was true of the tree it measured and is false of this
one:

- The boot scene was the renderer's hallway stub and the hallway had **no colliders** — Roger free-fell
  through decorative geometry. The stub is now the empty-pack fallback, and the boot zone is
  `zone.north_entrance` with static colliders.
- The player was placed at `(0, 2.75, 1.5)` at 50 m/s, speed ≈ 1.177 at tick 20 and still falling — a body,
  not a stance. He is now placed at the authored `north_doors` point before the first tick and stays there.
- The overlay printed `score: n/a` because nothing read the score; the score box renders `ScoreSystem`'s
  accumulator now.
- The debug panel existed but was reachable only by URL (`?debug=1`). It is a saved setting on `` ` ``.
- Six attempts at an interaction prompt had shipped and none had been watched; the seventh (`PRNK-004`)
  reads the binding, and it too is still unwatched.
