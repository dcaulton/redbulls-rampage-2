# Workflow 7 — make the foundation observable and exercisable

This directory is the plan of record for Wave 7. It follows the same contract as `../ws6/`: this
`README.md` is the map, `00_decisions.md` is the why, `01_sequence.md` is the build order (and wins
when this file disagrees with it), `02_change_requests.md` is every edit this wave wants and may not
make.

The wave ships as a docs-only PR (`plan/WS7-foundation-observable`). The packets it books are listed
in §3 and in `PACKETS.md`; each one is a separate `task/<PACKET-ID>-<slug>` branch off the newest
`main`, one PR, packet paperwork in `../packets/<PACKET-ID>.md`.

Agents implementing a packet read this directory and the corresponding file in `docs/packets/`. They
do not invent scope beyond what those files name.

---

## 1. What Wave 6 left, and what this wave owes

Wave 6 closed the truth gaps: the boot zone is read, the spawn is placed, the prompt verb reaches the
executor, and the prose caught up. The systems the original v0.1 ask required now exist and are
instantiated in `boot()`. What is still thin is the *experience* those systems were meant to produce,
and the *developer surface* for exercising them.

Five gaps remain between the current tree and a playable vertical slice:

| Gap | What exists | What is still missing |
|-----|-------------|-----------------------|
| Readable authority loop | State machine, route follower, one authority entity | A visible, understandable patrol → notice → chase → catch that does not require the debug overlay |
| Prank payoff | Executor, two records, heat/score wiring, alarm blink | World response that feels connected (sound, readable student reaction, authority reaction) |
| Visual identity | Character records, glTF pipeline, designer, some `.glb` files | On-screen result that reads as characters in a school rather than capsules/boxes |
| Occupied school | Crowd system, bark director | A hallway that feels populated; ambient sense of morning arrival |
| Full vertical slice | Most pieces wired | A continuous, understandable playthrough from spawn to BUSTED without developer knowledge |

This wave does **not** close all five. It makes the foundation *observable and exercisable* so the
next waves can close them with less guesswork, and it delivers the first concrete improvement to the
debug surface that currently renders off-screen and under the HUD.

## 2. What this wave ships

| Packet | What it makes true |
|--------|--------------------|
| `DEV-001` | The debug overlay is a parkable floating panel that stays on screen and can drive heat, score, and a prank without gameplay |
| `AUTH-004` | The authority state is readable on screen (state label + simple visual cue) and can be forced from the debug panel |
| `PRNK-005` | Firing a prank from the debug panel (or the prompt) produces a visible, named effect the player can see without reading logs |
| `CRWD-004` | The crowd count and a simple presence cue are visible; the debug panel can show why the hallway looks empty |
| `VIS-001` | The player and authority render as their glTF when the asset is present; the capsule is an explicit fallback, not the default look |

`VIS-001` is the only packet that touches the visual path. It does not introduce new art. It makes
the existing glTF path the one the player sees when the asset exists.

## 3. What this wave does not do

- No new prank records.
- No new zones.
- No Blender or photogrammetry pipeline.
- No mobile work.
- No changes to package boundaries or the event bus contract in `packages/shared`.
- No attempt to make the full vertical slice feel good. That is a later wave, once these five are
  observable.

## 4. Branch and merge

Docs-only PR on `plan/WS7-foundation-observable`. Implementation packets branch from newest `main`
after this plan merges. Never commit packet work onto another packet's branch. Never to `main`.
