# Workflow 5 — the school feels real

This directory is the plan of record for Wave 5. It follows the same contract as `../ws4/`: this
`README.md` is the map, `00_decisions.md` is the why, `01_sequence.md` is the build order (and wins
when this file disagrees with it), `02_change_requests.md` is every edit this wave wants and may not
make.

The wave ships as a docs-only PR (`plan/WS5-feel-alive`) — the Wave 2, 3 and 4 plans all used a
`plan/` branch because a plan carries no packet ID and so is not a `task/` branch (08:199). The ten
packets it books are listed in §3 and in `PACKETS.md`; each one is a separate `task/<PACKET-ID>-<slug>`
branch off the newest `main`, one PR, packet paperwork in `../packets/<PACKET-ID>.md`.

---

## 1. What Wave 4 left, and what this wave owes

Wave 4 ended with a hallway that is *legible*: a prompt, one prank, a score chip, six render-only
students, one render-only hall monitor, procedural legs, a real audio graph and honest silence
(`../ws4/01_sequence.md` §6). Every one of those was a deliberate floor, not a ceiling. Wave 5 is the
list of ceilings the floor named:

| WS4 said out loud | What Wave 5 does about it |
|---|---|
| "Crowd physics — push, collision and pathfinding around props (Q3's open half)" | `CRWD-003` (contact) and `AUTH-003` (a body that can be bumped) — **pathfinding stays out** |
| "Real barks — the records exist, the bytes do not" | `BARK-002` (a trigger surface and an apology bark) — **bytes stay out** |
| "Score beyond the chip" | nothing here; a canon decision, not a packet |
| "Zone traversal" | nothing here; `WRLD-*` |
| "Animation is procedural … `blink`/`mouth_open` stay closed" | `ANIM-002` adds run and crouch *states* to the same integrator, not clips |
| "Audio is a stub and the gate is a promise" | `AUD-002` gives the graph something to play that needs no bytes at all |

Two things the human asked for that the tree cannot yet do without a request on an owned interface —
run/crouch input actions and a witness-conditional heat hook — are filed in
`02_change_requests.md` and are **stop conditions**, not TODO comments (`01_sequence.md` §1).

---

## 2. The seven lines a player can feel (`ALIVE-6` … `ALIVE-12`)

Wave 4's acceptance was "can I see it". This wave's is "can I feel it", so each line has a **witness**
(what a person does in a `pnpm dev` sitting) and a **proxy** (what a gate asserts when nobody is
looking). The proxy never replaces the witness; both are recorded in the packet's verification table.

| # | The line | Witness (one sitting) | Proxy gate |
|---|---|---|---|
| **ALIVE-6** | The designer is a tool, not a blank page | Open the designer dev page, pick `char.generic_student`, drag the turntable a full 360°, change a slot colour, save the JSON; the page paints on the first frame and again after every save | Playwright (a designer spec with its own `webServer`, added by the packet): canvas has non-zero client size and at least one rendered frame (`__designer.diagnostics.frames > 0`); `pnpm --filter @rbr2/character-designer build` exits 0 |
| **ALIVE-7** | Roger has legs with gears | Walk, hold run, hold crouch, turn on the spot through ±180°; the silhouette changes at each speed and the feet never slide backwards on the seam | Unit: the speed→gait table picks walk/run bands at the tuned thresholds; signed shortest-arc yaw is continuous across ±π; crouch lowers the pose and the authored speed |
| **ALIVE-8** | The school has a soundtrack | First click: a music bed and ambience start; a prank cue ducks it and it comes back; the mute key silences everything in one tick | Unit with a fake `AudioContext`: the director starts only after the gesture, ducks to the authored gain during `audio.sfx`, restores on the same tick the cue ends, mute is idempotent, nothing throws with zero assets |
| **ALIVE-9** | The crowd is people, not a column | Six students walk two-to-three abreast; three bodies are recognisably different; two of them are twins side by side | Unit: lane assignment never puts two members in the same lane on the same segment; the variant seed is stable per zone; twins resolve to the same variant id; content validation accepts the three student records |
| **ALIVE-10** | Bodies are bodies | Walk into a student: Roger stops, the student staggers and says sorry; walk into the monitor: the monitor stops and Roger is pushed out; a child-sized student and an adult-sized monitor behave differently | Unit: capsule radii come from each record's `stance`, contact resolves without interpenetration on the next tick, the bump port fires once per contact, the monitor's larger radius wins the resolution |
| **ALIVE-11** | Anything that can bark can be made to bark | Press the debug bark key on a named speaker: the history panel lists `audio.bark` with a resolved or honestly-missing asset | Unit: the director turns one trigger into exactly one `IAudio.playBark` with the record's speaker; a missing asset produces one log line and a resolved promise (WS4 D-752) |
| **ALIVE-12** | The prank is an event, not a sprite | Pull the alarm: the lamp blinks red for ten seconds, the bell loop runs and stops, and heat only moves if a monitor was in the cone | Unit: the lamp turns on and off at exactly 10.0 s; the loop cue is stopped at the same tick; heat delta is 2 with a witness and 0 without; cooldown still 30 s |

`ALIVE-6` … `ALIVE-12` are the wave's only acceptance lines. A packet that serves none of them is an
off-wave packet (`CLEAN-001` is, deliberately, and says so).


---

## 3. The ten packets

`01_sequence.md` §2–§6 is authoritative for order and gates. This is the shape:

| Order | Packet | Sub-wave | Serves | One line |
|---|---|---|---|---|
| 1 | `DSGN-003` | 5A | ALIVE-6 | The designer paints, and its 360° turntable gets a readout, a reset and a pose preview |
| 2 | `PLY-006` | 5A | ALIVE-7 | `run` and `crouch` become actions the movement system reads, with a turn-rate limited facing |
| 3 | `ANIM-002` | 5A | ALIVE-7 | Run bands and a crouch posture on the gait integrator; idle stops being a single sine |
| 4 | `AUD-002` | 5B | ALIVE-8 | A synthesised score and ambience, with a director that ducks under cues |
| 5 | `CRWD-002` | 5B | ALIVE-9 | Three authored student bodies, lane widths, deterministic variants and twins |
| 6 | `CRWD-003` | 5C | ALIVE-10 | Size-dependent crowd contact and one bump port; no impulse, no ragdoll |
| 7 | `AUTH-003` | 5C | ALIVE-10 | The monitor's body and the sight **cone** the conditional heat hook needs |
| 8 | `BARK-002` | 5C | ALIVE-11 | Bark triggers: prank reactions, a bump apology, a debug speaker; apology record |
| 9 | `PRNK-003` | 5D | ALIVE-12 | Fire-alarm lamp, bell-loop stop and witness-conditional heat |
| 10 | `CLEAN-001` | cleanup | — (off-wave) | Dead bridge, seven stale rows, the stale current-packet block and the false gate, gone |

---

## 4. The one principle, restated because it decides the order

**Visible wins, and feeling is visible.** `DSGN-003` is first because a designer that does not paint
blocks every later authoring loop this wave needs. `PLY-006` and `ANIM-002` come before
`CRWD-002`/`CRWD-003` because a player who cannot run cannot feel a collision. `AUD-002` is before
`BARK-002` because a bark with no music to duck is not a soundtrack feature, and `AUTH-003` is before
`PRNK-003` because a conditional heat hook with no cone is a condition that can never be false.

Corollaries (unchanged from WS4, and still enforced):

1. **One packet, one visible change.** A PR that adds run *and* crouch *and* a camera tweak is three
   witnesses and one review.
2. **The mock adapters carry the unit tests; the browser carries the smoke.** `MockAudio`,
   `MockPhysics` and the two vite dev pages are the acceptance surface. Unit tests are colocated
   (`vitest.config.ts` includes `packages/*/src/**/*.test.ts` and `apps/*/src/**/*.test.ts`); `test/`
   is integration-only.
3. **A gate that did not run says so** (WS4 D-755, re-asserted here). This machine has no `node`/`pnpm`
   on `PATH` and no `gh`/`GITHUB_TOKEN`; the plan's own PR therefore records every runtime gate as
   **not run**, with the exact reason, and the packets inherit that duty.

---

## 5. What this wave does not decide

Flagged here, answered nowhere in this directory (08:388):

- **Catch and BUSTED** — `AUTH-002` is still unbooked. A monitor that can be bumped is not a monitor
  that can catch; Wave 5 makes the *contact* honest and stops there.
- **Pathfinding** — crowd lanes are straight, `CRWD-003` resolves contacts, nobody routes around a
  locker.
- **Real recorded voices** — `BARK-002` moves the *trigger*, not the bytes; the `mumble-voice-lab`
  question (WS4 Q1) is still open and still the human's.
- **Thermal canon** — the "heat only when witnessed" default in `00_decisions.md` Q1 is a provisional
  default; the prank record keeps authoring `delta: 2`.
- **Score, persistence, zone traversal** — untouched.

---

## 6. How to read this directory in order

1. `00_decisions.md` — twelve decisions (D-756…D-767), the canonical-rules table and the questions the
   human still owns.
2. `01_sequence.md` — the orders, the owned paths, the exit gate for each, the gate matrix and the
   handoff table.
3. `02_change_requests.md` — the five requests this wave files and the two it deliberately does not.
4. `PACKETS.md` — the live tracker; a packet's row moves from `PLANNED` to `OPEN` to `IN REVIEW` to
   `MERGED` there and nowhere else, and only a merge in `main` makes it `MERGED`.
