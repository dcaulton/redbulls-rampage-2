/**
 * CUT-003 integration: an authority catching Roger puts a beat on the screen, with the authority doing the
 * catching.
 *
 * The exit gate is "a catch results in the cutscene becoming active; resume returns to play" and the falsifier
 * is "catch occurs and no cutscene starts". `test/cutscene-pause-catch.test.ts` already walks a BUSTED beat
 * end to end — card, veil, camera park, watched store — but it says so itself at the top of its header: there,
 * `busted.started` is *emitted by hand*. That leaves the gate this packet is named for unproven, because a
 * hand-fired event proves the shell answers an event and nothing about whether the world ever sends one. The
 * falsifier is specifically about a catch, so here the publisher is `createAuthorityStateMachine`'s
 * `catchTarget()` (`packages/game-core/src/authorities/state-machine.ts:522`) — the only thing in the
 * repository that has ever published `busted.started` — driven the way `test/authority-state-machine.test.ts`
 * drives it: heat, a noise, a sighting, and the machine's own fixed step. The claim of this file is that the
 * two halves meet, so nothing in it calls `cutscene.request()`.
 *
 * The authority is consumed, never touched: `packages/game-core/src/authorities/**` is this packet's no-touch
 * path, and this file imports it through the package index like every other integration file. It is built with
 * `handle.heat`, so heat accrual and the D-312 wipe on catch stay boot's, and it ticks on its own
 * `createFixedLoop` because the booted app has no authority to walk — see the finding below.
 *
 * **What this file found, and does not fix.** No product path constructs the publisher: the two
 * `createAuthorityStateMachine` call sites on `main` are both test rigs
 * (`packages/game-core/src/authorities/state-machine.test.ts:105`, `test/authority-state-machine.test.ts:74`).
 * `boot()` builds the
 * heat system, the patrol route system, the prank executor and the cutscene manager, and stops there — so in
 * a browser today nothing ever calls `catchTarget()`, no `busted.started` is published, and the beat this file
 * proves reachable is unreachable in play. `docs/packets/AUTH-003.md` F-1 flags the same gap, and `LOOP-001`
 * as sequenced (`docs/ws8/01_sequence.md:116-121`) plans a debug harness that *emits* the catch/BUSTED signal
 * rather than running a live authority, so the gap would survive that packet too. This is not a trigger bug,
 * and nothing this packet owns can close it: `boot.ts` is not on the owned list, and a shared `boot.ts` edit
 * is `CR-8-1` to grant. Reported on the packet row and in the PR, and left alone here.
 */
import { afterEach, describe, expect, it } from "vitest";
import type {
  CharacterId,
  CutsceneId,
  EntityId,
  GameEventPayload,
  Vector3,
  ZoneId,
} from "@rbr2/shared";
import { SHIPPED_CUTSCENES } from "@rbr2/content";
import {
  createAuthorityStateMachine,
  createFixedLoop,
  SIM_STEP_HZ,
  type AuthorityStateMachine,
} from "@rbr2/game-core";
import { MockPhysics, MockRenderer } from "@rbr2/testing";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";
import { PAUSE_CATCH } from "../apps/web/src/cutscene-trigger";
import type { CutsceneScreenElement } from "../apps/web/src/cutscene-screen";

const STEP_MS = 1000 / 60;
/** The authority's own step: the same `SIM_STEP_HZ` the shell runs at, so the escalation reads the same. */
const MACHINE_STEP_MS = 1000 / SIM_STEP_HZ;

const AUTHORITY = "char.test.hall_monitor" as CharacterId;
const PLAYER = "char.roger" as EntityId;
const HOME = "zone.test.hallway" as ZoneId;

/** The straight four-point route `test/authority-state-machine.test.ts` walks: readable arithmetic in a failure. */
const ROUTE: readonly Vector3[] = [
  { x: 0, y: 0, z: 0 },
  { x: 10, y: 0, z: 0 },
  { x: 10, y: 0, z: 10 },
  { x: 0, y: 0, z: 10 },
];

/** The classes `index.html` gives the screen's elements; see `cutscene-screen.ts`. */
const VISIBLE = "is-visible";
const SINK = "is-pointer-sink";

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (as every boot rig here). */
const PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

class ScreenElement implements CutsceneScreenElement {
  readonly classes = new Set<string>();
  /** `opacity` is the fade's; `whiteSpace` (CUT-003) is the card's own, for the hint's line breaks. */
  readonly style = { opacity: "0", whiteSpace: "normal" };
  readonly attrs = new Map<string, string>();
  textContent: string | null = null;

  readonly classList = {
    add: (...names: string[]): void => {
      for (const name of names) this.classes.add(name);
    },
    remove: (...names: string[]): void => {
      for (const name of names) this.classes.delete(name);
    },
  };

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  visible(): boolean {
    return this.classes.has(VISIBLE);
  }
}

/** boot types the nodes as `HTMLElement`; this module's port is the only member anything reads. */
function asElement(element: ScreenElement): HTMLElement {
  return element as unknown as HTMLElement;
}

interface Rig {
  readonly handle: GameHandle;
  readonly physics: MockPhysics;
  readonly machine: AuthorityStateMachine;
  readonly overlay: ScreenElement;
  readonly veil: ScreenElement;
  /** Every `busted.started` the bus carried, with the payload its publisher chose. */
  readonly busted: GameEventPayload<"busted.started">[];
  /** Every `cutscene.started` id, in the order the manager announced them. */
  readonly started: CutsceneId[];
  /** Who was listening for a catch when this rig booted, before any recorder in this file existed. */
  readonly catchListenersAtBoot: number;
  /** Drive boot's frame pump: the fixed loop, the cutscene advance and the screen paint. */
  pump(frames: number): void;
  /** Drive the authority's own fixed step, which lives outside boot's loop on this branch. */
  tickMachine(ticks: number): void;
  /** Report where Roger is. The player controller does this instead of the test. */
  playerAt(position: Vector3): void;
  stop(): void;
}

const rigs: Rig[] = [];

afterEach(() => {
  for (const running of rigs.splice(0)) {
    running.machine.dispose();
    running.stop();
    running.handle.dispose();
  }
});

/**
 * The booted app — the same rig as `test/cutscene-pause-catch.test.ts`, plus one authority. `boot()` gets the
 * three cutscene nodes it would find in `index.html`, so the trigger, the shot tracker, the screen and the
 * simulation gate all run for real; the authority is built afterwards, on boot's own bus, so the catch this
 * file waits for is published into the composition root rather than into a parallel world.
 */
async function rig(): Promise<Rig> {
  const renderer = new MockRenderer("webgl2", "medium");
  const physics = new MockPhysics();
  const overlay = new ScreenElement();
  const fade = new ScreenElement();
  const veil = new ScreenElement();

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: { textContent: "" } as unknown as HTMLElement,
    cutsceneOverlay: asElement(overlay),
    cutsceneFade: asElement(fade),
    inputVeil: asElement(veil),
    capabilityProbe: PROBE,
    createRenderer: () => renderer,
    createPhysics: () => ({ backend: "mock", world: physics }),
    storage: null,
    cutsceneDefinitions: SHIPPED_CUTSCENES,
  });

  // Counted before this file subscribes to anything: the shell's answer to a catch, and only that.
  const catchListenersAtBoot = handle.bus.listenerCount("busted.started");

  const busted: GameEventPayload<"busted.started">[] = [];
  const started: CutsceneId[] = [];
  handle.bus.on("busted.started", (payload) => {
    busted.push(payload);
  });
  handle.bus.on("cutscene.started", (payload) => {
    started.push(payload.cutsceneId);
  });

  const machine = createAuthorityStateMachine({
    authorityId: AUTHORITY,
    targetId: PLAYER,
    homeZoneId: HOME,
    patrolRoute: ROUTE,
    bus: handle.bus,
    heat: handle.heat,
  });
  // `AuthorityStateMachine` is a `FixedLoopSystem`, and boot's loop has no slot for one — its systems are
  // chosen inside `boot()`. Its own loop is the smallest honest stand-in, and the only thing it changes about
  // the machine is when it gets its simulated seconds.
  const machineLoop = createFixedLoop({ fixedStepMs: MACHINE_STEP_MS, systems: [machine] });

  let clockMs = 0;
  let pending: ((timeMs: number) => void) | null = null;
  const stop = handle.start({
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

  const built: Rig = {
    handle,
    physics,
    machine,
    overlay,
    veil,
    busted,
    started,
    catchListenersAtBoot,
    pump: (frames: number): void => {
      for (let frame = 0; frame < frames; frame += 1) {
        const next = pending;
        if (!next) throw new Error("the fixed loop stopped requesting frames");
        clockMs += STEP_MS;
        next(clockMs);
      }
    },
    tickMachine: (ticks: number): void => {
      for (let tick = 0; tick < ticks; tick += 1) machineLoop.pump(MACHINE_STEP_MS);
    },
    playerAt: (position: Vector3): void => {
      handle.bus.emit("player.moved", {
        entityId: PLAYER,
        transform: { position, rotation: { x: 0, y: 0, z: 0, w: 1 } },
        speedMps: 0,
        grounded: true,
      });
    },
    stop,
  };
  rigs.push(built);
  return built;
}

/**
 * The only two ways D-304/D-305 allow a hunt to start: a noise worth investigating, then a sighting. Taken
 * from `test/authority-state-machine.test.ts:182` rather than invented, so the escalation this file leans on
 * is the one the authority package's own gate established.
 */
function startCatchDrill(running: Rig): void {
  running.handle.heat.addHeat(2, "CUT-003 catch drill");
  running.handle.bus.emit("prank.effect", {
    prankId: "prank.test.spray_can",
    position: { x: 0, y: 0, z: 4 },
    noisePriority: 5,
  });
  running.playerAt({ x: 0, y: 0, z: 6 });
}

/** Tick the authority until it catches him, and fail with the state it stalled on rather than a bare timeout. */
function pumpUntilCaught(running: Rig, limit = 600): number {
  for (let tick = 1; tick <= limit; tick += 1) {
    running.tickMachine(1);
    if (running.machine.phase === "busted") return tick;
  }
  throw new Error(`the authority never caught him: ${JSON.stringify(running.machine.status())}`);
}

describe("an authority catching Roger starts the BUSTED beat through the real composition root", () => {
  it("starts nothing on its own: a live world with no catch leaves the beat idle", async () => {
    const running = await rig();
    const { handle, machine } = running;

    // The control the attribution case below depends on: two seconds of a running world — physics stepping,
    // the patrol walking, heat at rest — and no beat. Without it, "the catch started it" would also be
    // satisfied by something inside `boot()` asking for the beat on its own.
    expect(running.catchListenersAtBoot).toBe(1);
    running.pump(120);
    expect(running.physics.stepLog.length).toBeGreaterThan(0);
    expect(machine.state).toBe("patrol");
    expect(machine.phase).toBe("active");
    expect(running.busted).toEqual([]);
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.simulationPaused).toBe(false);
  });

  it("publishes the catch from the authority's own machine, and the beat is playing in that same tick", async () => {
    const running = await rig();
    const { handle, machine } = running;

    // No `cutscene.request` appears anywhere in this file, and the one listener counted at boot is
    // `subscribeBustedCutsceneTrigger`, subscribed by `boot()` itself — so the beat below has one author.
    expect(running.catchListenersAtBoot).toBe(1);
    expect(handle.cutscene.state).toBe("idle");

    startCatchDrill(running);
    pumpUntilCaught(running);

    // The world really is inside its BUSTED sequence — `phase` is the render layer's word for it, and the
    // clock behind it is running. This is the half `test/authority-state-machine.test.ts` leaves out.
    expect(machine.state).toBe("chase");
    expect(machine.phase).toBe("busted");
    expect(machine.bustedSecondsLeft).toBeGreaterThan(0);
    // The payload is the machine's, not this file's: `catchTarget()` builds `reason` from the authority id and
    // `durationMs` from `bustedSequenceSeconds`.
    expect(running.busted).toEqual([{ reason: `caught by ${AUTHORITY}`, durationMs: 30_000 }]);

    // Same tick, before a single rendered frame: the trigger answered the event and the manager took the beat.
    expect(handle.cutscene.state).toBe("playing");
    expect(handle.cutscene.simulationPaused).toBe(true);
    expect(running.started).toEqual([PAUSE_CATCH]);
  });

  it("puts the card and the held world on screen, and Skip gives both back", async () => {
    const running = await rig();
    const { handle, physics, overlay, veil } = running;

    // Live first, so "the world stopped" is a change this test watched happen.
    running.pump(10);
    expect(physics.stepLog.length).toBeGreaterThan(0);

    startCatchDrill(running);
    pumpUntilCaught(running);
    running.pump(2);

    const frozenAt = physics.stepLog.length;
    expect(overlay.visible()).toBe(true);
    // The card says what happened *and* what the beat is doing about the world: the word `panel busted` asked
    // for, then CUT-003's two lines. `cutscene-screen.test.ts` owns that copy; this is the same text arriving
    // through `boot()`, on a beat the authority started.
    expect(overlay.textContent).toBe("BUSTED\nSIM PAUSED\nSKIP TO RESUME");
    expect(overlay.attrs.get("data-panel-asset")).toBe("busted");
    expect(veil.visible()).toBe(true);
    expect(veil.classes.has(SINK)).toBe(true);
    // The freeze is the pause the card promises: not one fixed tick of the beat reaches the world.
    expect(handle.cutscene.simulationPaused).toBe(true);
    running.pump(30);
    expect(physics.stepLog.length).toBe(frozenAt);

    // Resume through the manager — what the HUD's Skip button reaches by way of `state.requestSkip()`, and
    // what `e2e/smoke.spec.ts:779` clicks for real. The screen clears with the beat, so nothing of it is left
    // holding the page, and the world is running again at the loop's own rate.
    handle.cutscene.skip();
    running.pump(2);
    expect(handle.cutscene.state).toBe("idle");
    expect(handle.cutscene.simulationPaused).toBe(false);
    expect(overlay.visible()).toBe(false);
    expect(veil.visible()).toBe(false);
    expect(veil.classes.has(SINK)).toBe(false);
    const resumedAt = physics.stepLog.length;
    expect(resumedAt).toBeGreaterThan(frozenAt);
    // and at the loop's own rate again — a frame is one fixed step, exactly as it was before the catch.
    running.pump(20);
    expect(physics.stepLog.length).toBe(resumedAt + 20);
  });
});

