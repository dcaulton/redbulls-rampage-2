/**
 * PRNK-002: `boot()` wires the pack's pranks, INT-001's prompt system, and the executor's pixels.
 *
 * The packet's boot half, one acceptance line each (docs/packets/PRNK-002.md):
 *  - every record handed in as `contentPranks` reaches the executor's registry, and a record the registry
 *    refuses is one reported line rather than a page that will not come up — the same D-733 rule the prop,
 *    collider and cutscene records are held to;
 *  - `InteractionPromptSystem` is on the fixed loop behind the cutscene gate, is the only publisher of
 *    `interaction.prompted`, and is the only consumer of the raw `interact` press (**D-742**, **D-743**);
 *  - one press runs the five stages exactly once, pays `points.base` through the score bridge, raises heat,
 *    publishes `prank.effect` and draws the record's own `vfx.*` effect step (**D-744**);
 *  - a second press inside `cooldownSeconds` is refused by the executor — the shell adds no throttle;
 *  - a prop whose `hooks.on_interact` names a prank this build never registered is not a candidate at all
 *    (**D-745**), and its press is a recorded no-op rather than a thrown one (**D-743**);
 *  - reach is measured from the capsule's feet and facing off `PlayerMovementSystem.getFacingYaw()`, never
 *    off the camera (**D-741**);
 *  - the prompt and the score reach the debug overlay, and a cutscene holds both systems shut (07:238).
 *
 * Why this lives in the integration project rather than beside `boot.ts`: it names `@rbr2/content`'s shipped
 * prank records and `@rbr2/testing`'s MockRenderer, and `eslint.config.js` keeps both out of the unit project.
 * Physics is the real Rapier binding (`createPhysics` is deliberately not passed): the reach and facing gates
 * are only evidence while the capsule being measured is the one the game steps, which is the rule
 * `test/boot-content.test.ts` and `test/player-movement.test.ts` state for their own counts.
 *
 * The props are test records rather than the shipped pack's, and only because of where they sit: **D-741**'s
 * gates are geometry, so the distance that decides each assertion is the distance between the player's spawn
 * and a prop I can place. The pranks are the shipped records — the registry, the five stages, the cooldown,
 * the heat cost, `points.base` and the `vfx.steam_burst` step under test are all `prank.fire_alarm`'s own
 * numbers, so a record edited tomorrow moves these expectations with it instead of restating today's pack.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_BARKS, SHIPPED_CUES, SHIPPED_CUTSCENES, SHIPPED_PRANKS } from "@rbr2/content";
import { INTERACT_FACING_MIN_DOT, INTERACT_REACH_M } from "@rbr2/game-core";
import { MockAudio, MockRenderer } from "@rbr2/testing";
import type { GameEventMap, IAudio, PrankId, RigidBodyDesc } from "@rbr2/shared";
import { boot, PLAYER_ENTITY_ID, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

/** No WebGPU, a WebGL2 context that always exists, 8 cores → tier "medium" (boot-content's probe). */
const WEBGL2_PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** The default fixed step (DEFAULT_FIXED_STEP_HZ = 60) in milliseconds. */
const STEP_MS = 1000 / 60;

/** Settle the capsule on the floor — the drop budget `test/boot-rapier-physics.test.ts` uses. */
const SETTLE_FRAMES = 60;

/**
 * The floor from `test/player-movement.test.ts` — top face at `y = -0.5`, wide enough that nothing here
 * drifts off it. The reach gate is horizontal, so the floor matters only in that a capsule in free fall has a
 * `y` nobody agrees on, and `characterFeetY` is part of what this file is checking.
 */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};
const FLOOR_ID = "arena.test_floor";

/** The zone the props name. `prank.fire_alarm`'s `allowedZones` is `["zone.hallway*"]` (04:150 as D-813). */
const ZONE_ID = "zone.hallway.test_stage";

/**
 * The prop id `prank.fire_alarm`'s `requiredProps` names (`fire_alarm.json:10`). Any other id is the
 * executor's `not_in_range` refusal (`executor.ts:374-379`), which is why the happy-path rig cannot substitute
 * an invented prank record either — this pair is the shipped one.
 */
const ALARM_PROP_ID = "prop.fire_alarm.basic";

/**
 * The fixture prop's `requiredVerb` — its **keycap**, the field `promptTextFor` puts at the head of the chip.
 * It is authored verb-shaped (`"pull"`, canon's 04:48) on purpose: before **D-768** that shape was the crutch
 * that let this rig reach the happy path at all, because the prompt forwarded the keycap to `start()` as `verb`
 * and `executor.ts:367` compared it with the definition's `triggerVerb`. The prompt now sends no verb, so this
 * value only feeds the copy — and "the pair exactly as the pack ships it" below authors the keycap the pack
 * really carries (`"E"`, `prop.schema.json:59`). Both shapes run identically, which is what D-768 claims.
 */
const ALARM_KEYCAP = "pull";

/** **D-742**'s copy, joined by the system from the record's own two fields. */
const ALARM_PROMPT = `${ALARM_KEYCAP} — Fire Alarm Pull Station`;

/** `prank.fire_alarm`'s `points.base` (04:52, `fire_alarm.json:14`) — what the score bridge must pay. */
const ALARM_POINTS = 150;

/** The one `vfx.*` step in `fire_alarm.json`'s `effectSteps` — **D-744**'s pixels, and the only one. */
const ALARM_VFX_ID = "vfx.steam_burst";

/** The `interact` action's binding (`packages/input/src/bindings.ts`: `interact: ["KeyE"]`). */
const INTERACT_KEY = "KeyE";

/** In front of the yaw-0 character, comfortably inside {@link INTERACT_REACH_M}. */
const IN_FRONT = 1.1;
/** Behind them at the same distance — the facing gate's half of the pair, not a second reach test. */
const IN_BACK = -1.1;
/** Well outside the reach gate, on the facing side, so only the reach clause can be refusing it. */
const OUT_OF_REACH = 4;

interface RigOptions {
  /** The prop records to boot with. Default: the alarm 1.1 m in front of the player. */
  readonly props?: readonly Record<string, unknown>[];
  /** The prank records to boot with. Default: {@link SHIPPED_PRANKS}. */
  readonly pranks?: readonly Record<string, unknown>[];
  /** Install `cutscene.class_bored` so `handle.cutscene.request()` has something to play. */
  readonly cutscenes?: boolean;
  /**
   * The audio port to boot with. Absent means `boot()` builds `@rbr2/audio`'s real inert-at-construction
   * `AudioAdapter` (AUD-001), which is what every other test in this file gets; BARK-001's test hands a
   * {@link MockAudio} so the play calls the dispatcher makes are countable.
   */
  readonly audio?: IAudio;
  /** Hand in `SHIPPED_BARKS` / `SHIPPED_CUES` — the records BARK-001's dispatcher indexes. Default off. */
  readonly audioContent?: boolean;
}

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  /** The element `boot()` was handed as `debugRoot` and writes `textContent` on. */
  readonly overlay: { textContent: string };
  /** Drive N animation frames, one fixed tick each. */
  run(frames: number): void;
  press(code: string): void;
  release(code: string): void;
  /**
   * Press `E` and advance exactly one tick.
   *
   * {@link interactInputPort} reports its rising edge on the single tick on which it samples the change
   * (`prank-wiring.ts:164-171`), and {@link InteractionPromptSystem} stores only the last tick's press record —
   * so `snapshot().interact` (`pressed` / `acted` / `skipped` / `refusalReason`) reads the press only on that
   * tick, and reads `pressed: false` on every later one. Releasing and pressing again inside one frame is
   * invisible to a port that samples per tick, so a second press needs a `release` plus a `run` before it.
   */
  tapInteract(): void;
  /** Every payload of one event name that passed over `boot()`'s own bus since the rig was built. */
  events<K extends keyof GameEventMap>(name: K): GameEventMap[K][];
  /** One debug-overlay segment, whatever else is on the line (`withOverlaySegment`'s two-space format). */
  segment(prefix: string): string;
  stop(): void;
}

/**
 * One shipped prank record by id, so that no test here depends on the order `SHIPPED_PRANKS` happens to be
 * listed in. A pack that stops shipping one fails loudly in the test that needs it rather than booting a wrong
 * record into an unrelated assertion.
 */
function shippedPrank(id: PrankId): Record<string, unknown> {
  const record = SHIPPED_PRANKS.find((entry) => String(entry.id) === id);
  if (record === undefined) throw new Error(`the pack no longer ships ${id}`);
  return record;
}

/**
 * Whether the handle's registry view answers for `prankId`. `prankRegistryFor` reduces every definition to `{}`
 * (`prank-wiring.ts:130-134`), so registered-vs-not is the only question it can answer — which is exactly the
 * one **D-745**'s hook gate asks.
 */
function registered(rig: Rig, prankId: string): boolean {
  return rig.handle.prankRegistry.definition(prankId as PrankId) !== undefined;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/**
 * A prop record carrying the four fields the prompt path reads and nothing else.
 *
 * `position` is the ground anchor WRLD-004 **D7** established, and it is the point
 * `promptCandidatesFromPropRecords` hands the reach gate. Deliberately no `semanticTag`: a blockable one
 * installs a collider (`world-colliders.ts`) and puts a body between the capsule and the prop under test.
 */
function alarmProp(
  id: string,
  z: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id,
    debugLabel: "TEST ALARM",
    displayName: "Fire Alarm Pull Station",
    position: { x: 0, y: 0, z },
    bounds: { min: { x: -0.2, y: 0, z: z - 0.1 }, max: { x: 0.2, y: 1.4, z: z + 0.1 } },
    interactable: true,
    requiredVerb: ALARM_KEYCAP,
    hooks: { on_interact: "prank.fire_alarm" },
    ...overrides,
  };
}

/** The prop id BARK-001's audio test places, standing in for whatever prop carries `prank.pull_my_finger`'s hook. */
const FINGER_PROP_ID = "prop.test_finger";

/**
 * The hook-bearer for `prank.pull_my_finger`, which the shipped pack has no prop for (`pull_my_finger.json:10`
 * carries an empty `requiredProps`, so the executor's range gate lets any placement through). `requiredVerb` is
 * that record's `triggerVerb` (`offer_finger`, 04:81) is **not** what this field holds — `requiredVerb` is a
 * keycap (`prop.schema.json:59`) and **D-768** ended the practice of reading it as a verb — so the prompt's
 * copy is the only thing in boot that ever looks at it. A verb-shaped keycap is kept here because the rig asserts
 * no copy for this prop, and a press must work whatever the keycap says.
 */
function fingerProp(): Record<string, unknown> {
  return {
    id: FINGER_PROP_ID,
    debugLabel: "TEST FINGER",
    displayName: "Freddy's Finger",
    position: { x: 0, y: 0, z: IN_FRONT },
    bounds: { min: { x: -0.2, y: 0, z: IN_FRONT - 0.1 }, max: { x: 0.2, y: 1.4, z: IN_FRONT + 0.1 } },
    interactable: true,
    requiredVerb: "offer_finger",
    hooks: { on_interact: "prank.pull_my_finger" },
  };
}

/**
 * A key event carrying the fields the adapter's readers duck-type — the shape
 * `test/player-movement.test.ts` and `test/input-mock-parity.test.ts` stamp onto a plain `Event`, because node
 * has no `KeyboardEvent`.
 */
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
 * Boot the composition root with a one-zone, one-prop pack and the shipped prank records, on a scripted frame
 * loop: `run(n)` is exactly `n` fixed ticks, which is what lets the five-stage flow, the cooldown and the
 * "at most one publish per tick" claim below be counted rather than estimated.
 */
async function bootPranks(options: RigOptions = {}): Promise<Rig> {
  const {
    props = [alarmProp(ALARM_PROP_ID, IN_FRONT)],
    pranks = SHIPPED_PRANKS,
    cutscenes = false,
    audio,
    audioContent = false,
  } = options;
  const overlay = { textContent: "" };
  const renderer = new MockRenderer("webgl2", "medium");
  const keys = new EventTarget();

  const deps: BootOptions = {
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    inputTarget: keys,
    contentZones: [{ id: ZONE_ID, displayName: "Test stage" }],
    contentProps: props,
    contentCharacters: [],
    contentPranks: pranks,
    // BARK-001: the two record sets `subscribePrankAudio` indexes. Left out of every other rig here because the
    // dispatcher only changes what the bus turns into `IAudio` calls, and no other test in this file boots an
    // `IAudio` it can read.
    ...(audioContent ? { contentBarks: SHIPPED_BARKS, contentCues: SHIPPED_CUES } : {}),
    ...(audio === undefined ? {} : { audio }),
    // `handle.cutscene.request()` needs something installed to play; `test/player-movement.test.ts:158`'s shape.
    ...(cutscenes ? { cutsceneDefinitions: SHIPPED_CUTSCENES } : {}),
  };

  const handle = await boot(deps);
  booted.push(handle);
  handle.physics.world.createBody(FLOOR_ID, FLOOR);

  // Installed before `start()` so the first tick's events are counted. This is a second reader of the bus
  // alongside the HUD and the overlay, and it is read-only: the "one publisher" claim is checked against what
  // this sees per tick, not against a grep of the source.
  const seen = new Map<string, unknown[]>();
  const watched = [
    "interaction.prompted",
    "prank.triggered",
    "prank.effect",
    "prank.reacted",
    "score.awarded",
  ] as const;
  for (const name of watched) {
    seen.set(name, []);
    (handle.bus.on as (event: string, cb: (payload: unknown) => void) => () => void)(name, (payload) => {
      seen.get(name)?.push(payload);
    });
  }

  let clockMs = 0;
  let pending: ((t: number) => void) | null = null;
  const stop = handle.start({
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

  const run = (frames: number): void => {
    for (let i = 0; i < frames; i += 1) {
      const frame = pending;
      if (!frame) throw new Error("the driver loop stopped requesting frames");
      clockMs += STEP_MS;
      frame(clockMs);
    }
  };

  return {
    handle,
    renderer,
    overlay,
    run,
    press: (code: string) => keyEvent(keys, "keydown", code),
    release: (code: string) => keyEvent(keys, "keyup", code),
    tapInteract: () => {
      keyEvent(keys, "keydown", INTERACT_KEY);
      run(1);
    },
    events: <K extends keyof GameEventMap>(name: K): GameEventMap[K][] =>
      (seen.get(name as string) ?? []) as GameEventMap[K][],
    segment: (prefix: string) =>
      (overlay.textContent.split("  ").find((part) => part.startsWith(prefix)) ?? "").trim(),
    stop,
  };
}

describe("PRNK-002 — boot wires the prank registry, the prompt system and the effect pixels", () => {
  it("registers every shipped prank record, and prints the count in the boot report", async () => {
    const rig = await bootPranks();
    rig.run(1);

    // `GameHandle.prankRegistry` is `prankRegistryFor`'s one-method view (`boot.ts:1448-1451`): `definition(id)`
    // answers D-745's question with `{}` for registered and `undefined` for not (`prank-wiring.ts:130-134`), and
    // the handle deliberately does not hand out the stage/cooldown table. So "every record reached the registry"
    // is one defined answer per shipped id, and the count is the report line below.
    for (const record of SHIPPED_PRANKS) {
      expect(registered(rig, String(record.id))).toBe(true);
    }
    expect(registered(rig, "prank.locker_open")).toBe(false);
    // The line an author reads when "the prank does nothing" turns out to be a pack problem: how many records
    // were handed in, how many survived `parsePrankDefinition` and `register`, how many props the prompt can
    // offer, and out of how many props total.
    const line = rig.handle.report.messages.find((message) => message.startsWith("pranks:")) ?? "";
    expect(line).toMatch(
      new RegExp(`^pranks: ${SHIPPED_PRANKS.length} registered / 1 prompt candidates from `),
    );
    expect(rig.handle.report.reached).toBe("loop-started");
    expect(rig.handle.report.fatal).toBeUndefined();
  });

  it("reports a prank record the registry refuses and still comes up with the rest", async () => {
    // The pack ships two pranks (`fire_alarm.json`, `pull_my_finger.json`). The alarm is the one every other test
    // here drives, so the duplicate handed in is the *other* record — the refusal still has to leave the alarm
    // registered and prompting. One record per prank id is the content rule (04:67), and the executor refuses a
    // duplicate id by throwing, which is the throw path boot's `try` (`boot.ts:1097-1107`) turns into one reported
    // line and one prank that is not in the registry twice.
    const fireAlarm = shippedPrank("prank.fire_alarm");
    const pullMyFinger = shippedPrank("prank.pull_my_finger");
    const rig = await bootPranks({ pranks: [fireAlarm, pullMyFinger, pullMyFinger] });
    rig.run(1);

    const refused = rig.handle.report.messages.filter((message) => message.startsWith("prank-registry:"));
    expect(refused).toHaveLength(1);
    expect(refused[0]).toContain("prank.pull_my_finger");
    // Refused, not fatal: boot came up, the alarm registered, the first copy of the finger prank registered, and the
    // second copy added nothing — which is what the registered count is for: three records handed in, two in the
    // registry. A third registration would read as `3 registered` here.
    expect(rig.handle.report.reached).toBe("loop-started");
    expect(rig.handle.report.fatal).toBeUndefined();
    expect(registered(rig, "prank.fire_alarm")).toBe(true);
    expect(registered(rig, "prank.pull_my_finger")).toBe(true);
    expect(rig.handle.report.messages.find((message) => message.startsWith("pranks:")) ?? "").toMatch(
      /^pranks: 2 registered /,
    );
    rig.run(SETTLE_FRAMES);
    expect(rig.handle.interaction.snapshot().targetId).toBe(ALARM_PROP_ID);
  });

  it("reports a prank record the content grammar refuses, and does not register it", async () => {
    // The other half of the same acceptance line, through the other door: `parsePrankDefinition` throws before
    // boot's register loop ever sees the record (`prank-wiring.ts:97-113` reports it as refused and drops it), so
    // the observable difference from the duplicate above is that the id never reaches the registry at all. That is
    // the state **D-745** exists for: a prop hooked to a prank that never registered must not become a candidate.
    // The id is otherwise a valid record, so the refusal is the grammar's, not the pack's.
    const broken = {
      ...shippedPrank("prank.pull_my_finger"),
      id: "prank.broken_probe",
      cooldownSeconds: "thirty seconds",
    };
    const rig = await bootPranks({ pranks: [...SHIPPED_PRANKS, broken] });
    rig.run(1);

    const refused = rig.handle.report.messages.filter((message) => message.startsWith("prank-registry:"));
    expect(refused).toHaveLength(1);
    expect(refused[0]).toContain("prank.broken_probe");
    expect(registered(rig, "prank.broken_probe")).toBe(false);
    for (const record of SHIPPED_PRANKS) {
      expect(registered(rig, String(record.id))).toBe(true);
    }
    expect(rig.handle.report.reached).toBe("loop-started");
    expect(rig.handle.report.fatal).toBeUndefined();
    expect(rig.handle.report.messages.find((message) => message.startsWith("pranks:")) ?? "").toMatch(
      /^pranks: 2 registered /,
    );
    rig.run(SETTLE_FRAMES);
    expect(rig.handle.interaction.snapshot().targetId).toBe(ALARM_PROP_ID);
  });

  it("prompts the hooked prop in front with the record's own copy, reach and character facing", async () => {
    const rig = await bootPranks();
    rig.run(SETTLE_FRAMES);

    const snapshot = rig.handle.interaction.snapshot();
    expect(snapshot.blocked).toBe("none");
    expect(snapshot.targetId).toBe(ALARM_PROP_ID);
    expect(snapshot.candidateCount).toBe(1);
    expect(snapshot.eligibleCount).toBe(1);
    expect(snapshot.rangeM).toBe(INTERACT_REACH_M);
    // **D-742**: the copy is the record's `requiredVerb` and `displayName` joined by the system. Boot's
    // candidate mapping is what carries both fields off the raw record, so a mapping that dropped one reads
    // here as no prompt at all — `promptableCopy` refuses an interactable with no copy to print.
    expect(snapshot.prompt).toBe(ALARM_PROMPT);

    // **D-741**'s facing. `getFacingYaw()` at rest is 0 and the vector behind that yaw is `+Z`
    // (`movement.ts:249`'s `atan2(wish.x, wish.z)`, inverted by `playerFacingFromYaw`); the prop sits at `+Z`,
    // so the gate must read about 1. The camera's yaw is not a `getFacingYaw()` value and `movementBasisFor`'s
    // signs are the negation of these — both land somewhere else on this line, and the sign flip lands at -1,
    // which is the next test's fixture.
    expect(snapshot.facingActive).toBe(true);
    expect(snapshot.facingDot ?? 0).toBeGreaterThan(INTERACT_FACING_MIN_DOT);
    expect(snapshot.facingDot ?? 0).toBeGreaterThan(0.99);
    // **D-741(b)**: 1.1 m of `Z` from the spawn, inside the 1.8 m gate the system reports it applied.
    expect(snapshot.distanceM ?? Number.POSITIVE_INFINITY).toBeLessThan(INTERACT_REACH_M);

    // One publisher, at most one publish per tick: `boot()` adds no second listener on the event INT-001 owns.
    const prompted = rig.events("interaction.prompted");
    expect(prompted.length).toBeGreaterThan(0);
    expect(prompted.length).toBeLessThanOrEqual(SETTLE_FRAMES);
    expect(
      prompted.every(
        (event) =>
          event.entityId === PLAYER_ENTITY_ID &&
          event.targetId === ALARM_PROP_ID &&
          event.prompt === ALARM_PROMPT,
      ),
    ).toBe(true);

    // INT-001's smoke step, automated: the prompt is on the debug overlay with both gate readings after it.
    expect(rig.segment("interact:")).toBe(
      `interact: ${ALARM_PROP_ID} "${ALARM_PROMPT}" d${(snapshot.distanceM ?? 0).toFixed(2)}/` +
        `${INTERACT_REACH_M.toFixed(2)} dot${(snapshot.facingDot ?? 0).toFixed(2)}`,
    );
  });

  it("refuses the same prop behind the player, and consumes the press as a recorded no-op", async () => {
    // Same distance, opposite side of the character: only the facing clause can be the one refusing.
    const rig = await bootPranks({ props: [alarmProp(ALARM_PROP_ID, IN_BACK)] });
    rig.run(SETTLE_FRAMES);

    const snapshot = rig.handle.interaction.snapshot();
    expect(snapshot.targetId).toBeNull();
    expect(snapshot.blocked).toBe("not_facing");
    // The diagnostic names the prop anyway: "nothing prompts" and "the thing beside me is behind me" are
    // different answers, and this is the only place the second one is readable.
    expect(snapshot.nearestTargetId).toBe(ALARM_PROP_ID);
    expect(snapshot.facingDot ?? 1).toBeLessThan(-0.99);
    // Hooked and registered — it is the angle that refuses it, not **D-745**'s gate.
    expect(snapshot.eligibleCount).toBe(1);

    // **D-743**'s second half: "an `interact` press with no active target is a no-op" — recorded rather than
    // invisible, and nothing reaches the executor. Read on the tick that consumed the press (`tapInteract`),
    // because the system keeps only the last tick's press.
    rig.tapInteract();
    const press = rig.handle.interaction.snapshot().interact;
    expect(press.pressed).toBe(true);
    expect(press.acted).toBe(false);
    expect(press.skipped).toBe("no_target");
    expect(rig.events("prank.triggered")).toEqual([]);
    expect(rig.renderer.calls.vfx).toEqual([]);
  });

  it("does not offer a prop whose hook names a prank this build never registered", async () => {
    // **D-745**: a hook pointing at a prank this build never registered. The record is otherwise identical to the
    // alarm's — in front, in reach, same verb — so `eligibleCount: 0` can only come from the registry answer.
    // (`prank.locker_open` is the shape of a real hallway hook; no shipped `pranks/*.json` carries that id.)
    const rig = await bootPranks({
      props: [
        alarmProp("prop.locker.bottle_rocket_cache_a", IN_FRONT, {
          requiredVerb: "E",
          hooks: { on_interact: "prank.locker_open" },
        }),
      ],
    });
    rig.run(SETTLE_FRAMES);

    const snapshot = rig.handle.interaction.snapshot();
    expect(snapshot.candidateCount).toBe(1);
    expect(snapshot.eligibleCount).toBe(0);
    expect(snapshot.targetId).toBeNull();
    expect(snapshot.hookReport ?? "").toContain("prank.locker_open");
    // D-741's once-per-prop report, reached through boot's `warn` port rather than a loose `console.log`.
    expect(
      rig.handle.report.messages.some((message) => message.includes("interaction.hook_unavailable")),
    ).toBe(true);

    rig.tapInteract();
    expect(rig.events("prank.triggered")).toEqual([]);
    expect(rig.segment("interact:")).toContain("interact: none");
    expect(rig.segment("interact:")).toContain("prop.locker.bottle_rocket_cache_a");
  });

  it("ignores a prop with no interact hook, and one standing out of reach", async () => {
    // The hook is the only thing that makes a prop a prank candidate (`prankTargetId`), so the same fixture
    // without it must not be counted as a candidate at all — D-745's other half.
    const unhooked = alarmProp("prop.test_no_hook", IN_FRONT);
    delete unhooked.hooks;
    const noHook = await bootPranks({ props: [unhooked] });
    noHook.run(SETTLE_FRAMES);
    expect(noHook.handle.interaction.snapshot().candidateCount).toBe(0);
    expect(noHook.handle.interaction.snapshot().blocked).toBe("no_candidates");

    // The reach gate on the facing side, so only distance can be refusing it. Reading the eye position rather
    // than `characterFeetY` would not move this number — the gate is horizontal — which is why the pin is the
    // overlay's printed `d…/1.80` above rather than a tighter fixture here.
    const distant = await bootPranks({ props: [alarmProp(ALARM_PROP_ID, OUT_OF_REACH)] });
    distant.run(SETTLE_FRAMES);
    const snap = distant.handle.interaction.snapshot();
    expect(snap.candidateCount).toBe(1);
    expect(snap.eligibleCount).toBe(1);
    expect(snap.blocked).toBe("out_of_range");
    expect(snap.distanceM ?? 0).toBeGreaterThan(INTERACT_REACH_M);
  });

  it("starts one prank from one press, and the executor owns the stages, score, heat and pixels", async () => {
    const rig = await bootPranks();
    rig.run(SETTLE_FRAMES);
    const heatBefore = rig.handle.heat.level;
    const heatValueBefore = rig.handle.heat.value;

    rig.tapInteract();
    // One press, one run of the shipped record. The press record is read on the tick that consumed it: it is the
    // only tick on which the system's `interact` half says `pressed` (**D-743**'s one press / one start request).
    const press = rig.handle.interaction.snapshot().interact;
    expect(press.pressed).toBe(true);
    expect(press.acted).toBe(true);
    expect(press.skipped).toBeNull();
    expect(press.refusalReason).toBeNull();
    expect(press.prankId).toBe("prank.fire_alarm");
    // The request the system built is the executor's `PrankStartRequest`: the prop id off the prompt's target and
    // the prop's own placement, carried through boot's one-line `startPrank` port (`boot.ts:1157`) untouched. It
    // carries **no `verb`** — **D-768**, a keycap is not a verb — so the executor resolves the verb from the
    // record instead of refusing a keycap it was never able to read. This is where prop placement travels —
    // `prank.triggered`'s optional `targetId` is an *entity* target, which the prompt path never sets.
    expect(press.request?.propId).toBe(ALARM_PROP_ID);
    expect(press.request).not.toHaveProperty("verb");
    expect(press.request?.position).toEqual({ x: 0, y: 0, z: IN_FRONT });

    // The stages, one per tick: the executor walks the record's own `flow` — `fire_alarm.json` ships
    // `["interact", "setup", "trigger", "effect", "react"]` — and each stage publishes one `prank.triggered`
    // (`emitStage`), so a run is counted by its stages, not by the event total — and exactly one `interact` stage
    // is the evidence the shell added no second start for one press.
    rig.run(8);
    const started = rig.events("prank.triggered");
    expect(started.map((event) => event.stage)).toEqual(["interact", "setup", "trigger", "effect", "react"]);
    for (const event of started) {
      expect(event.prankId).toBe("prank.fire_alarm");
      expect(event.actorId).toBe(PLAYER_ENTITY_ID);
      expect(event.targetId).toBeUndefined();
      // The position the prompt forwarded is the prop's placement, not the player's.
      expect(event.position).toEqual({ x: 0, y: 0, z: IN_FRONT });
    }

    const effects = rig.events("prank.effect");
    expect(effects).toHaveLength(1);
    expect(effects[0]?.prankId).toBe("prank.fire_alarm");
    // **D-306**'s noise priority rides the executor's own payload, and **D-744**'s position is the prop's: the
    // burst appears at the alarm, not at Roger, because the start request carried the prop's placement.
    expect(effects[0]?.noisePriority).toBeGreaterThan(0);
    expect(effects[0]?.position).toEqual({ x: 0, y: 0, z: IN_FRONT });

    // **D-744**'s pixels, through the renderer's existing `spawnVfx` and no second particle system: the id is
    // the record's own `vfx.*` effect step. The `cue.alarm_ring` / `cue.fire_bell_loop` entries in the same
    // array are audio and draw nothing, so exactly one cue reaches the renderer.
    expect(rig.renderer.calls.vfx.map((cue) => cue.vfxId)).toEqual([ALARM_VFX_ID]);
    expect(rig.renderer.calls.vfx[0]?.position).toEqual({ x: 0, y: 0, z: IN_FRONT });

    // SCI-001 ships the score system `createScoreSystem` (`packages/game-core/src/score/score.ts`) and `boot()` hands
    // it to the executor unwrapped, so the award the executor makes lands in a real accumulator: this is the same
    // `score.awarded` payload `packages/ui`'s score box mirrors, and the reason string is the executor's
    // `score.award(points, definition.id)` (`executor.ts:272`) passed through untouched. (PRNK-002 reached this line
    // through `createPrankScoreBridge`, its shell stand-in; that helper is gone — `CLEAN-001` deleted it, its
    // `PrankScoreBridge` interface and its four tests, having proved nothing in the product tree called it
    // (SCI-001 SD-6 left deletion to its owning row, and SCI-001's own **N-1** is the ask this closes).)
    const awarded = rig.events("score.awarded");
    expect(awarded).toHaveLength(1);
    expect(awarded[0]).toEqual({ points: ALARM_POINTS, reason: "prank.fire_alarm", total: ALARM_POINTS });
    // SCI-001's exit-gate clause, in the one rig on `main` that boots a pack with a prank that pays: the overlay's
    // `score:` slot prints the accumulator instead of `n/a`. PRNK-002 pinned `score: n/a` here while row 3 was
    // unshipped; that assertion moves with the row it was standing in for, and `handle.score.value()` is asserted
    // alongside so the panel cannot pass on a number it invented. (Declared deviation DEV-2 in
    // `docs/packets/SCI-001.md` — this file is not on the row's owned-path list.)
    expect(rig.segment("score:")).toBe(`score: ${String(ALARM_POINTS)}`);
    expect(rig.handle.score.value()).toBe(ALARM_POINTS);
    // The heat cost still goes to `HeatSystem.addHeat` — but since PRNK-003 it goes through boot's witnessed-heat gate
    // on the way (`fireAlarmHeat` in `boot.ts`, `createWitnessedHeatPort` in `fire-alarm-wiring.ts`). **D-765** charges
    // the alarm's heat only when a monitor's sight cone covered the prop, and this rig's zone authors no `patrol`
    // block: there is nobody in the hallway to see it. The gate forwards the pull as `addHeat(0, "prank.fire_alarm")`,
    // which still passes the cooldown check and arms the 30 s cooldown the next test leans on, then returns before the
    // accumulator moves (`packages/game-core/src/core/heat.ts`). PRNK-002 pinned `toBeGreaterThan` while the executor
    // was handed `heat` bare at `executor.ts:270`; that assertion moved with the rule, not with the wiring. The +2 half
    // is now asserted through the same boot composition — with a monitor that is looking — in
    // `test/fire-alarm-blink.test.ts`, and the cone arithmetic in `apps/web/src/fire-alarm-wiring.test.ts`. (Declared
    // deviation DEV-2 in `docs/packets/PRNK-003.md`: this file is not on that row's owned-path list.)
    expect(rig.handle.heat.level).toBe(heatBefore);
    expect(rig.handle.heat.value).toBe(heatValueBefore);
    expect(rig.segment("alarm:")).toContain("+0 unseen");

    // A second press inside `cooldownSeconds` (30 s, keyed per prop) is refused by the executor, not throttled by
    // the shell: the press still reaches the prompt system, the reason it returns is the executor's own
    // (`executor.ts:385-387`), and nothing new lands in the world. `acted` is true again for the reason given in the
    // last test — the press reached the executor, and the executor is the one that said no. The release gets its own
    // tick first: the input port samples once per tick, and a release-and-press inside one frame is not a press.
    rig.release(INTERACT_KEY);
    rig.run(1);
    rig.tapInteract();
    const second = rig.handle.interaction.snapshot().interact;
    expect(second.pressed).toBe(true);
    expect(second.acted).toBe(true);
    expect(second.refusalReason).toBe("cooldown");
    expect(rig.events("prank.triggered").filter((event) => event.stage === "interact")).toHaveLength(1);
    expect(rig.events("prank.effect")).toHaveLength(1);
    expect(rig.events("score.awarded")).toHaveLength(1);
    expect(rig.renderer.calls.vfx).toHaveLength(1);
  });

  it("holds the prompt system and the prank executor shut while a cutscene plays", async () => {
    const rig = await bootPranks({ cutscenes: true });
    rig.run(SETTLE_FRAMES);
    expect(rig.handle.interaction.snapshot().targetId).toBe(ALARM_PROP_ID);

    expect(rig.handle.cutscene.request("cutscene.class_bored")).toBe(true);
    expect(rig.handle.cutscene.simulationPaused).toBe(true);

    const promptedBefore = rig.events("interaction.prompted").length;
    rig.press(INTERACT_KEY);
    rig.run(30);
    // Both systems sit behind `simulationGate` (`boot.ts:1196`, loop assembly at `boot.ts:1243`), so the frozen
    // loop advances no prompt, records no press and starts no prank — which is what keeps a cooldown honest while
    // sim time is frozen (07:238). `boot()` publishes nothing of its own in this window: the report's only
    // `interaction.prompted` reader is the one INT-001's system holds.
    expect(rig.events("interaction.prompted")).toHaveLength(promptedBefore);
    expect(rig.events("prank.triggered")).toEqual([]);
    expect(rig.renderer.calls.vfx).toEqual([]);
    expect(rig.handle.interaction.snapshot().interact.pressed).toBe(false);

    rig.release(INTERACT_KEY);
    rig.handle.cutscene.skip();
    expect(rig.handle.cutscene.simulationPaused).toBe(false);
    // One tick with the key up before the second press: the input port samples once per tick, so the press that
    // arrived while the loop was frozen must not be mistaken for the one that follows the skip. Then the same key
    // goes through — exactly one run, counted by its `interact` stage.
    rig.run(1);
    expect(rig.events("prank.triggered")).toEqual([]);
    rig.tapInteract();
    expect(rig.handle.interaction.snapshot().interact.acted).toBe(true);
    expect(rig.events("prank.triggered").filter((event) => event.stage === "interact")).toHaveLength(1);
  });

  it("runs the shipped pair — keycap `E`, `triggerVerb` `pull` — because the prompt sends no verb", async () => {
    // The pair exactly as the pack ships it: `prop.fire_alarm.basic` carries `requiredVerb: "E"` (the key the
    // HUD prints, 05:177) while `prank.fire_alarm` carries `triggerVerb: "pull"` (04:48). Before **D-768** the
    // prompt forwarded the keycap into the request (`interaction-prompt-system.ts`) and the executor compared it
    // with the definition (`executor.ts:367`), so the shipped combination answered `wrong_verb` — `PACKETS.md`
    // finding F-1, and the reason this file used to pin a refusal here. The request now carries two keys, so the
    // guard takes its absent-verb branch and the record runs. Boot's `startPrank` port is still the one line that
    // hands the request to `prankExecutor.start` as-is (`boot.ts:1157`): nothing in the shell invents a verb.
    const rig = await bootPranks({ props: [alarmProp(ALARM_PROP_ID, IN_FRONT, { requiredVerb: "E" })] });
    rig.run(SETTLE_FRAMES);
    // The keycap still reaches the player — the chip is the same one 05:177 asks for, and D-768 moved no copy.
    expect(rig.handle.interaction.snapshot().prompt).toBe("E — Fire Alarm Pull Station");

    rig.tapInteract();
    const press = rig.handle.interaction.snapshot().interact;
    expect(press.pressed).toBe(true);
    expect(press.acted).toBe(true);
    expect(press.skipped).toBeNull();
    // **D-768**'s falsifier read the other way: no `wrong_verb`, and the request is the evidence — the prop id,
    // the prop's placement, and no `verb` key for the guard to disagree with.
    expect(press.refusalReason).toBeNull();
    expect(press.request?.propId).toBe(ALARM_PROP_ID);
    expect(press.request).not.toHaveProperty("verb");

    // And the shipped record runs end to end through the real boot composition, one stage per tick.
    rig.run(8);
    expect(rig.events("prank.triggered").map((event) => event.stage)).toEqual([
      "interact",
      "setup",
      "trigger",
      "effect",
      "react",
    ]);
    expect(rig.renderer.calls.vfx.map((cue) => cue.vfxId)).toEqual([ALARM_VFX_ID]);
  });

  it("makes the effect beat audible — every cue the record names, once, on its authored strip", async () => {
    // BARK-001's exit gate (`docs/ws4/01_sequence.md` §4 order 9): a successful `prank.pull_my_finger` produces
    // exactly one `playCue` for `cue.cartoon_fart` through a `MockAudio` spy. The counting is the assertion — that
    // record lists the id twice, once in `effectSteps` and once in `audioCueIds`, and one effect beat is one fart
    // (`prankEffectCueIds` dedupes; a naive concat would ring it twice).
    const audio = new MockAudio();
    const rig = await bootPranks({ props: [fingerProp()], audio, audioContent: true });
    rig.run(SETTLE_FRAMES);
    expect(rig.handle.interaction.snapshot().targetId).toBe(FINGER_PROP_ID);

    rig.tapInteract();
    rig.run(8);
    expect(rig.events("prank.effect").map((event) => event.prankId)).toEqual(["prank.pull_my_finger"]);
    expect(audio.cues.map((cue) => cue.cueId)).toEqual(["cue.cartoon_fart"]);
    // The strip is the record's own `bus` field (`packages/content/json/cues/prank_effects.json`: `"sfx"`), not a
    // strip this file or the dispatcher chose; `@rbr2/audio` would default to the same one, which is why the missing
    // record still makes sound.
    expect(audio.cues[0]?.options?.bus).toBe("sfx");
    expect(audio.stats.cuesPlayed).toBe(1);

    // The bark half, with the caveat the packet's F-2 records: `prank.reacted` is published only for a prank that
    // named a target (`packages/game-core/src/pranks/executor.ts:265`), and the prompt path's start request carries
    // `propId`/`verb`/`position` and never a `targetId` (`packages/game-core/src/interaction/interaction-prompt-system.ts:141-151`).
    // So on today's `main` nothing in a real traversal reacts, and the dispatcher's second subscription stays quiet
    // until a packet hands the executor a `targetId`. What it does with such an event is asserted by publishing the
    // payload the executor itself would publish: the bark id rides in `reaction`, the throat in `npcId`, and the
    // shell invents neither — `char.generic_student` is the reacting NPC, so it is the one who speaks, not the
    // `speaker` `bark.student_laugh` was authored with.
    expect(audio.barks).toEqual([]);
    rig.handle.bus.emit("prank.reacted", {
      prankId: "prank.pull_my_finger",
      npcId: "char.generic_student",
      reaction: "bark.student_laugh",
    });
    expect(audio.barks).toEqual([{ barkId: "bark.student_laugh", speaker: "char.generic_student" }]);
    expect(audio.stats.barksPlayed).toBe(1);
  });
});
