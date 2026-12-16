/**
 * UI-001 integration: the HUD `boot()` mounts, driven by real game-core systems.
 *
 * Canon (07 "Testing"): integration tests use real cross-package wiring with mock adapters from
 * `@rbr2/testing`. Everything across that boundary is real here — game-core's `GameEventBus`,
 * `HeatSystem` and `FixedLoop`, `apps/web`'s composition root, and `@rbr2/ui`'s `mountHud`. The
 * mocks are the two adapters `@rbr2/testing` owns (renderer, physics) plus the HUD's own
 * `HudSurface` port, which exists precisely so a `node` project can mount a real HUD (UI-001
 * Note 5). No canvas, no WebGL, no DOM.
 *
 * What the unit projects cannot see and this file can:
 *
 *  - `packages/ui`'s handlers are written against `GameEventMap`, but no unit project ever hands
 *    them a payload the map produced. Here the payload shapes come from the real map and the heat
 *    events come from the real producer, so a field-name drift between the two packages fails
 *    here instead of in a browser.
 *  - The order game-core publishes in (`heat.capped` first, then the `heat.changed` its clamp
 *    triggers) collides with the HUD's rule that a new level clears the cap marker. Both halves
 *    are correct on their own, so only a test with both of them running can pin the result.
 *
 * Events whose publishers do not exist yet stay hand-emitted, and each test says which system will
 * own it: `score.awarded` (SCI-001), `interaction.prompted` (the prompt authority), `cutscene.*`
 * (CUT-001). Publishing the contract is the honest stand-in — the HUD's half of the seam is what
 * is under test, and it is the half that must not invent game state (07:187).
 */
import { afterEach, describe, expect, it } from "vitest";
import { HEAT_SECONDS_PER_LEVEL } from "@rbr2/game-core";
import type { Unsubscribe } from "@rbr2/shared";
import { MockPhysics, MockRenderer } from "@rbr2/testing";
import {
  HEAT_PIP_COUNT,
  HUD_HIDDEN_CLASS,
  HUD_POPUP_TTL_MS,
  HUD_STYLE_ID,
  type HudNode,
  type HudSurface,
  prankLabelFor,
} from "@rbr2/ui";
import { boot, type GameHandle } from "../apps/web/src/boot";
import type { CapabilityProbe } from "../apps/web/src/capability";

const STEP_MS = 1000 / 60;

/** The same capability answer `core-loop-and-save.test.ts` gives: WebGL2, 8 cores, no WebGPU. */
const PROBE: CapabilityProbe = {
  gpu: undefined,
  createWebGL2Context: () => ({}),
  devicePixelRatio: 1,
  hardwareConcurrency: 8,
};

/** Simulated `seconds` worth of fixed frames — the pump advances sim time, not wall time. */
function framesFor(seconds: number): number {
  return Math.ceil((seconds * 1000) / STEP_MS);
}

/**
 * Runs `body` against a stand-in for the clock `hud-state.ts`'s default reads (`globalThis
 * .performance.now`), handing it an `advance` for the HUD's own milliseconds.
 *
 * This is the test reaching around the composition root, and it is worth saying why: the HUD's real
 * clock port is `HudStateOptions.now`, but `boot()` calls `mountHud({ surface, bus, warn })` and
 * `BootOptions` exposes no HUD clock. So a test of the HUD *boot* mounts cannot inject one, and the
 * only clock it can control is the one the default reads. See the packet note.
 */
function withHudClock(body: (advance: (ms: number) => void) => void): void {
  const original = globalThis.performance;
  let clockMs = original.now();
  globalThis.performance = { now: () => clockMs } as Performance;
  try {
    body((ms: number) => {
      clockMs += ms;
    });
  } finally {
    globalThis.performance = original;
  }
}

/**
 * `HudNode` (UI-001 Note 5) over plain objects. `apps/web`'s boot test carries an equivalent double;
 * it is duplicated rather than shared because there is no test-helpers project to put it in, and
 * root integration tests may not import another project's test files (eslint boundary).
 */
class HudNodeDouble implements HudNode {
  readonly children: HudNodeDouble[] = [];
  readonly classes: Set<string>;
  readonly attrs = new Map<string, string>();
  text = "";
  detachCount = 0;
  private handlers: Array<() => void> = [];

  constructor(
    readonly tag: string,
    className: string,
  ) {
    this.classes = new Set(className.split(" ").filter((name) => name !== ""));
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  addClass(name: string): void {
    this.classes.add(name);
  }
  removeClass(name: string): void {
    this.classes.delete(name);
  }
  setTextContent(value: string): void {
    this.text = value;
  }
  appendChild(child: HudNode): void {
    this.children.push(hudNodeOf(child));
  }
  removeChild(child: HudNode): void {
    const target = hudNodeOf(child);
    const at = this.children.indexOf(target);
    if (at >= 0) this.children.splice(at, 1);
    target.detachCount += 1;
  }
  onClick(handler: () => void): Unsubscribe {
    this.handlers.push(handler);
    return (): void => {
      this.handlers = this.handlers.filter((candidate) => candidate !== handler);
    };
  }
  /** Fire the live click handlers — what a real click on the widget does. */
  click(): void {
    for (const handler of [...this.handlers]) handler();
  }
  clickHandlers(): number {
    return this.handlers.length;
  }
  /** True while the skin's hide-with-class is off the node (`HUD_HIDDEN_CLASS`). */
  shown(): boolean {
    return !this.classes.has(HUD_HIDDEN_CLASS);
  }
  /** Every non-empty text in the subtree, in document order: what this widget says. */
  texts(): string[] {
    const found = this.text === "" ? [] : [this.text];
    for (const child of this.children) found.push(...child.texts());
    return found;
  }
}

function hudNodeOf(node: HudNode): HudNodeDouble {
  if (node instanceof HudNodeDouble) return node;
  throw new TypeError("HUD integration test: a HudNode must come from the surface that mounted it");
}

/** The `#ui-root` stand-in: records the injected skin and the attached HUD root. */
class HudSurfaceDouble implements HudSurface {
  readonly styles: Array<{ css: string; id: string }> = [];
  readonly roots: HudNodeDouble[] = [];
  nodes = 0;

  create(tag: string, className = ""): HudNode {
    this.nodes += 1;
    return new HudNodeDouble(tag, className);
  }
  attach(root: HudNode): void {
    this.roots.push(hudNodeOf(root));
  }
  detach(root: HudNode): void {
    const target = hudNodeOf(root);
    const at = this.roots.indexOf(target);
    if (at >= 0) this.roots.splice(at, 1);
    target.detachCount += 1;
  }
  injectStyles(css: string, id: string): void {
    this.styles.push({ css, id });
  }
}

interface Rig {
  handle: GameHandle;
  surface: HudSurfaceDouble;
  stop: () => void;
  pump: (frames: number) => void;
}

const rigs: Rig[] = [];

/**
 * The real boot: game-core's bus, heat system and fixed loop, `@rbr2/ui`'s `mountHud`,
 * `@rbr2/testing`'s renderer/physics mocks, and a HUD surface double in place of `#ui-root`.
 */
async function rig(): Promise<Rig> {
  const renderer = new MockRenderer("webgl2", "medium");
  const physics = new MockPhysics();
  const surface = new HudSurfaceDouble();
  const panel = { textContent: "" };

  const handle = await boot({
    canvas: {} as unknown as HTMLCanvasElement,
    overlayRoot: {} as unknown as HTMLElement,
    debugRoot: panel as unknown as HTMLElement,
    capabilityProbe: PROBE,
    createRenderer: () => renderer,
    createPhysics: () => ({ backend: "mock", world: physics }),
    // No storage: this file is about the HUD, and a save envelope it does not need would
    // schedule debounced writes on the same bus it is watching.
    storage: null,
    hudSurface: surface,
  });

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
    surface,
    stop,
    pump: (frames: number): void => {
      for (let index = 0; index < frames; index += 1) {
        const frame = pending;
        if (!frame) throw new Error("the fixed loop stopped requesting frames");
        clockMs += STEP_MS;
        frame(clockMs);
      }
    },
  };
  rigs.push(built);
  return built;
}

/** A widget by its `HudWidgetKey`, read through the handle's own `nodeFor` seam. */
function hudWidget(handle: GameHandle, key: string): HudNodeDouble {
  const node = handle.hud?.nodeFor(key);
  if (node === undefined) throw new Error(`the mounted HUD has no widget keyed "${key}"`);
  return hudNodeOf(node);
}

afterEach(() => {
  for (const live of rigs.splice(0)) {
    live.stop();
    live.handle.dispose();
  }
});

describe("HUD mirrors the game bus (UI-001)", () => {
  it("takes heat off the handle's bus, from the real heat system, into the mounted meter", async () => {
    const { handle, surface } = await rig();

    expect(handle.hud).not.toBeNull();
    // The skin arrives through the surface, once, under the package's own id — which is why
    // `index.html` and `styles.css` stay untouched (packet Note 6).
    expect(surface.styles.map((entry) => entry.id)).toEqual([HUD_STYLE_ID]);
    // The HUD subscribed to the handle's bus instance; nothing else can move it (07:187).
    expect(handle.bus.listenerCount("heat.changed")).toBeGreaterThan(0);

    // Not a hand-built payload: the system publishes its own `heat.changed { from, to, reason }`.
    handle.heat.addHeat(1.2, "test.bed_bugs");

    expect(handle.heat.level).toBe(2);
    expect(handle.hud?.snapshot().heat).toEqual({ level: 2, capped: false });
    // The DOM followed the snapshot: number, word, and three pips with two filled (D-302, 06:140).
    const heat = hudWidget(handle, "heat");
    expect(heat.attrs.get("data-heat")).toBe("2");
    expect(heat.attrs.get("aria-label")).toBe("Heat 2 of 3: HOT");
    expect(hudWidget(handle, "heat-label").texts()).toEqual(["HOT"]);
    const pips = hudWidget(handle, "pip").children;
    expect(pips).toHaveLength(HEAT_PIP_COUNT);
    expect(pips.filter((pip) => pip.classes.has("is-filled"))).toHaveLength(2);
  });

  it("cools with the world: heat decay reaches the HUD through the bus, not a poll", async () => {
    const { handle, pump } = await rig();

    handle.heat.addHeat(3, "test.max_heat");
    expect(handle.hud?.snapshot().heat.level).toBe(3);

    // One level of D-302 decay is 60 simulated seconds, and simulated seconds only pass inside the
    // fixed tick. The HUD has no reference to the heat system, so the level can only have moved via
    // `heat.changed` — which is the whole point of the bus seam.
    pump(framesFor(HEAT_SECONDS_PER_LEVEL + 1));

    expect(handle.heat.level).toBe(2);
    expect(handle.hud?.snapshot().heat.level).toBe(2);
    expect(hudWidget(handle, "heat").attrs.get("data-heat")).toBe("2");
    expect(hudWidget(handle, "heat-label").texts()).toEqual(["HOT"]);

    pump(framesFor(HEAT_SECONDS_PER_LEVEL + 1));
    expect(handle.heat.level).toBe(1);
    expect(handle.hud?.snapshot().heat.level).toBe(1);
    expect(hudWidget(handle, "heat-label").texts()).toEqual(["WARM"]);
  });

  it("keeps the cap marker only for a push the level had already absorbed (D-302 ordering)", async () => {
    const { handle } = await rig();

    // game-core emits `heat.capped` *before* the `heat.changed` its own clamp triggers, and the
    // HUD clears the marker whenever the level moves (hud-state: a cap that has since become the
    // level is stale). Net effect across the boundary: the first push past 3 reads as level 3,
    // uncapped, even though two events fired.
    handle.heat.addHeat(5, "test.overshoot");
    expect(handle.heat.value).toBe(3);
    expect(handle.hud?.snapshot().heat).toEqual({ level: 3, capped: false });

    // A push while already level 3 emits `heat.capped` alone, and that is the one the marker is for.
    handle.heat.addHeat(1, "test.still_capped");
    expect(handle.hud?.snapshot().heat).toEqual({ level: 3, capped: true });
    expect(hudWidget(handle, "heat").classes.has("is-capped")).toBe(true);
    expect(hudWidget(handle, "heat").attrs.get("data-capped")).toBe("true");
  });



  it("prints the counter and the popup a score award carries, then drops the popup on a frame", async () => {
    const { handle, pump } = await rig();

    // SCI-001 owns this publisher. `score.awarded { points, reason, total }` is its contract and the
    // HUD copies `total` verbatim instead of re-running the maths (hud-state rule 1: a consumer does
    // not silently correct its producer).
    handle.bus.emit("score.awarded", { points: 50, reason: "prank.bed_bugs", total: 50 });
    handle.bus.emit("score.awarded", { points: -25, reason: "authority.caught", total: 25 });

    expect(handle.hud?.snapshot().score).toBe(25);
    expect(hudWidget(handle, "score").attrs.get("data-score")).toBe("25");
    expect(hudWidget(handle, "score-total").texts()).toEqual(["25"]);
    expect(hudWidget(handle, "popups").children.map((popup) => popup.text)).toEqual(["+50", "-25"]);

    // The counter is authoritative and stays put; the popup is display state, and no system can end
    // it. Two halves of the boundary contract, pinned together: the lifetime is the HUD's own
    // milliseconds (`HUD_POPUP_TTL_MS` on the clock `hud-state` defaults to — the loop's simulated
    // seconds do not age it), and the sweep only runs when the loop renders a frame.
    withHudClock((advance) => {
      pump(framesFor(2));
      expect(handle.hud?.snapshot().popups).toHaveLength(2);

      advance(HUD_POPUP_TTL_MS - 100);
      pump(1);
      expect(handle.hud?.snapshot().popups).toHaveLength(2);

      advance(100);
      pump(1);
      expect(handle.hud?.snapshot().popups).toHaveLength(0);
      expect(hudWidget(handle, "popups").children).toHaveLength(0);
    });
    expect(hudWidget(handle, "score-total").texts()).toEqual(["25"]);
  });

  it("prints a prank's payoff beat, and only the payoff beat (D-401)", async () => {
    const { handle } = await rig();

    // PRNK-001's executor emits one `prank.triggered` per D-401 stage. Five callouts per prank is
    // noise, so the HUD listens for the `react` beat alone.
    handle.bus.emit("prank.triggered", {
      prankId: "prank.bed_bugs",
      stage: "trigger",
      actorId: "ent.roger",
      position: { x: 0, y: 0, z: 0 },
    });
    expect(handle.hud?.snapshot().notifications).toHaveLength(0);

    handle.bus.emit("prank.triggered", {
      prankId: "prank.bed_bugs",
      stage: "react",
      actorId: "ent.roger",
      position: { x: 0, y: 0, z: 0 },
    });
    expect(handle.hud?.snapshot().notifications.map((entry) => entry.text)).toEqual([
      prankLabelFor("prank.bed_bugs"),
    ]);
    expect(hudWidget(handle, "notifications").texts()).toEqual([prankLabelFor("prank.bed_bugs")]);
  });

  it("shows an authored prompt verbatim, and lets a cutscene take it off screen", async () => {
    const { handle } = await rig();

    expect(hudWidget(handle, "prompt").shown()).toBe(false);

    // The prompt authority will publish this (09:37 #10). `prompt` is authored copy, so nothing is
    // built around it: the string that arrives is the string on screen.
    handle.bus.emit("interaction.prompted", {
      entityId: "ent.roger",
      targetId: "ent.fire_alarm",
      contentId: "prop.fire_alarm",
      prompt: "E — pull the fire alarm",
    });
    expect(hudWidget(handle, "prompt").shown()).toBe(true);
    expect(hudWidget(handle, "prompt-text").texts()).toEqual(["E — pull the fire alarm"]);

    // A cutscene takes the screen: prompts and popups from before it are no longer relevant.
    handle.bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_morning" });
    expect(handle.hud?.snapshot().prompt).toBeNull();
    expect(hudWidget(handle, "prompt").shown()).toBe(false);
    expect(hudWidget(handle, "root").attrs.get("data-cutscene")).toBe("cutscene.monday_morning");
  });

  it("keeps the skip affordance live until something answers it (XWR-2, D-316)", async () => {
    const { handle } = await rig();

    expect(hudWidget(handle, "skip").shown()).toBe(false);
    handle.bus.emit("cutscene.started", { cutsceneId: "cutscene.monday_morning" });
    expect(hudWidget(handle, "skip").shown()).toBe(true);
    expect(hudWidget(handle, "skip-button").clickHandlers()).toBe(1);

    hudWidget(handle, "skip-button").click();
    // CUT-001 wired this click through the composition root (`onSkipRequest → cutscene.skip()`), so it
    // now reaches the runtime — and the runtime answers it with nothing. The manager was never told to
    // play `cutscene.monday_morning`; only the bus was, so there is no cutscene to skip and no event to
    // publish. The HUD must not decide its own request worked — the cutscene it was told about is the
    // cutscene it keeps showing. `test/cutscene-pauses-and-skips.test.ts` covers the other half, where
    // the manager really is playing.
    expect(handle.hud?.snapshot().cutscene?.cutsceneId).toBe("cutscene.monday_morning");
    expect(hudWidget(handle, "skip").shown()).toBe(true);

    // What CUT-001 does when it answers: publish, and the affordance goes with the payload.
    handle.bus.emit("cutscene.skipped", { cutsceneId: "cutscene.monday_morning" });
    expect(handle.hud?.snapshot().cutscene).toBeNull();
    expect(hudWidget(handle, "skip").shown()).toBe(false);
  });

  it("opens the pause panel without touching the fixed loop (XWR-1)", async () => {
    const { handle, pump } = await rig();
    const ticksBefore = handle.loop?.stats.ticks ?? 0;

    // The panel's own button is the seam the player has, so this drives the click, not `setPaused`.
    hudWidget(handle, "resume-button").click();
    expect(handle.hud?.snapshot().paused).toBe(true);
    expect(hudWidget(handle, "pause").shown()).toBe(true);
    expect(hudWidget(handle, "root").attrs.get("data-paused")).toBe("true");

    // XWR-1: `FixedLoop` has no pause and the HUD may not fake one by stopping the pump. It owns the
    // panel (06:132); freezing the simulation is game-core's to add, and boot passes no
    // `onPauseChange` until something exists to answer it.
    pump(3);
    expect(handle.loop?.stats.ticks ?? 0).toBeGreaterThan(ticksBefore);

    // The button is created once and stays wired while the panel is up (07:255).
    expect(hudWidget(handle, "resume-button").clickHandlers()).toBe(1);
    hudWidget(handle, "resume-button").click();
    expect(handle.hud?.snapshot().paused).toBe(false);
  });

  it("patches one tree while events fly, then detaches it and its listeners on dispose", async () => {
    const { handle, surface } = await rig();
    const root = surface.roots[0];
    if (root === undefined) throw new Error("the mounted HUD never attached a root");
    const busListeners = handle.bus.listenerCount();
    const rendersAtBoot = handle.hud?.renderCount() ?? 0;

    handle.heat.addHeat(2, "test.blood_thirst");
    handle.bus.emit("score.awarded", { points: 120, reason: "prank.blood_thirst", total: 120 });
    handle.bus.emit("interaction.prompted", {
      entityId: "ent.roger",
      targetId: "ent.locker",
      contentId: "prop.locker",
      prompt: "E — open the locker",
    });
    handle.hud?.showSubtitle({ text: "I hate Mondays.", speaker: "char.roger" });

    // Build once, patch on change (`hud-mount`): the root object survives every change, which is what
    // keeps focus in the pause button and stops the overlay flickering mid-prank.
    expect(surface.roots).toHaveLength(1);
    expect(surface.roots[0]).toBe(root);
    expect(handle.hud?.renderCount() ?? 0).toBeGreaterThan(rendersAtBoot);
    expect(handle.hud?.snapshot().subtitle?.text).toBe("I hate Mondays.");

    handle.dispose();

    expect(surface.roots).toHaveLength(0);
    expect(root.detachCount).toBe(1);
    expect(root.clickHandlers()).toBe(0);
    expect(handle.bus.listenerCount()).toBeLessThan(busListeners);

    // Late events on a disposed handle are inert, and inert means inert: the snapshot is still the
    // one the HUD died on.
    handle.bus.emit("score.awarded", { points: 999, reason: "test.after_dispose", total: 999 });
    expect(handle.hud?.snapshot().score).toBe(120);
  });
});

