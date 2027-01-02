/**
 * AMB-001 — what the composition root is allowed to ask of an audio adapter.
 *
 * `startActiveZoneAmbience` is the only place `apps/web` speaks the zone-bed seam, and two of its behaviours are
 * promises the packet cannot afford to lose:
 *  1. **the shell names a zone, never a room.** The room vocabulary belongs to `@rbr2/audio`. A future edit that
 *     starts picking `entrance`/`hallway` here would silently fork the vocabulary into two places, so one test reads
 *     this file's own source and fails if a room name appears in it.
 *  2. **an `IAudio` without the seam costs a panel note, not a boot.** `IAudio`'s published contract has no zone bed
 *     in it (`packages/shared/src/audio.ts`), so the helper probes with the package's own `isZoneAmbienceControls`.
 *     The fallback is tested with a bare engine and with a proxy that records every property the helper touches —
 *     because `apps/web/src/boot.test.ts` boots the real wiring with exactly this kind of stub.
 *
 * Everything else here is the pairing job: which of the active zones gets a room, and what happens when the content
 * record for it is missing or its `tags` field is not a list.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ActiveZone, AudioStatus, IAudio } from "@rbr2/shared";
import { startActiveZoneAmbience } from "./audio-setup";

/**
 * The room report, spelled structurally. A test in an app may import `@rbr2/shared`, `@rbr2/testing`,
 * `@rbr2/game-core` and `@rbr2/ui` only (`eslint.config.js`, the test-file block), so the shape `@rbr2/audio`
 * publishes is repeated here instead of imported. Same trade `boot.test.ts` makes with its `audioCalls` log rather
 * than `createAudioCallLog`: the assertion is on the shape crossing the seam, and `audio-setup.ts` is what compiles
 * against the package's own type.
 */
interface RoomReport {
  readonly zoneId: string;
  readonly recipeId: string;
  readonly name: string;
  readonly playing: boolean;
}

/** One `startZoneAmbience` call, as the helper made it. */
interface ZoneAsk {
  readonly zoneId: string;
  readonly tags: readonly unknown[] | null | undefined;
}

/**
 * `IAudio` exactly as published — cues, buses, status, nothing that could carry a room. This is `MockAudio` and
 * every stub boot test hands over, which is why the seam has to be probed rather than assumed.
 */
function bareAudioEngine(): IAudio & { readonly calls: string[] } {
  const calls: string[] = [];
  const status: AudioStatus = { unlocked: false, contextState: "suspended", sampleRate: 0, missingAssets: 0 };
  const engine = {
    calls,
    unlocked: false,
    unlock(): Promise<void> {
      calls.push("unlock");
      return Promise.resolve();
    },
    playCue(): void {
      calls.push("playCue");
    },
    playBark(): void {
      calls.push("playBark");
    },
    setMusic(): void {
      calls.push("setMusic");
    },
    setRedbullsSeparation(): void {
      calls.push("setRedbullsSeparation");
    },
    setBusLevel(): void {
      calls.push("setBusLevel");
    },
    setMasterMuted(): void {
      calls.push("setMasterMuted");
    },
    status: (): AudioStatus => status,
    dispose(): void {
      calls.push("dispose");
    },
  };
  return engine as IAudio & { readonly calls: string[] };
}

/** The same engine plus `ZoneAmbienceControls`, recording the asks so the pairing job is checkable. */
function zoneAudioEngine(options: { readonly active?: RoomReport | null } = {}): {
  readonly audio: IAudio;
  readonly asks: ZoneAsk[];
} {
  const asks: ZoneAsk[] = [];
  const engine = {
    ...bareAudioEngine(),
    // The pre-gesture answer is `false` with the request queued (D-580), which is the only case `boot()` can be in.
    startZoneAmbience(zoneId: string, tags?: readonly unknown[] | null): boolean {
      asks.push({ zoneId, tags });
      return false;
    },
    stopZoneAmbience(): void {
      // The fake keeps no bed, so there is nothing to silence; the helper never calls this today.
    },
    activeZoneAmbience(): RoomReport | null {
      if (options.active !== undefined) return options.active;
      const last = asks[asks.length - 1];
      if (last === undefined) return null;
      // A room name here is the *fake's* choice, standing in for the package's recipe table.
      return { zoneId: last.zoneId, recipeId: "entrance", name: "the north doors", playing: false };
    },
  };
  return { audio: engine as IAudio, asks };
}

/** The zone the renderer says is loaded and visible — the one `boot()` treats as home. */
const zone = (zoneId: ActiveZone["zoneId"], weight = 1): ActiveZone => ({ zoneId, weight });

describe("the zone bed from the composition root", () => {
  it("names the zone it is standing in, and never a room", () => {
    const { audio, asks } = zoneAudioEngine();
    const room = startActiveZoneAmbience(audio, [zone("zone.north_entrance")], [
      { id: "zone.north_entrance", tags: ["entrance", "exterior", "morning_arrival"] },
    ]);
    // One ask, and it carries a zone id — the room is the package's decision, and this file must not second-guess it.
    expect(asks).toHaveLength(1);
    expect(asks[0]?.zoneId).toBe("zone.north_entrance");
    // The answer is whatever the adapter assigned, passed through untouched rather than re-derived here.
    expect(room).toEqual({
      zoneId: "zone.north_entrance",
      recipeId: "entrance",
      name: "the north doors",
      playing: false,
    });
  });

  it("keeps the room vocabulary out of the shell, where a second copy of it would start to rot", () => {
    // A designer adds a room by editing `packages/audio/src/music/zone-ambience.ts`. If this file ever names one,
    // the vocabulary has forked and the tag table is no longer the single answer — so the source itself is the check.
    const source = readFileSync(new URL("./audio-setup.ts", import.meta.url), "utf8");
    for (const roomName of ["hallway", "entrance", "outdoor", "corridor", "ambience:"]) {
      expect(source.toLowerCase()).not.toContain(roomName);
    }
  });

  it("carries the zone's own tags across the seam unchanged", () => {
    const { audio, asks } = zoneAudioEngine();
    const tags = ["hallway", "primary_route", "locker_bank", "patrol_route"];
    startActiveZoneAmbience(audio, [zone("zone.hallway_north_1")], [
      { id: "zone.hallway_north_1", tags },
      { id: "zone.north_entrance", tags: ["entrance"] },
    ]);
    // The record is found by id, not by order: tonight's boot zone is the second record in the pack, not the first.
    expect(asks).toHaveLength(1);
    expect(asks[0]?.tags).toBe(tags);
  });

  it("treats a missing content record and a `tags` field that is not a list as one case: no tags", () => {
    for (const contentZones of [
      [], // a fallback boot with no content pack at all
      [{ id: "zone.other_room", tags: ["hallway"] }], // a pack, but not one with this zone in it
      [{ id: "zone.north_entrance" }], // a record with no `tags` field
      [{ id: "zone.north_entrance", tags: null }],
      [{ id: "zone.north_entrance", tags: "entrance" }], // a string, which is `Array.isArray`-false
      [{ id: "zone.north_entrance", tags: { 0: "entrance" } }],
    ]) {
      const { audio, asks } = zoneAudioEngine();
      expect(() => startActiveZoneAmbience(audio, [zone("zone.north_entrance")], contentZones)).not.toThrow();
      expect(asks).toHaveLength(1);
      // Empty rather than `undefined`, so the package's own default (a threshold) is what answers.
      expect(asks[0]?.tags).toEqual([]);
    }
  });

  it("asks for the zone the renderer treats as loaded, not whichever one streamed first", () => {
    const { audio, asks } = zoneAudioEngine();
    // A partial stream: the corridor is still blending in, the doorway is the room the player is standing in.
    startActiveZoneAmbience(
      audio,
      [zone("zone.hallway_north_1", 0.4), zone("zone.north_entrance", 1)],
      [{ id: "zone.north_entrance", tags: ["entrance"] }],
    );
    expect(asks.map((ask) => ask.zoneId)).toEqual(["zone.north_entrance"]);
  });

  it("settles for the first zone when the stream reports none at full weight", () => {
    const { audio, asks } = zoneAudioEngine();
    startActiveZoneAmbience(audio, [zone("zone.hallway_north_1", 0.7), zone("zone.north_entrance", 0.3)], []);
    expect(asks.map((ask) => ask.zoneId)).toEqual(["zone.hallway_north_1"]);
  });

  it("says nothing at all when there is no active zone to put a room under", () => {
    const { audio, asks } = zoneAudioEngine();
    expect(startActiveZoneAmbience(audio, [], [{ id: "zone.north_entrance", tags: [] }])).toBeNull();
    expect(asks).toEqual([]);
  });

  it("answers with the room the adapter reports, including a queued one it cannot play yet", () => {
    // The fake's `activeZoneAmbience()` is deliberately the queued shape: recipe known, `playing: false` (D-580).
    const { audio } = zoneAudioEngine();
    expect(
      startActiveZoneAmbience(audio, [zone("zone.north_entrance")], [{ id: "zone.north_entrance", tags: [] }]),
    ).toMatchObject({ recipeId: "entrance", playing: false });
    // …and an adapter that has not been given a room answers `null`, which the boot line says rather than guesses.
    const silent = zoneAudioEngine({ active: null });
    expect(startActiveZoneAmbience(silent.audio, [zone("zone.north_entrance")], [])).toBeNull();
  });
});

describe("the probe, not a cast", () => {
  it("walks away from an IAudio with no zone bed without touching it at all", () => {
    const audio = bareAudioEngine();
    const assign = (): RoomReport | null =>
      startActiveZoneAmbience(audio, [zone("zone.north_entrance")], []);
    expect(() => assign()).not.toThrow();
    expect(assign()).toBeNull();
    // Not one published method was called either: the fallback is a decision, not a half-started conversation.
    expect(audio.calls).toEqual([]);
  });

  it("only ever reads the seam it was given, and nothing beyond it", () => {
    const touched: string[] = [];
    const guarded = new Proxy(bareAudioEngine(), {
      get(target, property: string): unknown {
        touched.push(property);
        return (target as unknown as Record<string, unknown>)[property];
      },
    });
    expect(startActiveZoneAmbience(guarded, [zone("zone.north_entrance")], [])).toBeNull();
    // The probe is the whole conversation: it looks for the zone three, finds none, and stops — no `unlock`, no
    // `playCue`, and no reaching for a method `IAudio` never published.
    expect(touched).toContain("startZoneAmbience");
    expect(touched).not.toContain("unlock");
    expect(touched).not.toContain("playCue");
    expect(touched).not.toContain("status");
  });

  it("treats seam-named members that are not functions as no seam", () => {
    // A half-built or wrongly-branched adapter must land on the same fallback as `MockAudio`, not on a `TypeError`.
    const odd = { ...bareAudioEngine(), startZoneAmbience: "yes", stopZoneAmbience: null, activeZoneAmbience: 0 };
    expect(startActiveZoneAmbience(odd as unknown as IAudio, [zone("zone.north_entrance")], [])).toBeNull();
  });
});

describe("the boot call site", () => {
  const bootSource = (): string => readFileSync(new URL("./boot.ts", import.meta.url), "utf8");

  it("boots exactly one room, after placement and before the loop marker", () => {
    const source = bootSource();
    // The identifier appears twice in the composition root — the import and the one call — and the call form once.
    // A second call site would start a second bed and print the room twice on `?debug`.
    expect(source.split("startActiveZoneAmbience").length - 1).toBe(2);
    expect(source.split("startActiveZoneAmbience(").length - 1).toBe(1);
    // Ordered where the packet wants it: after the spawn placement (the zone is settled), before the loop starts
    // (nothing audible, and nothing ticking, has happened yet).
    const call = source.indexOf("startActiveZoneAmbience(");
    expect(call).toBeGreaterThan(source.indexOf("spawn: ${describeSpawnPlacement"));
    expect(call).toBeLessThan(source.indexOf('reached = "loop-started"'));
  });

  it("prints the room the adapter named, and says so when there is no adapter to ask", () => {
    const source = bootSource();
    // Both branches of the boot line are pinned here because `boot.test.ts` boots with a stub `IAudio`: that suite
    // exercises the `none` branch, and the branch that names a room can only be checked against the source.
    expect(source).toContain("zone-ambience: ${zoneAmbience.name} (${zoneAmbience.recipeId})");
    expect(source).toContain("zone-ambience: none — this audio adapter exposes no zone bed");
    // And it never claims sound is playing, because at this point in boot nothing is (D-580).
    expect(source).not.toContain("zone-ambience: playing");
  });
});
