/**
 * WRLD-006: the zone the game comes up in is read off the pack, in D-769's order.
 *
 * The exit gate's integration half: "an integration case that boots the real pack and asserts the resolved
 * id is `north_entrance` and that `bootActiveZones` received it". Both halves matter separately. The
 * resolver's unit tests (`apps/web/src/boot-zone.test.ts`) prove the order; only a boot through the real
 * `@rbr2/content` pack proves the decision reaches `setActiveZones` — which is D-769's falsifier ("a first
 * run whose first frame and overlay line still name the hallway: the resolver did not reach the render
 * path"). A resolver test alone would stay green while `boot()` still weighted `pack[0]`.
 *
 * Nothing here hard-codes the pack's shape it can read: the fresh-session owner, the pack order and the
 * shipped zone list all come off `SHIPPED_ZONES`, so Content moving the arrival moves this expectation
 * with it. The one literal is the gate's own words — `zone.north_entrance` — asserted against the derived
 * value, so a pack that moves the doors fails loudly instead of quietly agreeing with itself.
 *
 * Why this lives in the integration project (`vitest.integration.config.ts`): it imports `@rbr2/content`
 * and `@rbr2/testing`'s `MockRenderer`, and only this project may import the testing package.
 */
import { afterEach, describe, expect, it } from "vitest";
import * as CONTENT_PACKAGE from "@rbr2/content";
import { SHIPPED_ZONES } from "@rbr2/content";
import type { ActiveZone, SaveEnvelope } from "@rbr2/shared";
import { SAVE_STORAGE_KEY, type StorageLike } from "@rbr2/game-core";
import { MockRenderer } from "@rbr2/testing";
import { boot, type GameHandle } from "../apps/web/src/boot";
// The fallback boot's zone id, named by the composition root rather than by a corridor's own string.
import { DEFAULT_BOOT_ZONE_ID } from "../apps/web/src/renderer-setup";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/**
 * The zone the shipped pack says a new session starts in — read off `spawnPoints[].use`, not from a name.
 *
 * The whole point of D-769's third rung is that this is content's fact, so the test asks the pack the same
 * question `resolveBootZone` asks rather than pasting in today's answer.
 */
function freshSessionOwner(): string {
  const owner = SHIPPED_ZONES.find((record) => {
    const spawnPoints = record.spawnPoints;
    if (!Array.isArray(spawnPoints)) return false;
    return (spawnPoints as unknown[]).some(
      (entry) =>
        typeof entry === "object" &&
        entry !== null &&
        (entry as Record<string, unknown>).use === "fresh_session",
    );
  });
  if (owner === undefined) throw new Error("the shipped pack claims no fresh_session spawn point");
  return String(owner.id);
}

const PACK_ORDER = SHIPPED_ZONES.map((record) => String(record.id));

/** A save file whose progress names a zone, on game-core's own `StorageLike` seam. */
function saveInZone(zoneId: string): StorageLike {
  // `SaveEnvelope.progress.currentZoneId` is a `` `zone.${string}` `` template type; content record ids
  // arrive as plain strings, so this boundary is where the widening is admitted.
  const currentZoneId = zoneId as `zone.${string}`;
  const envelope: SaveEnvelope = {
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    settings: { showDebugOverlay: true },
    progress: { currentZoneId, flags: {} },
    lockerStash: {},
    watchedCutscenes: [],
    challengeScores: {},
    sandboxState: {},
  };
  const items = new Map<string, string>([[SAVE_STORAGE_KEY, JSON.stringify(envelope)]]);
  return {
    getItem: (key: string): string | null => items.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      items.set(key, value);
    },
    removeItem: (key: string): void => {
      items.delete(key);
    },
  };
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

interface BootedRig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  /** The one `boot-zone:` line the boot report carries. */
  readonly line: string;
  /** What the last `setActiveZones` call was handed. */
  readonly zones: readonly ActiveZone[];
}

/**
 * Boots a set of zone records with the render seam stubbed only by `MockRenderer`.
 *
 * Props and characters are passed empty on purpose: this file is about which zone the renderer is told to
 * weight, and a prop total would only be another number to keep in step with the pack.
 */
async function bootPackZones(
  zones: readonly Record<string, unknown>[],
  options: { readonly savedZoneId?: string } = {},
): Promise<BootedRig> {
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: {} as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    // No storage unless `savedZoneId` is given: a first run is the case D-769 exists for.
    ...(options.savedZoneId === undefined ? {} : { storage: saveInZone(options.savedZoneId) }),
    contentZones: zones,
    contentProps: [],
    contentCharacters: [],
  });
  booted.push(handle);

  const lines = handle.report.messages.filter((message) => message.startsWith("boot-zone:"));
  const [line] = lines;
  if (lines.length !== 1 || line === undefined) {
    throw new Error(
      `expected exactly one boot-zone line, got ${String(lines.length)}: ${lines.join(" | ")}`,
    );
  }

  return { handle, renderer, line, zones: renderer.calls.setActiveZones.at(-1) ?? [] };
}

/**
 * The zones boot asked the renderer to hold at weight 1, in the order it handed them.
 *
 * Since RNDR-011 this is the player's zone followed by the zones it connects to — a zone the player can see
 * into is no longer invisible — so the file asks for `weighted(...)[0]` whenever it means "the zone the
 * player is in", which is the same question `crowdBlockForActiveZone` and the overlay label ask.
 */
function weighted(zones: readonly ActiveZone[]): string[] {
  return zones.filter((zone) => zone.weight === 1).map((zone) => String(zone.zoneId));
}

describe("WRLD-006 — boot resolves its zone from the shipped pack", () => {
  const arrival = freshSessionOwner();

  it("brings a first run up in the zone that owns the fresh_session spawn — the pack's arrival, not the hallway", async () => {
    // The gate's own words, checked against the value derived from the pack above: today that is
    // `zone.north_entrance`. If Content ever moves the doors, this line is where the packet notices.
    expect(arrival).toBe("zone.north_entrance");

    const rig = await bootPackZones(SHIPPED_ZONES);

    // The decision reached the render seam: the arrival zone owns the frame, which since RNDR-011 means it
    // heads the list and is the first weight-1 entry. The zones it connects to ride behind it at the same
    // weight — a zone the player can see into is no longer invisible — so "which zone is the player in" has
    // to be asked of the first match, exactly as the crowd seed, the patrol route and the overlay do.
    expect(weighted(rig.zones)[0]).toBe(arrival);
    expect(String(rig.zones[0]?.zoneId)).toBe(arrival);
    // Behind that leader the pack's order is untouched — D-769's rung 4 is a fallback, not a re-sort, and
    // the leader's position comes from `spawnPoints`, not from where the record sits in the concatenation.
    expect(rig.zones.slice(1).map((zone) => String(zone.zoneId))).toEqual(
      PACK_ORDER.filter((id) => id !== arrival),
    );
    // And the report says which door it chose and why.
    expect(rig.line).toContain(`boot-zone: ${arrival} (fresh_session spawn)`);
    expect(rig.line).toContain("save: nothing has recorded a zone yet");
  });

  it("no longer weights the pack's first zone on a first run — D-769's stated accident", async () => {
    const rig = await bootPackZones(SHIPPED_ZONES);
    const first = PACK_ORDER[0];

    expect(rig.zones.map((zone) => String(zone.zoneId))).toContain(first);
    expect(weighted(rig.zones)).not.toEqual([first]);
    // RNDR-011 changed what "did not get the frame" looks like for this particular zone: today the pack's
    // first zone is the hallway, and the hallway is the arrival's neighbour, so it is lit. The accident
    // D-769 named is not "weight 0" — it is the pack's first zone owning the frame, which is what the head
    // of the list and the first weight-1 entry now record.
    expect(weighted(rig.zones)[0]).not.toBe(first);
    expect(String(rig.zones[0]?.zoneId)).not.toBe(first);
  });

  it("still obeys a save that names a shipped zone, and prints the source", async () => {
    // Content's fact loses to the player's own history here: the pack puts arrival at the north entrance,
    // a save in the corridor pulls the player back to the corridor.
    const saved = "zone.hallway_north_1";
    expect(PACK_ORDER).toContain(saved);
    expect(saved).not.toBe(arrival);

    const rig = await bootPackZones(SHIPPED_ZONES, { savedZoneId: saved });

    // The save's zone owns the frame: it leads the list and leads the weighted ones. Its neighbour — here,
    // the arrival zone the corridor's door opens into — rides with it at weight 1 (RNDR-011).
    expect(weighted(rig.zones)[0]).toBe(saved);
    expect(String(rig.zones[0]?.zoneId)).toBe(saved);
    expect(rig.line).toContain(`boot-zone: ${saved} (save)`);
  });

  it("ignores a save naming a zone the pack does not ship, and prints the rejection", async () => {
    const rig = await bootPackZones(SHIPPED_ZONES, { savedZoneId: "zone.vanished" });

    expect(weighted(rig.zones)[0]).toBe(arrival);
    expect(String(rig.zones[0]?.zoneId)).toBe(arrival);
    expect(rig.line).toContain("the save names zone.vanished, which this pack does not ship");
  });

  it("has no manifest to consult yet: the manifest rung is reported, not silently skipped", async () => {
    // CR-6-1's tripwire. The manifest exists — `packages/content/json/manifest.json` declares
    // `"bootZoneId": "zone.north_entrance"`, the same door the `fresh_session` rung picks — but
    // `@rbr2/content` hands the shell only the file's NAME. The manifest record itself is not an export,
    // and `apps/web` must not become a second, validator-shaped reader of a pack directory. So the
    // resolver's second rung can only report its own absence today. When Content exports the record and
    // `boot()` starts passing `manifestBootZoneId`, this assertion is what goes red and forces the wiring,
    // the report line and the docs to move together.
    const manifestExports = Object.keys(CONTENT_PACKAGE).filter((name) => /manifest/i.test(name));
    expect(manifestExports).toEqual(["CONTENT_MANIFEST_FILE"]);
    expect(typeof CONTENT_PACKAGE.CONTENT_MANIFEST_FILE).toBe("string");

    const rig = await bootPackZones(SHIPPED_ZONES);
    expect(rig.line).toContain("(manifest: not reachable)");
  });

  it("keeps the labelled fallback boot on the fallback zone when the pack carries nothing", async () => {
    const rig = await bootPackZones([]);

    // The resolver has nothing to say and stays out of the seam's way (`null`, not an invented id);
    // `bootActiveZones` still owns the one default — which is not a D-769 rung.
    expect(rig.zones).toEqual([{ zoneId: DEFAULT_BOOT_ZONE_ID, weight: 1 }]);
    expect(rig.line).toContain("boot-zone: none (fallback: pack order)");
    expect(rig.line).toContain("pack: the pack ships no usable zone");
  });
});