/**
 * PLY-008 integration: the shipped pack places Roger at the north doors.
 *
 * `boot.test.ts` proves the *ordering* — one `setKinematicTarget`, after `createCharacter`, before the first
 * tick — against a stub world and a made-to-measure pack. This file closes the half the PLY-008 exit gate is
 * actually about: boot for real, on the shipped content pack and the real Rapier world, and read the capsule
 * back out of `world.getTransform()`. Nothing is stubbed here, so every number asserted is a number content
 * authored.
 *
 * **The assertions are derived, not remembered.** The expected pose is read out of `@rbr2/content` with the
 * same rule `spawnPlacementFor` applies — the zone owning a `fresh_session` spawn, that spawn's `x`/`z`/
 * `yawRadians`, the highest `floor` prop in the same zone whose footprint contains the point — so the test
 * survives content moving the door. Two literal checks sit underneath the derived ones, in the spirit of
 * `boot-zone-resolution.test.ts`: the boot zone is `zone.north_entrance` and its arrival is plan `(0, -6)`,
 * because those are the facts this packet's acceptance criterion names, and a pack that moved them has to be
 * noticed rather than quietly followed.
 *
 * The falsifier this file exists for is the origin. Every boot before this packet placed the capsule at the
 * physics world's default position; a regression that drops the placement call puts him back there, and the
 * north entrance's arrival is 6 m off the origin in z, so the last case fails rather than passing by
 * coincidence.
 */

import { afterEach, describe, expect, it } from "vitest";

import { SHIPPED_PROPS, SHIPPED_ZONES } from "@rbr2/content";
import { MockRenderer } from "@rbr2/testing";

import { boot, PLAYER_CHARACTER, PLAYER_ENTITY_ID, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** The fixed-loop rate: physics is authoritative at 60 Hz regardless of the host clock (D-702). */
const STEP_MS = 1000 / 60;

/** The boot zone's arrival as the shipped pack authors it — read, never restated. */
interface AuthoredArrival {
  readonly zoneId: string;
  readonly spawnName: string;
  readonly x: number;
  readonly z: number;
  readonly yawRadians: number;
  /** The `floor` prop under the spawn, and the top surface its `bounds.max.y` authors. */
  readonly floorId: string;
  readonly floorTopY: number;
}

/**
 * The capsule centre's height when it is standing on the authored floor.
 *
 * `PLAYER_CHARACTER` is the descriptor `boot()` hands `createCharacter`, so the height asserted here is the
 * height the built capsule has, not a second copy of the arithmetic that could drift from it.
 */
function authoredCentreY(arrival: AuthoredArrival): number {
  return arrival.floorTopY + PLAYER_CHARACTER.halfHeight + PLAYER_CHARACTER.radius;
}

/**
 * `describeSpawnPlacement`'s number format, mirrored: three decimals, trailing zeros trimmed.
 *
 * The boot report is a string, so quoting a pose means formatting a number the way the printer does. Mirroring
 * the one-liner keeps the assertion true if content authors a spawn whose coordinates need the decimals, which
 * a pasted `(0, 1.15, -6)` would not survive.
 */
function printed(value: number): string {
  return String(Number(value.toFixed(3)));
}

/**
 * The shipped pack's arrival point, found the way `spawnPlacementFor` finds it.
 *
 * Throws rather than defaulting: this is the test's *independent* reading of content, and a silent fallback
 * would turn "the pack no longer authors a boot spawn" into a passing test.
 *
 * `@rbr2/content` hands its records over as `Record<string, unknown>` — the pack is JSON behind a schema, not
 * a generated type — so every field read here is cast at the point of reading, which is what
 * `prop-collider-physics.test.ts` does with `bounds`/`position`. The casts are the shape
 * `zone.schema.json`/`prop.schema.json` require, not a wish.
 */
function readAuthoredArrival(): AuthoredArrival {
  for (const zone of SHIPPED_ZONES) {
    const zoneId = zone.id as string;
    const points = zone.spawnPoints as
      | readonly {
          readonly name: string;
          readonly position: { x: number; y: number; z: number };
          readonly use: string;
          readonly yawRadians?: number;
        }[]
      | undefined;
    const spawn = points?.find((point) => point.use === "fresh_session");
    if (spawn === undefined) continue;

    const boundsOf = (prop: Record<string, unknown>) =>
      prop.bounds as { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
    const floors = SHIPPED_PROPS.filter(
      (prop) =>
        prop.semanticTag === "floor" &&
        prop.zoneId === zoneId &&
        boundsOf(prop).min.x <= spawn.position.x &&
        boundsOf(prop).max.x >= spawn.position.x &&
        boundsOf(prop).min.z <= spawn.position.z &&
        boundsOf(prop).max.z >= spawn.position.z,
    ).sort((left, right) => boundsOf(right).max.y - boundsOf(left).max.y);
    const floor = floors[0];
    if (floor === undefined) {
      throw new Error(`content: no floor under ${zoneId}'s fresh_session spawn`);
    }
    return {
      zoneId,
      spawnName: spawn.name,
      x: spawn.position.x,
      z: spawn.position.z,
      yawRadians: spawn.yawRadians ?? 0,
      floorId: floor.id as string,
      floorTopY: boundsOf(floor).max.y,
    };
  }
  throw new Error("content: no shipped zone owns a fresh_session spawn");
}

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium". */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** A booted game on the shipped pack, plus the loop driver the `node` environment has to inject. */
interface PackRig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  /** Drive `frames` animation frames, one fixed tick each, off the injected clock. */
  run(frames: number): void;
  /** The boot report, in printed order. */
  readonly messages: readonly string[];
}

/** Handles to release after each case: `boot()` builds a Rapier world, an input adapter and an audio engine. */
const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boot the shipped pack for real — the real Rapier world (no `createPhysics` seam), the shipped zones and
 * props, and only the renderer mocked, which is the integration project's rule (07 "Testing").
 *
 * Characters are passed empty on purpose: this file is about where the player capsule is put, and a crowd
 * would add bodies without adding evidence. The loop is driven off an injected clock because `node` has
 * neither `requestAnimationFrame` nor a monotonic `performance.now` — the same override
 * `boot-rapier-physics.test.ts` installs.
 */
async function bootShippedPack(): Promise<PackRig> {
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: {} as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    // The real pack, the way the shipped boot shell hands it to `boot()`.
    contentZones: SHIPPED_ZONES,
    contentProps: SHIPPED_PROPS,
    contentCharacters: [],
  });
  booted.push(handle);

  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (callback) => {
      pending = callback;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const run = (frames: number): void => {
    for (let frame = 0; frame < frames; frame += 1) {
      const next = pending;
      if (next === null) throw new Error("the fixed loop stopped requesting frames");
      clockMs += STEP_MS;
      next(clockMs);
    }
  };

  return { handle, renderer, run, messages: handle.report.messages };
}

/** The player capsule's centre and facing, read back out of the physics world. */
function playerPose(handle: GameHandle): {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
} {
  const transform = handle.physics.world.getTransform(PLAYER_ENTITY_ID);
  return {
    x: transform.position.x,
    y: transform.position.y,
    z: transform.position.z,
    qx: transform.rotation.x,
    qy: transform.rotation.y,
    qz: transform.rotation.z,
    qw: transform.rotation.w,
  };
}


describe("shipped-pack boot places Roger at the authored spawn (PLY-008 / D-770)", () => {
  it("the shipped pack authors its arrival at the north doors, on a floor slab", () => {
    // The content facts the rest of this file leans on. If content moves the door or retires the slab, this
    // case says so, instead of the pose assertions below quietly drifting to a new answer.
    const arrival = readAuthoredArrival();

    expect(arrival.zoneId).toBe("zone.north_entrance");
    expect([arrival.x, arrival.z]).toEqual([0, -6]);
    expect(arrival.floorTopY).toBe(0.2);
    // The rest height the north-entrance pair implies: 0.2 + 0.6 + 0.35.
    expect(authoredCentreY(arrival)).toBeCloseTo(1.15, 6);
  });

  it("puts the capsule at the authored spawn before any frame is run", async () => {
    const rig = await bootShippedPack();
    const arrival = readAuthoredArrival();

    // `boot()` returns after the loop starts, and the placement happens before it — so a transform read before
    // the first `runFrame` is already at the authored pose. That is the exit gate's "before the first tick".
    const pose = playerPose(rig.handle);

    expect(pose.x).toBeCloseTo(arrival.x, 5);
    expect(pose.z).toBeCloseTo(arrival.z, 5);
    expect(pose.y).toBeCloseTo(authoredCentreY(arrival), 5);
    // The authored yaw is consumed into the rotation (the pack authors 0 here, so the identity quaternion).
    expect(pose.qx).toBeCloseTo(0, 9);
    expect(pose.qy).toBeCloseTo(0, 9);
    expect(pose.qz).toBeCloseTo(0, 9);
    expect(pose.qw).toBeCloseTo(1, 9);
  });

  it("reports the placement on the boot line, naming zone, spawn, floor and pose", async () => {
    const rig = await bootShippedPack();
    const arrival = readAuthoredArrival();

    const spawnLine = rig.messages.filter((line) => line.startsWith("spawn: "));

    expect(spawnLine).toHaveLength(1);
    expect(spawnLine[0]).toContain(arrival.zoneId);
    expect(spawnLine[0]).toContain(arrival.spawnName);
    expect(spawnLine[0]).toContain(arrival.floorId);
    // The pose the gate quotes, printed the way the printer prints it — the same transform the world was
    // handed, quoted rather than re-guessed, and `spawn:`'s numbers must be the ones `setKinematicTarget` got.
    expect(spawnLine[0]).toContain(
      `(${printed(arrival.x)}, ${printed(authoredCentreY(arrival))}, ${printed(arrival.z)}) ` +
        `yaw ${printed(arrival.yawRadians)}`,
    );
    expect(spawnLine[0]).toContain(`floor ${arrival.floorId} top ${printed(arrival.floorTopY)}`);
    // WRLD-006's evidence is still beside it — PLY-008's line does not displace `boot-zone:`.
    expect(rig.messages.some((line) => line.startsWith("boot-zone: "))).toBe(true);
  });

  it("is not the origin", async () => {
    const rig = await bootShippedPack();

    const pose = playerPose(rig.handle);

    // The regression this file exists for. Before PLY-008 every boot left the capsule at the adapter's default
    // — (0, 0.95, 0) — so `z` and `y` are the coordinates that tell the two apart, and both are asserted
    // rather than the XZ distance alone, which the authored spawn's x = 0 would let half-pass.
    expect(Math.abs(pose.z)).toBeGreaterThan(PLAYER_CHARACTER.radius);
    expect(pose.y).toBeGreaterThan(authoredCentreY(readAuthoredArrival()) - PLAYER_CHARACTER.radius);
  });

  it("leaves him standing on the authored floor once the loop has run", async () => {
    const rig = await bootShippedPack();
    const arrival = readAuthoredArrival();
    const centreY = authoredCentreY(arrival);

    // Two seconds of real Rapier. The capsule was set down exactly touching the slab the pack authors, so
    // gravity has nowhere to take it: it neither sinks through the floor its height was measured against, nor
    // is pushed sideways out of the doorway.
    rig.run(120);
    const pose = playerPose(rig.handle);

    expect(pose.y).toBeCloseTo(centreY, 1);
    expect(Math.abs(pose.x - arrival.x)).toBeLessThan(PLAYER_CHARACTER.radius);
    expect(Math.abs(pose.z - arrival.z)).toBeLessThan(PLAYER_CHARACTER.radius);
  });
});
