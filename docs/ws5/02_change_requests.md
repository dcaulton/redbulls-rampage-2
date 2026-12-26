# Workflow 5 — the asks this wave files instead of taking

Two rules make this file necessary. `docs/context/**` is read-only for agents (08:417), and five of
the targets below are owned by someone other than the packet that needs them — `packages/shared/**`
is Architecture's (08:84), `packages/physics-rapier/**` is Physics's,
`packages/game-core/src/authorities/**` belongs to the packets that built CORE-002, and the student
records and bodies are Content's and Art's. Every request
below is numbered, carries its evidence, proposes the text, and names the packet that needs it. A
packet PR body cites `CR-5-n` under "Cross-workstream / shared-interface requests"; nothing in this
wave edits the files these requests point at.

| Request | Target | Owner | Wanted by | Plan while it is open |
|---|---|---|---|---|
| CR-5-1 | `packages/shared/src/input.ts` — `run` and `crouch` actions | Architecture | `PLY-006` | **stop condition**: no branch until it lands (§1) |
| CR-5-2 | crouch posture in `MovementIntent` / `CharacterDesc` | Physics + Architecture | nothing this wave (D-758) | filed for the record; `ANIM-002` bends the mesh, not the body |
| CR-5-3 | `AuthorityStateMachine.inSightCone(target)` + `fovDegrees` | CORE-002's owners | `PRNK-003` | **stop condition**: unwitnessed heat stays unconditional if refused (§1) |
| CR-5-4 | `PlayOptions.loop` and a stop handle from `playCue` | Architecture | `PRNK-003` (and `AUD-002`'s duck) | bell plays one-shot as today; lamp still lands; ALIVE-12 says what it is |
| CR-5-5 | three student records and three `.glb` bodies | Content + Art | `CRWD-002` | crowd keeps the capsule fallback and the packet ships lanes + seed only |


---

## CR-5-1 — `run` and `crouch` are not actions the input contract has

**Evidence.** `packages/shared/src/input.ts:12-26` is the closed `InputAction` union and `:50-65` the
matching `ActionValueMap`; neither has `run` nor `crouch`, and the file's own head comment (`:4-7`)
quotes 07's canonical action set — move, look, jump, climb, vault, interact, prank, throw, aim, ride,
hop, skip, pause, debug — with no run in it. `packages/input/src/bindings.ts:83` binds `ShiftLeft` to
`vault`, which nothing reads (`grep -rn 'held("vault")'` over `packages apps` is empty), so the key a
player would press to run is already taken by an action that does nothing.
`packages/game-core/src/player/tuning.ts:24-26` says the same thing from the other side: there is no run
or sprint state to multiply the walk speed by, "and `sprint` is not even an `InputAction`".
`PLAYER_MOVE_TUNING` (`tuning.ts:46-50`) is one walk speed, one turn rate and one air-control number,
and `MovementIntent` (`packages/shared/src/physics.ts:43-50`) carries no stance either.

**Request (Architecture).** Add two held-level actions to both halves of the contract:

```ts
export type InputAction = /* … */ "run" | "crouch";

export interface ActionValueMap {
  /* … */
  /** Held: the player wants the fast gait. A level, not an edge — a run is a hold. */
  run: boolean;
  /** Held: the player wants the low posture. `ANIM-002` reads it for silhouette, not for collision. */
  crouch: boolean;
}
```

`ALL_INPUT_ACTIONS` grows with them, so the overlay's binding count and `MockInput`'s coverage stay
truthful by construction. The binding half is `packages/input/src/bindings.ts` and is this wave's own
follow-through, not part of the request: `run → ShiftLeft`, `crouch → KeyC`, `vault → KeyV`, so the
shift key is never two actions at once. The legacy rows at `bindings.ts:103` keep their verbatim
`vault: ["ShiftLeft"]` entry as the migration note D-737 wrote them for.

**Plan while it is open.** There is none by design: `PLY-006` does not start (see `01_sequence.md` §1,
stop condition 1). If the request is refused, orders 2 and 3 shrink to a designer-only pose preview and
ALIVE-7 is rewritten before either branch exists. If it is granted, `ANIM-002` still ships nothing that
depends on the mapping — it bands whatever speed the intent carries, which is the point of keeping the
decision in `shared` and the key in `input`.

---

## CR-5-2 — a crouched Roger is a posture, and the body does not know it

**Evidence.** `packages/shared/src/physics.ts:19-24` declares `CharacterDesc.standingUp`, and
`packages/physics-rapier/src/rapier-physics-adapter.test.ts:93-94` records what it means today: "The
same capsule asked for crouched — `CharacterDesc` has no stance, only `standingUp`." The adapter reads
none of it into geometry: `backend.ts` never mentions `standingUp`, `PLAYER_CAPSULE = { radius: 0.35,
halfHeight: 0.6 }` (`packages/physics-rapier/src/backend.ts:25`) is one size, and a content record's
`stance` (`packages/content/schemas/char.schema.json:170-191`) authors one capsule per character, not
a stand/crouch pair. `MovementIntent` (`physics.ts:43-50`) has `jump`, `vault` and `airControl` and no
`crouch`, so a crouched player would still be a standing capsule to every other body.

**Request (Physics + Architecture).** One field on the intent and one behaviour in the adapter, both
opt-in and backward compatible:

```ts
export interface MovementIntent {
  /* … */
  /** Posture for this tick. `false` asks for the low body; the adapter may shrink, or refuse to and
   *  say so in its own status. */
  readonly crouch?: boolean;
}
```

and in the Rapier adapter, `crouch === true` lowers the capsule's cylinder to the tuning's crouch
height only when the head has clearance — an upward cast that silently refuses when there is none —
raising it again on the first tick clearance exists. **This is not part of Wave 5.** D-758 pins crouch
to posture and speed precisely because a stand-up path needs a clearance test, a re-capsule and a
doorway story that no packet in this wave owns. The request is filed so the next physics packet starts
from a named seam instead of a literal.

**Plan while it is open.** `PLY-006` emits the intent's existing fields with a smaller
`desiredSpeedMps`; `ANIM-002` bends the mesh's hip pitch and shortens the stride. The overlay says
`stance: crouch (mesh only)`, so nobody mistakes the silhouette for a collision fact.

---

## CR-5-3 — "seen" is a radius today, and a radius is a condition that is often always true

**Evidence.** `packages/game-core/src/authorities/state-machine.ts:271-275` is the whole sight test:
`distanceBetween(this.location, this.latestReport) <= sightRadiusFor(heat, this.tuning)`. It is
private, it has no direction, and `inSight`'s own comment calls it "the sight test … shared by the
tick, `status()` and the prank handler". The prank handler (`state-machine.ts:283-300`) uses the same
radius twice — once for "seen happening" and once for "heard only" — and
`packages/game-core/src/authorities/tuning.ts:37-38` states the reason: "Occlusion does not exist yet
(Notes 9), so sight is a radius." A monitor with its back to a fire alarm is therefore, today, a
monitor that has *witnessed* it, and a heat gate built on that radius can be true every time the
annoying thing happens.

**Request (CORE-002's owners).** One additive public method on `AuthorityStateMachine`, plus one field
in the tuning table, with the existing radius test left exactly as it is underneath:

```ts
/**
 * Whether `target` is inside this authority's sight: inside the heat-scaled radius the machine
 * already uses, and inside a horizontal cone of `fovDegrees` measured from the authority's facing.
 * Additive: `inSight` stays the machine's own test, so nothing that ships today changes behaviour.
 */
inSightCone(target: Vector3, heat?: HeatLevel): boolean;
```

`AuthorityTuning.fovDegrees` is a `MUST_BE_POSITIVE` number defaulting to 70, so a record that does
not override it still has a cone, and a typo'd zero is loud at construction rather than blind on a
patrol. The cone reads the same `yawRadians` the patrol already turns by; no new facing state is
introduced. Tests must land on both sides of the edge — inside the cone, behind the authority, out of
range — and re-assert the old radius answers for the suspicion tick, which is the no-regression half.

**Plan while it is open.** There is none: `PRNK-003` does not start (that is `01_sequence.md` §1's
second stop condition). If the request is refused, WS4's default stands — heat is unconditional — and
`PRNK-003` ships the lamp and the one-shot bell with ALIVE-12 rewritten in the packet before the
branch exists. The cone stays in the backlog, because `AUTH-002` will want it whether or not this
packet gets it.

---

## CR-5-4 — a looping cue needs a handle, and `PlayOptions` has no loop

**Evidence.** `packages/shared/src/audio.ts:24-29` is the whole option set — bus, gain, playback rate,
positional — and `playCue` returns `void` (`:47`), so nothing can stop a voice that has started.
`packages/content/json/cues/prank_effects.json` authors `"loop": true` on `cue.fire_bell_loop`, and
`apps/web/src/prank-audio-wiring.ts:35-39` records the consequence in the file that hits it: "`IAudio`
asks for a voice, not a duration, and `setMusic` is the port's only sustained-play seam. The
dispatcher therefore plays the bell as a one-shot and says nothing; a looping-cue seam is
Architecture's call." A fire-alarm lamp that blinks for ten seconds over a bell that has already
stopped is exactly the mismatch ALIVE-12 is written to catch.

**Request (Architecture).** Two small additions to the same contract, both optional and both
no-throwing:

```ts
export interface PlayOptions {
  /* … */
  /** Ask the implementation to sustain this voice until the handle is stopped or the graph is lost. */
  readonly loop?: boolean;
}

/** Returned by the play calls that can sustain: `null` when nothing was started (locked graph, missing asset). */
export interface AudioVoiceHandle {
  stop(): void;
}
```

`playCue` — and `playBark`, for symmetry — returns `AudioVoiceHandle | null` instead of `void`; `null`
is D-752's silence, not an error, and an implementation that cannot loop returns a handle whose
`stop` is a no-op and one log line. `setMusic` is unaffected: a music bed has its own semantics, and
the request must not turn `playCue` into a second music path.

**Plan while it is open.** `PRNK-003` ships the lamp on the timer and plays the bell exactly as it
plays today; the overlay says `bell: one-shot (loop not granted)`, and ALIVE-12's loop half is
rewritten in the packet. `AUD-002` needs nothing from this request — its duck is a bus gain, and
`setBusLevel` already exists.

---

## CR-5-5 — the crowd has one record and no body to draw

**Evidence.** `packages/content/json/characters/generic_students.json` is a single record,
`char.generic_student`, whose `prefab.variation` menu (`:87-114`) declares `maxVariants: 12`,
`heightScaleRange: [0.85, 1.05]` and `varySlots: ["hair", "jersey", "shoe"]` — a menu nothing can
draw, because `assets/characters/` holds `roger/`, `generic_hall_monitor/` and a manifest naming
exactly those two `char.*` ids. `apps/web/src/renderer-setup.ts:412-422` picks the crowd body by the
`crowd` tag, which only that record carries, and `crowdCharacterEntities`
(`renderer-setup.ts:443-454`) has already written down what happens next: no asset means "the
primitive is a capsule of the player's stand-in size — not because a student is player-sized, but
because nothing in the pack authors a crowd body". Three student bodies are therefore new content
*and* new art, not a schema rearrangement.

**Request (Content + Art).** Three records that share the one `biped_v1` rig and differ only inside
the variation menu the schema already has — `char.generic_student_a|b|c`, each `tier: "generic"`, each
carrying `["generic", "student", "crowd"]` in `tags`, each with a `prefab.variation` whose
`maxVariants` is 1 (one body per record) and whose `heightScaleRange` stays inside the tier's authored
`[0.85, 1.05]` band so the crowd still reads as teens (02:34). `tools/charpipe` compiles one `.glb` per
record and `assets/characters/manifest.json` gains the three entries; `crowdAssetIdFor` becomes a
per-member lookup keyed by variant, as `CRWD-002` plans. The one-rig rule is 06:193's and the 24-NPC
budget is 06:386's, so the request is three bodies, not twelve. `char.generic_student` stays in the
pack, unused by the crowd and still valid content, until the renderer's tag list is the whole story.

**Plan while it is open.** `CRWD-002` ships lanes, the deterministic seed and the twin pairing
against the capsule fallback, and its PR says in one line what the crowd is drawn as. If Art cannot
land three bodies, the lane work is still worth merging, because it is the half that changes how the
crowd *moves*; only the "three bodies" half of ALIVE-9 is rewritten.

---

## What this wave deliberately does **not** request

Exactly two things are refused on purpose, each with a reason that belongs in the file it would have
touched:

1. **A `crowd.bumped` event on `packages/shared/src/events.ts`.** `CRWD-003` publishes a bump through
   a port (`onBump`) rather than the bus, for the reason `crowd-system.ts:21-25` already gives about a
   crowd channel: the shell is the only consumer, and adding a shared event for one boolean would make
   every future crowd fact a contract change. D-763 states it; the port is the seam.
2. **Per-instance material or tint in `InstanceBinding` / `RenderFrame`.** `packages/render-three/src/gltf-character.ts:284-287`
   binds `attachments` and `morphs` and nothing else, and `packages/render-three/src/character-visuals.ts:119` says the
   anchor rig "owns no geometry and no materials". A tinted crowd is a renderer feature with its own budget
   question (06:386), not a content field; D-761 ships three authored bodies instead, and the twin
   assertion is seed-based rather than colour-based.

Nothing else is filed. A packet that believes it needs a sixth request stops and says so in its PR
body rather than adding one quietly, because the table at the top of this file is what a reviewer
reads to know which diff is a request and which is a delivery.



