/**
 * The adapter's identity and its one piece of tuning, kept apart from the
 * adapter class so `rapier-physics.ts` can import them without going through
 * `index.ts` (which re-exports the class — that would be a cycle).
 */

/** What `IPhysics.backend` reports, and what the debug overlay prints. */
export const PHYSICS_BACKEND = "rapier" as const;

/**
 * Character capsule proportions used by `createCharacter()`.
 *
 * **Tuning placeholder, not canon.** The ARCH-001 stub cited
 * `05_CHARACTER_AND_CONTROLS.md` for these numbers; that document does not
 * exist (the context docs run 00-09 and 05 is `CONTENT_AND_SCHOOL_MAP.md`), and
 * no context doc gives capsule dimensions. GRND-001 keeps the values and files
 * a context change request instead of inventing a citation. Crouch-slide
 * proportions that resize the capsule at runtime are CHAR-001's, not this
 * packet's; base size is settled here so later packets do not re-litigate it.
 *
 * Rapier capsule half-height is measured between the sphere centres, so the
 * full height is `2 * (halfHeight + radius)` = 1.9 m here — the same figure
 * `MockPhysics` derives from these two numbers.
 */
export const PLAYER_CAPSULE = { radius: 0.35, halfHeight: 0.6 } as const;
