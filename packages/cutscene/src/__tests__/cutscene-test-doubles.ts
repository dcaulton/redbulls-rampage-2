/**
 * CUT-001 test doubles — shared by this package's unit tests.
 *
 * **`FakeBus` implements the real `EventBus` contract** rather than mocking it, so a test of
 * `manager.ts` exercises the same per-name dispatch and unsubscribe-on-dispose bookkeeping that
 * `@rbr2/testing`'s `TestEventBus` pins from the other side. `@rbr2/testing` cannot be imported
 * here: a file under `packages/<name>/src` may import `@rbr2/shared` only (07 "Dependency rule",
 * enforced by `no-restricted-imports` in `eslint.config.js`), and these test files live inside
 * `src` — which is also why the content-schema alignment test lives in the root `test/` project
 * instead of `timeline.test.ts`.
 *
 * The step builders produce **parsed-shape** steps (what `timeline.ts` returns, what `manager.ts`
 * consumes). Anything meant to be *rejected* by the parser is written as a raw object literal at the
 * call site instead, so a fixture never silently carries a typo the test is trying to prove is caught.
 */

import type {
  CutsceneDefinition,
  CutsceneId,
  CutsceneStep,
  EventBus,
  GameEventName,
  GameEventListener,
  GameEventPayload,
  Unsubscribe,
} from "@rbr2/shared";

export class FakeBus implements EventBus {
  private readonly listeners = new Map<GameEventName, Set<GameEventListener<never>>>();
  /** Every emit in call order, so a test can assert both halves of an event contract. */
  readonly emitted: Array<{ name: GameEventName; payload: unknown }> = [];

  on<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    let set = this.listeners.get(name);
    if (set === undefined) {
      set = new Set<GameEventListener<never>>();
      this.listeners.set(name, set);
    }
    set.add(listener as GameEventListener<never>);
    return () => {
      this.listeners.get(name)?.delete(listener as GameEventListener<never>);
    };
  }

  once<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe {
    const wrapped = (payload: GameEventPayload<K>): void => {
      unsubscribe();
      listener(payload);
    };
    const unsubscribe = this.on(name, wrapped);
    return unsubscribe;
  }

  emit<K extends GameEventName>(name: K, payload: GameEventPayload<K>): void {
    this.emitted.push({ name, payload });
    const set = this.listeners.get(name);
    if (set === undefined) return;
    for (const listener of [...set]) {
      (listener as (value: GameEventPayload<K>) => void)(payload);
    }
  }

  off<K extends GameEventName>(name: K, listener?: GameEventListener<K>): void {
    if (listener === undefined) {
      this.listeners.delete(name);
      return;
    }
    this.listeners.get(name)?.delete(listener as GameEventListener<never>);
  }

  clear(): void {
    this.listeners.clear();
  }

  listenerCount(name?: GameEventName): number {
    if (name !== undefined) return this.listeners.get(name)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }

  /** The event names in emit order — the shape of a conversation on the bus. */
  names(): GameEventName[] {
    return this.emitted.map((entry) => entry.name);
  }

  /** How many times one event was emitted; `started` appearing twice is a double-start. */
  countOf(name: GameEventName): number {
    return this.emitted.filter((entry) => entry.name === name).length;
  }
}

/** The shipped v0.1 beat (`packages/content/json/cutscenes/class_bored.json`), as an id. */
export const CLASS_BORED = "cutscene.class_bored" as CutsceneId;
/** The only character record on `main` (CHAR-001). */
export const ROGER = "char.roger";

/** A ready-made definition, bypassing the parser (which has its own test file). */
export function definition(
  id: CutsceneId,
  steps: readonly CutsceneStep[],
  cast: readonly string[] = [ROGER],
): CutsceneDefinition {
  return Object.freeze({
    id,
    cast: Object.freeze([...cast]),
    steps: Object.freeze([...steps]),
  });
}

/** A definition with `seconds` of wall time spread over `count` equal `wait` steps. */
export function timed(id: CutsceneId, totalMs: number, count = 1): CutsceneDefinition {
  const each = Math.floor(totalMs / count);
  const steps: CutsceneStep[] = [];
  for (let index = 0; index < count; index += 1) {
    steps.push({ type: "wait", ms: index === count - 1 ? totalMs - each * index : each });
  }
  return definition(id, steps);
}

export const wait = (ms: number): CutsceneStep => ({ type: "wait", ms });
export const pauseGame: CutsceneStep = { type: "pauseGame" };
export const resumeGame: CutsceneStep = { type: "resumeGame" };
export const setCamera = (preset: string): CutsceneStep => ({ type: "setCamera", preset });
export const panel = (asset: string): CutsceneStep => ({ type: "panel", asset });
export const fadeOut = (ms: number): CutsceneStep => ({ type: "fadeOut", ms });
export const fadeIn = (ms: number): CutsceneStep => ({ type: "fadeIn", ms });
export const anim = (actor: string, clip: string): CutsceneStep => ({ type: "anim", actor, clip });
export const bark = (speaker: string, barkId: string): CutsceneStep => ({
  type: "bark",
  speaker,
  barkId,
});

/**
 * A raw cutscene record — the JSON shape, before any parsing — with the minimal valid fields, so a
 * test changes exactly the one key it is about to break.
 */
export function record(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: CLASS_BORED,
    cast: [ROGER],
    steps: [pauseGame, wait(1200)],
    ...overrides,
  };
}

/**
 * A stand-in for a world system: it records the `deltaSeconds` it was handed. Structurally a
 * `FixedLoopSystem` (game-core) and a `TickedSystem` (this package) at once, which is the whole
 * point of `pause-gate.ts`.
 */
export class FakeSystem {
  readonly ticks: number[] = [];
  constructor(readonly name: string = "physics") {}
  tick(deltaSeconds: number): void {
    this.ticks.push(deltaSeconds);
  }
  get tickCount(): number {
    return this.ticks.length;
  }
}
