/**
 * Player movement tuning (`PLY-004`, widened by `PLY-006`).
 *
 * **Not one of these numbers is canon.** `docs/context/` contains no movement speed, no turn rate
 * and no air-control figure anywhere: PAL-2 in `docs/ws3/README.md` §1 says only that Roger *walks*, and
 * `docs/context/02_CHARACTERS.md`:85 lists the locomotion verbs he owns without sizing any of them. The
 * packet that could legitimately set them — GRND-002's acceleration/friction model — is not in Wave 3.
 *
 * So each field below is a labelled stub placeholder in the same standing as
 * `DEFAULT_AUTHORITY_TUNING`'s speeds (`authorities/tuning.ts`, CORE-002): chosen to be *playable* — a
 * human-scale walk next to the 6 m camera distance in `DEFAULT_CHASE_CAMERA`, a turn quick enough to feel
 * responsive at 60 Hz and slow enough to be readable — and nothing more. **A change request must source
 * these before any of them is retuned**; a balance tweak that arrives without one is inventing canon.
 *
 * `PLY-006` grew this table by two speeds rather than multiplying the walk, for the reason this file's
 * earlier revision gave: `02_CHARACTERS.md:85` lists the verbs — "Walk, run, jump, crouch, climb, vault" —
 * as distinct gaits, so a `runSpeedMps` belongs beside `walkSpeedMps` rather than as a coefficient on it.
 * What has changed is the prerequisite that revision named — "`sprint` is not even an `InputAction`", which
 * made `walkSpeedMps` the only figure the system could emit. `CR-5-1` added `run` and `crouch` to the
 * contract, so `walkSpeedMps` is now one of three.
 *
 * `PLAYER_MOVE_TUNING` is frozen rather than merely `readonly`, because `createPlayerMovementSystem`
 * takes overrides at construction and a caller that mutated the shared default would silently retime
 * every other player system in the process — the failure `resolveTuning` was written to keep out of
 * authorities.
 */

export interface PlayerMoveTuning {
  /**
   * The magnitude of `MovementIntent.desiredSpeedMps` whenever a move key is held and neither gait action
   * is. **Not canon** — PAL-2 says "walks", not how fast. Until `PLY-006` this was the *only* speed the
   * system could emit, because `run` was not an `InputAction` (D-720 capped Wave 3 at PAL-1…PAL-5, and
   * CR-5-1 is what changed it).
   */
  readonly walkSpeedMps: number;
  /**
   * The magnitude emitted while `IInput.held("run")` — `ShiftLeft` under `DEFAULT_BINDINGS`. **Not canon**
   * in the same standing as `walkSpeedMps`: `docs/context/` sizes no gait anywhere, and 02:85 lists the
   * locomotion verbs without measuring them. Sized at 1.75× the walk so the three gaits are visibly three
   * in one `pnpm dev` sitting (ALIVE-7's speed half) without turning the hallway into a sprint game; a
   * change request must source the number before it is retuned.
   *
   * It is a *held level*, not an acceleration curve: `MovementIntent` carries a target speed and
   * `physics-rapier` owns how the body gets there (D-725), so this packet cannot and does not model the
   * time it takes to reach it.
   */
  readonly runSpeedMps: number;
  /**
   * The magnitude emitted while `IInput.held("crouch")` — `KeyC` under `DEFAULT_BINDINGS`. **Not canon.**
   * **Zero**, because a crouch is a stance and not a slow walk: holding it means standing still with the
   * knees bent. `PLY-007` authored this; it supersedes `PLY-006`'s 1.6, which read
   * `docs/ws5/01_sequence.md`'s "halves the wish but never zeroes it" as a pace and produced a Roger who
   * crept forward instead of going down low. That sentence is now stale and the PR files the wording change
   * rather than editing the plan.
   *
   * Zeroing the *speed* rather than the wish vector is deliberate: `physics-rapier` overwrites horizontal
   * velocity from `wishDirection × desiredSpeedMps` (`rapier-physics.ts:625-629`), so this halts the body
   * dead while the wish survives to keep steering the facing — a crouching Roger can still turn on the
   * spot, which is the difference between a stance and being stuck.
   *
   * The bend itself is not a number in this table: it is `MovementIntent.crouch`, carried to the rig on
   * `RenderEntity.stance`. The capsule stays the authored size — a crouched collider is CR-5-2, still
   * deferred by D-758.
   */
  readonly crouchSpeedMps: number;
  /**
   * Radians per second the facing yaw closes on its target. **Not canon** — nothing in `docs/context/`
   * describes how fast the character turns to face where it walks. Sized so a 90° turn takes about a
   * quarter of a second: fast enough that a tap-and-go does not feel stuck, slow enough that PAL-2's
   * "turns to face where it walks" is actually visible on screen.
   *
   * `PLY-006` re-asserts this rather than adding it: the facing was already a shortest-arc continuous angle
   * (`movement.ts`'s `wrapRadians(target - facingYaw)`), and what the packet adds is the seam case at
   * ±π, not a new model.
   */
  readonly turnRatePerSecond: number;
  /**
   * The `MovementIntent.airControl` figure sent while airborne. **Not canon** — and until `PLY-002`
   * landed, unread: both adapters ignored the field entirely (that packet's Notes 6 says so). `1` means
   * "the wish direction is honoured in full", which is what is sent while grounded; this number is the
   * fraction of it sent in the air. Keeping it as data rather than a literal is the deliverable — the
   * number itself is not a decision anyone has made yet.
   */
  readonly airControl: number;
}

export const PLAYER_MOVE_TUNING: Readonly<PlayerMoveTuning> = Object.freeze({
  walkSpeedMps: 3.2,
  // 1.75x the walk: three visibly different gaits in one play sitting, without a hallway that has to be
  // crossed at a sprint to feel like anything. Not canon — see the field's note.
  runSpeedMps: 5.6,
  // Zero: a crouch is a stance, and holding one means not moving. `PLY-007`; supersedes the 1.6 that
  // `PLY-006` authored off the plan's "halves the wish" wording. See the field's note.
  crouchSpeedMps: 0,
  turnRatePerSecond: 12,
  airControl: 0.65,
});
