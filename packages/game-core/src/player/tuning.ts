/**
 * Player movement tuning (PLY-004).
 *
 * **Not one of these three numbers is canon.** `docs/context/` contains no movement speed, no turn rate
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
 * `PLAYER_MOVE_TUNING` is frozen rather than merely `readonly`, because `createPlayerMovementSystem`
 * takes overrides at construction and a caller that mutated the shared default would silently retime
 * every other player system in the process — the failure `resolveTuning` was written to keep out of
 * authorities.
 */

export interface PlayerMoveTuning {
  /**
   * The magnitude of `MovementIntent.desiredSpeedMps` whenever a move key is held. **Not canon** — PAL-2
   * says "walks", not how fast. Deliberately the *only* speed this system can emit: D-720 caps Wave 3 at
   * PAL-1…PAL-5, so there is no run or sprint state to multiply it by, and `sprint` is not even an
   * `InputAction`.
   */
  readonly walkSpeedMps: number;
  /**
   * Radians per second the facing yaw closes on its target. **Not canon** — nothing in `docs/context/`
   * describes how fast the character turns to face where it walks. Sized so a 90° turn takes about a
   * quarter of a second: fast enough that a tap-and-go does not feel stuck, slow enough that PAL-2's
   * "turns to face where it walks" is actually visible on screen.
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
  turnRatePerSecond: 12,
  airControl: 0.65,
});
