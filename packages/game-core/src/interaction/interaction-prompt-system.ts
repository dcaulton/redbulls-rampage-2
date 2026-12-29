/**
 * INT-001: the only thing in this app that publishes `interaction.prompted`, and the only thing that turns an
 * `interact` press into a prank.
 *
 * `docs/ws4/01_sequence.md` order 1 puts it plainly: "One system in `@rbr2/game-core` owns the 'nearest usable
 * thing' question, publishes `interaction.prompted`, and consumes the `interact` edge. **Nothing else in the
 * app may publish that event.**" Everything here follows from being that sole publisher: whether a prompt
 * exists, what its wording is, what the press means, and what happens when a host's port is down.
 *
 * ## The wording is composed here because it joins two seams
 *
 * **D-742** fixes the string — "the prompt is `` `${requiredVerb} — ${displayName}` ``, both read off the prop
 * record, and the HUD renders that string **verbatim**" — and `packages/ui/src/hud-state.ts`'s prompt reducer
 * does exactly that, with no fallback wording and no reformatting. Composing it here rather than at the call
 * site is what lets the unit suite assert the exact shipped string without booting a renderer; `targeting.ts`
 * carries the two authored strings and never joins them, because a prompt assembled in two places is two
 * answers to D-742.
 *
 * ## Which prop is the target is a three-part test, split across two files
 *
 * `chooseInteractionTarget` answers **D-741**'s reach and facing clauses. **D-741**'s candidate set — props
 * "whose `hooks.on_interact` names a prank the executor has registered", restated by **D-745** as "The prompt
 * offers an interaction only when `executor.definition(...)` resolves the prop's `hooks.on_interact`" — needs
 * the registry, and so is decided here, before a scan is handed its candidates. {@link prankIdForHook} is the
 * one place in the product that reads the shape of a hook string, and {@link PrankRegistry} is the seam for
 * what this build can start. Of the hallway pack's twelve `interactable` props exactly one names a prank this
 * build registers (`prop.fire_alarm.basic` → `prank.fire_alarm`); the other eleven hook `prank.locker_open` (no
 * `PrankDefinition` in `SHIPPED_PRANKS` yet — PRNK-002's), a `zone.enter('…')`, or an `audio.*` cue, and are
 * each reported once as `interaction.hook_unavailable` rather than prompted or silently dropped — D-741: the
 * eleven other interactables "are logged once … instead of being prompted".
 *
 * ## The press is an edge, and D-743's verb half is superseded by D-768
 *
 * **D-743**: "the prompt target's `propId` and `requiredVerb` are passed to `PrankExecutor.start()`, and an
 * `interact` press with **no active target is a no-op** — it is *not* 'the nearest prop regardless of facing'."
 * The second half stands, and is the shape of {@link press}: the press consumes the target this system already
 * published, and an empty press produces no call at all rather than the action firing "on every keydown" — the
 * defect D-740 records against `apps/web/src/boot.ts`.
 *
 * The first half is **superseded by D-768** ("A keycap is not a verb", `docs/ws6/00_decisions.md`): the press
 * hands the start port `propId` and `position` and **no verb**. A prop record's `requiredVerb` is a keycap —
 * `packages/content/schemas/prop.schema.json` enumerates `E`/`F`/`G`/`Q` — while `PrankDefinition.triggerVerb`
 * is a verb in 04:48's vocabulary, so forwarding the one as the other is what made the shipped fire alarm
 * answer `wrong_verb` (`PACKETS.md` F-1). The executor's guard already admits an absent verb, and says why
 * (`pranks/executor.ts:365-367`: "only a caller that resolves input into a verb can supply one, and the
 * executor must not invent input"); this system resolves a key press, not a verb. What the keycap is *for* does
 * not move: {@link promptTextFor} still joins it into `E — Fire Alarm Pull Station`, and the snapshot still
 * reports it.
 *
 * ## Cadence: fixed-loop, and no bus write in the `update()` phase
 *
 * This is a `FixedLoopSystem`, and the comment above `loopSystems` in `apps/web/src/boot.ts` is "fixed-loop
 * systems run before the interpolator and the update-phase bus writers" — registering there is what keeps this
 * system's `emit` out of the window that comment protects. Publishing is **change-only**, not periodic:
 * `packages/ui/src/hud-state.ts` stamps a fresh `HUD_PROMPT_TTL_MS` (5000 ms) expiry per event, so a periodic
 * re-assert would hold the chip open forever and re-drive every consumer's entry animation sixty times a
 * second. The cost — a dropped frame loses the chip until the TTL expires — is what **CR-4-1**
 * (`docs/ws4/02_change_requests.md`) is for; until `interaction.cleared` exists, leaving a target re-emits the
 * empty state (`prompt: ""`), because `docs/ws4/01_sequence.md` states this system "re-emits only on target
 * change and re-emits the empty state on leaving" and the event map has no clear event to emit.
 *
 * ## A host's port that throws or returns junk never takes the game down
 *
 * `GameEventBus.emit` documents that a throwing handler "is logged and isolated, so one broken consumer cannot
 * take the rest of the loop down", and `FixedLoopSystem`'s contract is that a throwing system is quarantined
 * and stopped — a permanently missing prompt is the worse failure, since the prompt is the only way into every
 * prank in the game. So every port read is guarded and reported into {@link InteractionPromptSystem.snapshot}:
 * `lastStartError` / `lastRefusalReason` for the D-745 refusal path, `portError` for the rest. The one case
 * reported once rather than retried is a hook the registry does not know, because that is a content/registry
 * mismatch, and re-reporting it every tick buries the other twenty log lines.
 */

import type { ContentId, EntityId, InputAction, PrankId, PropId, Vector3 } from "@rbr2/shared";
import type { GameEventBus } from "../core/event-bus.js";
import type { FixedLoopSystem } from "../core/fixed-loop.js";
import type { PrankStartResult } from "../pranks/executor.js";
import {
  chooseInteractionTarget,
  nearestInteractable,
  type Interactable,
  type InteractionTarget,
} from "./targeting.js";
import { INTERACT_REACH_M } from "./tuning.js";

/**
 * The action whose press this system consumes: `interact`, "Activate nearest interactable" in the bindings
 * (`packages/shared/src/input.ts`).
 */
export const INTERACTION_PROMPT_ACTION: InputAction = "interact";

/**
 * **D-742**'s joiner: the em dash between verb and name in `E — Fire Alarm Pull Station`. A constant rather
 * than a literal in the template so the code and its test cannot disagree about which dash it is — the hallway
 * copy is authored with an em dash, and a hyphen here would be a silent copy change.
 */
export const INTERACTION_PROMPT_SEPARATOR = " — ";

/**
 * The payload of the `interaction.prompted` edge, named instead of inline so the shape under test has a name.
 *
 * It is the event map's shape (`packages/shared/src/events.ts`) — `entityId`, `targetId`, `contentId`, `prompt` —
 * and nothing else rides on it. Each id is a branded string by the time it enters the payload: the HUD's reducer
 * passes `payload.prompt` straight to a DOM text node, and the two ids are how a consumer decides the prompt is
 * about the thing it is already drawing. Widening it (to carry the verb, the prank id, the position) would be a
 * shared event-map change — Architecture's, with human approval — not a prompt system's.
 */
export interface InteractionPromptedPayload {
  /** The acting player entity — the character id the loop's input side works in. */
  readonly entityId: EntityId;
  /** The placed entity the prompt is about (**D-742**'s `targetId`). */
  readonly targetId: EntityId;
  /** Its prop record's content id (**D-742**'s `contentId`) — what `content:validate` can check a prompt against. */
  readonly contentId: ContentId;
  /** The full **D-742** copy, `E — Fire Alarm Pull Station`, rendered verbatim by `hud-state.ts`. */
  readonly prompt: string;
}

/**
 * One candidate the composition root may hand this system.
 *
 * Its own name over {@link Interactable} for one reason: this is the seam `apps/web` implements, and the packet
 * lists the seam rather than the maths file's type. Nothing is added to it — every field is read off the prop
 * record, and the system never edits, enriches, or re-reads content out of one.
 */
export type PrankInteractable = Interactable;

/**
 * The registry seam: exactly **D-745**'s question — "does `executor.definition(...)` resolve the prop's
 * `hooks.on_interact`?"
 *
 * One method whose name and signature are the executor's own (`packages/game-core/src/pranks/executor.ts`,
 * `PrankExecutor.definition(id: PrankId): PrankDefinition | undefined`), so `boot()` hands over
 * `executor.definition` as it stands, bound or in one arrow, and nothing here learns what a `PrankDefinition`
 * holds. The return is `unknown` on purpose: the only question asked of it is "undefined or not", and naming the
 * type would let a prompt depend on a stage table it has no business reading.
 *
 * A host with no executor yet — the state `apps/web/src/boot.ts` is in until PRNK-002 lands — passes a
 * `Map`-backed closure over the prank ids this build registers. Deliberately no "may this prank run" seam:
 * **D-745** puts cooldowns, the day budget and the heat gate in `start()` alone ("The cooldown is enforced in
 * exactly one place"), and a prompt that pre-checked them would be a second answer.
 */
export interface PrankRegistry {
  /** The definition this build holds for `prankId`, or `undefined` when this build cannot start it. */
  definition(prankId: PrankId): unknown;
}

/**
 * What an accepted `interact` press hands the start port: the prop's record id and its placement, and **no
 * verb**. **D-743**'s first half — "the prompt target's `propId` and `requiredVerb` are passed to
 * `PrankExecutor.start()`" — is superseded on the `requiredVerb` half by **D-768** ("A keycap is not a verb"),
 * which is why this type carries no `verb` field rather than an optional one: a field that exists gets refilled
 * by the next person who reads D-743, and the keycap would be back on the request without anyone deciding it.
 *
 * Structurally a subset of the executor's `PrankStartRequest` (`{ position; propId?; verb?; targetId? }`), so
 * `boot()` forwards it to `executor.start(prankId, request)` untouched, and the absent `verb` is the case that
 * type already allows — `pranks/executor.ts:365-367`: "only a caller that resolves input into a verb can supply
 * one, and the executor must not invent input". `position` is the **prop's** placement, not the player's: D-743
 * anchors "the VFX and the marker … at the *target's* position". `targetId` is absent on purpose — that field is
 * an NPC (`CharacterId`), nothing in INT-001 aims a prank at a person, and the executor reads its absence as "no
 * `prank.reacted`". `propId` is required here though optional there because a prompt always belongs to a placed
 * prop; a candidate with no record id never reaches this point. No `heatSource`, no `dayIndex`, no timestamp:
 * the executor's clock and `sourceForPrank` (`prank-source.ts`) own those.
 */
export interface InteractionStartRequest {
  /** The prop record's content id — **D-743**'s `propId`, and the cooldown key's second half. */
  readonly propId: PropId;
  /** The prop's placement — where the prank happens, in the executor's words. */
  readonly position: Vector3;
}

/**
 * The sink for an accepted press, shaped like the executor's own `start`, with the prank id resolved from the
 * hook here rather than in the host: {@link prankIdForHook} is the only hook parser in the product, and a second
 * one in `boot()` is the mistake **D-745** is about.
 *
 * `PrankStartResult | void` — `void` because a host with no executor attached can supply a spy, and the absence
 * of a result is recorded as such rather than invented as a refusal. When a result does come back `ok: false`,
 * its `refusal` (`cooldown`, `not_in_range`, `wrong_verb`, …) is carried into the snapshot: D-745 keeps those
 * gates in one place, so this system must not pre-check them, and reporting what the executor said is how a
 * refusal stays visible without duplicating a gate.
 */
export interface InteractionStartPort {
  /** Gates, then enter the flow's first stage — or report why it refused. */
  start(prankId: PrankId, request: InteractionStartRequest): PrankStartResult | void;
}

/**
 * The input seam, narrowed to the one action this system owns.
 *
 * Structurally a slice of `packages/shared/src/input.ts`'s `ActionInputState` (`pressed(action): boolean` —
 * "true only on the frame the action transitioned from not-pressed"), and the narrowing is the point: a system
 * handed the whole input state could read `moveForward`, which is gameplay state the loop owns. The **edge** is
 * what D-743 needs; taking `released`/`active` instead would reintroduce D-740's "interact fires on every
 * keydown" defect.
 */
export interface InteractionPromptInputPort {
  /** True only on the tick the player pressed `interact`. */
  pressed(action: typeof INTERACTION_PROMPT_ACTION): boolean;
}

/**
 * The player seam — the pose the scan measures from, and nothing more.
 *
 * Deliberately not the character controller: this system must not be able to move, damage or own a player, and
 * game-core has no player entity of its own. `position` is the **capsule's ground position** in world metres,
 * because that is the endpoint **D-741**(b) names ("the horizontal distance from the player capsule"); the eye
 * position is not it, and using it would move the reach origin up and, in third person, away from the body the
 * reach belongs to.
 */
export interface InteractionPlayerPort {
  position(): Vector3 | null | undefined;
}

/**
 * The facing seam: the player's facing, a unit vector on the horizontal plane, for **D-741**(c). See
 * `TargetingOptions.facing` in `targeting.ts` for why the character's facing is the right basis in third person
 * and for what omitting it means.
 */
export interface InteractionFacingPort {
  facing(): Vector3 | null | undefined;
}

/**
 * Everything the system is allowed to know about the world outside game-core.
 *
 * Every port is optional and defaults to a no-port — and the system still satisfies `FixedLoopSystem`
 * (`core/fixed-loop.ts`), whose contract is "If it throws, the loop logs it, quarantines the system, and
 * continues without it". A prompt system that cannot see the world publishes nothing and reports why in
 * {@link InteractionPromptSystem.snapshot}; one that throws on a missing port gets itself stopped, and the
 * player never gets a prompt again. That is why the no-port path is a published nothing, not an error.
 *
 * `bus` and `publish` are the same seam twice because the product has two publishers of record: the web host has
 * a real {@link GameEventBus}, and a unit test — like a test that wants the payload without a bus — wants the
 * plain callback. Both write the event map's `interaction.prompted` and nothing else, and {@link publish} exists
 * so a test can assert the payload shape without standing up a bus; the packet's "one publisher of record" is
 * about the event, not about which of these two fields a call came through.
 */
export interface InteractionPromptSystemOptions {
  /**
   * The acting entity — **D-742**'s `entityId`. A `CharacterId` widens to `EntityId` (`shared/src/ids.ts`: a
   * character id "can be used directly wherever an `EntityId` is expected"), so the web host hands over the
   * character id `apps/web/src/main.ts` works in (`char.player`) with no cast. One id for the system's life:
   * INT-001 has one player, and a second one would need a target-per-player scan and a second change-request
   * against `interaction.prompted`.
   */
  readonly entityId: EntityId;
  /** The bus to publish on — the web host's `runtime.bus` (`apps/web/src/boot.ts`). */
  readonly bus?: GameEventBus;
  /** Instead of, or alongside, a bus: receives every payload this system publishes. */
  readonly publish?: (payload: InteractionPromptedPayload) => void;
  /**
   * The candidates as the composition root has them already filtered to `interactable === true` (D-741's "all
   * twelve interactable props"). Optional, and no-port means "nothing to prompt" rather than "everything" —
   * guessing at a candidate set is how a prompt appears for a prop no one marked interactable. The system does
   * not re-filter by `interactable`: this port is the seam that decided it, and re-deciding here would be a
   * second authority for the same flag.
   */
  readonly interactables?: () => readonly PrankInteractable[];
  /** Where the player capsule is. Absent, or `null`, means "no pose yet": no prompt, no press, no error. */
  readonly player?: InteractionPlayerPort;
  /** Which way the player faces. Absent switches the facing clause off — see `TargetingOptions.facing`. */
  readonly facing?: InteractionFacingPort;
  /** What this build can start. Absent is **not** "everything": with no registry nothing is eligible. */
  readonly registry?: PrankRegistry;
  /** The `interact` edge. Absent means a press can never arrive, and a press with no target is already a no-op. */
  readonly input?: InteractionPromptInputPort;
  /** Where an accepted press goes. Absent means the press is observed in the snapshot and nothing else. */
  readonly startPrank?: InteractionStartPort;
  /** Sink for the two diagnostic lines this system owns; absent means they are dropped, not thrown. */
  readonly warn?: (message: string) => void;
}

/**
 * The one place in the product that reads the shape of a `hooks.on_interact` string — **D-745**: "The one hook
 * parser in the product resolves a hook string to a `PrankId` or refuses it, and nothing in the prompt path
 * re-parses the hook to find the id."
 *
 * The shipped values are the whole spec this has to satisfy, read out of `packages/content/json/props/`:
 *
 * - `"prank.fire_alarm"` and `"prank.locker_open"` — a bare record id → the id.
 * - `"zone.enter('zone.classroom_104')"` — a call expression whose subject is a `zone` → `null`.
 * - `"audio.broadcast_announcement"`, `"pa.play_morning_announcement"` — a namespaced id that is not a prank →
 *   `null`.
 *
 * So the rule is a name test, not a `startsWith("prank.")`: the subject must be a prank record id *in full*, and
 * anything trailing — an argument list, a quote, a second dot-segment that is not id-shaped — is a refusal, which
 * is what keeps `"prank.something('x')"` from resolving to a prank that would then be started with the argument
 * lost. A refusal is not an error: this returns `null` and the caller decides whether it is worth a log line, so
 * a zone trigger and a broken prank reference look identical here and differ up the stack.
 *
 * A second parser is the failure mode this exists to prevent: `boot()` asking "does this hook look like the fire
 * alarm?" would leave the prompt and the press agreeing by luck.
 */
export function prankIdForHook(hookRef: string | undefined | null): PrankId | null {
  if (typeof hookRef !== "string") return null;
  // Content writes a bare record id today; a trailing empty call is accepted so a `prank.foo()` spelling does
  // not become a silent no-prompt. Anything with an argument inside is refused by the name test below.
  const subject = hookRef.trim().replace(/\(\s*\)$/, "");
  return PRANK_ID_PATTERN.test(subject) ? (subject as PrankId) : null;
}

/**
 * What a prank record id looks like as a hook subject: a `prank.` prefix and two-or-more lower-case id segments.
 * Stricter than the brand (`ids.ts` allows `prank.${string}`) on purpose — this pattern decides what may be
 * *started*, and a loose brand is there to keep authored ids honest, not to excuse a malformed hook.
 */
const PRANK_ID_PATTERN = /^prank\.[a-z0-9]+(?:[._-][a-z0-9]+)*$/;

/**
 * **D-742**'s copy, in one line: `` `${requiredVerb} — ${displayName}` ``.
 *
 * Two strings in, one out, with no knowledge of records — that is the whole point of it being a function rather
 * than a template at the call site: the unit suite pins the shipped string (`E — Fire Alarm Pull Station`)
 * against this join, and `targeting.ts` can carry the authored halves without ever joining them.
 *
 * Both arguments are assumed present and non-blank, which is what **D-741**'s candidate set buys: a candidate
 * with no `requiredVerb` never reaches here (see {@link InteractionPromptSystem.scan}), and `displayName` is
 * required by `packages/content/json/schema/prop.schema.json`, so a prop whose name is blank is a content
 * validation bug, not something a prompt should paper over — per **D-742**, "the UI keeps no fallback wording of
 * its own", and neither does this.
 */
export function promptTextFor(verb: string, displayName: string): string {
  return `${verb}${INTERACTION_PROMPT_SEPARATOR}${displayName}`;
}

/**
 * Why there is no prompt on the tick the snapshot was taken — the diagnostic the sequence doc's verification
 * step asks for ("Confirm it via the interaction system's debug snapshot rather than a screenshot"), and the
 * thing a player-facing "nothing is usable here" state has to be reducible to.
 *
 * The three scan-blocked reasons mirror `targeting.ts`'s rejection tally, so a missing prompt reads the same in
 * both places: {@link InteractionBlockReason}'s `out_of_range` / `not_facing` are `Rejected.reason`'s
 * `far` / `notFacing`, and the rejected count in `targeting.ts` gives the per-reason counts.
 */
export type InteractionBlockReason =
  /** A prompt is active. */
  | "none"
  /** No player pose to measure from — no port, or the player has not spawned. */
  | "no_pose"
  /** The composition root offered no candidates at all. */
  | "no_candidates"
  /** Candidates exist, and every one of them failed the hook gate ({@link prankIdForHook} or the registry). */
  | "no_eligible_hook"
  /** The nearest hook-eligible prop is further than {@link INTERACT_REACH_M}. */
  | "out_of_range"
  /** The nearest hook-eligible prop is in range but behind the player's facing. */
  | "not_facing"
  /** A target was found and refused a prompt because it carries no promptable copy — defensive, and unreachable with content as authored. */
  | "no_copy";

/**
 * What an `interact` press on the last tick did.
 *
 * **D-743**'s second half — "an `interact` press with no active target is a no-op" — is a claim about a press
 * that produced *nothing*, which is invisible in a log line that only fires on success. So the press is recorded
 * whether or not it acted, with the reason it did not.
 */
export interface InteractSnapshot {
  /** A press was seen on the last tick. */
  pressed: boolean;
  /** The press was turned into a start request. */
  acted: boolean;
  /** Why the press did not act, or `null`. `no_target` is **D-743**'s no-op; `start_failed` is a throwing port. */
  skipped: "no_target" | "no_hook" | "no_start_port" | "no_identity" | "start_failed" | null;
  /** The target the press was aimed at — the one this system last published. */
  targetId: EntityId | null;
  /** What {@link prankIdForHook} resolved the target's hook to, when it resolved. */
  prankId: PrankId | null;
  /**
   * The target's `requiredVerb` — the **keycap** the chip is built from (D-742), reported so a debug line can
   * name the key a player is being asked to press. Since **D-768** this value is *not* forwarded to the executor
   * as `request.verb`, and nothing downstream compares it with a `definition.triggerVerb`.
   */
  verb: string | null;
  /**
   * The exact object handed the start port, kept so a test can pin **D-768**'s shape — `propId` and `position`,
   * and no `verb` key at all.
   */
  request: InteractionStartRequest | null;
  /** The executor's own refusal reason from a `PrankStartResult` (`cooldown`, `not_in_range`, `wrong_verb`…). */
  refusalReason: string | null;
}

/**
 * A plain-object view of the last tick — what the web host's debug HUD reads, and the unit suite asserts
 * against. No id is coerced and nothing is hidden: `targetId` is exactly the published one.
 */
export interface InteractionPromptSnapshot {
  /** The prop currently prompted, or `null`. */
  targetId: EntityId | null;
  /** Its current copy, or `null` — `""` never appears here; the empty state clears the prompt instead. */
  prompt: string | null;
  /** Why there is no prompt. */
  blocked: InteractionBlockReason;
  /**
   * Closest candidate the host offered, by horizontal distance, ignoring range, facing, and the hook gate —
   * `targeting.ts`'s diagnostic, and the prop to name when the answer to "why is nothing prompting?" is "the thing
   * beside the player is one this build cannot start". It is not the prompt's subject: that is
   * {@link InteractionPromptSnapshot.targetId}, and the two differ whenever a nearer prop was refused by a gate.
   */
  nearestTargetId: EntityId | null;
  /** The chosen target's distance when there is one, otherwise the nearest candidate's; `null` when nothing was scanned. */
  distanceM: number | null;
  /** The reach the scan applied — {@link INTERACT_REACH_M}, so a tuning change is visible in the HUD. */
  rangeM: number;
  /** The chosen or nearest target's facing cosine, or `null` when no facing vector was available. */
  facingDot: number | null;
  /**
   * Whether the facing clause actually ran on the last tick. A wired {@link InteractionPromptSystemOptions.facing}
   * is not enough: before pointer lock the port returns no vector, the clause is skipped, and a snapshot claiming
   * the clause was active would read as "the player is facing it and it still will not prompt".
   */
  facingActive: boolean;
  /** Candidates that passed the hook gate, and so were the ones the scan could pick from. */
  eligibleCount: number;
  /** Candidates the composition root offered. */
  candidateCount: number;
  /** The hook problem found on the last tick, or `null` — the *latest* one, not one per prop; the log has those. */
  hookReport: string | null;
  /** What the last `interact` press did. */
  interact: InteractSnapshot;
  /** The last start-port throw, or `null`. */
  lastStartError: string | null;
  /** The last port read that threw or returned junk, or `null`. */
  portError: string | null;
  /** Start requests made since construction — a second press on a one-shot prop would show up here. */
  startRequests: number;
  /** `interaction.prompted` payloads published since construction — **1**, not 60 a second, is the expectation. */
  promptsPublished: number;
}

/**
 * The last scan, kept between ticks: the target the press is aimed at, and the diagnostics the snapshot reports.
 *
 * It is one object reassigned per tick rather than a field per measurement so the per-frame work stays a couple
 * of writes; it is kept *between* ticks because the target the press must use is the one the prompt published,
 * not one re-scanned at press time — a prop moved or removed between the two must not be what gets started.
 */
interface ScanRecord {
  target: InteractionTarget | null;
  blocked: InteractionBlockReason;
  candidateCount: number;
  eligibleCount: number;
  nearestTargetId: EntityId | null;
  distanceM: number | null;
  facingDot: number | null;
  hookReport: string | null;
}

const EMPTY_SCAN: ScanRecord = {
  target: null,
  blocked: "no_candidates",
  candidateCount: 0,
  eligibleCount: 0,
  nearestTargetId: null,
  distanceM: null,
  facingDot: null,
  hookReport: null,
};

const EMPTY_INTERACT: InteractSnapshot = {
  pressed: false,
  acted: false,
  skipped: null,
  targetId: null,
  prankId: null,
  verb: null,
  request: null,
  refusalReason: null,
};

/**
 * The INT-001 prompt authority, shaped as a `FixedLoopSystem`.
 *
 * Register it in `apps/web/src/boot.ts`'s `loopSystems`; that file's own comment says "fixed-loop systems run
 * before the interpolator and the update-phase bus writers", and this writes to the bus, so that is the phase it
 * belongs in. It accepts the fixed-step delta and ignores it: reach, facing and copy come from content and pose,
 * and the publish cadence is change-driven rather than time-driven, so nothing here integrates over time. `name`
 * is what `FixedLoop` prints when it quarantines a system, so it names the feature rather than the class. No
 * call site registers it yet: `boot()` constructs no `PrankExecutor` (PRNK-002's step, and `SHIPPED_PRANKS` is
 * not exported by `@rbr2/content` yet either), so the registry and start ports have nothing real to bind to —
 * `docs/packets/INT-001.md` records the wiring half as deferred and carries the constructor call to paste.
 *
 * One tick is two things, in this order: scan and maybe publish, then consume the press. The order **is** the
 * **D-743** contract — a press acts on the target the prompt published *this* tick, so if a pose arrived or a prop
 * moved, the press follows the prompt the player is looking at. Reversed, a press could start a prank on a prop
 * whose prompt the player had already watched disappear.
 *
 * The per-candidate work allocates nothing: eligibility pushes onto a reused scratch array rather than building a
 * filtered list, and {@link chooseInteractionTarget} walks what it is given rather than sorting it (**D-741**'s
 * "not a sorted list"). What a tick does produce is the one target record the scan returns and — only when the
 * prompt changed — the one payload published.
 */
export class InteractionPromptSystem implements FixedLoopSystem {
  readonly name = "interaction-prompt";

  private readonly options: InteractionPromptSystemOptions;
  /** The payload last published, or `null` when nothing is on screen — the change-detection key. */
  private active: InteractionPromptedPayload | null = null;
  /** The target of the last scan, with the diagnostics the snapshot reports. */
  private lastScan: ScanRecord = EMPTY_SCAN;
  /** What the last tick's press did, or {@link EMPTY_INTERACT} when there was no press. */
  private lastInteract: InteractSnapshot = EMPTY_INTERACT;
  /** Whether the facing clause had a basis on the last tick — see {@link InteractionPromptSnapshot.facingActive}. */
  private facingApplied = false;
  /** Reused across ticks; cleared at the top of every scan. Never handed to a caller, only to the scan. */
  private readonly eligible: PrankInteractable[] = [];
  /** Prop ids already reported ineligible — **D-741**'s "logged once". */
  private readonly reported: Set<string> = new Set();
  private lastStartError: string | null = null;
  private portError: string | null = null;
  private startRequests = 0;
  private promptsPublished = 0;

  constructor(options: InteractionPromptSystemOptions) {
    this.options = options;
  }

  /**
   * Publish what the player can use, then act on the press — the two halves of **D-743** in one call, and the
   * only method the loop knows about.
   *
   * `deltaSeconds` is unused, deliberately; see the class note. Both halves swallow their own port failures into
   * the snapshot, so the loop should never be the one reporting this system.
   */
  tick(_deltaSeconds?: number): void {
    this.lastScan = this.scan();
    this.lastInteract = this.readPress() ? this.press(this.lastScan.target) : EMPTY_INTERACT;
  }

  /**
   * Answer "what should the prompt say right now", and publish if the answer differs from what is on screen.
   *
   * Three gates run in a fixed order, because each answers a different "why is there nothing" and the snapshot
   * reports the first one that fails:
   *
   * 1. **Pose** — no player position, no measurement ({@link InteractionBlockReason} `no_pose`).
   * 2. **Hook** — D-745's gate: the candidate's `hooks.on_interact` must resolve through {@link prankIdForHook}
   *    and {@link PrankRegistry.definition} must resolve it. This runs *before* the scan, not as part of it, so a
   *    locked locker further away cannot beat a usable fire alarm simply by being nearer — the scan only ever
   *    sees props this build can start, which is what makes **D-741**'s "exactly one prompt is active"
   *    unambiguous.
   * 3. **Reach and facing** — {@link chooseInteractionTarget}, i.e. **D-741**(b) and (c), with `far` and
   *    `notFacing` surfaced as the two block reasons.
   */
  private scan(): ScanRecord {
    const scan = this.evaluate();
    // Publish at most one payload per tick's verdict: a prompt when there is one, the empty state when the
    // prompt went away, and nothing at all when there was nothing on screen before and nothing now.
    // `packages/ui/src/hud-state.ts` re-stamps its 5000 ms TTL on every event, so re-asserting an unchanged
    // prompt every tick would pin the chip open and re-drive its entry animation at loop rate.
    if (scan.target === null) this.publishCleared();
    else this.publishIfChanged(payloadFor(this.options.entityId, scan.target));
    return scan;
  }

  /** The three gates, with no bus write — {@link scan} holds the cadence half. */
  private evaluate(): ScanRecord {
    // Re-decided every tick, and false until this tick's facing vector is in hand: the two early returns below
    // never reach the facing clause, so a stale `true` would report a gate that did not run.
    this.facingApplied = false;

    const pose = this.readPose();
    if (pose === null) return { ...EMPTY_SCAN, blocked: "no_pose" };

    const candidates = this.readCandidates();
    if (candidates.length === 0) return { ...EMPTY_SCAN, blocked: "no_candidates" };

    const facing = this.readFacing();
    const aim = facing === null ? undefined : { facing };
    this.facingApplied = aim !== undefined;

    // Gate 2, before any measurement: D-745's question, per candidate, once.
    const eligible = this.eligible;
    eligible.length = 0;
    let hookReport: string | null = null;
    for (const candidate of candidates) {
      const refusal = this.ineligibilityReason(candidate);
      if (refusal === null) eligible.push(candidate);
      else hookReport = this.reportOnce(candidate, refusal);
    }

    // The diagnostic scan covers everything the host offered, hook-eligible or not, and its readings are what
    // the snapshot reports: the interesting "why is there no prompt" is usually "the thing next to me is locked",
    // and printing only usable props would leave that case blank. It gets the same facing vector as the real scan —
    // not to filter by it, which `nearestInteractable` never does, but so the cosine printed beside a `not_facing`
    // refusal is a reading of the prop the player was standing next to.
    const nearest = nearestInteractable(candidates, pose, aim);
    const scan: ScanRecord = {
      target: null,
      blocked: "no_eligible_hook",
      candidateCount: candidates.length,
      eligibleCount: eligible.length,
      nearestTargetId: nearest === null ? null : nearest.interactable.id,
      distanceM: nearest === null ? null : nearest.distanceM,
      facingDot: nearest === null ? null : nearest.facingDot,
      hookReport,
    };
    if (eligible.length === 0) return scan;

    const target = chooseInteractionTarget(eligible, pose, aim);
    if (target !== null) {
      if (target.interactable.propId === undefined || !promptableCopy(target.interactable)) {
        return { ...scan, blocked: "no_copy" };
      }
      return {
        ...scan,
        target,
        blocked: "none",
        // The chosen target's readings join the row; the nearest-candidate identity stays put, so the overlay can
        // still print "prompting the alarm that is 1.3 m away, beside a locker 0.9 m away" from one scan.
        distanceM: target.distanceM,
        facingDot: target.facingDot,
      };
    }

    // Nothing usable survived gates (b) and (c). Which of the two refused is read off the nearest *eligible*
    // prop, so the reason describes something the player could have used; the reported distance stays the
    // nearest thing of any kind, which is what "0.4 m away and still nothing" is asking about.
    const closestEligible = nearestInteractable(eligible, pose, aim);
    const blocked: InteractionBlockReason =
      closestEligible === null ? "no_copy" : closestEligible.inRange ? "not_facing" : "out_of_range";
    return { ...scan, blocked };
  }

  /**
   * Why this candidate cannot be prompted right now, or `null` when it can — **D-745**'s gate, in the order a
   * diagnosis wants it: the host's own id first, then whether the hook names a prank at all, then whether this
   * build registers that prank.
   *
   * The first check exists because the payload's `targetId` has no other source: `Interactable.id` is required
   * by the port's type, so an empty string means a composition root filled the field from a mesh that had no id,
   * and prompting for it would publish an id nothing can resolve. The second and third split a content problem
   * (`zone.enter('zone.classroom_104')` was never a prank) from a build problem (`prank.locker_open` has no
   * `PrankDefinition` in this build yet) — eleven of the hallway pack's twelve interactables are one of those two,
   * and which of them it is decides whether the fix is in a prop record or in `SHIPPED_PRANKS`.
   */
  private ineligibilityReason(candidate: PrankInteractable): string | null {
    if (candidate.id.trim() === "") return "no placed entity id, so the prompt would carry an unusable targetId";
    const prankId = prankIdForHook(candidate.hookRef);
    // D-741's log line names the hook in its prefix, so these reasons say only what is wrong with it.
    if (prankId === null) return "resolves to no prank record";
    if (!this.canStart(prankId)) return "is not registered in this build";
    return null;
  }

  /**
   * **D-745**'s "the prompt offers an interaction only when `executor.definition(...)` resolves". No registry
   * port answers `false` — "I do not know what can start" is not "anything can start" — and a throwing registry
   * is reported through {@link InteractionPromptSnapshot.portError} rather than allowed to quarantine the system.
   */
  private canStart(prankId: PrankId): boolean {
    const registry = this.options.registry;
    if (registry === undefined) return false;
    try {
      return registry.definition(prankId) !== undefined;
    } catch (error) {
      this.portError = `registry.definition(${prankId}) threw: ${reasonOf(error)}`;
      return false;
    }
  }

  /**
   * Report a prop that cannot be prompted — once per prop, ever (**D-741**: the other eleven interactables "are
   * logged once … instead of being prompted").
   *
   * Keyed by record id, not entity id, because that is the thing an author can act on, and it is the same key
   * `targeting.ts` orders ties by ({@link recordKeyOf}). The message is still returned on later ticks so the
   * snapshot keeps showing why *this* tick had no prompt; only the log line is once-only. A host whose `warn`
   * throws must not cost the player their prompt, so the throw is recorded and swallowed.
   */
  private reportOnce(candidate: PrankInteractable, refusal: string): string {
    // D-741's shape: `interaction.hook_unavailable: <prop id> → <hook>`, with the reason after the arrow's target.
    const message = `interaction.hook_unavailable: ${recordKeyOf(candidate)} → ${describe(candidate.hookRef)} — ${refusal}`;
    const propKey = recordKeyOf(candidate);
    if (!this.reported.has(propKey)) {
      this.reported.add(propKey);
      try {
        this.options.warn?.(message);
      } catch {
        this.portError = "the warn port threw; hook-unavailable reports are being dropped";
      }
    }
    return message;
  }

  /**
   * The capsule's ground position, or `null` for "no player to measure from": no port, `null`, or a non-finite
   * vector. That is `no_pose` rather than an error — a host that has not spawned the player is mid-boot, not
   * broken — but a `NaN` from a half-initialised transform is a bug, and is recorded in `portError`, because it
   * would otherwise read as "every prop is out of range" and send someone looking for a prop too far away.
   */
  private readPose(): Vector3 | null {
    const player = this.options.player;
    if (player === undefined) return null;
    let pose: Vector3 | null | undefined;
    try {
      pose = player.position();
    } catch (error) {
      this.portError = `player.position threw: ${reasonOf(error)}`;
      return null;
    }
    if (pose === null || pose === undefined) return null;
    if (!finiteVector(pose)) {
      this.portError = "player.position returned a non-finite vector";
      return null;
    }
    return pose;
  }

  /**
   * The facing vector, or `null` for "no basis", which switches **D-741**(c) off — `TargetingOptions.facing`
   * covers why refusing every candidate would be a worse answer than a headless harness with no camera.
   *
   * Nothing here normalises, and nothing needs to: `facingCosine` in `targeting.ts` divides by the vector's own
   * length, so a host handing over `(0, 0, -2)` measures the same as one handing over `(0, 0, -1)`.
   */
  private readFacing(): Vector3 | null {
    const port = this.options.facing;
    if (port === undefined) return null;
    let facing: Vector3 | null | undefined;
    try {
      facing = port.facing();
    } catch (error) {
      this.portError = `the facing port threw: ${reasonOf(error)}`;
      return null;
    }
    if (facing === null || facing === undefined) return null;
    if (!finiteVector(facing)) {
      this.portError = "the facing port returned a non-finite vector";
      return null;
    }
    return facing;
  }

  /**
   * The candidate list. A port that returns nothing returns an empty list rather than `undefined`, because the
   * scan's cost is a `for` loop over whatever it gets and an empty loop is a free "no prompt this tick".
   */
  private readCandidates(): readonly PrankInteractable[] {
    const port = this.options.interactables;
    if (port === undefined) return NO_CANDIDATES;
    try {
      const candidates = port();
      return candidates === null || candidates === undefined ? NO_CANDIDATES : candidates;
    } catch (error) {
      this.portError = `the interactables port threw: ${reasonOf(error)}`;
      return NO_CANDIDATES;
    }
  }

  /**
   * Whether `interact` went down on this tick. Only an edge counts — see {@link InteractionPromptInputPort} for
   * why `active` would reintroduce **D-740**'s repeat-fire defect — and a port that throws reads as "no press"
   * rather than as a lost system.
   */
  private readPress(): boolean {
    const input = this.options.input;
    if (input === undefined) return false;
    try {
      return input.pressed(INTERACTION_PROMPT_ACTION) === true;
    } catch (error) {
      this.portError = `the input port threw: ${reasonOf(error)}`;
      return false;
    }
  }

  /**
   * Publish a new prompt only if it is not the one already on screen — the change-only cadence the header argues
   * for. The key is the pair a consumer can see (`targetId`, `prompt`), so a prop that keeps its id and changes
   * its `displayName` mid-stance re-publishes rather than leaving stale copy up.
   */
  private publishIfChanged(payload: InteractionPromptedPayload): void {
    const active = this.active;
    if (active !== null && active.targetId === payload.targetId && active.prompt === payload.prompt) return;
    this.publish(payload);
  }

  /**
   * The player walked away, turned their back, or the prop became unusable: emit the **empty state** once,
   * against the prop being left, and then nothing until a prompt appears.
   *
   * This is the workaround **CR-4-1** (`docs/ws4/02_change_requests.md`) exists to retire: the event map has no
   * `interaction.cleared`, so `docs/ws4/01_sequence.md`'s "re-emits the empty state on leaving" can only be
   * honoured by reusing `interaction.prompted` with `prompt: ""`. The ids of the prop being left ride along — the
   * HUD cannot otherwise tell "clear the fire-alarm chip" from "clear whatever is up" — and the payload's four
   * fields are unchanged, so this is not a hidden event-map change.
   */
  private publishCleared(): void {
    const left = this.active;
    if (left === null) return;
    this.publish({ entityId: left.entityId, targetId: left.targetId, contentId: left.contentId, prompt: "" });
  }

  /**
   * The one writer of the published-prompt record and the one place a payload leaves this system — which is what
   * makes "nothing else in the app may publish `interaction.prompted`" checkable from one method.
   *
   * `active` is set before the sinks run, so a sink that throws cannot make the next tick re-send the same
   * prompt: a retry that turned into a per-tick re-assert is exactly what the HUD's TTL cannot survive, and the
   * failure is already recorded in `portError`.
   */
  private publish(payload: InteractionPromptedPayload): void {
    this.active = payload.prompt === "" ? null : payload;
    this.promptsPublished += 1;
    const bus = this.options.bus;
    if (bus !== undefined) {
      try {
        bus.emit("interaction.prompted", payload);
      } catch (error) {
        this.portError = `bus.emit("interaction.prompted") failed: ${reasonOf(error)}`;
      }
    }
    const sink = this.options.publish;
    if (sink !== undefined) {
      try {
        sink(payload);
      } catch (error) {
        this.portError = `the publish sink threw: ${reasonOf(error)}`;
      }
    }
  }

  /**
   * An `interact` press, resolved into one sentence: with an active target, hand the prop's record id and
   * placement to the start port; with none, do nothing at all — and not "the nearest prop regardless of facing",
   * which is what **D-743**'s second half is warning against. The target is the one published this tick, never
   * one re-scanned here: a prop that moved or was removed since the prompt went up must not be what starts.
   *
   * The request carries **no verb** — **D-768**. {@link InteractSnapshot.verb} still reports the target's keycap
   * because that is what a keycap is for, but a keycap is not a verb in 04:48's vocabulary, and handing it over
   * as `request.verb` is what made the shipped fire alarm answer `wrong_verb`. The executor's guard is correct;
   * this call site was the liar.
   *
   * Nothing is pre-checked. The reach and facing gates already decided the target, and the executor's own gates
   * (`cooldown`, `wrong_verb`, `not_in_range`, `already_active`, `zone_not_allowed`) are the only authority for
   * whether the prank may run — **D-745**'s "the cooldown is enforced in exactly one place". So a refusal is not
   * retried, not shortened, and not second-guessed: its `PrankRefusal` name is recorded, and `acted` stays true,
   * because the press did produce the request the contract asked for.
   */
  private press(target: InteractionTarget | null): InteractSnapshot {
    const candidate = target?.interactable;
    const base: InteractSnapshot = {
      pressed: true,
      acted: false,
      skipped: null,
      targetId: candidate === undefined ? null : (candidate.id as EntityId),
      prankId: candidate === undefined ? null : prankIdForHook(candidate.hookRef),
      verb: candidate === undefined ? null : (candidate.requiredVerb ?? null),
      request: null,
      refusalReason: null,
    };
    // D-743's no-op, and the only path a press with nothing to act on may take.
    if (target === null || candidate === undefined) return { ...base, skipped: "no_target" };
    if (candidate.propId === undefined || candidate.propId.trim() === "") return { ...base, skipped: "no_identity" };
    const prankId = base.prankId;
    if (prankId === null) return { ...base, skipped: "no_hook" };
    const port = this.options.startPrank;
    if (port === undefined) return { ...base, skipped: "no_start_port" };

    // **D-768**: `propId` and `position`, and nothing else. `candidate.requiredVerb` is a keycap from
    // `prop.schema.json`'s enum; `PrankStartRequest.verb` belongs to a caller that resolved *input* into a verb,
    // and the executor refuses a supplied verb that disagrees with `definition.triggerVerb`
    // (`pranks/executor.ts:365-369`) — which is how the shipped alarm, keycap `E` against verb `pull`, came back
    // as `wrong_verb` (`PACKETS.md` F-1). The keycap stays where it is read: {@link InteractSnapshot.verb} and
    // the prompt copy.
    const request: InteractionStartRequest = {
      propId: candidate.propId as PropId,
      position: candidate.position,
    };
    this.startRequests += 1;
    try {
      const result: PrankStartResult | undefined = port.start(prankId, request) as PrankStartResult | undefined;
      return {
        ...base,
        acted: true,
        request,
        refusalReason: result === undefined || result.ok ? null : result.refusal,
      };
    } catch (error) {
      // A host whose start port throws is reported, not retried and not turned into a refusal we invented; the
      // loop must not find out about it, because a quarantined prompt system means no pranks at all.
      this.lastStartError = `start(${prankId}, ${request.propId}) threw: ${reasonOf(error)}`;
      // `start_failed` rather than `null`: the press was consumed by a port that threw, which a host reading the
      // snapshot must be able to tell apart from **D-743**'s "there was no target to act on".
      return { ...base, request, skipped: "start_failed" };
    }
  }

  /**
   * The last tick, as data — the packet's verification path ("Confirm it via the interaction system's debug
   * snapshot rather than a screenshot"), and the input the shell's `interact:` overlay segment will print once
   * `boot()` constructs this system (the wiring half of INT-001 — `docs/packets/INT-001.md`, deviations).
   *
   * Read-only and cheap: nothing is recomputed, and no ids are re-derived, so what this prints is what was
   * published. `targetId`/`prompt` come from the published record rather than the scan target, so on the tick a
   * prompt is cleared they report the cleared state instead of a target the player can no longer act on.
   */
  snapshot(): InteractionPromptSnapshot {
    const scan = this.lastScan;
    const active = this.active;
    return {
      targetId: active === null ? null : active.targetId,
      prompt: active === null ? null : active.prompt,
      blocked: scan.blocked,
      nearestTargetId: scan.nearestTargetId,
      distanceM: scan.distanceM,
      rangeM: INTERACT_REACH_M,
      facingDot: scan.facingDot,
      facingActive: this.facingApplied,
      eligibleCount: scan.eligibleCount,
      candidateCount: scan.candidateCount,
      hookReport: scan.hookReport,
      interact: this.lastInteract,
      lastStartError: this.lastStartError,
      portError: this.portError,
      startRequests: this.startRequests,
      promptsPublished: this.promptsPublished,
    };
  }
}

/** The empty candidate list, so a missing port does not allocate one per tick. */
const NO_CANDIDATES: readonly PrankInteractable[] = [];

/**
 * The key a prop is reported under: its record id, falling back to its entity id — the same rule
 * `recordIdOf` in `targeting.ts` uses to break distance ties, so the id in a log line and the id that decided a
 * tie are never two different things. Reported per prop rather than per entity because six locker doors sharing
 * `prop.locker.bank_*` are one authoring problem, not six.
 */
function recordKeyOf(candidate: PrankInteractable): string {
  return candidate.propId ?? candidate.id;
}

/**
 * Whether this candidate can carry **D-742**'s copy at all. Both halves are required — a prompt of `"E — "` or
 * `" — Fire Alarm Pull Station"` would be a visible copy bug on screen, and per D-742 neither the UI nor this
 * system keeps fallback wording to paper over it. In practice unreachable with the shipped records: `displayName`
 * is required by `prop.schema.json` and every shipped `requiredVerb` is `"E"`.
 */
function promptableCopy(candidate: PrankInteractable): boolean {
  return (
    typeof candidate.displayName === "string" &&
    candidate.displayName.trim() !== "" &&
    typeof candidate.requiredVerb === "string" &&
    candidate.requiredVerb.trim() !== ""
  );
}

/**
 * The payload for a chosen target — **D-742**'s four fields, in the order the event map declares them.
 *
 * `contentId` falls back to the entity id when a candidate arrived without a record id, which is `targeting.ts`'s
 * own tie-break fallback and is safe because this build's every interactable is a prop record; a future NPC or
 * zone-feature candidate would need its own rule here, and that is a content-model question, not a prompt
 * decision. The casts are the port's contract: `id` is a placed entity id and `propId` a `prop.*` record id, and
 * the brands are template literals over `string`, so a candidate built from a record the validator rejected is
 * the only way these could be wrong.
 */
function payloadFor(entityId: EntityId, target: InteractionTarget): InteractionPromptedPayload {
  const candidate = target.interactable;
  return {
    entityId,
    targetId: candidate.id as EntityId,
    contentId: (candidate.propId ?? candidate.id) as ContentId,
    prompt: promptTextFor(candidate.requiredVerb ?? "", candidate.displayName),
  };
}

/** All three components finite — the check that separates "no player yet" from "half-initialised transform". */
function finiteVector(vector: Vector3): boolean {
  return Number.isFinite(vector.x) && Number.isFinite(vector.y) && Number.isFinite(vector.z);
}

/** A hook value as it should read in a log line, including the case where there is no hook at all. */
function describe(value: string | undefined): string {
  return typeof value === "string" ? `"${value}"` : value === undefined ? "(absent)" : String(value);
}

/** Whatever a port threw, as one line — the port-error channel is a string, not an exception. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Build the prompt system. Exported alongside the class so `boot()` never has to reach for `new` and a test can
 * read as intent ("a prompt system with a fire alarm in front of me") rather than as construction.
 */
export function createInteractionPromptSystem(
  options: InteractionPromptSystemOptions,
): InteractionPromptSystem {
  return new InteractionPromptSystem(options);
}
