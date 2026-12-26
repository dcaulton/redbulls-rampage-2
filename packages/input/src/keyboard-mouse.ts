/**
 * `KeyboardMouseInput` — the second real implementation of `IInput` (`INP-001`).
 *
 * `packages/testing/src/mock-input.ts` is the semantics reference. This class exists so the browser produces
 * the action state those tests already script, and where the two could disagree `MockInput` is right and this
 * file changes (`docs/packets/INP-001.md`). That is why edge detection here is the same retire-at-`beginTick`
 * algorithm rather than a `justPressed` set, and why `test/input-action-parity.test.ts` drives one scripted
 * sequence through both implementations and compares the `held`/`pressed`/`released` traces tick for tick.
 *
 * Three rules shape the file:
 *
 *   - **Actions out, keys in.** Handlers consult `./bindings` and write `InputAction` values. Nothing above
 *     the adapter ever learns that `KeyW` exists (07 "Input abstraction": "game systems consume actions,
 *     not raw keys").
 *   - **State changes only inside a listener or at a tick boundary**, and the DOM is touched only through
 *     `./event-source`'s duck-typed readers. That is what lets the listeners live on any `EventTarget` —
     * `window` in the browser, a bare `new EventTarget()` in a node test — and what keeps `window` and
 *     `document` out of module scope, where they would break the `node` vitest project at import time.
 *   - **The adapter never attaches itself.** `apps/web` owns lifecycle (`packages/shared/src/input.ts:80`),
 *     so construction is inert and both `attach()` and `detach()` are idempotent.
 *
 * The wheel is not an action (D-737): `ActionValueMap` has no `zoom` key and this packet may not add one, so
 * wheel motion leaves through {@link KeyboardMouseInput.wheelDelta} — a concrete-class accessor `PLY-003`
 * reads through an `instanceof` narrow — and `look` is a *sampled* action whose value is pointer translation,
 * not the state of the button that gates it.
 */

import {
  ALL_INPUT_ACTIONS,
  type ActionValue,
  type InputAction,
  type IInput,
  type Vector3,
} from "@rbr2/shared";
import {
  DEFAULT_BINDINGS,
  isSampledAction,
  resolveBindings,
  sourceKey,
  type InputBindingKind,
  type InputBindings,
  type ResolvedBindings,
} from "./bindings";
import {
  bindEventListeners,
  defaultEventTarget,
  isDocumentPointerLocked,
  isTextEntryTarget,
  mouseButtonCode,
  normalizeWheelDelta,
  pointerTranslation,
  preventEventDefault,
  readAutoRepeat,
  readClientPoint,
  readCode,
  readModifierChord,
  readPointerLockState,
  readTarget,
  unbindEventListeners,
  type EventListenerSpec,
  type EventListenerTarget,
  type WheelDeltaSample,
} from "./event-source";

/** See `./event-source` for what the three numbers mean and why they are not an `InputAction`. */
export type { WheelDeltaSample } from "./event-source";

/** Options for {@link KeyboardMouseInput} / {@link createKeyboardMouseInput}. */
export interface KeyboardMouseInputOptions {
  /**
   * The binding table; {@link DEFAULT_BINDINGS} when omitted.
   *
   * Pass a copy with entries removed to build a reduced-layout rig: an action the table omits stays unbound
   * and reports inactive, and a vector whose sources are missing reads as a zero vector rather than throwing.
   * Nothing is invented to fill a gap.
   */
  readonly bindings?: InputBindings;
  /**
   * The target {@link KeyboardMouseInput.attach} listens on when it is called with no argument. When absent,
   * `attach()` resolves `window`, then `document`, then nothing through the guarded accessor — a headless
   * host with neither passes a target of its own, because an adapter that hears nothing is worse than one
   * that is politely unattached.
   */
  readonly target?: EventListenerTarget;
  /**
   * Whether keys this table binds have their default cancelled. `true` by default — the packet's rule is
   * "bound keys only", and this flag is what makes it a rule rather than a coincidence. Text-entry targets
   * are checked before this is consulted, so a focused `#dev-time-input` still types.
   */
  readonly preventKeyDefaults?: boolean;
  /**
   * Whether the wheel's default scroll is cancelled. `true` by default: the wheel's only consumer is camera
   * distance (D-730), and a wheel that zooms *and* scrolls the page is a bug. A host that wants the page to
   * keep scrolling passes `false`.
   */
  readonly preventWheelScroll?: boolean;
}

/** What one action's published value looks like inside this file before `value()` re-splits the types. */
type PublishedValue = boolean | Vector3;

/** Counts and flags worth exposing to `apps/web`'s debug overlay and boot teardown test. */
export interface KeyboardInputStats {
  readonly attached: boolean;
  /** Live `EventListenerSpec`s — nonzero only between `attach()` and `detach()`. */
  readonly listeners: number;
  /** How many times {@link KeyboardMouseInput.beginTick} has run: the boot test's once-per-fixed-tick count. */
  readonly ticks: number;
  readonly boundActions: number;
  readonly boundSources: number;
  /** Physical controls currently down. */
  readonly activeSources: number;
  readonly pointerLocked: boolean;
  /** Bound keydowns the adapter acted on — the overlay's proof that a keystroke reached the action layer. */
  readonly boundKeyEvents: number;
  /** Keydowns whose code the table does not bind: ignored here, and their default survived untouched. */
  readonly unboundKeyEvents: number;
  /** Keystrokes swallowed by the text-entry guard — the count behind "the dev overlay can be typed into". */
  readonly textEntryIgnores: number;
  /** Chords with a system modifier, passed through with both their default and their action suppressed. */
  readonly chordPassThroughs: number;
  /** Auto-repeat keydowns discarded rather than read as fresh presses. */
  readonly autoRepeatIgnored: number;
  /** Successful `preventDefault` calls, keydown and keyup together. */
  readonly preventDefaults: number;
  /** Wheel events folded into {@link KeyboardMouseInput.wheelDelta} since construction. */
  readonly wheelEvents: number;
  readonly pointerLockChanges: number;
  /** Focus losses handled — the count behind "a held key did not survive an alt-tab". */
  readonly focusLosses: number;
}

const ZERO: Vector3 = { x: 0, y: 0, z: 0 };

/**
 * The modifiers whose browser shortcuts must survive a bound key.
 *
 * `S` moves the player backwards and `Ctrl+S` saves the page; `Q` is unbound and `Ctrl+Q` quits the browser.
 * Cancelling the default of a key *while a system modifier is down* steals the shortcut, and nothing in the
 * action set is worth that. `Shift` is absent from this list on purpose: it is the one modifier games use
 * (and since CR-5-1 this table binds `ShiftLeft` to `run` — before it, to the unread `vault`), and
 * `Shift`+letter is almost never a reserved shortcut.
 */
const SYSTEM_MODIFIERS: readonly string[] = ["ControlLeft", "MetaLeft", "AltLeft"];

const chordIsSystemReserved = (chord: readonly string[] | null): boolean =>
  chord !== null && chord.some((modifier) => SYSTEM_MODIFIERS.includes(modifier));

const isVector = (value: PublishedValue): value is Vector3 => typeof value !== "boolean";

/**
 * Whether a published value counts as "engaged" — the single question every edge query asks.
 *
 * A vector is engaged when any component is nonzero, which is exactly `MockInput.held` for `move`/`look`
 * (`packages/testing/src/mock-input.ts:70-76`). Absent means inactive, which is what lets an action that no
 * control is bound to and an action nobody pressed share one representation.
 */
const isEngaged = (value: PublishedValue | undefined): boolean => {
  if (value === undefined) return false;
  return isVector(value) ? value.x !== 0 || value.y !== 0 || value.z !== 0 : value;
};

/**
 * Keyboard and mouse → canonical action state.
 *
 * Inert until {@link KeyboardMouseInput.attach}. Both lifecycle calls are idempotent, so a boot path that
 * never attached can still dispose cleanly, and a boot that re-attaches after GPU-device-loss recovery cannot
 * end up with two listeners hearing one keystroke (which would read as a double jump).
 */
export class KeyboardMouseInput implements IInput {
  private readonly resolved: ResolvedBindings;
  private readonly preventKeyDefaults: boolean;
  private readonly preventWheelScroll: boolean;
  private readonly fallbackTarget: EventListenerTarget | null;
  /**
   * The mouse buttons whose down-state opens `look`'s orbit gate, as {@link sourceKey}s.
   *
   * Read from the table rather than hardcoded to "left": D-402/D-403 let the mouse mean the camera and
   * nothing else, so which button orbits is a binding question, and a table that binds `look` to nothing
   * must leave the mouse inert.
   */
  private readonly orbitSources: readonly string[];

  /**
   * The physical controls currently down, keyed by {@link sourceKey}.
   *
   * Deliberately the *source* set and not an action set: `move` is one action with eight controls behind it,
   * so "is `move` held" cannot tell `W` from `W`+`D`. Every analogue value this adapter reports is summed
   * from here by {@link ResolvedBindings.vectorFor}.
   */
  private readonly active = new Set<string>();
  /** Codes whose keydown default this adapter cancelled, so the matching keyup cancels its own too. */
  private readonly cancelledCodes = new Set<string>();

  /** Values as of the last {@link beginTick} — the `previous` half of every edge query. */
  private readonly previous: Partial<Record<InputAction, PublishedValue>> = {};
  /** Values as they stand right now — the `current` half, and what `value()` answers from. */
  private readonly current: Partial<Record<InputAction, PublishedValue>> = {};

  /** Pointer translation gathered since the last {@link beginTick}, in CSS pixels. */
  private lookX = 0;
  private lookY = 0;
  /** Wheel motion gathered since the last {@link beginTick}, in CSS pixels. */
  private wheelX = 0;
  private wheelY = 0;
  private wheelZ = 0;

  /** Unlocked-drag anchor — the previous `clientX/Y`, or `null` until a drag or a lock starts one. */
  private lastClient: { readonly x: number; readonly y: number } | null = null;
  private pointerLocked = false;
  private ticks = 0;

  /**
   * The counters behind {@link KeyboardInputStats}.
   *
   * These exist because every guard in `handleKeyDown` is a decision to do nothing, and "nothing happened"
   * is indistinguishable from "the listener never fired" on a debug overlay. A row of zeros is also how a
   * binding regression shows up in a screenshot: `unboundKeyEvents` climbing while `boundKeyEvents` sits
   * still means the table lost keys, not that the player stopped playing.
   */
  private boundKeyEvents = 0;
  private unboundKeyEvents = 0;
  private textEntryIgnores = 0;
  private chordPassThroughs = 0;
  private autoRepeatIgnored = 0;
  private preventDefaults = 0;
  private wheelEvents = 0;
  private pointerLockChanges = 0;
  private focusLosses = 0;

  private target: EventListenerTarget | null = null;
  private specs: EventListenerSpec[] = [];

  constructor(options: KeyboardMouseInputOptions = {}) {
    this.resolved = resolveBindings(options.bindings ?? DEFAULT_BINDINGS);
    this.preventKeyDefaults = options.preventKeyDefaults ?? true;
    this.preventWheelScroll = options.preventWheelScroll ?? true;
    this.fallbackTarget = options.target ?? null;
    this.orbitSources = this.resolved
      .sourcesFor("look")
      .filter((source) => source.kind === "mouseButton")
      .map((source) => sourceKey("mouseButton", source.code));
  }

  // --- IInput ---------------------------------------------------------------------------------------

  /**
   * Open a simulation tick.
   *
   * `previous` becomes what `current` was — the whole of the edge algorithm, and the same one
   * `packages/testing/src/mock-input.ts:54-60` runs. It is not a `justPressed` set because the fixed loop's
   * spiral-of-death guard can run several ticks for one frame: a set cleared by the first tick makes the
   * press invisible to the rest and the hold invisible after one. Here a press survives every tick it is held
   * for, and `pressed()` fires on exactly the first of them.
   *
   * Then the two per-tick accumulators restart. `look` and the wheel are defined as "since the last
   * `beginTick()`" (`docs/packets/INP-001.md`), so after the retire above has carried them into `previous`,
   * an action nobody moved since that boundary reads inactive rather than last tick's motion twice.
   */
  beginTick(): void {
    this.ticks += 1;
    for (const action of ALL_INPUT_ACTIONS) this.previous[action] = this.current[action];
    delete this.current["look"];
    this.lookX = 0;
    this.lookY = 0;
    this.wheelX = 0;
    this.wheelY = 0;
    this.wheelZ = 0;
  }

  /**
   * The action's current value: `false` or a zero vector when inactive, including for every action the table
   * leaves unbound. Never `undefined` — `ActionValueMap` has no room for it, and "no key is bound to this"
   * and "nobody pressed it" must not be the same answer.
   *
   * The casts are the same ones `MockInput.value` uses: this file's internal map is heterogeneous, while the
   * contract's map is per-action. The table plus {@link publish} is what maintains the shape — the cast
   * states a rule the code already enforces rather than papering over one it does not.
   */
  value<A extends InputAction>(action: A): ActionValue<A> {
    // The annotation is not decoration: with a generic key, `this.current[action]` is a deferred indexed
    // access, and a deferred type does not narrow through `isVector` — the spread below then reads as
    // "spreading a boolean". Naming the type resolves it to the union the guard can actually split.
    const value: PublishedValue | undefined = this.current[action];
    if (value === undefined) return (this.analogue(action) ? { ...ZERO } : false) as ActionValue<A>;
    // A copy, always: `Vector3` is mutable and a consumer that normalised the vector it was handed would
    // otherwise rewrite the adapter's own held state.
    return (isVector(value) ? { ...value } : value) as ActionValue<A>;
  }

  held(action: InputAction): boolean {
    return isEngaged(this.current[action]);
  }

  /** True only on the tick the action became active. */
  pressed(action: InputAction): boolean {
    return isEngaged(this.current[action]) && !isEngaged(this.previous[action]);
  }

  /** True only on the tick the action became inactive; survives exactly one boundary. */
  released(action: InputAction): boolean {
    return !isEngaged(this.current[action]) && isEngaged(this.previous[action]);
  }

  /**
   * Start listening.
   *
   * With an argument, that is the target; with none, the target previously attached to, then the one given
   * at construction, then the guarded `window`/`document` lookup, then nothing. A host with no DOM gets a
   * silent no-op rather than a throw, because a headless boot must still construct and dispose this thing.
   *
   * Attaching to a different target moves the listeners, and anything held while the adapter was not
   * listening is released rather than trusted: a key that went up while nobody was watching is not allowed
   * to come back down.
   */
  attach(target?: EventListenerTarget): void {
    const next = target ?? this.target ?? this.fallbackTarget ?? defaultEventTarget();
    if (next === null) return;
    if (this.target === next && this.specs.length > 0) return;
    this.teardownListeners();
    this.releaseAll();
    this.lastClient = null;
    this.pointerLocked = isDocumentPointerLocked();
    this.target = next;
    this.specs = bindEventListeners(next, this.listenerSpecs());
  }

  /**
   * Stop listening and drop what is held, through the same publish path a keyup uses.
   *
   * Idempotent: detaching an adapter that never attached changes nothing. Held controls are released rather
   * than remembered so an action this detaches still reports `released()` once — a player who alt-tabs with
   * `W` down must not come back to a character running into a wall.
   */
  detach(): void {
    this.teardownListeners();
    this.releaseAll();
    this.lastClient = null;
    this.pointerLocked = false;
  }

  // --- beyond `IInput` ------------------------------------------------------------------------------

  /**
   * Wheel motion since the last {@link beginTick}, in CSS pixels, sign preserved — the wheel's only route
   * out of this package (D-737 keeps it off the action set, so `MockInput` grows no `zoom` key and no game
   * system's double changes).
   *
   * Already normalised across `deltaMode` by `./event-source`; deliberately unscaled and unclamped, because
   * what a notch is worth is `PLY-003`'s camera preset, not the input layer's.
   */
  wheelDelta(): WheelDeltaSample {
    return { x: this.wheelX, y: this.wheelY, z: this.wheelZ };
  }

  /**
   * Release every physical control this adapter believes is down.
   *
   * Public because a host that loses focus to a modal, a device-loss rebuild, or a pause overlay wants to
   * call it directly. Actions this releases become `released()` on the next boundary, exactly as if the
   * player had lifted the keys.
   */
  releaseAll(): void {
    const affected = new Set<InputAction>();
    for (const key of this.active) {
      for (const action of this.resolved.actionsFor(key)) affected.add(action);
    }
    this.active.clear();
    this.cancelledCodes.clear();
    for (const action of affected) this.publish(action);
  }

  isAttached(): boolean {
    return this.specs.length > 0;
  }

  /** The resolved table — so the boot overlay's `N actions / N sources` reads the live table, not a literal. */
  get bindings(): ResolvedBindings {
    return this.resolved;
  }

  get stats(): KeyboardInputStats {
    return {
      attached: this.isAttached(),
      listeners: this.specs.length,
      ticks: this.ticks,
      boundActions: this.resolved.boundActionCount,
      boundSources: this.resolved.sourceCount,
      activeSources: this.active.size,
      pointerLocked: this.pointerLocked,
      boundKeyEvents: this.boundKeyEvents,
      unboundKeyEvents: this.unboundKeyEvents,
      textEntryIgnores: this.textEntryIgnores,
      chordPassThroughs: this.chordPassThroughs,
      autoRepeatIgnored: this.autoRepeatIgnored,
      preventDefaults: this.preventDefaults,
      wheelEvents: this.wheelEvents,
      pointerLockChanges: this.pointerLockChanges,
      focusLosses: this.focusLosses,
    };
  }

  // --- internals ------------------------------------------------------------------------------------

  /** Whether an action's value is a vector rather than a level — the zero `value()` owes when unbound. */
  private analogue(action: InputAction): boolean {
    return isSampledAction(action) || this.resolved.isVectorial(action);
  }

  /**
   * Re-derive one action from the controls that are down and make it the current value.
   *
   * This is the only place action state is written, which is what makes the vector and boolean cases share
   * the retire-based edges: a derived boolean writes `true` while any of its sources is down, and a vector
   * writes the sum or nothing. Inactive is *absent*, not `false` or a zero vector, so the retire at
   * {@link beginTick} carries one representation forward and {@link isEngaged} answers every query.
   */
  private publish(action: InputAction): void {
    // A sampled action's value is pointer data, published by the move handler; the button that gates it is
    // deliberately invisible to the action set (D-403: the mouse means the camera, not a named action).
    if (isSampledAction(action)) return;
    if (this.resolved.isVectorial(action)) {
      const vector = this.resolved.vectorFor(action, this.active) ?? ZERO;
      if (isEngaged(vector)) this.current[action] = { ...vector };
      else delete this.current[action];
      return;
    }
    const down = this.resolved
      .sourcesFor(action)
      .some((source) => this.active.has(sourceKey(source.kind, source.code)));
    if (down) this.current[action] = true;
    else delete this.current[action];
  }

  /** Refresh every action one physical control contributes to, after that control changed state. */
  private syncSources(code: string, kind: InputBindingKind): void {
    for (const action of this.resolved.actionsFor(sourceKey(kind, code))) this.publish(action);
  }

  private handleKeyDown(event: Event): void {
    // First, before the table is consulted: a focused `#dev-time-input` or a chat box owns the keyboard
    // (07:86), and this guard runs no matter how the event reached the adapter.
    if (isTextEntryTarget(readTarget(event))) {
      this.textEntryIgnores += 1;
      return;
    }
    const code = readCode(event);
    if (code === "") return;
    const key = sourceKey("key", code);
    // An unbound key is not the adapter's business — no state, and above all no `preventDefault`, which is
    // the packet's rule: F11, F12 + Ctrl + R must survive a page full of bound keys.
    if (this.resolved.actionsFor(key).length === 0) {
      this.unboundKeyEvents += 1;
      return;
    }
    // A bound key pressed *with* a system modifier is the browser's, not the game's: `Ctrl+S` saves and
    // `Alt+D` is the URL bar. Both the cancel and the action are suppressed, so `S` does not walk backwards
    // on the way to a save dialog. `Shift` is excluded from this test in `SYSTEM_MODIFIERS` because it is a
    // gameplay modifier here (since CR-5-1, `ShiftLeft` is `run`).
    if (chordIsSystemReserved(readModifierChord(event))) {
      this.chordPassThroughs += 1;
      return;
    }
    if (this.preventKeyDefaults && preventEventDefault(event)) {
      this.preventDefaults += 1;
      this.cancelledCodes.add(code);
    }
    // Auto-repeat is not a fresh press, and must not re-publish: the value is already held, so re-publishing
    // would be harmless today and quietly wrong the moment an edge were derived here instead of at a boundary.
    if (readAutoRepeat(event)) {
      this.autoRepeatIgnored += 1;
      return;
    }
    if (this.active.has(key)) return;
    this.boundKeyEvents += 1;
    this.active.add(key);
    this.syncSources(code, "key");
  }

  private handleKeyUp(event: Event): void {
    // No text-entry guard here, deliberately: the guard protects *activation*, and swallowing a release is
    // how a key gets stuck. A player who holds `W`, clicks into the dev overlay, and lets go must still end up
    // with `move` released — and for a key this adapter never activated, `active.delete` below returns false
    // and nothing is published, so the asymmetry costs nothing.
    const code = readCode(event);
    if (code === "") return;
    if (this.cancelledCodes.has(code)) {
      this.cancelledCodes.delete(code);
      // A key whose keydown default was cancelled has its keyup default cancelled too: Space's default fires
      // on key *up*, so a half-suppressed pair lets a jump also click the button underneath.
      if (this.preventKeyDefaults && preventEventDefault(event)) this.preventDefaults += 1;
    }
    if (!this.active.delete(sourceKey("key", code))) return;
    this.syncSources(code, "key");
  }

  private handleMouseDown(event: Event): void {
    const code = mouseButtonCode(event);
    if (code === null) return;
    const key = sourceKey("mouseButton", code);
    // An unbound button is neither the camera's nor anybody else's: the page keeps its own mouse behaviour.
    if (this.resolved.actionsFor(key).length === 0) return;
    this.active.add(key);
    // Opening an orbit gate also opens the coordinate system: under a lock the next `mousemove` carries its
    // own translation, so there is no anchor; unlocked, this press is what the next move is measured from.
    this.lastClient = this.pointerLocked ? null : readClientPoint(event);
    this.syncSources(code, "mouseButton");
  }

  private handleMouseUp(event: Event): void {
    const code = mouseButtonCode(event);
    if (code === null) return;
    const key = sourceKey("mouseButton", code);
    if (!this.active.delete(key)) return;
    this.lastClient = null;
    this.syncSources(code, "mouseButton");
  }

  private handleMouseMove(event: Event): void {
    if (!this.lookGateOpen()) return;
    const translation = pointerTranslation(event, this.pointerLocked, this.lastClient);
    this.lastClient = this.pointerLocked ? null : readClientPoint(event);
    if (translation === null) return;
    this.lookX += translation.x;
    this.lookY += translation.y;
    // Live rather than deferred to the next boundary: `look` is defined as the pointer delta *since the last*
    // `beginTick()`, so the vector a system reads mid-tick is the motion gathered since that boundary. Only
    // `pressed`/`released` are boundary semantics (packages/shared/src/input.ts:28-35).
    this.current["look"] = { x: this.lookX, y: this.lookY, z: 0 };
  }

  /**
   * D-402/D-403/D-730: the pointer means the camera, and only while an orbit button is held or the pointer is
   * locked. A table that binds no orbit button and no lock leaves the mouse inert — no invented gate.
   */
  private lookGateOpen(): boolean {
    return this.pointerLocked || this.orbitSources.some((key) => this.active.has(key));
  }

  private handleWheel(event: Event): void {
    // A wheel over the dev console or a scrolling panel belongs to that panel; the camera must not zoom and
    // the page must not scroll from one gesture.
    if (isTextEntryTarget(readTarget(event))) return;
    const delta = normalizeWheelDelta(event);
    if (delta.x === 0 && delta.y === 0 && delta.z === 0) return;
    this.wheelEvents += 1;
    this.wheelX += delta.x;
    this.wheelY += delta.y;
    this.wheelZ += delta.z;
    if (this.preventWheelScroll) preventEventDefault(event);
  }

  /**
   * Focus loss, in its three shapes: the window blurred, the tab hidden, the element released capture.
   *
   * `visibilitychange` is treated as a loss in both directions on purpose — coming back visible cannot hold
   * anything (nothing was heard while hidden) and {@link releaseAll} on an empty set is a no-op, so reading
   * `document.hidden` would only add a field this node-side test environment cannot fake.
   */
  private handleFocusLoss(): void {
    this.focusLosses += 1;
    this.releaseAll();
    this.lastClient = null;
  }

  private handlePointerLockChange(event: Event): void {
    this.pointerLockChanges += 1;
    // The real event carries no flag — the answer lives on `document.pointerLockElement` — so a synthetic
    // event's own field is the only way a node test can drive the locked path, and the document is the fallback.
    this.pointerLocked = readPointerLockState(event) ?? isDocumentPointerLocked();
    // The two coordinate systems are not interchangeable, so the unlocked anchor is discarded either way: the
    // next move re-establishes it, or is read as `movementX/Y` under the lock.
    this.lastClient = null;
  }

  /** The one place this package names an event type. See `./event-source` for the passive/capture rule. */
  private listenerSpecs(): EventListenerSpec[] {
    return [
      { type: "keydown", fn: (event) => this.handleKeyDown(event) },
      { type: "keyup", fn: (event) => this.handleKeyUp(event) },
      { type: "mousedown", fn: (event) => this.handleMouseDown(event) },
      { type: "mouseup", fn: (event) => this.handleMouseUp(event) },
      { type: "mousemove", fn: (event) => this.handleMouseMove(event) },
      // `{ passive: false }` is load-bearing, not a note: a passive listener cannot cancel the scroll, and
      // the cancel is what stops a camera zoom from scrolling the page.
      { type: "wheel", fn: (event) => this.handleWheel(event), options: { passive: false } },
      { type: "blur", fn: () => this.handleFocusLoss() },
      { type: "visibilitychange", fn: () => this.handleFocusLoss() },
      { type: "pointerlockchange", fn: (event) => this.handlePointerLockChange(event) },
    ];
  }

  private teardownListeners(): void {
    unbindEventListeners(this.target, this.specs);
    this.specs = [];
    this.target = null;
  }
}

/**
 * Build the adapter. Construction is inert — nothing is read and nothing is attached — because a headless
 * boot must be able to create and dispose a real input implementation, and `apps/web` owns lifecycle
 * (`packages/shared/src/input.ts:80`).
 */
export function createKeyboardMouseInput(
  options: KeyboardMouseInputOptions = {},
): KeyboardMouseInput {
  return new KeyboardMouseInput(options);
}
