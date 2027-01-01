/**
 * PRNK-006: a pulled fire alarm answers on the authority surfaces, and nowhere in the game.
 *
 * The packet's exit gate is a pairing again, and for PRNK-005's reason: "the alarm produced a visible effect" and
 * "the authority reacted" are two sentences a two-effect build could satisfy separately. They run here off **one**
 * pull of one station in one booted game — `debugFirePrank`, the panel's own seam (`main.ts` forwards the button to
 * it, and it is a `PrankExecutor.start` like the `E` press is) — and both halves are read back from the surfaces a
 * developer actually looks at: the corner chip, the DEV row, the `authorities:` overlay segment, the patrol entity's
 * debug label, and the world disc. `test/fire-alarm-visible-effect.test.ts` keeps the wash half; this file keeps the
 * authority half, because the surfaces it reads belong to AUTH-001/004/005 and only exist in a booted game.
 *
 * The three claims, in order:
 *
 *  1. one pull moves every authority surface, and says who is claiming (`(alarm)`, `· alarm suspicious`) — the
 *     claimant is spelled out because a report that cannot name its claimer is indistinguishable from the machine;
 *  2. the claim is on the game clock and it ends: when the link's ten-second window ages out every surface is back
 *     to what the patrol system says, because a PRANK must not become a permanent authority state;
 *  3. the game never heard about it — `PatrolRouteSnapshot` is unchanged across the window apart from the walk the
 *     monitor was already doing, no second authority entity appears, and the bus carries no `authority.*` event.
 *
 * What is deliberately not asserted: the wash, the lamp and the bell (`test/fire-alarm-visible-effect.test.ts` and
 * `test/fire-alarm-blink.test.ts` own them), and the chip's exact wording (`authority-feedback.ts` owns it — this
 * file only claims the state the surfaces report is the alarm's claim rather than the machine's).
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHIPPED_CUES, SHIPPED_PRANKS } from "@rbr2/content";
import { MockAudio, MockRenderer } from "@rbr2/testing";
import type { RigidBodyDesc } from "@rbr2/shared";
import { boot, type BootOptions, type GameHandle } from "../apps/web/src/boot";
import { FIRE_ALARM_PRANK_ID, FIRE_ALARM_PROP_ID } from "../apps/web/src/fire-alarm-wiring";
import { FIRE_ALARM_AUTHORITY_REACTION_MS } from "../apps/web/src/prank-authority-link";
import {
  FIRE_ALARM_FLASH_EFFECT_ID,
  prankEffectFlashState,
  stylePrankEffectFlashLayer,
  type PrankEffectFlashLayer,
  type PrankEffectFlashStyle,
} from "../apps/web/src/prank-effect-flash";
import { AUTHORITY_STATE_MARKER_ENTITY_ID } from "../apps/web/src/authority-feedback";
import { authorityStateCue } from "../apps/web/src/renderer-setup";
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

/**
 * The one zone, doing both jobs: a `zone.hallway*` name so `prank.fire_alarm`'s `allowedZones` (04:150 as D-813)
 * accepts the pull, and a `patrol` block so there is an authority on screen for the alarm to speak about.
 */
const ZONE_ID = "zone.hallway.test_stage";

/** The stage's authority — a `char.*` record, because D-731 allows no other kind of body. */
const AUTHORITY_ID = "char.patrol_authority";

/** The alarm's placement: 1.1 m in front of the yaw-0 spawn, inside the interact reach gate. */
const ALARM_Z = 1.1;

/** The prop's verb, forwarded into the start request and compared with `triggerVerb` by the executor. */
const ALARM_VERB = "pull";

/**
 * The alarm station with the two ids the wiring matches on (`fire-alarm-wiring.ts:204-215`), in
 * `test/fire-alarm-visible-effect.test.ts`'s shape rather than imported from it: two rigs belonging to two packets
 * should not share a fixture. No `semanticTag`, for that file's reason — it would install a collider between the
 * capsule and the prop.
 */
const ALARM_PROP: Record<string, unknown> = {
  id: FIRE_ALARM_PROP_ID,
  debugLabel: "TEST ALARM",
  displayName: "Fire Alarm Pull Station",
  position: { x: 0, y: 0, z: ALARM_Z },
  bounds: { min: { x: -0.2, y: 0, z: ALARM_Z - 0.1 }, max: { x: 0.2, y: 1.4, z: ALARM_Z + 0.1 } },
  interactable: true,
  requiredVerb: ALARM_VERB,
  hooks: { on_interact: FIRE_ALARM_PRANK_ID },
};

const PACK = {
  zones: [
    {
      id: ZONE_ID,
      displayName: "Alarm Stage",
      patrol: {
        authorityCharacterId: AUTHORITY_ID,
        waypoints: [
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 1.2 },
        ],
        speedMps: 1.2,
        waitSeconds: 4,
      },
    },
  ],
  props: [ALARM_PROP],
  characters: [
    {
      id: AUTHORITY_ID,
      displayName: "Hall Monitor",
      placement: { zoneId: ZONE_ID, position: { x: 0, y: 0, z: 9 }, yawRadians: 0 },
    },
  ],
};

/** The floor from `test/fire-alarm-visible-effect.test.ts` — nothing here drifts off it. */
const FLOOR: RigidBodyDesc = {
  kind: "fixed",
  transform: { position: { x: 0, y: -1.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  collider: { kind: "cuboid", halfExtents: { x: 60, y: 1, z: 60 } },
  semanticTag: "ground",
};

const FLOOR_ID = "arena.test_floor";

/**
 * The alarm's reported window in driven frames: ten seconds at the fixed step — `FIRE_ALARM_AUTHORITY_REACTION_MS`
 * is the link's own constant, so the frame the claim is due to expire is the one the unit tests age against.
 */
const ALARM_WINDOW_FRAMES = Math.ceil(FIRE_ALARM_AUTHORITY_REACTION_MS / STEP_MS);

/** The frames the station needs before it is offering the pull — `fire-alarm-blink.test.ts`'s headroom. */
const SETTLE_FRAMES = 10;

/**
 * How far the containment claims are measured: half of the route's 60-tick leg, so the monitor has verifiably moved
 * and turned neither corner while the alarm's window is still open.
 */
const CONTAINMENT_FRAMES = 30;

interface Rig {
  readonly handle: GameHandle;
  readonly renderer: MockRenderer;
  readonly overlay: { textContent: string };
  /** The corner chip `paintAuthorityCue` writes every rendered frame (AUTH-004/005). */
  readonly chip: { textContent: string; style: { background: string; color: string } };
  /** The wash layer — read only to prove the pull is one event with two reactions, not two events. */
  readonly layer: PrankEffectFlashLayer;
  frame(): void;
  run(frames: number): void;
  /**
   * Drives frames until `done` says so, failing rather than spinning, and returns how many it took.
   *
   * The window's own boundary belongs to the unit tests, where the pumped delta is a literal. Here the delta is
   * boot's — its simulation-gated frame delta — and this file neither owns nor reads it, so the frame a
   * `FIRE_ALARM_AUTHORITY_REACTION_MS` window closes on is measured off the live loop instead of computed.
   */
  runUntil(done: () => boolean, maxFrames?: number): number;
  /** The panel's fire button: `main.ts` forwards the row to this seam, so click and assertion agree. */
  pullAlarm(): string;
}

const booted: GameHandle[] = [];

afterEach(() => {
  for (const handle of booted.splice(0)) handle.dispose();
});

/** The corner chip's element — the div `main.ts` owns in the browser, stood in for by its `node` twin. */
function cueChip(): { textContent: string; style: { background: string; color: string } } {
  return { textContent: "", style: { background: "", color: "" } };
}

/** The flash layer as the shell hands it to boot: a bare element, already styled by the module that owns the look. */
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

/**
 * Boot the alarm stage — one zone carrying both a patrol route and a station — on a scripted frame loop.
 *
 * The patrol is the point of this fixture. `test/fire-alarm-visible-effect.test.ts` deliberately boots a zone with
 * nobody on screen, because an alarm with no monitor still has to be seen to; here there has to be a monitor,
 * because the surfaces under test are the ones that report an authority, and because the containment claim needs a
 * body whose untouched walk can be measured.
 */
async function bootStage(): Promise<Rig> {
  const overlay = { textContent: "" };
  const chip = cueChip();
  const layer = flashLayer();
  const renderer = new MockRenderer("webgl2", "medium");

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: overlay as unknown as HTMLElement,
    authorityCueRoot: chip as unknown as HTMLElement,
    prankEffectRoot: layer as unknown as HTMLElement,
    capabilityProbe: WEBGL2_PROBE,
    createRenderer: () => renderer,
    inputTarget: new EventTarget(),
    audio: new MockAudio(),
    contentZones: PACK.zones,
    contentProps: PACK.props,
    contentCharacters: PACK.characters,
    contentPranks: SHIPPED_PRANKS,
    contentCues: SHIPPED_CUES,
    contentBarks: [],
  } satisfies BootOptions);
  booted.push(handle);
  handle.physics.world.createBody(FLOOR_ID, FLOOR);

  let clockMs = 0;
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

  const frame = (): void => {
    const next = pending;
    if (!next) throw new Error("driver loop stopped requesting frames");
    clockMs += STEP_MS;
    next(clockMs);
  };

  return {
    handle,
    renderer,
    overlay,
    chip,
    layer,
    frame,
    run: (count: number) => {
      for (let i = 0; i < count; i += 1) frame();
    },
    runUntil: (done: () => boolean, maxFrames = 2000) => {
      for (let frames = 1; frames <= maxFrames; frames += 1) {
        frame();
        if (done()) return frames;
      }
      throw new Error(`the condition was still unmet after ${String(maxFrames)} frames`);
    },
    pullAlarm: () =>
      handle.debugFirePrank?.(FIRE_ALARM_PRANK_ID) ?? "<no debugFirePrank seam on the handle>",
  };
}

/** The overlay's `authorities:` segment, or `""` when the panel prints none (`patrol-boot-render.test.ts`'s reader). */
function authoritiesSegment(overlay: { textContent: string }): string {
  const part = overlay.textContent
    .split("  ")
    .find((segment) => segment.startsWith("authorities:"));
  return (part ?? "").trim();
}

/** The DEV row's authority line, in `boot.ts`'s own words. */
function devAuthorityLine(handle: GameHandle): string {
  return handle.debugAuthorityState?.() ?? "<no debugAuthorityState seam on the handle>";
}

/** Every entity id the renderer has been shown, in first-seen order, deduplicated. */
function entityIds(renderer: MockRenderer): string[] {
  const seen: string[] = [];
  for (const entity of renderer.calls.entities) {
    const id = String(entity.entityId);
    if (!seen.includes(id)) seen.push(id);
  }
  return seen;
}

/** The latest descriptor the renderer was given for one id, as JSON (`""` when it never was). */
function lastWrite(renderer: MockRenderer, entityId: string): string {
  const write = renderer.calls.entities
    .filter((entity) => String(entity.entityId) === entityId)
    .at(-1);
  return write === undefined ? "" : JSON.stringify(write);
}

/** The patrol entity's debug label as the renderer currently holds it. */
function authorityLabel(renderer: MockRenderer): string {
  const match = /"debugLabel":"([^"]*)"/.exec(lastWrite(renderer, AUTHORITY_ID));
  return match?.[1] ?? "";
}

/** The world disc's latest descriptor — its size and colour are `authority-feedback.ts`'s, so this compares. */
function markerWrite(renderer: MockRenderer): string {
  return lastWrite(renderer, AUTHORITY_STATE_MARKER_ENTITY_ID);
}

/**
 * A listener on every authority event name in `packages/shared/src/events.ts:70-74`, returning what it heard.
 *
 * Named one by one rather than matched by prefix because the bus is subscribe-based, not queued: the only way to
 * claim "the link published nothing" is to have been listening for each thing it might have published. `heat.*` and
 * `score.*` are deliberately absent — the alarm's witnessed-heat charge and the executor's award are game-core's and
 * predate this packet (`test/fire-alarm-blink.test.ts` owns them).
 */
function watchAuthorityEvents(handle: GameHandle): () => string[] {
  const names = [
    "authority.suspicious",
    "authority.chase",
    "authority.caught",
    "authority.lost",
    "authority.stateChanged",
  ] as const;
  const seen: string[] = [];
  for (const name of names) {
    handle.bus.on(name, () => {
      seen.push(name);
    });
  }
  return () => [...seen];
}

/** The wash's claim: the effect name lit on the layer, or `""` while it is dark. */
function washName(layer: PrankEffectFlashLayer): string {
  return prankEffectFlashState(layer).effectId;
}

describe("PRNK-006 — a pulled alarm answers on the authority surfaces", () => {
  it("moves every authority surface from one pull, and names the alarm as the claimant", async () => {
    const rig = await bootStage();
    rig.run(SETTLE_FRAMES);

    // Read twice — before and after the pull — so the diff is the pull's and nobody else's. The monitor is
    // mid-stride by now (1.2 m at 1.2 m/s is 60 ticks a leg), which is what makes `walking` below a live reading.
    const frame = rig.handle.patrol.snapshot();
    expect(frame.live).toBe(true);
    expect(frame.state).toBe("patrol");
    expect(frame.activity).toBe("walking");
    expect(rig.chip.textContent).toBe("authority patrol");
    expect(authorityLabel(rig.renderer)).toBe("Hall Monitor");
    expect(authoritiesSegment(rig.overlay)).toBe(`authorities: ${AUTHORITY_ID} walking`);
    const markerBefore = markerWrite(rig.renderer);
    // Listening before the pull, not after it — an event that fired inside the click is exactly the one to catch.
    const authorityEvents = watchAuthorityEvents(rig.handle);

    const verdict = rig.pullAlarm();
    expect(verdict).toContain(`fired ${FIRE_ALARM_PRANK_ID}`);

    // The DEV row answers without a frame being driven: `authorityReport` is read when the seam is called, so the
    // line is already the alarm's claim. `(alarm)` is the whole point of the wording — AUTH-004 reserves `(forced)`
    // for "the panel chose this", and a PRANK that borrowed that marker would read as a rehearsal click.
    expect(devAuthorityLine(rig.handle)).toMatch(
      new RegExp(`^suspicious \\(alarm\\) · ${AUTHORITY_ID} · route (walking|idle)$`),
    );

    // One frame to let the loop paint the chip, the label and the disc.
    rig.frame();

    // 1 · the corner chip: the state, on the colour the shared table gives it — one table for every surface, so a
    // chip cannot claim `suspicious` in `patrol`'s colours. It carries no `· forced`: AUTH-004's marker keeps
    // meaning "a panel clicked", and this alarm is not that.
    expect(rig.chip.textContent).toBe("authority suspicious");
    expect(rig.chip.style.background).toBe(authorityStateCue("suspicious").background);
    expect(rig.chip.style.color).toBe(authorityStateCue("suspicious").foreground);

    // 2 · the `authorities:` segment: the machine's own words, then the claim, in AUTH-004's `· forced chase`
    // position. `walking` is still the activity the patrol system reports — the segment says the alarm is being
    // listened to, not that the monitor's route changed.
    expect(authoritiesSegment(rig.overlay)).toBe(
      `authorities: ${AUTHORITY_ID} walking · alarm suspicious`,
    );

    // 3 · the patrol entity's own label: the surface that sits in the 3D view rather than on the overlay.
    expect(authorityLabel(rig.renderer)).toBe("Hall Monitor · suspicious");

    // 4 · AUTH-005's world disc: the same entity, re-coloured and resized off the same reported state. Compared as
    // a whole descriptor rather than field by field, because which fields `authority-feedback.ts` uses for its
    // `patrol` → `suspicious` step is that file's business; that the disc moved is this file's.
    expect(markerWrite(rig.renderer)).not.toBe(markerBefore);

    // And the pairing the exit gate is actually about: one pull, one `prank.effect` publish, both halves answering.
    // The wash is PRNK-005's name for the alarm's visible effect; the surfaces above are this packet's. A build
    // shipping only one of the two fails here.
    expect(washName(rig.layer)).toBe(FIRE_ALARM_FLASH_EFFECT_ID);

    // Nothing on the bus pretends to be an authority transition — all five names in `events.ts:70-74`, listened to
    // since before the click. `heat.*` / `score.*` are not asserted here, for the reason `watchAuthorityEvents` gives.
    expect(authorityEvents()).toEqual([]);
  });

  it("gives the claim back to the patrol system when the window ages out", async () => {
    const rig = await bootStage();
    rig.run(SETTLE_FRAMES);
    expect(rig.pullAlarm()).toContain(`fired ${FIRE_ALARM_PRANK_ID}`);
    rig.frame();
    expect(rig.chip.textContent).toBe("authority suspicious");
    const markerDuring = markerWrite(rig.renderer);

    // Half the window in: still the alarm's claim. This is the half of the aging claim that says the window is long —
    // that the surfaces do not flicker for a frame and revert.
    const halfWindow = Math.floor(ALARM_WINDOW_FRAMES / 2);
    rig.run(halfWindow);
    expect(devAuthorityLine(rig.handle)).toContain("suspicious (alarm)");
    expect(rig.chip.textContent).toBe("authority suspicious");

    // Drive to the frame the chip gives the state back, counting from the click rather than from here: the window
    // opened at the click, so the frame after it is the window's first tick, `halfWindow` are the next ones, and
    // `runUntil` reads out the rest.
    const framesToGiveItBack =
      1 + halfWindow + rig.runUntil(() => rig.chip.textContent === "authority patrol");
    // A band rather than a tick, because the pump is boot's simulation-gated frame delta and this file neither owns
    // nor reads it: which frame a ten-second window closes on carries the loop's accounting. The exact
    // `FIRE_ALARM_AUTHORITY_REACTION_MS` boundary is `apps/web/src/prank-authority-link.test.ts`'s claim, where the
    // pumped delta is a literal. What matters at this level is that the claim ends on the game clock — not on a
    // timer, and not never.
    expect(framesToGiveItBack).toBeGreaterThanOrEqual(ALARM_WINDOW_FRAMES - 1);
    expect(framesToGiveItBack).toBeLessThanOrEqual(ALARM_WINDOW_FRAMES + 5);

    // The shell's word is gone from every surface, and the machine's own report stands in its place.
    expect(devAuthorityLine(rig.handle)).not.toContain("alarm");
    expect(devAuthorityLine(rig.handle)).toMatch(
      new RegExp(`^patrol · ${AUTHORITY_ID} · route (walking|idle)$`),
    );
    expect(rig.chip.textContent).toBe("authority patrol");
    expect(rig.chip.style.background).toBe(authorityStateCue("patrol").background);
    expect(authorityLabel(rig.renderer)).toBe("Hall Monitor");
    expect(authoritiesSegment(rig.overlay)).not.toContain("alarm");

    // The disc went back to the shape the patrol state draws. Compared with the during-window descriptor rather than
    // with the pre-pull one, because the monitor has walked since then and its disc walks with it.
    expect(markerWrite(rig.renderer)).not.toBe(markerDuring);

    // And it stays given back: a PRANK that left a permanent authority state would show up as a `suspicious` chip
    // here, twenty frames after its own window closed.
    rig.run(20);
    expect(rig.chip.textContent).toBe("authority patrol");
    expect(devAuthorityLine(rig.handle)).not.toContain("suspicious");
  });

  it("leaves the game alone: the monitor walks, no second authority appears, nothing is forced", async () => {
    const rig = await bootStage();
    rig.run(SETTLE_FRAMES);

    const before = rig.handle.patrol.snapshot();
    const idsBefore = entityIds(rig.renderer);
    const authorityEvents = watchAuthorityEvents(rig.handle);
    expect(rig.pullAlarm()).toContain(`fired ${FIRE_ALARM_PRANK_ID}`);

    // Measured across half of the route's 60-tick leg — long enough that the monitor has verifiably moved and the
    // alarm's claim is still up, short enough that `waypointIndex`/`turns` have a right to be unchanged. The rest of
    // the window is walked afterwards and read again at the bottom.
    rig.run(CONTAINMENT_FRAMES);

    // The claim is still being made while all of this is asserted: containment measured after the window closed
    // would only prove the shell stops touching things once it stops claiming.
    expect(rig.chip.textContent).toBe("authority suspicious");
    expect(devAuthorityLine(rig.handle)).toContain("suspicious (alarm)");

    // 1 · the field the chip claimed was `suspicious` never moved. `PatrolRouteSnapshot.state` is game-core's, the
    // ladder in `packages/game-core/src/authorities/state-machine.ts` is what is meant to change it, and a PRANK is
    // not that ladder (D-305: the alarm is detected, the source is not — `suspicious` is the loudest the shell may
    // report, and even that is a report rather than a state).
    const after = rig.handle.patrol.snapshot();
    expect(after.state).toBe("patrol");
    expect(after.live).toBe(true);
    expect(after.entityId).toBe(before.entityId);
    expect(after.waypointIndex).toBe(before.waypointIndex);
    expect(after.targetIndex).toBe(before.targetIndex);
    expect(after.direction).toBe(before.direction);
    expect(after.turns).toBe(before.turns);
    expect(after.speedMps).toBe(before.speedMps);
    // "No chase movement" is not observable as an absence, so it is asserted as the presence of the authored walk:
    // same leg, same speed, ground covered (`patrol-boot-render.test.ts`'s reasoning, inherited).
    expect(after.activity).toBe(before.activity);
    expect(Math.abs(after.position.z - before.position.z)).toBeGreaterThan(0);

    // 2 · no new body in the scene. The alarm's claim is painted on the authority that was already there — the same
    // chip, the same label, AUTH-005's one disc — so the set of ids the renderer has been shown cannot grow.
    expect(entityIds(rig.renderer)).toEqual(idsBefore);

    // 3 · the alarm's claim is not a rehearsal click. `(forced)` is AUTH-004's marker for a panel override, and this
    // row's seam was never touched; a report that set the override as a side effect would leak it into the wording
    // and into `writeAuthorityCue`'s `· forced`.
    expect(devAuthorityLine(rig.handle)).not.toContain("forced");
    expect(rig.chip.textContent).not.toContain("forced");

    // 4 · run the window out and read the two claims that do not depend on the route's leg: the machine's state, and
    // the cast of bodies the renderer has ever been shown.
    rig.run(ALARM_WINDOW_FRAMES - CONTAINMENT_FRAMES + 5);
    expect(rig.handle.patrol.snapshot().state).toBe("patrol");
    expect(entityIds(rig.renderer)).toEqual(idsBefore);

    // 5 · and the bus heard nothing authority-shaped the whole time — the containment claim a chip and a label
    // cannot make between them.
    expect(authorityEvents()).toEqual([]);
  });
});
