# Workflow 6 — the school tells the truth

This directory is the plan of record for Wave 6. It follows the same contract as `../ws4/` and
`../ws5/`: this `README.md` is the map, `00_decisions.md` is the why, `01_sequence.md` is the build
order (and wins when this file disagrees with it), `02_change_requests.md` is every edit this wave
wants and may not make.

The wave ships as a docs-only PR (`plan/WS6-the-school-tells-the-truth`) — Wave 2 through Wave 5 all
used a `plan/` branch because a plan carries no packet ID and so is not a `task/` branch (08:199). The
six packets it books are listed in §3 and in `PACKETS.md`; each one is a separate
`task/<PACKET-ID>-<slug>` branch off the newest `main`, one PR, packet paperwork in
`../packets/<PACKET-ID>.md`.

---

## 1. What Wave 5 left, and what this wave owes

Wave 5 ended with a school that *works*: a designer that paints, a Roger who runs and crouches, a crowd
of sized bodies, a monitor with a sight cone, barks, a synthesised score and an alarm that blinks for
ten seconds (`../ws5/01_sequence.md` §5–§6). It also ended with a school that **misdescribes itself**.
Every gap below is a place where the tree, the records and the prose disagree with each other, and not
one of them needs a new gameplay system to close:

| The school says | What the tree actually does | What Wave 6 does about it |
|---|---|---|
| "`manifest.json` boots `zone.north_entrance`" (`packages/content/json/manifest.json:3`) | Nothing reads `bootZoneId`. A fresh session renders whichever zone comes first out of `SHIPPED_ZONES` (`packages/content/src/index.ts:247-250` concatenates the hallway first), so the first frame is the hallway (`apps/web/src/renderer-setup.ts:98-101`) | `WRLD-006`: the manifest's claim is resolved in one place and a fresh session lands in the zone the `fresh_session` spawn point belongs to |
| "`spawnPoints[].use: "fresh_session"` is where a new session starts" (`packages/content/json/zones/north_entrance.json:20-28`) | `boot()` calls `physics.world.createCharacter(PLAYER_ENTITY_ID, PLAYER_CHARACTER)` (`apps/web/src/boot.ts:1090`) and never places it; the authored spawn and its `yawRadians` have no consumer | `PLY-008`: the spawn record becomes the character's placed pose and the camera's initial yaw |
| "`E` — Fire Alarm Pull Station" (`packages/content/schemas/prop.schema.json:59`; `packages/content/json/props/hallway_north_1.json:196`) | The prompt asks the executor for verb `E`, the prank record answers `pull` (`packages/content/json/pranks/fire_alarm.json:9`), and the executor refuses with `wrong_verb` (`packages/game-core/src/pranks/executor.ts:365-369`) — finding **F-1** at `PACKETS.md:490` | `PRNK-004`: the request stops carrying a verb it never resolved, and the shipped pair runs |
| "Do not render the outside world for v0.1; keep a placeholder skybox/backdrop" (`docs/context/05_CONTENT_AND_SCHOOL_MAP.md`, v0.1 boundary) | `packages/render-three/src/render-three.ts:144` defines a background **colour** (`0x1b2130`) that `:453` assigns to the scene; there is no backdrop object, no ground and no named placeholder | `RNDR-008`: one named placeholder exterior — a backdrop and a ground plane — with the colour demoted to the last resort |
| "`?debug=0` hides the panel, and a saved setting wins" (`docs/RUNNING.md:50`) | Correct, but the panel is only reachable from the URL: `debug` is in the canonical action set and deliberately unbound (`packages/input/src/bindings.ts:18`), so a player cannot turn it on in the build | `CORE-003`: the overlay becomes a setting a player toggles and keeps |
| "The capsule is Roger … and it really is free-falling" (`README.md:21-26`) | `WRLD-003` put floor slabs under both shipped zones; `e2e/smoke.spec.ts` now asserts Roger **rests** on the authored floor (`AUTHORED_FLOOR_TOP_Y = 0.2` at `:204`, `PLAYER_REST_Y = 1.15` at `:205`, `toBeCloseTo(PLAYER_REST_Y, 2)` at `:574`) | `CLEAN-003`: the first-load paragraph, `STATE_OF_THE_GAME.md`'s rows for what this wave touched, and the flag tables are corrected in a packet with a diff |

The last row is the wave's name. Five of the six gaps are *code that owes the records an answer*; the
sixth is *prose that owes the code an answer*. Neither kind needs a change request on someone else's
file except the two stated in `02_change_requests.md`, and neither kind needs a canon edit: every claim
above is already in the canon the repo has, and the tree is what has to move.

Two things are **not** in this wave, and saying so is part of the plan: nothing here is a gameplay
ceiling WS5 left open (catch and BUSTED, pathfinding, the crouch collider, recorded voices, a fourth
student body, per-zone music — all still open at `../ws5/01_sequence.md:333-341`), and nothing here
edits `docs/context/**` (08:417). Wave 6 is a repair wave; its ambition is that the school stops
lying, not that it grows.

---

## 2. The six lines a person can check (`TRUE-1` … `TRUE-6`)

Wave 5 asked "can I feel it". This wave asks "**is it true**", so each line pairs a **witness** (a
claim in a document, or a thing a person does in one `pnpm dev` sitting) with a **proxy** (what a gate
asserts when nobody is looking). The proxy never replaces the witness; both are recorded in the
packet's verification table, and a packet that serves none of these lines is off-wave (`CLEAN-003` is,
deliberately, and says so).

| # | The line | Witness (one sitting) | Proxy gate |
|---|---|---|---|
| **TRUE-1** | You open your eyes where the school says you do | `pnpm dev` in a browser with no save: the overlay's content line and the first frame both name the north entrance | Unit: `bootActiveZones` picks the boot zone for a fresh session and the saved zone when one exists; e2e: the loop boots with `zone.north_entrance` at weight 1 and the hallway at weight 0 |
| **TRUE-2** | Roger is standing at the doors | The first frame shows Roger on the lobby floor inside the north doors, facing into the school; he does not fall | E2E: his XZ is the authored spawn `(0, -6)` within a tolerance, his `y` settles at the authored-floor rest pose, and the camera yaw is the spawn's `yawRadians` |
| **TRUE-3** | The alarm answers the key the prompt names | Stand at the alarm: the chip reads `E — Fire Alarm Pull Station`, press `E`, the flow starts and the lamp blinks | Unit: the prompt's request carries no verb and its snapshot still reports `E`; integration: the shipped prop/prank pair starts with no refusal; the executor keeps refusing `wrong_verb` for a caller that does supply a different verb |
| **TRUE-4** | The world has an edge you can see | Turn north past the facade: a backdrop and a ground plane, not the void colour | E2E: a north-facing frame has backdrop pixels above the horizon and ground pixels below it, and the backdrop object is the named placeholder; `SCENE_BACKGROUND_COLOR` remains only as the fallback |
| **TRUE-5** | The panel is yours to keep | Toggle the overlay with the bound key, reload the page, the panel is still as you left it; `?debug=` still works when nothing was saved | Unit: one toggle writes one `save.updateSettings`; a saved setting beats both `?debug=` values; an unparseable flag changes nothing; e2e: the key hides the panel and a reload keeps it hidden |
| **TRUE-6** | The documents match the build | Read `README.md`'s first-load paragraph and do what it says — you arrive at the north doors standing, and the alarm answers `E` | No gate can check prose: the PR quotes the old paragraph and the new one side by side, and every claim in the new text is backed by a line the packet above shipped |

`TRUE-1` … `TRUE-6` are this wave's only acceptance lines. `TRUE-6` is deliberately ungated: 08:178
wants evidence a reviewer can look at, and for a document the evidence *is* the diff plus a pressable
claim.

---

## 3. The six packets

`01_sequence.md` §2–§6 is authoritative for order and gates. This is the shape:

| Order | Packet | Sub-wave | Serves | One line |
|---|---|---|---|---|
| 1 | `WRLD-006` | 6A | TRUE-1 | The manifest's boot zone is resolved, read and rendered; a fresh session lands where the `fresh_session` point is (the manifest branch needs CR-6-1; the packet ships without it) |
| 2 | `PLY-008` | 6A | TRUE-2 | Roger is placed at the authored spawn with the authored facing, on the floor, before the first tick |
| 3 | `PRNK-004` | 6B | TRUE-3 | The alarm stops refusing `E`: the request carries no verb, the prompt still prints the keycap, the pair runs |
| 4 | `RNDR-008` | 6C | TRUE-4 | A named placeholder exterior: a backdrop and a ground plane, quality-tier aware, colour as fallback |
| 5 | `CORE-003` | 6D | TRUE-5 | The debug overlay becomes a persisted player setting with its canonical (unbound) action bound |
| 6 | `CLEAN-003` | cleanup | TRUE-6 | AGENTS §4's `/tmp` rule, `README.md` first load, the flag tables and the touched `STATE_OF_THE_GAME.md` rows |

The first two are one sitting's worth of work split into two witnesses (where you are; whether you are
standing), the third is the only packet that repairs a *recorded* finding, and the last is this wave's
off-wave bookend, the way `CLEAN-001` was Wave 5's.

---

## 4. The one principle, restated because it decides the order

**A lie is fixed where it is told, and the first lie is where you stand.** `WRLD-006` is first
because every later witness — the alarm, the exterior, the overlay — is a statement about a place a
player has to *be in*, and a session that opens in a zone the manifest disowned makes every later
claim about "the north entrance" unverifiable. `PLY-008` follows it because a zone you land in but
cannot stand in is still a lie; `PRNK-004` is third because the alarm is the first object whose
contract disagrees with itself, and its record predates every other object in the wave;
`RNDR-008` is fourth because the doorway Roger now stands in finally has an *outside* to look at;
`CORE-003` is fifth because the overlay is the instrument the wave's own evidence is read through, and
it must not be a flag-only privilege by the time the wave claims anything. `CLEAN-003` is last, off
the sequence, because prose can only be corrected against a tree that has stopped moving.

Corollaries (unchanged from WS4/WS5, and still enforced):

1. **One packet, one visible change.** A PR that adds the boot zone *and* the spawn *and* a camera tweak
   is three witnesses and one review.
2. **The mock adapters carry the unit tests; the browser carries the smoke.** `MockPhysics`,
   `MockRenderer`, `MockInput` and the two vite dev pages are the acceptance surface. Unit tests are
   colocated (`vitest.config.ts` includes `packages/*/src/**/*.test.ts` and `apps/*/src/**/*.test.ts`);
   `test/` is integration-only.
3. **A gate that did not run says so** (WS4 D-755, re-asserted by WS5 D-756). This box has no `gh` and
   no `GITHUB_TOKEN`; the plan's own PR therefore records every runtime gate that was not executed as
   **not run**, with the exact reason, and the packets inherit that duty. The toolchain itself exists
   here (`~/.local/share/pnpm/bin`; `node` 24.22.1 / `pnpm` 12.29.0, simply not on `PATH`), which is a
   `PATH` note, not an excuse.

---

## 5. What this wave does not decide

Flagged here, answered nowhere in this directory (08:388):

- **Catch and BUSTED** — `AUTH-002` is still unbooked, and the cone `AUTH-003` shipped is the only thing
  Wave 6 admires from a distance.
- **Pathfinding, crouch collider, recorded voices, a fourth student body, per-zone music** — WS5's
  handoff list, untouched (`../ws5/01_sequence.md:333-341`).
- **Proximity streaming** — `bootActiveZones` hands every zone a weight today; whether weight is a
  *load* instruction or a *render* instruction is `WRLD-004`'s question, not this wave's.
- **Whether the save ever owns a position** — `00_decisions.md` Q3 leaves the save at zone-level
  granularity, which is what makes a spawn *point* canonical.
- **Thermal canon and score** — both still live outside this wave.

---

## 6. How to read this directory in order

1. `00_decisions.md` — eight decisions (D-768…D-775), the canonical-rules table and the four questions
   the human still owns.
2. `01_sequence.md` — the orders, the owned paths, the exit gate for each, the gate matrix and the
   handoff into Wave 7.
3. `02_change_requests.md` — CR-6-1…CR-6-3 (the third one filed after order 1 merged, and it belongs to
   `CONTENT-003`) plus the list of what this wave deliberately does not
   request.
4. This file again, for the shape.

Measured against `main` at **`7bb7db7`** (PR #74, `CLEAN-001` merged, 2026-12-28), which is the tree
that already contains `WRLD-003`'s floor slabs and `PRNK-002`'s F-1. Every line number in this
directory was read on that tree, with the shell's own output kept in `/tmp` rather than in the repo —
which is the rule `CLEAN-003` finally writes into `AGENTS.md` (D-774).
