/**
 * PRNK-005: the fire alarm's one visible effect, seen from outside the shell.
 *
 * The packet's exit gate is a sentence with two subjects in it — "panel fire produces the effect" *and* "the debug
 * panel fire button and the in-game prompt must share the effect" — and a single-subject test cannot tell that apart
 * from two effects that happen to look alike. So both entry points run here, against one booted game and **one**
 * layer element, and the assertion is the same string in both cases: `prank_effect.fire_alarm_flash`, the name
 * `prank-effect-flash.ts` gives the wash. The sharing is not a convention this file enforces; it is structural —
 * `debugFirePrank` and the `E` press are both `PrankExecutor.start` calls, and `boot.ts` keeps exactly one
 * `prank.effect` listener for `prank.fire_alarm`, so a second visible-effect route would have to be *added* to fail
 * this. That is why the claim is written at boot level rather than in the unit file.
 *
 * The three claims, in order:
 *
 *  1. the in-game prompt raises the named wash on the layer, at full strength, in the alarm's own colour;
 *  2. the wash is bounded — it is down again within a frame or two of `FIRE_ALARM_FLASH_MS` of driven game time
 *     while the ten-second ring is still running, which is the difference between a flash and a screen tint, and the
 *     reason the window is counted in driven frames rather than in wall time (`test/fire-alarm-blink.test.ts:61`);
 *  3. the panel's fire button raises the same name on the same element.
 *
 * What is not asserted is deliberate: the lamp, the bell and the witnessed-heat charge are
 * `test/fire-alarm-blink.test.ts`'s business and are not repeated. The zone carries no patrol for the same reason —
 * an alarm with nobody watching still flashes (D-305: the alarm is detected, the source is not), so the wash must not
 * depend on a monitor existing.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CUES, SHIPPED_PRANKS } from "@rbr2/content";
import { MockAudio, MockRenderer } from "@rbr2/testing";
import type { RigidBodyDesc } from "@rbr2/shared";
import { boot, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import { FIRE_ALARM_PRANK_ID, FIRE_ALARM_PROP_ID } from "../apps/web/src/fire-alarm-wiring";
import {
  FIRE_ALARM_FLASH_EFFECT_ID,
  FIRE_ALARM_FLASH_MS,
  prankEffectFlashState,
  stylePrankEffectFlashLayer,
  type PrankEffectFlashLayer,
  type PrankEffectFlashState,
  type PrankEffectFlashStyle,
} from "../apps/web/src/prank-effect-flash";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (boot-content's probe). */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds; one tick per driven frame. */
const STEP_MS = 1000 / 60;

/** The zone both cases boot. `prank.fire_alarm`'s `allowedZones` is `["zone.hallway*"]` (04:150 as D-813). */
const ZONE_ID = "zone.hallway.test_stage";

/** The floor from `test/player-movement.test.ts` — nothing here drifts off it. */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};
const FLOOR_ID = "arena.test_floor";

/** The alarm's placement: 1.1 m in front of the yaw-0 spawn, inside the interact reach gate. */
const ALARM_Z = 1.1;

/** The `interact` action's binding (`packages/input/src/bindings.ts`: `interact: ["KeyE"]`). */
const INTERACT_KEY = "KeyE";

/** The prop's verb, forwarded into the start request and compared with `triggerVerb` by the executor. */
const ALARM_VERB = "pull";

/** The wash's length in driven frames — the count the "it came down again" claim is measured against. */
const FLASH_FRAMES = Math.round(FIRE_ALARM_FLASH_MS / STEP_MS);

/** How many frames past the window to keep watching for the wash to come down before giving up. */
const FLASH_GRACE_FRAMES = 10;

/**
 * The alarm's prop record, in `test/fire-alarm-blink.test.ts`'s shape rather than imported from it: two rigs
 * belonging to two packets should not share a fixture file. The fields are the prompt path's — id, position, verb,
 * hook — and there is deliberately no `semanticTag`, which would install a collider between the capsule and the prop.
 */
function alarmProp(): Record<string, unknown> {
  return {
    id: FIRE_ALARM_PROP_ID,
    debugLabel: "TEST ALARM",
    displayName: "Fire Alarm Pull Station",
    position: { x: 0, y: 0, z: ALARM_Z },
    bounds: { min: { x: -0.2, y: 0, z: ALARM_Z - 0.1 }, max: { x: 0.2, y: 1.4, z: ALARM_Z + 0.1 } },
    interactable: true,
    requiredVerb: ALARM_VERB,
    hooks: { on_interact: FIRE_ALARM_PRANK_ID },
  };
}

/** A zone with no `patrol` block: this alarm goes off with nobody on screen, and still has to be seen to. */
function stageZone(): Record<string, unknown> {
  return { id: ZONE_ID, displayName: "Test hallway" };
}

/** A key event carrying the fields the input adapter duck-types — node has no `KeyboardEvent`. */
function keyEvent(target: EventTarget, type: "keydown" | "keyup", code: string): void {
  target.dispatchEvent(
    Object.assign(new Event(type, { cancelable: true }), {
      code,
      repeat: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    }),
  );
}

/**
 * The flash layer as the shell hands it to boot: a bare element, already styled by the module that owns the look.
 *
 * The `stylePrankEffectFlashLayer` call is part of the rig, not decoration — `main.ts` mounts and styles, `boot.ts`
 * builds the port over whatever it was handed. Skipping the styling would test the alarm's wiring against an element
 * production never gives it.
 */
function flashLayer(): PrankEffectFlashLayer {
  const style: PrankEffectFlashStyle = {
    background: "",
    opacity: "",
    position: "",
    inset: "",
    pointerEvents: "",
    zIndex: "",
  };
  const layer: PrankEffectFlashLayer = { style, dataset: {} };
  stylePrankEffectFlashLayer(layer);
  return layer;
}

interface Rig {
  readonly handle: GameHandle;
  /** The one layer element this boot was given — both entry points below paint on this same object. */
  readonly layer: PrankEffectFlashLayer;
  frames(): number;
  run(frames: number): void;
  /** Press `E` and advance exactly one tick — the input port reports its rising edge on the sampling tick. */
  tapInteract(): void;
  /** What the layer reports: the name it is showing, or `{ lit: false, effectId: "" }` while it is dark. */
  state(): PrankEffectFlashState;
}

/** The same rig for a build the shell gave no layer to — see "an alarm with no layer mounted still alarms". */
type LayerlessRig = Omit<Rig, "layer" | "state">;

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * Boot the hallway on a scripted frame loop: `run(n)` is exactly `n` fixed ticks.
 *
 * The `layer` argument is this rig's whole PRNK-005 surface: hand it the mounted element and `boot.ts` builds a port
 * over it, hand it `null` and the option is absent — which is what a build without the mount ships.
 */
async function bootRig(layer: PrankEffectFlashLayer | null): Promise<LayerlessRig> {
  const overlay = { textContent: "" };
  const keys = new EventTarget();

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    // PRNK-005: the same option `main.ts` passes. Nothing else in this rig knows the element exists — `boot.ts`
    // builds the port, the alarm's wiring holds it, and this file only ever reads the element back.
    ...(layer === null ? {} : { prankEffectRoot: layer as unknown as HTMLElement }),
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => new MockRenderer("webgl2", "medium"),
    inputTarget: keys,
    audio: new MockAudio(),
    contentZones: [stageZone()],
    contentProps: [alarmProp()],
    contentCharacters: [],
    contentPranks: SHIPPED_PRANKS,
    contentCues: SHIPPED_CUES,
    contentBarks: [],
  } satisfies BootOptions);
  booted.push(handle);
  handle.physics.world.createBody(FLOOR_ID, FLOOR);

  let clockMs = 0;
  let frames = 0;
  let pending: ((t: number) => void) | null = null;
  handle.start({
    fixedStepMs: STEP_MS,
    now: () => clockMs,
    requestFrame: (cb) => {
      pending = cb;
      return 1;
    },
    cancelFrame: () => {
      pending = null;
    },
  });

  const run = (count: number): void => {
    for (let i = 0; i < count; i += 1) {
      const frame = pending;
      if (!frame) throw new Error("the driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frames += 1;
      frame(clockMs);
    }
  };

  return {
    handle,
    frames: () => frames,
    run,
    tapInteract: () => {
      keyEvent(keys, "keydown", INTERACT_KEY);
      run(1);
    },
  };
}

/** A boot with the flash layer mounted, which is what `main.ts` hands a real game. */
async function bootHallway(): Promise<Rig> {
  const layer = flashLayer();
  return { ...(await bootRig(layer)), layer, state: () => prankEffectFlashState(layer) };
}

/** A boot the shell gave no layer to — the degradation case, where the alarm keeps only its old halves. */
async function bootHallwayWithoutLayer(): Promise<LayerlessRig> {
  return bootRig(null);
}

/** The frames the prompt needs before `interaction.prompted` is offering the station (`fire-alarm-blink.test.ts`'s headroom). */
const PROMPT_SETTLE_FRAMES = 12;

/** The wash's colour for this effect, spelled out of `PRANK_EFFECT_FLASH_COLOURS` rather than read back from it. */
const ALARM_WASH_COLOUR = "#fff3e0";

/**
 * Drive frames until the wash is up and say how many it took, or `-1`.
 *
 * The prompt path publishes `prank.effect` from the executor's effect stage, which the fixed loop walks to; the
 * panel path drains that walk inside the click (`debugFirePrank` → `finishActive`). Neither is promised to be the
 * tapping frame, so a claim about *what* shows up is kept apart from a claim about *when* — the panel test asserts
 * the zero-frame case explicitly.
 */
function driveUntilWash(rig: Rig, maxFrames = 30): number {
  for (let i = 0; i < maxFrames; i += 1) {
    if (rig.state().lit) return i;
    rig.run(1);
  }
  return -1;
}

/** Drive frames while the wash is up and report how many frames it held, capped at the window plus its grace. */
function driveUntilDark(rig: Rig): number {
  let heldFrames = 1;
  while (rig.state().lit && heldFrames <= FLASH_FRAMES + FLASH_GRACE_FRAMES) {
    rig.run(1);
    heldFrames += 1;
  }
  return heldFrames;
}

describe("PRNK-005 — the fire alarm's one visible effect", () => {
  it("paints the named wash across the frame when the station is pulled", async () => {
    const rig = await bootHallway();
    rig.run(PROMPT_SETTLE_FRAMES);
    // Dark before anybody touches the station: a layer that arrived lit would show this fail and read as a bug in
    // the mount rather than in the alarm.
    expect(rig.state()).toEqual({ lit: false, effectId: "" });

    rig.tapInteract();
    expect(driveUntilWash(rig)).toBeGreaterThanOrEqual(0);

    const shown = rig.state();
    expect(shown.lit).toBe(true);
    // Spelled out as well as compared with the constant: this is the name the packet owes the wave, and a rename
    // inside `prank-effect-flash.ts` should make this line argue rather than quietly follow it.
    expect(shown.effectId).toBe("prank_effect.fire_alarm_flash");
    expect(shown.effectId).toBe(FIRE_ALARM_FLASH_EFFECT_ID);
    // The warm hallway wash, not the lamp's red — `prank-effect-flash.ts:70-79`'s reason: a red wash over a red
    // prop lamp reads as one bigger red thing rather than as the room reacting.
    expect(rig.layer.style.background).toBe(ALARM_WASH_COLOUR);
    // The properties that make the effect cover the viewport and swallow no input are pinned by the unit file;
    // this asserts they survived being handed through boot to a real wiring.
    expect(rig.layer.style.position).toBe("fixed");
    expect(rig.layer.style.pointerEvents).toBe("none");
  });

  it("holds the wash for its window, then leaves it down for the rest of the ring", async () => {
    const rig = await bootHallway();
    rig.run(PROMPT_SETTLE_FRAMES);
    rig.tapInteract();
    expect(driveUntilWash(rig)).toBeGreaterThanOrEqual(0);

    // Counted in driven frames on purpose: the window is fed boot's game-time delta, so the only clock that can
    // expire it here is the fixed step (`fire-alarm-wiring.ts:542-559`).
    const heldFrames = driveUntilDark(rig);
    expect(rig.state().lit).toBe(false);
    // Within a frame of the constant either way: `onFrame` pumps the wiring after the tick that published the
    // effect, so the window can open on that frame or the one after it, and nothing finer is promised.
    expect(Math.abs(heldFrames - FLASH_FRAMES)).toBeLessThanOrEqual(2);

    // And it stays down. The ten-second ring is the alarm's state; the wash is the moment, not a strobe — a layer
    // that came back on its own would show up here as a lit frame well past the window.
    rig.run(120);
    expect(rig.state()).toEqual({ lit: false, effectId: "" });
  });

  it("raises the same named wash on the same layer from the debug panel's fire button", async () => {
    const rig = await bootHallway();
    rig.run(PROMPT_SETTLE_FRAMES);
    expect(rig.state()).toEqual({ lit: false, effectId: "" });

    // The panel's own seam — its `fire` button (`debug-panel.ts:535-540`) prints `DebugPanelControls.firePrank`'s
    // verdict (`debug-panel.ts:133`), which `main.ts:235-240` forwards to this handle method — so the button and the
    // assertion travel the same route. It reports a sentence because the panel prints it verbatim.
    const verdict = rig.handle.debugFirePrank?.(FIRE_ALARM_PRANK_ID) ?? "<no debugFirePrank seam on the handle>";
    expect(verdict).toContain(`fired ${FIRE_ALARM_PRANK_ID}`);

    // No frame driven between the call and the assertion: the panel's click drains the run inside itself
    // (`debugFirePrank` → `finishActive`), so the wash is up before the loop turns. That is the shared half of the
    // exit gate — the same name on the same element from a route that never reached the prompt system. Both doors
    // are `PrankExecutor.start` calls, and `subscribeFireAlarm` keeps the one `prank.effect` listener for this
    // prank, so there is exactly one place a visible effect of this alarm can come from.
    const shown = rig.state();
    expect(shown.lit).toBe(true);
    expect(shown.effectId).toBe(FIRE_ALARM_FLASH_EFFECT_ID);
    expect(rig.layer.style.background).toBe(ALARM_WASH_COLOUR);

    // Same window as the prompt's: draining the run shortens the prank's stages, not the wash, which the wiring
    // times on the game clock. The button gets the same 300 ms, not a frame-long flicker.
    expect(Math.abs(driveUntilDark(rig) - FLASH_FRAMES)).toBeLessThanOrEqual(2);
  });

  it("still alarms in a build the shell gave no layer to", async () => {
    const rig = await bootHallwayWithoutLayer();
    rig.run(PROMPT_SETTLE_FRAMES);

    // No `prankEffectRoot` means no port (`boot.ts:1680-1684`), and the alarm is expected to keep the halves it had
    // before this packet: the executor accepts the pull and the loop keeps turning. A decorative layer that could
    // stop an alarm is the failure mode `createPrankEffectFlashPort`'s try/catch exists to prevent.
    const verdict = rig.handle.debugFirePrank?.(FIRE_ALARM_PRANK_ID) ?? "<no debugFirePrank seam on the handle>";
    expect(verdict).toContain(`fired ${FIRE_ALARM_PRANK_ID}`);
    expect(() => rig.run(60)).not.toThrow();
    expect(rig.frames()).toBe(PROMPT_SETTLE_FRAMES + 60);
  });
});
