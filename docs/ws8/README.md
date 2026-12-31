# Workflow 8 — make the vertical slice feel like a game

This directory is the plan of record for Wave 8. It follows the same contract as `../ws7/`: this
`README.md` is the map, `00_decisions.md` is the why, `01_sequence.md` is the build order (and wins
when this file disagrees with it), `02_change_requests.md` is every edit this wave wants and may not
make.

The wave ships as a docs-only PR (`plan/WS8-vertical-slice-feel`). The packets it books are listed
in §3 and in `PACKETS.md`; each one is a separate `task/<PACKET-ID>-<slug>` branch off the newest
`main`, one PR, packet paperwork in `../packets/<PACKET-ID>.md`.

Agents implementing a packet read this directory and the corresponding file in `docs/packets/`. They
do not invent scope beyond what those files name.

---

## 1. What Wave 7 left, and what this wave owes

Wave 7 made the foundation observable and exercisable: a parkable debug panel that can drive heat,
score, and a prank; authority state that is visible and forceable; a named visible effect for the
fire alarm; a crowd count that matches entities; and glTF preferred when the asset resolves.

What is still thin is the *experience* of the vertical slice the original v0.1 ask described: spawn
at the north entrance, move, pull the fire alarm, see the school notice, be chased, get caught, see
BUSTED, resume. The systems exist. The moment-to-moment result does not yet read as that loop.

This wave closes that gap for one hallway. It does not add new zones, new prank records, Blender
pipelines, or mobile work.

## 2. What this wave ships

Eight packets, partitioned into two streams so two agents can work in parallel with minimal merge
conflict.

**Stream A — gameplay loop** (owns game-core authority/prank reaction paths and boot wiring for them):

| Packet | What it makes true |
|--------|--------------------|
| `AUTH-005` | Suspicion and chase are readable in the world (feedback cue, simple LOS break) without the panel |
| `PRNK-006` | Firing the alarm raises a visible authority reaction (not only heat) |
| `CUT-003` | Catch → BUSTED cutscene is reliable and the resume path is clear |
| `LOOP-001` | A debug-driven vertical slice path exists that exercises spawn → prank → notice → catch → BUSTED |

**Stream B — presence and presentation** (owns renderer, character visuals, and ambient audio):

| Packet | What it makes true |
|--------|--------------------|
| `CRWD-005` | Crowd members have a simple visual presence cue beyond a count (motion or density marker) |
| `RNDR-009` | The hallway has a lighting/material pass so it no longer reads as flat boxes |
| `CHAR-005` | Player and authority glTF show a readable stance or simple animation state |
| `AMB-001` | A minimal ambient school bed (or looping cue) is audible when the zone is active |

## 3. Parallel claim rules

Two agents may run at once if they obey these rules:

1. **One packet per agent at a time.** Finish and push before claiming the next.
2. **Stream A and Stream B do not share owned files.** An agent working a Stream A packet does not
   edit `packages/render-three/**`, `apps/web/src/renderer-setup.ts` (except a one-line call site
   already named in the packet), or `packages/audio/**`. An agent working a Stream B packet does not
   edit `packages/game-core/src/authorities/**`, `packages/game-core/src/pranks/**`, or the cutscene
   trigger path.
3. **`apps/web/src/boot.ts` is shared.** Only one agent may have an unmerged change to `boot.ts` at
   a time. The other agent waits or files a change request. Prefer putting new wiring in a new
   module under `apps/web/src/` and calling it from boot in a single, named site.
4. **`apps/web/src/debug-panel.ts` is shared.** Same rule. Extend it only in the packet that owns the
   new control; the other agent reads it.
5. **No packet edits `packages/shared/**`.** File a change request instead.
6. **Claim order inside a stream is the sequence order.** An agent may skip ahead only if the
   skipped packet's "needs" is already merged.

If both agents finish their stream early, they may claim from a short overflow list in
`01_sequence.md` §Overflow. Those packets are optional and must still respect the ownership split.

## 4. What this wave does not do

- No new prank records or new zones.
- No Blender, photogrammetry, or new glTF authoring.
- No mobile-specific work.
- No changes to package boundaries or the shared event contract.
- No attempt to make the full school. One hallway, one loop.

## 5. Branch and merge

Docs-only PR on `plan/WS8-vertical-slice-feel`. Implementation packets branch from newest `main`
after this plan merges. Never commit packet work onto another packet's branch. Never to `main`.
