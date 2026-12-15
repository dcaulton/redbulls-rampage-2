/**
 * The five-stage prank executor (PRNK-001).
 *
 * 04's "Prank execution contract" is the specification, and D-402 is the decision: every prank
 * in v0.1 runs `interact -> setup -> trigger -> effect -> react` (04:24, 04:8). 04:34 then rules
 * how it must be written: "Every prank implementation must expose these stages as distinct hooks
 * or state transitions. Do not collapse them into one function." They are state transitions here,
 * one per fixed-loop tick (D-708), and each stage has its own entry method below - `runSetup`,
 * `runTrigger`, `runEffect`, `runReact` - so the packet that gives a setup stage a three-second
 * wind-up edits one method instead of rediscovering the flow.
 *
 * One stage per tick is the stub's clock, and it is a deliberate one: canon gives no stage
 * durations (04:29 calls setup an "Optional short prepare state" without a number), and a
 * fixed-step count is the only timing available that does not invent balance. It is also what
 * makes the 08:436 slice criteria testable as tick counts.
 *
 * Everything that leaves this file is an event (07: "Systems emit typed events; they do not call
 * deep into each other's internals"):
 *   - `prank.triggered` once per stage, carrying the stage (shared's `PrankStage`),
 *   - `prank.effect` at the Effect stage, carrying the D-306 noise priority the authority state
 *      machine hears,
 *   - `prank.reacted` at the React stage for a targeted prank,
 *   - `score.awarded` at completion - 04:326: "Keep the scorer decoupled from the prank
 *      execution; pranks emit score events" - and
 *   - heat through the injected sink, because 04:32 puts "heat rises" in the React stage while
 *      D-302's accumulator is CORE-001's.
 *
 * What it does not do: no renderer, no physics, no Rapier, no `three` (07's dependency rule for
 * this package). The zone gate exists but is host-fed — `currentZoneId` is optional because no
 * runtime component publishes the active zone until WRLD-001, and a host without one must still
 * be able to pull a zone-scoped prank; see `zoneAllowsPrank` in ./definition.ts.
 */

import type { CharacterId, EntityId, PrankId, PrankStage, Vector3, ZoneId } from "@rbr2/shared";
import type { GameEventBus } from "../core/event-bus.js";
import type { FixedLoopSystem } from "../core/fixed-loop.js";
import {
  heatDeltaFor,
  noisePriorityFor,
  zoneAllowsPrank,
  type PrankDefinition,
} from "./definition.js";

/**
 * The heat authority's shape as this file needs it — `core/heat.ts`'s
 * `HeatSystem.addHeat(value, reason)`. Injected rather than reached for, so the executor stays
 * agnostic of who owns D-302's accumulator and a test can watch the number without a heat system
 * in the room.
 */
export interface PrankHeatPort {
  addHeat(value: number, reason: string): unknown;
}

/**
 * The score authority's shape. There is **no score system in `@rbr2/game-core` yet**: D-410
 * promises "a score layer exists in v0.1" and `score.awarded` is a published contract, but no
 * packet has written its owner, so there is nothing to import. 04:326 is explicit about the
 * direction — "Keep the scorer decoupled from the prank execution; pranks emit score events" —
 * so the port is the seam: the executor hands it `points.base` once per completed prank, and the
 * missing owner is filed as XWR-1 rather than invented here.
 */
export interface PrankScorePort {
  award(points: number, reason: string): unknown;
}

export interface PrankExecutorOptions {
  readonly bus: GameEventBus;
  readonly heat: PrankHeatPort;
  readonly score: PrankScorePort;
  /**
   * The actor pulling pranks. `prank.triggered.actorId` is an `EntityId` in shared's contract, and
   * CHAR-001's XWR-3 is the live reason the executor cannot derive it from anything it has: the
   * driven body is `player.roger`, the content record is `char.roger`. One actor per executor
   * because v0.1 is single-player; a second actor becomes an argument to `start()` when one exists.
   */
  readonly actorId: EntityId;
  /** The same pause flag `core/fixed-loop.ts` publishes: a paused world must not advance stages. */
  readonly isPaused?: () => boolean;
  /**
   * Where the host says the player is, read only for the `allowedZones` gate. See
   * `zoneAllowsPrank` in ./definition.ts for why this is a callback the host may leave unset rather
   * than a subscription (nothing publishes zones until WRLD-001). Unknown zone refuses nothing.
   * Typed with shared's `ZoneId` rather than `string` because that is what the gate consumes
   * (`zoneAllowsPrank`'s second argument): a host reading the zone out of a zone record passes the
   * template literal straight through, and a host holding an untyped string has to say so.
   */
  readonly currentZoneId?: () => ZoneId | undefined;
}

/**
 * Why `start()` refused. The first three are 04:60's authored `failureModes` vocabulary
 * (`not_in_range`, `already_active`); `cooldown`, `wrong_verb` and `zone_not_allowed` are the
 * executor's own gates, named after the field each one reads.
 */
export type PrankRefusal =
  | "not_in_range"
  | "already_active"
  | "cooldown"
  | "wrong_verb"
  | "zone_not_allowed";

export interface PrankStartRequest {
  /** Where the prank happens — every `prank.*` payload carries a position (shared/events.ts). */
  readonly position: Vector3;
  /** The prop interacted with, when the prank needs one (`prop.fire_alarm.basic`). */
  readonly propId?: string;
  /** The verb used, checked against `definition.triggerVerb` (04:48). Absent means unchecked. */
  readonly verb?: string;
  /**
   * Whom the prank targets — 04:82's "Any NPC except authorities", hence a `CharacterId`, which is
   * the same string `prank.triggered.targetId` (an `EntityId`) carries and the type
   * `prank.reacted.npcId` requires. Absent means no `prank.reacted` fires (Notes 2).
   */
  readonly targetId?: CharacterId;
}

export type PrankStartResult =
  | { readonly ok: true; readonly run: PrankRun }
  | { readonly ok: false; readonly refusal: PrankRefusal; readonly prankId: PrankId };

/** A started prank, as a live view of the flow: the fields move as stages run. */
export interface PrankRun {
  readonly definition: PrankDefinition;
  readonly request: PrankStartRequest;
  /** The stage about to run, or null once the flow is complete. */
  readonly stage: PrankStage | null;
  readonly complete: boolean;
  /** `points.base` once the React stage has paid it; 0 while the flow is still running. */
  readonly awardedPoints: number;
  /** The heat and score `reason` string for this run: the prank's content id. */
  readonly reason: string;
}

export interface PrankExecutor extends FixedLoopSystem {
  /** Register a definition. A second record for one id is an authoring mistake, so it throws. */
  register(definition: PrankDefinition): void;
  definitions(): readonly PrankDefinition[];
  definition(id: PrankId): PrankDefinition | undefined;
  /** Gates, then enter the flow's first stage. See `PrankRefusal` for what can stop it. */
  start(prankId: PrankId, request: PrankStartRequest): PrankStartResult;
  /** The in-flight run, or null. v0.1 runs one prank at a time (Notes 3). */
  readonly active: PrankRun | null;
  /** Simulated seconds left on a prank's cooldown; 0 when it is pullable. */
  cooldownRemaining(prankId: PrankId, propId?: string): number;
  /** Run exactly one stage now, outside the loop. Same code path `tick()` uses. */
  advance(): PrankStage | null;
  /** Run every remaining stage. Returns the run, or null when nothing is in flight. */
  finishActive(): PrankRun | null;
}



/**
 * The cooldown key. 04:154 gives the fire alarm "30 seconds (**per prop**)", so a cooldown is per
 * (prank, prop) when a prop is involved and per prank otherwise — two pull stations in one hallway
 * are two alarms, and a hallway-wide lockout would make the second one scenery. The NUL separator
 * cannot occur in a content id, so an id can never forge a key.
 */
const cooldownKey = (prankId: string, propId: string | undefined): string =>
  propId === undefined ? prankId : `${prankId}\u0000${propId}`;

interface RunState {
  readonly definition: PrankDefinition;
  readonly request: PrankStartRequest;
  /** Index of the stage about to run; `flow.length` once every stage has run. */
  index: number;
  complete: boolean;
  awardedPoints: number;
}

/**
 * Build the executor. It is a `FixedLoopSystem`, so a host hands it to `createFixedLoop`'s
 * `systems` and the flow advances at the simulation rate (D-708) rather than against frame time —
 * the same reason heat is tick-based (`core/heat.ts`).
 */
export function createPrankExecutor(options: PrankExecutorOptions): PrankExecutor {
  const { bus, heat, score, actorId } = options;
  const paused = options.isPaused ?? (() => false);
  const zoneOf = options.currentZoneId ?? (() => undefined);

  const definitions = new Map<string, PrankDefinition>();
  const order: PrankDefinition[] = [];
  /** Remaining cooldown in **simulated** seconds, per `cooldownKey`. */
  const cooldowns = new Map<string, number>();
  const views = new Map<RunState, PrankRun>();
  let inFlight: RunState | null = null;

  const cooldownLeft = (prankId: string, propId: string | undefined): number =>
    cooldowns.get(cooldownKey(prankId, propId)) ?? 0;

  const emitStage = (run: RunState, stage: PrankStage): void => {
    bus.emit("prank.triggered", {
      prankId: run.definition.id,
      stage,
      actorId,
      ...(run.request.targetId === undefined ? {} : { targetId: run.request.targetId }),
      position: run.request.position,
    });
  };

  /* --- the five stages: one function each (04:34 — "distinct hooks or state transitions") ---- */

  /**
   * Interact — 04:28, "Player initiates with a valid prop/NPC in range". The gates that belong to
   * initiation (`already_active`, `wrong_verb`, `not_in_range`, `zone_not_allowed`, `cooldown`)
   * are evaluated by `start()` before a run exists, because a refused initiation has no stage to
   * report on. By the time this runs, the initiation is valid, and all that is left is to say so.
   */
  const stageInteract = (run: RunState): void => {
    emitStage(run, "interact");
  };

  /**
   * Setup — 04:29, "Optional short prepare state — animation, wind-up, target select, aim". The
   * record's `setupSteps` travel on the definition for the animation and VFX consumers (07:368's
   * `anim` step resolves against those ids); with no authored duration the stage occupies one
   * tick, which is enough to keep a wind-up prank and an instantaneous one from being the same
   * machine state.
   */
  const stageSetup = (run: RunState): void => {
    emitStage(run, "setup");
  };

  /**
   * Trigger — 04:30, "The decisive action fires". The cooldown starts here rather than at
   * completion: the prop is spent the moment the handle is pulled, so a prank still playing its
   * effect stage must not leave the alarm pullable underneath it.
   */
  const stageTrigger = (run: RunState): void => {
    emitStage(run, "trigger");
    const { cooldownSeconds } = run.definition;
    if (cooldownSeconds > 0) {
      const key = cooldownKey(run.definition.id, run.request.propId);
      cooldowns.set(key, Math.max(cooldownLeft(run.definition.id, run.request.propId), cooldownSeconds));
    }
  };

  /**
   * Effect — 04:31, "World response — VFX, physics, audio, state change". The one stage with a
   * contract of its own: `prank.effect` carries the D-306 noise priority, and it is the *only* way
   * the authority system learns a prank happened. `authorities/state-machine.ts` multiplies that
   * number by `suspicionNoisePerPriority`; `definition.ts` owns the scale (`tuning.ts:53` hands it
   * to PRNK), and this emit is the seam between the two.
   */
  const stageEffect = (run: RunState): void => {
    emitStage(run, "effect");
    bus.emit("prank.effect", {
      prankId: run.definition.id,
      position: run.request.position,
      noisePriority: noisePriorityFor(run.definition),
    });
  };

  /**
   * React — 04:32, "NPC and authority response — barks, suspicion, heat, chase". Three things
   * happen and all three are canon: the target's bark goes out as `prank.reacted` (04:57's
   * `npcReactionIds`), heat rises through the injected D-302 accumulator, and points are paid
   * through the injected score port (04:326). Suspicion and chase are deliberately **not** driven
   * from here — they are the authority machine's own response to the `prank.effect` it already
   * heard, and pushing them from the prank would duplicate the ownership CORE-001 settled.
   */
  const stageReact = (run: RunState): void => {
    emitStage(run, "react");
    const { definition, request } = run;
    if (request.targetId !== undefined) {
      for (const reaction of definition.npcReactionIds) {
        bus.emit("prank.reacted", { prankId: definition.id, npcId: request.targetId, reaction });
      }
    }
    heat.addHeat(heatDeltaFor(definition), definition.id);
    run.awardedPoints = definition.points.base;
    score.award(definition.points.base, definition.id);
  };

  const STAGE_HOOKS: Record<PrankStage, (run: RunState) => void> = {
    interact: stageInteract,
    setup: stageSetup,
    trigger: stageTrigger,
    effect: stageEffect,
    react: stageReact,
  };



  /**
   * Run exactly one stage. Both `tick()` and `advance()` come through here, which is what makes
   * "one stage per tick" a property of the machine rather than of the caller: there is no other
   * way to move, and no way to move twice in the same breath.
   */
  function runNextStage(): PrankStage | null {
    const run = inFlight;
    if (run === null || run.complete) return null;
    const stage = run.definition.flow[run.index];
    if (stage === undefined) return null;
    STAGE_HOOKS[stage](run);
    run.index += 1;
    if (run.index >= run.definition.flow.length) {
      run.complete = true;
      inFlight = null;
    }
    return stage;
  }

  /**
   * The handle `start()` and `finishActive()` hand back. It is cached per run so a caller that
   * holds it across ticks is watching the same object the machine is mutating, and so `active`
   * never returns a different identity for the same prank mid-flow.
   */
  function publicView(run: RunState): PrankRun {
    const cached = views.get(run);
    if (cached !== undefined) return cached;
    const created: PrankRun = {
      definition: run.definition,
      request: run.request,
      get stage(): PrankStage | null {
        return run.complete ? null : (run.definition.flow[run.index] ?? null);
      },
      get complete(): boolean {
        return run.complete;
      },
      get awardedPoints(): number {
        return run.awardedPoints;
      },
      reason: run.definition.id,
    };
    views.set(run, created);
    return created;
  }

  return {
    name: "pranks",

    register(definition: PrankDefinition): void {
      if (definitions.has(definition.id)) {
        throw new RangeError(
          `[rbr2] prank "${definition.id}" is already registered — one record per prank id (04:67)`,
        );
      }
      definitions.set(definition.id, definition);
      order.push(definition);
    },

    definitions(): readonly PrankDefinition[] {
      return order;
    },

    definition(id: PrankId): PrankDefinition | undefined {
      return definitions.get(id);
    },

    start(prankId: PrankId, request: PrankStartRequest): PrankStartResult {
      const definition = definitions.get(prankId);
      if (definition === undefined) {
        throw new RangeError(
          `[rbr2] cannot start unregistered prank "${prankId}" — register its definition first`,
        );
      }

      // `already_active` first: starting a second prank over an in-flight one would interleave two
      // flows on one `prank.triggered` stream, and 04's flow is a sequence, not a set.
      if (inFlight !== null && !inFlight.complete) {
        return { ok: false, refusal: "already_active", prankId };
      }

      // An absent verb is not a refusal: `triggerVerb` is canon (04:48) but only a caller that
      // resolves input into a verb can supply one, and the executor must not invent input.
      if (request.verb !== undefined && request.verb !== definition.triggerVerb) {
        return { ok: false, refusal: "wrong_verb", prankId };
      }

      // 04:60's `not_in_range`. 07's boundary keeps Rapier out of game-core, so there is no spatial
      // query to ask; the caller reports the prop it actually interacted with, and a prop-requiring
      // prank that was handed no prop (or a different one) is the reading available here.
      if (definition.requiredProps.length > 0) {
        const prop = request.propId;
        if (prop === undefined || !definition.requiredProps.some((p) => p === prop)) {
          return { ok: false, refusal: "not_in_range", prankId };
        }
      }

      if (definition.allowedZones.length > 0 && !zoneAllowsPrank(definition, zoneOf())) {
        return { ok: false, refusal: "zone_not_allowed", prankId };
      }

      if (cooldownLeft(prankId, request.propId) > 0) {
        return { ok: false, refusal: "cooldown", prankId };
      }

      const run: RunState = { definition, request, index: 0, complete: false, awardedPoints: 0 };
      inFlight = run;
      return { ok: true, run: publicView(run) };
    },

    get active(): PrankRun | null {
      return inFlight === null ? null : publicView(inFlight);
    },

    cooldownRemaining(prankId: PrankId, propId?: string): number {
      return cooldownLeft(prankId, propId);
    },

    advance(): PrankStage | null {
      return runNextStage();
    },

    finishActive(): PrankRun | null {
      const run = inFlight;
      if (run === null) return null;
      const handle = publicView(run);
      while (!run.complete) runNextStage();
      return handle;
    },

    tick(deltaSeconds: number): void {
      if (paused()) return;
      for (const [key, remaining] of cooldowns) {
        const next = remaining - deltaSeconds;
        if (next <= 0) cooldowns.delete(key);
        else cooldowns.set(key, next);
      }
      runNextStage();
    },
  };
}

