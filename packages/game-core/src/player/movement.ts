/**
 * The player movement system (PLY-004) — the first production caller of
 * `IPhysics.applyMovementIntent` in this repository.
 *
 * ## What it does, and the one thing it never does
 *
 * Once per fixed tick it reads action state off `IInput`, rotates the 2-D `move` vector into world space
 * with the **camera yaw it was handed as data**, and emits exactly one `MovementIntent`. That is the whole
 * job: D-725 makes physics the only thing in the tree that may write a player position, so this system's
 * entire guarantee is "I asked". It computes no position, applies no force, clamps nothing to a nav mesh,
 * and holds no transform. `packages/shared`'s own wording for the type it emits — "Movement intent, not
 * force" (`physics.ts:42`) — is the contract it is written against.
 *
 * ## Why the yaw arrives as a thunk
 *
 * D-731: the movement basis is camera yaw, with no pitch and no roll, and `@rbr2/input` stays
 * camera-agnostic. The camera belongs to the renderer (D-730), so the composition root reads the yaw back
 * through `IRenderer.getCameraState` and closes over it here — `game-core` may not import an adapter
 * (07 "Dependency rule"; `eslint.config.js` enforces it), and a copy of the yaw kept inside this package
 * would be the second owner of one number, which is the failure `docs/ws3/README.md` §2.2b exists to
 * prevent. It is a thunk rather than a number because the basis must be built from where the camera is
 * *this tick*, not where it was when the system was constructed.
 *
 * ## Why it sends an intent every tick, including a silent one
 *
 * `RapierPhysics.applyMovementIntent` **overwrites** horizontal velocity from the intent
 * (`rapier-physics.ts:625-629`) rather than adding to it. A tick that sends nothing therefore means "keep
 * the last speed", and letting go of every key would leave the character drifting at their old velocity
 * forever. Silence is drift, so the zero-wish intent is emitted too.
 *
 * ## What is deliberately absent
 *
 * `vault` is always `false` and no `vault`/`climb` action is read: D-720 caps Wave 3 at PAL-1…PAL-5, and
 * those actions staying wired-but-unread is a scope guard, not an oversight. `PLY-006` widened this file to
 * read **`run` and `crouch`** — the two actions `CR-5-1` added to the contract for exactly this purpose —
 * and nothing else. `PLY-007` later added the intent's sixth field, {@link MovementIntent.crouch}, so the
 * stance decided here is legible to the shell without that shell re-reading a keyboard; no physics adapter
 * reads it, because the crouched capsule is `CR-5-2`, which `D-758` defers.
 * `input.beginTick()` is never called from here — that call belongs to the boot stage `INP-001` wired, and a
 * second call per tick would retire every edge query in the adapter. Jump deliberately does not rely on the
 * adapter's edge alone; see the `pressed()` note in the tick body for why it cannot.
 *
 * ## What the two gaits change, and what they do not
 *
 * Two fields, and never a position. Once per tick the system asks `IInput` whether `run` or `crouch` is
 * held, picks one of the authored speeds in `PLAYER_MOVE_TUNING` ({@link gaitSpeedFor}) — **`0` for a
 * crouch**, because `PLY-007` reads a crouch as a stance rather than a pace — and stamps the stance itself
 * on `MovementIntent.crouch` so the shell can put it on the render entity for the rig to bend to. The
 * camera basis, the facing damp, the jump edge and the air-control fraction are untouched; the wish vector
 * deliberately survives a crouch, since zeroing the *speed* is what halts the body and the vector stays
 * live to steer the facing, so a crouching Roger can turn on the spot. A crouch is not a slower turn, and
 * it is certainly not a shorter capsule (`CR-5-2`). The facing stays the continuous shortest-arc angle
 * `PLY-004` wrote (`wrapRadians(target - facingYaw)` folded into `[-π, π)`), which is why `PLY-006` adds a
 * seam case at ±π to its suite rather than a new facing model.
 *
 * @see docs/packets/PLY-004.md — deliverables 2 and 3, and Notes 4/5/7 for the decisions pinned here.
 * @see docs/ws5/01_sequence.md §"order 2 — `PLY-006`" — the objective and exit gate for the two held gaits.
 */

import type { EntityId, IInput, MovementIntent, Vector3 } from "@rbr2/shared";
import type { FixedLoopSystem } from "../core/fixed-loop";
import { PLAYER_MOVE_TUNING, type PlayerMoveTuning } from "./tuning";

/**
 * Everything this system is allowed to know about physics — one method (D-725).
 *
 * Declared structurally rather than as `IPhysics` for the same reason `PrankHeatPort` and `PrankScorePort`
 * are (`pranks/executor.ts`, re-exported at `index.ts:143-153`): `game-core` names the *need*, never an
 * adapter. The narrowness is the assertion — this port has no `setTransform`, no `setVelocity`, no
 * `createBody` and no position argument anywhere, so "I asked, not I placed" is true of the type as well
 * as of the code. Unit test 15 pins that structurally.
 *
 * `IPhysics.applyMovementIntent` satisfies it as shipped, and so does `MockPhysics`; nothing in either
 * adapter needs to know this file exists.
 */
export interface PlayerMovementIntentPort {
  applyMovementIntent(id: EntityId, intent: MovementIntent): void;
}

export interface PlayerMovementSystemOptions {
  /**
   * The action source — `INP-001`'s `KeyboardMouseInput` in the shipped game, `MockInput` in tests. Read
   * through `IInput` and nothing else: no key code reaches this file (D-737).
   */
  readonly input: IInput;
  /** The one physics method in play; see {@link PlayerMovementIntentPort}. */
  readonly intentPort: PlayerMovementIntentPort;
  /**
   * Current camera yaw in radians, read back from the renderer by the composition root once per tick
   * (D-731). Measured from +Z toward +X — the convention `packages/render-three/src/camera-rig.ts` uses,
   * so there is exactly one yaw convention in the repo.
   */
  readonly cameraYaw: () => number;
  /**
   * Which body to address. A parameter rather than a constant because the shipped id is synthetic:
   * `PLAYER_ENTITY_ID` is `"player.roger"`, a GRND-001 boot constant rather than a content record (that
   * tension is PLY-004 Note 3, and `PLY-005` is where it reconciles).
   */
  readonly entityId: EntityId;
  /**
   * Grounded state, when the host can answer for it. Absent means "treat as grounded", which is the
   * honest reading of a host that cannot: the shipped adapter answers through
   * `RapierPhysics.characterGrounded` (PLY-002's concrete-class accessor, deliberately not on `IPhysics`),
   * and `MockPhysics` has no grounded state at all, so a physics-double-driven test would otherwise get
   * `tuning.airControl` for a character that never left the floor.
   */
  readonly isGrounded?: () => boolean;
  /** Overrides for {@link PLAYER_MOVE_TUNING}. Every field is non-canon; see that file before editing. */
  readonly tuning?: Readonly<PlayerMoveTuning>;
}

/**
 * The fixed-loop system plus the two reads the shell and its tests need.
 *
 * Both readers exist so nobody has to reach into private state to answer "which way is he facing / what
 * did we last ask for" — `GameHandle.playerMovement` exposes this object unchanged, which is how
 * `test/player-movement.test.ts` and the dev console read it. `PLY-005` and `RNDR-005` are the intended
 * future readers of `getFacingYaw()`: the character body has locked rotations (`rapier-physics.ts`'s
 * `createCharacter`), so this yaw is the only place the character's heading exists, and 07:389's overlay
 * field list is a documented contract this packet may not extend (Note 2).
 */
export interface PlayerMovementSystem extends FixedLoopSystem {
  /** The damped facing yaw in radians, +Z→+X convention. `0` before the first tick. */
  getFacingYaw(): number;
  /** The most recent intent, or `null` before the first tick. */
  lastIntent(): MovementIntent | null;
}

/** The two unit vectors the camera's yaw implies on the ground plane. */
export interface MovementBasis {
  readonly forward: Vector3;
  readonly right: Vector3;
}

const ZERO: Vector3 = Object.freeze({ x: 0, y: 0, z: 0 });

/** Anything a host hands in that is not a usable number reads as zero, not as `NaN` arithmetic. */
const num = (value: number | undefined): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/**
 * The ground-plane basis implied by a camera yaw, using the repo's one convention: yaw is **measured from
 * +Z toward +X** (`camera-rig.ts:11`), so at yaw 0 the eye sits at `+Z` looking toward `-Z`.
 *
 * Hence `forward = (-sin y, 0, -cos y)` and `right = (cos y, 0, -sin y)` — the sign pair that makes `W`
 * mean "-Z" at yaw 0, which is what `input.ts:45-51`'s "world/camera-relative wish direction" reading and
 * `INP-001`'s `KeyW → z = -1` collapse both assume (PLY-004 Note 4). Both vectors are unit length and the
 * transform is a pure rotation, so a wish vector's length survives the round trip and the `≤ 1` clamp
 * below is the only thing that can change it.
 *
 * `y` is exactly 0 in both: D-731 keeps pitch and roll out of the movement basis, so looking down a
 * staircase must not slow the character or launch them into the floor.
 */
export function movementBasisFor(yawRadians: number): MovementBasis {
  const yaw = num(yawRadians);
  return {
    forward: { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) },
    right: { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) },
  };
}

/**
 * The world-space wish direction behind one tick's `move` action, clamped to length `<= 1`.
 *
 * `y` is always 0 and `move.y` is never read: nothing in `@rbr2/input` ever populates it (D-731, repeated
 * at `keyboard-mouse.ts:158-161`), and a third axis here would be a vertical component smuggled in past
 * the packet.
 *
 * The clamp is defensive, not redundant. `input.ts:46` puts "length <= 1" on the *contract*, and
 * `INP-001` meets it by normalising the diagonal (`keyboard-mouse.ts:169-173`) — but this function's only
 * type-level guarantee is `Vector3`, so a future input adapter that returned raw key flags would otherwise
 * deliver a diagonal wish of √2 and make every character accelerate faster walking into a corner than
 * walking straight at one.
 */
export function wishDirectionFor(move: Vector3 | undefined, yawRadians: number): Vector3 {
  const strafe = num(move?.x);
  const forwardAmount = num(move?.z);
  if (strafe === 0 && forwardAmount === 0) return ZERO;

  const { forward, right } = movementBasisFor(yawRadians);
  // `-forwardAmount` because the input's own convention is negative-Z-forward (`INP-001` Note 2): `W`
  // arrives as z = -1 and means "away from the camera", which is `+forward`.
  let x = forward.x * -forwardAmount + right.x * strafe;
  let z = forward.z * -forwardAmount + right.z * strafe;

  const length = Math.hypot(x, z);
  if (length > 1) {
    x /= length;
    z /= length;
  }
  return { x, y: 0, z };
}

/**
 * The speed one tick's held gaits ask for, and the tie-break that keeps the answer single-valued.
 *
 * `run` and `crouch` are held levels rather than edges (`packages/shared/src/input.ts`: a run is a hold),
 * so this is asked every tick rather than on a press. Three answers, in the order the checks run: crouched
 * → `crouchSpeedMps`, running → `runSpeedMps`, otherwise `walkSpeedMps`.
 *
 * **Crouch outranks run**, and that is a decision rather than an accident. Both keys down is a state a
 * player genuinely lands in, and one `MovementIntent.desiredSpeedMps` cannot honour both requests at once.
 * Posture wins because it is the constraining request: reaching for both means "as low as I can go", and a
 * crouch that quietly turned into a sprint is the worse of the two surprises. Since `PLY-007` that answer
 * is `crouchSpeedMps`, which is **0**: the stance stops him. The bend that goes with it is not this number
 * but the intent's own `crouch` field, and the capsule keeps its authored size (D-758, CR-5-2 deferred).
 *
 * Every branch passes through {@link num}, so a tuning table carrying `NaN` or `undefined` yields `0`
 * rather than poisoning the intent: `RapierPhysics.applyMovementIntent` **overwrites** horizontal velocity
 * from this number (`rapier-physics.ts:625-629`), and a `NaN` there is a character that stops being
 * anywhere.
 */
export function gaitSpeedFor(
  held: { readonly run: boolean; readonly crouch: boolean },
  tuning: Readonly<PlayerMoveTuning> = PLAYER_MOVE_TUNING,
): number {
  if (held.crouch) return num(tuning.crouchSpeedMps);
  if (held.run) return num(tuning.runSpeedMps);
  return num(tuning.walkSpeedMps);
}

/** Folds an angle into `[-π, π)` so a facing yaw can never accumulate turns into ever-larger radians. */
export function wrapRadians(angle: number): number {
  const twoPi = Math.PI * 2;
  const shifted = (num(angle) + Math.PI) % twoPi;
  return (shifted < 0 ? shifted + twoPi : shifted) - Math.PI;
}

/**
 * Builds the system. See the file header for the contract it implements and the boundaries it keeps.
 */
export function createPlayerMovementSystem(
  options: PlayerMovementSystemOptions,
): PlayerMovementSystem {
  const { input, intentPort, cameraYaw, entityId } = options;
  const tuning = options.tuning ?? PLAYER_MOVE_TUNING;
  let facingYaw = 0;
  let emitted: MovementIntent | null = null;
  // `null` until the first tick, which adopts the current key state rather than treating it as a press.
  let jumpWasHeld: boolean | null = null;

  return {
    name: "player-movement",

    tick(deltaSeconds: number): void {
      const wish = wishDirectionFor(input.value("move"), cameraYaw());
      // Jump: the adapter's edge, or this system's own rising edge off `held`. Either alone is correct and
      // both together are one intent (`||` cannot fire twice in a tick), and the second is not redundancy —
      // it is the only one that works today. `boot.ts` assembles `loopSystems = [inputSystem, ...gated]`,
      // so `input.beginTick()` runs **before** every consumer in the same tick, and `beginTick()` is what
      // copies current into previous (`keyboard-mouse.ts:259-268`) — which means `pressed()` is already
      // false by the time anything downstream reads it. Measured through a real fixed loop: a keydown
      // between frames yields `held=true, pressed=false` on every following tick, forever. `PLY-004` is the
      // first packet to want an edge, so this is where that surfaces; it is **flagged, not fixed** (see the
      // PR's open questions) — reordering `loopSystems` would also move `beginTick()` ahead of `onFrame()`,
      // which zeroes the wheel and look deltas `RNDR-004`'s camera gesture reads there.
      //
      // `jumpWasHeld === null` is the first tick: it adopts whatever the key state already is instead of
      // firing, so holding Space through the loading screen does not launch the character the moment the
      // loop starts.
      const jumpHeld = input.held("jump");
      const jump = input.pressed("jump") || (jumpWasHeld !== null && jumpHeld && !jumpWasHeld);
      jumpWasHeld = jumpHeld;
      // One press, one launch. The shipped adapter consumes the same edge on its side
      // (`rapier-physics.ts:181-191`: the queue is "cleared on consumption"), and this is the only
      // production caller of `applyMovementIntent` (PLY-004 Note 6), so press-to-jump stays one-to-one and
      // holding the key never turns into a flight.

      // Absent port means the host cannot answer, which is read as grounded rather than as airborne:
      // `MockPhysics` has no grounded state, and applying the air fraction to a character that never left
      // the floor would misstate the intent for every physics-double test in the repo.
      const grounded = options.isGrounded === undefined ? true : options.isGrounded();

      // Read as levels, every tick, with no edge anywhere: a gait is something a player holds while they
      // decide where to go, and a run that fired on `pressed()` would stop the moment boot retired the
      // edge (`boot.ts` runs `beginTick()` ahead of every consumer — see the jump note above).
      const gaits = { run: input.held("run"), crouch: input.held("crouch") };

      emitted = {
        wishDirection: wish,
        // One of the authored speeds, and **zero while a crouch is held** — that is the stance's motion half.
        // The adapter multiplies `wishDirection` by this figure (`rapier-physics.ts:625-629`), so a zero
        // speed is a stopped body. A crouch zeroes the speed and not the wish vector on purpose: the vector
        // still arrives, so the facing damp below keeps tracking the keys and a crouching Roger can turn on
        // the spot instead of being frozen mid-stride. (`PLY-006` authored 1.6 here and asserted the opposite
        // of this sentence; `PLY-007` supersedes it — see the field note in `tuning.ts`.)
        desiredSpeedMps: gaitSpeedFor(gaits, tuning),
        jump,
        // D-720 caps Wave 3 at PAL-1…PAL-5, and `vault` is not one of them. It is wired in the action set
        // and unread by design (Note 7) — this is the only place that has to say so in code.
        vault: false,
        airControl: grounded ? 1 : tuning.airControl,
        // The stance, decided once and here. No physics adapter reads it — a crouched capsule is `CR-5-2`,
        // deferred by D-758, so the body keeps its standing volume. What it is for is the other half:
        // `boot.ts` reads `lastIntent()?.crouch` and re-describes the player's `RenderEntity.stance`, which
        // is the only road a key press has to a rig — the renderer is never handed a keyboard, so a pose
        // that waited on `input.held("crouch")` downstream could never be asked for.
        crouch: gaits.crouch,
      };
      intentPort.applyMovementIntent(entityId, emitted);

      // Facing, PAL-2's "turns to face where it walks": damped toward the wish direction, and left
      // exactly alone when there is no wish direction — releasing the keys must not spin the character or
      // snap them back to the camera. `atan2(x, z)` is the same +Z→+X convention the camera yaw is stated
      // in, so the two numbers are comparable; note they differ by π for a character walking away from the
      // camera, because this is the direction he *faces* and that one is where the camera *looks from*.
      if (wish.x !== 0 || wish.z !== 0) {
        const step = Math.max(num(deltaSeconds), 0);
        const maxStep = tuning.turnRatePerSecond * step;
        const target = Math.atan2(wish.x, wish.z);
        const arc = wrapRadians(target - facingYaw);
        facingYaw =
          Math.abs(arc) <= maxStep
            ? wrapRadians(target)
            : wrapRadians(facingYaw + Math.sign(arc) * maxStep);
      }
    },

    getFacingYaw: () => facingYaw,
    lastIntent: () => emitted,
  };
}


