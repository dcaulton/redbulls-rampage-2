/**
 * PRNK-002 — the adapters that put a prank in the world.
 *
 * `docs/ws4/01_sequence.md` §2 order 2 owns "the executor that INT-001's prompt already points at": shipped
 * prank records registered, a heat sink, a score sink, and a VFX cue the renderer can draw. This module is
 * every mapping that job needs, and *only* mappings — the authority stays in game-core:
 *
 *   - `PrankExecutor` (PRNK-001) owns the five stages, the range check, the cooldown and the refusals (D-745);
 *   - `InteractionPromptSystem` (INT-001) owns `interaction.prompted` and consumes the one `interact` edge
 *     (D-740 / D-741 / D-742 / D-743);
 *   - `apps/web/src/boot.ts` is the composition root that joins them (INT-001 decision I-10).
 *
 * What is deliberately **not** here, with the rule that puts it elsewhere:
 *   - no eligibility test — D-741's hook → reach → facing criteria belong to the prompt system, and a second
 *     copy in the shell is the "prompt that does nothing" defect those criteria exist to prevent;
 *   - no cooldown, budget or heat-gate pre-check — D-745 puts the cooldown in exactly one place, and the
 *     `cooldown` refusal reaching the player through the HUD is the *point* (D-743's "visible, never thrown");
 *   - no prompt copy — D-742's `${requiredVerb} — ${displayName}` join is INT-001's, and a prank's own
 *     `triggerVerb` reaches the executor as `PrankStartRequest.verb` and nowhere else;
 *   - no invented `vfx.*` ids — D-744 gives the renderer the pixels and the pack the ids, so a cue is read out
 *     of the registered definition's own `effectSteps` (see `prankEffectVfxCues`), never synthesised here;
 *   - no `interaction.cleared` substitute — that event does not exist (CR-4-1 open); the system publishes the
 *     empty state itself (I-3), and a boot-side "re-publish the prompt" timer would pin the HUD chip's
 *     `HUD_PROMPT_TTL_MS` open forever (INT-001 finding F-2). There is none here and none in `boot.ts`.
 *
 * The `@rbr2/content` pack is not imported: `eslint.config.js` gives `apps/web/src/**` production imports
 * only, and `boot()` already receives the records (`SHIPPED_PRANKS` / `SHIPPED_PROPS`) through `BootOptions`,
 * so each helper takes exactly what boot already holds.
 */
import { INTERACTION_PROMPT_ACTION, parsePrankDefinition } from "@rbr2/game-core";
import type {
  InteractionPromptInputPort,
  InteractionPromptSnapshot,
  PrankDefinition,
  PrankExecutor,
  PrankInteractable,
  PrankRegistry,
} from "@rbr2/game-core";
import type { EventBus, IInput, Vector3, VfxCue, VfxId } from "@rbr2/shared";

/** The one executor method INT-001's registry port asks about (`PrankExecutor.definition`). */
export type PrankDefinitionLookup = Pick<PrankExecutor, "definition">;

/** A score ledger small enough for a shell: the executor calls `award`, the HUD reads what it emits. */
export interface PrankScoreBridge {
  /** The `PrankScorePort` shape `createPrankExecutor({ score })` is handed. */
  award(points: number, reason: string): void;
  /** Everything awarded so far, mirrored into the `total` of every `score.awarded` payload. */
  readonly total: number;
}

/**
 * A score ledger small enough for a shell, because no score system exists yet (SCI-001).
 *
 * PRNK-001's executor was built against `PrankScorePort.award(points, reason)` and publishes nothing itself —
 * which is why a completed prank was not HUD-visible until this existed. The bridge accumulates and emits the
 * existing `GameEventMap["score.awarded"]` payload (`{ points, reason, total }`); `packages/ui`'s score box
 * already mirrors that event, so the HUD needs no change and no event is invented. `packages/shared/**` is
 * Architecture-owned: consumed as-is.
 *
 * `onAwarded` is the shell's own observation hook — boot uses it for the debug overlay's running score, since
 * `formatDebugOverlay` still prints `score: n/a` (the field has no game-core producer; D-744 leaves score to
 * the shell until SCI-001). A callback rather than a bus subscription, so boot does not listen to an event it
 * just emitted.
 */
export function createPrankScoreBridge(
  bus: EventBus,
  onAwarded?: (points: number, total: number) => void,
): PrankScoreBridge {
  let total = 0;
  return {
    award(points: number, reason: string): void {
      if (!Number.isFinite(points) || points === 0) return;
      total += points;
      bus.emit("score.awarded", { points, reason, total });
      onAwarded?.(points, total);
    },
    get total(): number {
      return total;
    },
  };
}

/**
 * Parses shipped prank records with the grammar's own gate and keeps what passes.
 *
 * `parsePrankDefinition` is 04 "Prank Definitions" as a loader (PRNK-001): a record that contradicts the field
 * list is refused rather than coerced, and it refuses by **throwing** with the offending `source` in the message
 * (`packages/game-core/src/pranks/definition.ts:331`) — hence the `try`, and hence `source` is filled from the
 * record id so a bad pack file names itself. Refusals go to `report` and boot continues without them: D-733's
 * rule for the rest of the pack (an unusable record is visible, the shell still comes up), and the reason
 * `BootOptions` keeps the raw `readonly unknown[]` rather than a typed array.
 *
 * A duplicate id is not filtered here: `PrankExecutor.register` already refuses one with a reason string, and
 * the executor is where the registry lives (D-745).
 */
export function loadShippedPrankDefinitions(
  records: readonly unknown[],
  report: (message: string) => void,
): PrankDefinition[] {
  const definitions: PrankDefinition[] = [];
  for (const record of records) {
    const label =
      typeof record === "object" && record !== null && typeof (record as { id?: unknown }).id === "string"
        ? (record as { id: string }).id
        : "<record with no id>";
    try {
      definitions.push(parsePrankDefinition(record, label));
    } catch (cause) {
      report(`prank-registry: ${label} refused — ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }
  return definitions;
}

/**
 * The registry INT-001 asks one question of: D-745's hook gate, answered by the object that owns the registry
 * rather than by a second list of ids.
 *
 * A definition is reduced to `{}` deliberately. `PrankRegistry.definition` exists to answer "registered, yes or
 * no" (I-5: the prompt path holds no refusal logic), and handing the prompt system the stages, the cooldown and
 * the heat cost is what invites a second gatekeeper.
 *
 * The unregistered answer is **`undefined`, not `null`**: `PrankRegistry` declares `definition(prankId): unknown`
 * and the system's one eligibility line reads `registry.definition(prankId) !== undefined`
 * (`interaction-prompt-system.ts:636`), so a `null` here would answer "registered" for every hook and prompt at
 * every hooked prop — the defect D-741's candidate rule exists to prevent. `PrankExecutor.definition` answers
 * the same way (`PrankDefinition | undefined`), so the two halves agree by construction.
 */
export function prankRegistryFor(executor: PrankDefinitionLookup): PrankRegistry {
  return {
    definition: (prankId) => (executor.definition(prankId) === undefined ? undefined : {}),
  };
}

/**
 * The input manager as INT-001's {@link InteractionPromptInputPort} — the one edge the seam is allowed to see.
 *
 * The port asks for an **edge** (`pressed(action)`: "true only on the tick the player pressed `interact`"), and
 * the shipped adapter's own edge is not readable from where boot runs its systems. `pressed()` is
 * `current && !previous`, and boot's `input` marker system calls `input.beginTick()` *first* in the tick
 * (`loopSystems = [inputSystem, ...gatedSystems]`) — and `beginTick()` is what copies `current` into `previous`
 * (`packages/input/src/keyboard-mouse.ts:259-268`). A keydown that lands between frames is therefore already
 * retired by the time the prompt system ticks: `held()` says true, `pressed()` says false. That is the same wall
 * `PLY-004` hit with `jump`, where it is documented rather than fixed
 * (`packages/game-core/src/player/movement.ts:200-216` — reordering `loopSystems` would also move `beginTick()`
 * ahead of `onFrame()`, which zeroes the wheel and look deltas `RNDR-004`'s camera gesture reads there), so this
 * seam copies that packet's answer instead of inventing a second one: take the adapter's edge **or** this seam's
 * own rising edge off `held()`; either alone is correct, and `||` cannot fire twice in one tick.
 *
 * `interactWasHeld === null` is the first read: it adopts the current key state instead of reporting a press, so
 * a player holding `E` through the loading screen does not start a prank the moment the loop starts. The state
 * advances once per read and {@link InteractionPromptSystem}'s tick reads it exactly once, which is what keeps
 * one keypress to one start request (D-743's one press / one prank) while a held key still cannot start thirty.
 *
 * The action pin is not busywork: {@link InteractionPromptInputPort}'s parameter is the literal `INTERACT_ACTION`
 * (`"interact"`), so the port can only ever be asked about one action, and this is the line that reads exactly
 * that action off the manager. `boot()`'s `input` adapter satisfies both accessors structurally — `IInput`
 * declares `pressed` and `held`.
 */
export function interactInputPort(input: Pick<IInput, "pressed" | "held">): InteractionPromptInputPort {
  let interactWasHeld: boolean | null = null;
  return {
    pressed: () => {
      const isHeld = input.held(INTERACTION_PROMPT_ACTION);
      const edge =
        input.pressed(INTERACTION_PROMPT_ACTION) ||
        (interactWasHeld !== null && isHeld && !interactWasHeld);
      interactWasHeld = isHeld;
      return edge;
    },
  };
}

/**
 * The prop records the pack says are promptable, as INT-001's candidates.
 *
 * Read from the content records, not from renderer entities: eligibility is "does this prop's hook resolve to a
 * registered prank" (D-745), which is a fact about the record. The renderer's prop list is the same pack filtered
 * by `renderable !== false` (`propStubSources`), so a `renderable: false` prop that carries a hook stays
 * promptable while nothing of its own is drawn — the pack's business, not this filter's.
 *
 * The fields are the ones D-742 and D-743 read: `id` is what the prompt publishes as `targetId` and what the
 * executor's `PrankStartRequest.entityId` is set to, `propId` is the content record the executor's
 * `targeting.prop_id` matcher compares against (`propId`, not `id` — feeding the record id into `entityId` would
 * refuse every prank with `wrong_prop`), `hookRef` is the eligibility key, and `requiredVerb` is the prompt's
 * first half. A record with no `hooks.on_interact` is not offered: it can never resolve to a prank, and
 * `nearestInteractable`'s diagnostic already counts what it skipped.
 *
 * `position` is the record's `position`, falling back to the centre of its `bounds` — the same geometry
 * `collidersFromPropRecords` builds a body from. It is therefore the same point the collider occupies, which is
 * what makes D-741(b)'s horizontal reach measure and the executor's `range` measure agree with what the player
 * can walk up to. Wall-mounted props anchor above the capsule (`prop.fire_alarm.basic` sits at eye height), which
 * is why both measures are horizontal.
 *
 * Known gap, filed rather than papered: this is the content record's position, not `rendererPropEntity(record)`.
 * A prank's VFX cue therefore lands at the prop's anchor rather than at the mesh's origin, and a prop whose
 * model is centred away from its anchor would show its effect offset. Both ids are derivable from the same
 * record, and nothing in the shipped renderer needs the entity id for a `VfxCue` (`attachTo` is optional and
 * `position` is what `packages/render-three` draws at).
 */
export function promptCandidatesFromPropRecords(
  records: readonly unknown[],
  report?: (message: string) => void,
): PrankInteractable[] {
  const candidates: PrankInteractable[] = [];
  for (const record of records) {
    if (typeof record !== "object" || record === null) continue;
    const entry = record as Record<string, unknown>;
    if (entry.interactable !== true) continue;
    const id = typeof entry.id === "string" ? entry.id : null;
    const hookRef = hookRefOf(entry.hooks);
    if (id === null || hookRef === null) continue;
    const position = positionOf(entry);
    if (position === null) {
      // Promptable and hooked but nowhere in the world: a pack bug, and the one case here worth a line.
      report?.(`prank-candidates: ${id} is interactable with no position — not offered as a prompt target`);
      continue;
    }
    candidates.push({
      id,
      kind: "prop",
      position,
      displayName: typeof entry.displayName === "string" ? entry.displayName : id,
      propId: id,
      hookRef,
      ...(typeof entry.requiredVerb === "string" && entry.requiredVerb !== ""
        ? { requiredVerb: entry.requiredVerb }
        : {}),
    });
  }
  return candidates;
}

/**
 * The direction Roger's body is pointing, from `PlayerMovementSystem.getFacingYaw()` — D-741(c)'s facing vector.
 *
 * This is the movement system's damped *character* facing, not `getCameraYawState()`: the camera is where the
 * player is looking, this is where the player is going, and the two differ mid-turn. INT-001's facing veto is
 * about the body, so the body's yaw is what the seam feeds.
 *
 * The signs are the inverse of `movement.ts:249`, which sets `facingYaw = Math.atan2(wish.x, wish.z)`: for that
 * convention the unit vector behind a yaw is `(sin yaw, 0, cos yaw)`, and that is what the dot product against
 * `INTERACT_FACING_MIN_DOT` needs. It is deliberately **not** `movementBasisFor(yaw).forward`, which is
 * `(-sin yaw, 0, -cos yaw)` — that is the camera basis used with the input's negative-Z-forward `move` vector
 * (`movement.ts:162-165` negates the amount to get "away from the camera"), so copying its signs would face
 * Roger exactly away from the prop he is walking at. `y` is zero because reach and facing are both horizontal
 * tests, and the vector is unit length by construction.
 */
export function playerFacingFromYaw(yawRadians: number): Vector3 {
  return { x: Math.sin(yawRadians), y: 0, z: Math.cos(yawRadians) };
}

/**
 * The `prank.effect` → {@link VfxCue} mapping (D-744: the executor publishes the effect, the renderer draws it).
 *
 * `prank.effect` carries only `{ prankId, position, noisePriority }` — `noisePriority` is the AI startle input,
 * not a look parameter, and there is no `vfxId` on it. So the id comes from the *registered definition*, whose
 * `effectSteps` are the pack's own effect ids: `prank.fire_alarm` carries `vfx.steam_burst` and
 * `prank.pull_my_finger` carries `vfx.stink_cloud` (`packages/content/json/pranks/`). Reading it from the record
 * is what keeps the shell from inventing a `vfx.*` id the renderer has no asset for and the content validator
 * would flag as a dangling reference — the ids here are the ids `content:validate` cross-references.
 *
 * Non-`vfx.` steps in the same array (`cue.alarm_ring`, `cue.fire_bell_loop`) are audio and are skipped: no audio
 * in PRNK-002 scope.
 *
 * `position` is the executor's own effect position, so the burst appears where the prank was performed — for the
 * fire alarm that is the alarm's record position rather than Roger's, since the start request carries the prop's
 * position. `attachTo` is left unset: it is optional and `packages/render-three` draws at `position`.
 *
 * A definition with no `vfx.*` step yields no cues and one report line, because a prank that fires with nothing
 * on screen reads as a broken keybind, not as a missing record.
 */
export function prankEffectVfxCues(
  definition: PrankDefinition | undefined,
  payload: { readonly prankId: string; readonly position: Vector3 },
  report?: (message: string) => void,
): VfxCue[] {
  if (definition === undefined) {
    report?.(`prank-vfx: ${payload.prankId} is not registered — no effect cue to spawn`);
    return [];
  }
  const cues = definition.effectSteps.filter(isVfxId).map((vfxId) => ({ vfxId, position: payload.position }));
  if (cues.length === 0) {
    report?.(`prank-vfx: ${payload.prankId} has no vfx.* effect step — the prank fires with nothing on screen`);
  }
  return cues;
}

/**
 * The debug overlay's `interact:` segment, in the shape `withOverlaySegment` swaps one segment at a time.
 *
 * INT-001's smoke step asks for "the prop prompt appears in the debug overlay", and its WS4 verification step
 * asks for more than the copy: "confirm reach and facing … via the interaction system's debug snapshot". Both
 * come from {@link InteractionPromptSystem.snapshot} rather than from a second bus subscription of boot's — the
 * snapshot is the packet's own diagnostic surface, and a `boot.ts` listener on `interaction.prompted` would be a
 * second reader of the event INT-001 exists to own (its F-2 finding is about exactly that kind of shell-side
 * re-publishing). The shipped precedent for a segment game-core's formatter has no producer for is INP-001's
 * `input:` line, added the same way (`boot.ts`, `renderOverlay`).
 *
 * The prompted case carries the three facts that distinguish "no target in reach" from "hook did not resolve"
 * from "the HUD dropped it": which prop, what copy, and what the reach/facing gates measured
 * (`d0.94/2.50 dot0.99`). The empty case says *why* it is empty — the block reason, and the nearest candidate
 * the host offered when there was one, which is how "nothing prompts" is told apart from "the thing beside the
 * player is one this build cannot start".
 *
 * Refusals are deliberately not on this line: `snapshot().interact` records only the last tick's press, so a
 * `cooldown` refusal would flash for one frame of a 60 Hz redraw. It is readable in the dev console through
 * `__rbr2__`'s handle (`game.interaction.snapshot().interact.refusalReason`), and the HUD is where D-743 wants a
 * refusal to reach the player anyway.
 */
export function interactOverlaySegment(snapshot: InteractionPromptSnapshot): string {
  const reach =
    snapshot.distanceM === null ? "" : ` d${snapshot.distanceM.toFixed(2)}/${snapshot.rangeM.toFixed(2)}`;
  const facing =
    snapshot.facingActive === false || snapshot.facingDot === null
      ? ""
      : ` dot${snapshot.facingDot.toFixed(2)}`;
  if (snapshot.targetId === null) {
    const nearest = snapshot.nearestTargetId === null ? "" : ` nearest=${snapshot.nearestTargetId}`;
    const hook = snapshot.hookReport === null ? "" : ` hook(${snapshot.hookReport})`;
    return `interact: none (${snapshot.blocked}${nearest}${hook})`;
  }
  const copy = snapshot.prompt === null ? "" : ` "${snapshot.prompt}"`;
  return `interact: ${snapshot.targetId}${copy}${reach}${facing}`;
}

/** `hooks.on_interact` as a string, or null when the record carries no interact hook. */
const hookRefOf = (hooks: unknown): string | null => {
  if (typeof hooks !== "object" || hooks === null) return null;
  const value = (hooks as Record<string, unknown>).on_interact;
  return typeof value === "string" && value !== "" ? value : null;
};

/** The record's `position`, or the centre of its `bounds`, or null when it has neither. */
const positionOf = (entry: Record<string, unknown>): Vector3 | null => {
  const direct = vectorOf(entry.position);
  if (direct !== null) return direct;
  const bounds = entry.bounds;
  if (typeof bounds !== "object" || bounds === null) return null;
  const min = vectorOf((bounds as Record<string, unknown>).min);
  const max = vectorOf((bounds as Record<string, unknown>).max);
  if (min === null || max === null) return null;
  return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
};

/** A finite `{ x, y, z }`, or null — the same test `collidersFromPropRecords` applies to a placement. */
const vectorOf = (value: unknown): Vector3 | null => {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, z } = value as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { x, y, z };
};

/**
 * A pack effect id the renderer can be asked for. `VfxId` is the template literal `vfx.${string}`
 * (`packages/shared/src/ids.ts:22`), so the prefix test *is* the type; `effectSteps` is typed
 * `readonly string[]`, which is where the narrowing has to happen.
 */
const isVfxId = (step: string): step is VfxId => step.startsWith("vfx.");
