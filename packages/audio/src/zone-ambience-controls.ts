/**
 * The additive seam a host uses to put a room under a zone (AMB-001, D-904).
 *
 * `IAudio` is Architecture-owned and the packet forbids touching `packages/shared/**`, so — exactly as AUD-002 did
 * with {@link MusicBedControls} — the zone bed is reached by *probing* the adapter for these members rather than by
 * widening the interface. `apps/web/src/audio-setup.ts` is the only consumer today, and it treats a miss as the
 * packet's documented silent fallback rather than an error: a stub `IAudio` in a boot test, or an adapter built
 * before this packet shipped, must cost a panel note, not a thrown boot.
 *
 * `zoneId` is the shape `Zone["id"]` is assignable to, and `tags` the shape a parsed content record's `tags` field is
 * assignable to — `apps/web` reads its records as `Record<string, unknown>`, so the seam takes `unknown` and filters
 * rather than making the composition root cast. Nothing here names a shared type it does not already consume, so
 * none of it needs an Architecture review to be true.
 */

import type { MusicBedStartOptions } from "./music/types";

/** What the adapter has been asked to hold under the active zone, for a host that has to say what it is hearing. */
export interface ActiveZoneAmbience {
  /** The zone the recipe was chosen for — the active boot zone, as `boot()` knows it. */
  readonly zoneId: string;
  /** Which {@link ZONE_AMBIENCE_RECIPES} entry is playing (`"entrance"`, `"hallway"`, `"outdoor"`). */
  readonly recipeId: string;
  /** A human phrase (`"the north doors"`), for the boot debug line. */
  readonly name: string;
  /**
   * Whether sound is actually coming out, as opposed to a room having been chosen. A request made before `unlock()`
   * reports its recipe with `playing: false` (**D-580**): the panel may print the room, and may not claim a bed.
   */
  readonly playing: boolean;
}

/** What an `IAudio` gains beyond {@link MusicBedControls} to own a zone's room. */
export interface ZoneAmbienceControls {
  /**
   * Put `recipeFor(zoneId, tags)` under the zone: start it now when the context is running, queue it for the first
   * gesture when it is not (D-580). Returns whether a bed is audible **as of this call** — `false` with a queued
   * request is the pre-unlock case, not a failure. Asking again for the same zone keeps the bed; asking for a
   * different zone swaps the room, because a zone change stops the previous bed (`docs/ws8/01_sequence.md:205`).
   */
  startZoneAmbience(
    zoneId: string,
    tags?: readonly unknown[] | null,
    options?: MusicBedStartOptions,
  ): boolean;
  /** Silence and release the zone bed. Idempotent, safe before unlock, and called by `dispose()`. */
  stopZoneAmbience(): void;
  /**
   * The room assigned to the active zone — including one queued before `unlock()`, which answers with its recipe and
   * `playing: false` — or `null` when no zone bed has been asked for. Never throws.
   */
  activeZoneAmbience(): ActiveZoneAmbience | null;
}

/** Whether this `IAudio` can carry a zone's room at all — the AMB-001 probe, shaped as AUD-002's is. */
export function isZoneAmbienceControls(candidate: unknown): candidate is ZoneAmbienceControls {
  if (typeof candidate !== "object" || candidate === null) return false;
  const probe = candidate as Partial<ZoneAmbienceControls>;
  return (
    typeof probe.startZoneAmbience === "function" &&
    typeof probe.stopZoneAmbience === "function" &&
    typeof probe.activeZoneAmbience === "function"
  );
}
