import { afterEach, describe, expect, it, vi } from "vitest";
import {
  attachDebugPanel,
  DEBUG_PANEL_POSITION_KEY,
  DEBUG_PANEL_TEXT_ID,
  writeDebugOverlay,
  type DebugPanelControls,
  type DebugPanelStorage,
} from "./debug-panel";

/**
 * DEV-001: the parkable debug panel.
 *
 * The packet's exit criterion is behavioural — the panel can be dragged, it stays inside the viewport, the
 * position survives a reload, and the controls drive the game — so this file asserts the panel's *DOM
 * effects* rather than a returned value. The unit project runs under `environment: "node"` with no jsdom, so
 * the fakes below stand in for the browser: they record the inline `left`/`top` the panel writes, the listener
 * registrations a drag depends on, and the JSON that reaches storage, and nothing more. That keeps the seam
 * honest — `debug-panel.ts` is only allowed the structural members the fake implements, which is the same
 * subset the real page supplies.
 */

/** A text node, for the case the panel must survive: a boot notice carried onto the overlay's text slot. */
class FakeTextNode {
  readonly nodeType = 3;
  textContent: string;

  constructor(text: string) {
    this.textContent = text;
  }
}

/**
 * The slice of an element the panel uses. `style.setProperty` and `getBoundingClientRect` are the two members
 * the positioning story is told through, so they are real: `styles` ends up exactly what was written and
 * `layout` is whatever the test wants the viewport maths to assume.
 */
class FakeElement {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly childNodes: unknown[] = [];
  readonly attributes = new Map<string, string>();
  readonly styles = new Map<string, string>();
  readonly listeners = new Map<string, Array<(event: never) => void>>();
  id = "";
  className = "";
  hidden = false;
  textContent: string | null = null;
  /** What a `select` or `input` holds; the panel reads it through its `ValueWidget` narrowing. */
  value = "";
  layout = { left: 0, top: 0, width: 240, height: 160 };

  readonly style = {
    setProperty: (name: string, value: string): void => {
      this.styles.set(name, value);
    },
  };

  constructor(tagName = "div") {
    this.tagName = tagName;
  }

  get childElements(): FakeElement[] {
    return this.childNodes.filter((node): node is FakeElement =>
      typeof node === "object" && node !== null && (node as FakeElement).nodeType === 1);
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName);
  }

  appendChild<T>(child: T): T {
    this.childNodes.push(child);
    return child;
  }

  insertBefore<T>(node: T, reference: unknown): T {
    const index = this.childNodes.indexOf(reference);
    this.childNodes.splice(index < 0 ? this.childNodes.length : index, 0, node);
    return node;
  }

  replaceChildren(...nodes: unknown[]): void {
    this.childNodes.length = 0;
    this.childNodes.push(...nodes);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "id") this.id = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  /** Only the `#id` form, which is the only selector `debug-panel.ts` writes. */
  querySelector(selector: string): FakeElement | null {
    const wanted = selector.startsWith("#") ? selector.slice(1) : selector;
    for (const child of this.childElements) {
      if (child.id === wanted) return child;
      const deeper = child.querySelector(wanted);
      if (deeper !== null) return deeper;
    }
    return null;
  }

  addEventListener(type: string, listener: (event: never) => void): void {
    const existing = this.listeners.get(type);
    if (existing === undefined) this.listeners.set(type, [listener]);
    else existing.push(listener);
  }

  removeEventListener(type: string, listener: (event: never) => void): void {
    const existing = this.listeners.get(type);
    if (existing === undefined) return;
    const index = existing.indexOf(listener);
    if (index >= 0) existing.splice(index, 1);
  }

  /** Dispatches to every listener registered for `type`; the event is handed over untyped on purpose. */
  fire(type: string, event: unknown = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      (listener as (value: unknown) => void)(event);
    }
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.layout;
  }

}

/** The window a drag and the status poll need: viewport numbers, listeners, one interval to pull by. */
class FakeWindow {
  innerWidth = 1280;
  innerHeight = 720;
  readonly listeners = new Map<string, Array<(event: never) => void>>();
  readonly intervals: Array<() => void> = [];

  addEventListener(type: string, listener: (event: never) => void): void {
    const existing = this.listeners.get(type);
    if (existing === undefined) this.listeners.set(type, [listener]);
    else existing.push(listener);
  }

  removeEventListener(type: string, listener: (event: never) => void): void {
    const existing = this.listeners.get(type);
    if (existing === undefined) return;
    const index = existing.indexOf(listener);
    if (index >= 0) existing.splice(index, 1);
  }

  setInterval(handler: () => void, _ms: number): number {
    this.intervals.push(handler);
    return this.intervals.length;
  }

  clearInterval(_handle: number): void {
    /* the panel never tears a timer down inside a test */
  }

  fire(type: string, event: unknown = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      (listener as (value: unknown) => void)(event);
    }
  }

  /** Runs the status poll's callback — there is exactly one, registered by the panel's status row. */
  tickStatus(): void {
    for (const interval of [...this.intervals]) interval();
  }
}

/** The storage slice: whatever lands in `values` is what the panel decided to persist. */
class FakeStorage {
  readonly values = new Map<string, string>();

  constructor(initial?: Record<string, string>) {
    for (const [key, value] of Object.entries(initial ?? {})) this.values.set(key, value);
  }

  getItem(key: string): string | null {
    return this.values.has(key) ? (this.values.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  /** The parked position as the panel wrote it, or `null` when nothing was persisted. */
  parked(): { x: number; y: number } | null {
    const raw = this.values.get(DEBUG_PANEL_POSITION_KEY);
    if (raw === undefined) return null;
    return JSON.parse(raw) as { x: number; y: number };
  }
}

/**
 * Every control as a recorder. Each one moves its own tiny number the way the system behind it would, so a
 * row's read-back line is a fact about this fixture rather than a value the panel invented.
 */
class FakeControls implements DebugPanelControls {
  heatValue = 1.25;
  scoreValue = 1234;
  readonly setHeatCalls: number[] = [];
  readonly clearHeatCalls: number[] = [];
  readonly awardCalls: number[] = [];
  readonly fireCalls: string[] = [];
  prankList: readonly string[] = ["prank.fire_alarm", "prank.toilet_paper"];
  status: readonly string[] = ["heat 1.25 (CAUTION)", "score 1234"];
  fireVerdict = "fired prank.fire_alarm (+150 pts)";
  storage?: DebugPanelStorage;
  // AUTH-004: the authority seam, recorded the same way the prank seam is — the panel's job is to forward a state
  // name and print whatever the shell answers, so what a click pushed here is the whole assertion.
  authorityList: readonly string[] = ["patrol", "suspicious", "chase"];
  authorityText = "patrol · char.generic_hall_monitor · route walking";
  forceVerdict = "forced chase · char.generic_hall_monitor · reporting only";
  readonly forceAuthorityCalls: string[] = [];
  // LOOP-001: the slice seam, recorded the way the prank and authority seams are. The panel forwards one click and
  // prints whatever comes back, so the two facts worth asserting are that the click asked for the slice and that the
  // sentence on screen is the one the harness handed it — stages, refusals and frame count included, in one line.
  sliceVerdict =
    "spawn: Roger moved to the boot placement · alarm: fired prank.fire_alarm (+150 pts) → cue: suspicious · " +
    "char.generic_hall_monitor · authority: forced chase · busted: busted.started (caught, 30000 ms) → " +
    "cutscene: pause_catch playing · resume: pause_catch ran its authored timeline out · frames driven: 197";
  readonly sliceCalls: number[] = [];
  // CUT-004: the cutscene seam, recorded the way the prank, authority and slice seams are. The panel forwards the
  // selected id and prints the verdict it is handed, so the two facts worth asserting are that the click asked for
  // that id and that the line on screen is the manager's answer — accepted or refused, verbatim.
  cutsceneList: readonly string[] = ["cutscene.pause_catch"];
  cutsceneVerdict = "playing cutscene.pause_catch · simulation paused until it ends or is skipped";
  readonly playCutsceneCalls: string[] = [];

  heat(): number {
    return this.heatValue;
  }

  setHeat(value: number): void {
    this.setHeatCalls.push(value);
    this.heatValue = value;
  }

  clearHeat(): void {
    this.clearHeatCalls.push(0);
    this.heatValue = 0;
  }

  score(): number {
    return this.scoreValue;
  }

  awardScore(points: number): void {
    this.awardCalls.push(points);
    this.scoreValue += points;
  }

  prankIds(): readonly string[] {
    return this.prankList;
  }

  firePrank(prankId: string): string {
    this.fireCalls.push(prankId);
    return this.fireVerdict;
  }

  statusLines(): readonly string[] {
    return this.status;
  }

  authorityStates(): readonly string[] {
    return this.authorityList;
  }

  authorityState(): string {
    return this.authorityText;
  }

  forceAuthorityState(state: string): string {
    this.forceAuthorityCalls.push(state);
    return this.forceVerdict;
  }

  runSlice(): string {
    this.sliceCalls.push(0);
    return this.sliceVerdict;
  }

  cutsceneIds(): readonly string[] {
    return this.cutsceneList;
  }

  playCutscene(cutsceneId: string): string {
    this.playCutsceneCalls.push(cutsceneId);
    return this.cutsceneVerdict;
  }
}
/** Everything a test needs in hand after the panel has mounted. */
interface Mounted {
  root: FakeElement;
  win: FakeWindow;
  storage: FakeStorage;
  controls: FakeControls;
}

interface MountOptions {
  /** What the position key holds before attach: an object is JSON-encoded, a string is stored verbatim. */
  stored?: { x: number; y: number } | string | null;
  /** Register no prank ids — the case that must disable `fire` rather than report a run. */
  noPranks?: boolean;
  /** Withhold the AUTH-004 seam entirely — the pre-AUTH-004 handle the panel still has to mount against. */
  noAuthority?: boolean;
  /** The authority states the shell offers, for the case where the shell's list is not the shipped trio. */
  authorityList?: readonly string[];
  /** The cutscene ids the shell offers, for the case where the pack authored more than the shipped beat. */
  cutsceneList?: readonly string[];
  /** Withhold the LOOP-001 seam — the shell of a build that booted without a slice harness. */
  noSlice?: boolean;
  /** Withhold the CUT-004 seam — the shell of a build whose handle carries no cutscene door. */
  noCutscene?: boolean;
  /** Leave `globalThis.window` unset, which is the headless page the panel has to tolerate. */
  withoutWindow?: boolean;
  /** Withhold `controls.storage` so the panel must find `globalThis.localStorage`, the way `main.ts` lets it. */
  omitStorageField?: boolean;
}

/**
 * Mounts the panel into a `#debug-root`-shaped fake. The window and (optionally) `localStorage` are stubbed as
 * globals, because `debug-panel.ts` reads both off `globalThis` exactly as it does in a browser.
 */
function mount(options: MountOptions = {}): Mounted {
  const root = new FakeElement();
  root.id = "debug-root";
  const win = new FakeWindow();
  const controls = new FakeControls();
  const storage = new FakeStorage(
    options.stored === null || options.stored === undefined
      ? undefined
      : {
          [DEBUG_PANEL_POSITION_KEY]:
            typeof options.stored === "string" ? options.stored : JSON.stringify(options.stored),
        },
  );
  if (options.noPranks === true) controls.prankList = [];
  if (options.authorityList !== undefined) controls.authorityList = options.authorityList;
  if (options.cutsceneList !== undefined) controls.cutsceneList = options.cutsceneList;
  if (options.withoutWindow !== true) vi.stubGlobal("window", win);
  if (options.omitStorageField === true) {
    vi.stubGlobal("localStorage", storage);
  } else {
    controls.storage = storage;
  }
  let shell: DebugPanelControls = controls;
  if (options.noAuthority === true) shell = withoutAuthoritySeam(controls);
  if (options.noSlice === true) shell = withoutSliceSeam(controls);
  if (options.noCutscene === true) shell = withoutCutsceneSeam(controls);
  attachDebugPanel(root as unknown as HTMLElement, shell);
  return { root, win, storage, controls };
}

/**
 * The same controls minus the AUTH-004 seam — what a handle built before this packet hands the panel. Written as a
 * forwarder rather than a `delete`, because class methods live on the prototype and no own property is there to
 * remove. It withholds `runSlice` too, which that handle could not have had: LOOP-001 came later.
 */
function withoutAuthoritySeam(controls: FakeControls): DebugPanelControls {
  return {
    heat: () => controls.heat(),
    setHeat: (value) => controls.setHeat(value),
    clearHeat: () => controls.clearHeat(),
    score: () => controls.score(),
    awardScore: (points) => controls.awardScore(points),
    prankIds: () => controls.prankIds(),
    firePrank: (prankId) => controls.firePrank(prankId),
    statusLines: () => controls.statusLines(),
    ...(controls.storage === undefined ? {} : { storage: controls.storage }),
  };
}

/**
 * The same controls minus the LOOP-001 seam only — a shell that reports authority but booted with no slice harness
 * behind the row. This is the shape the row has to survive: a button a developer can press on a build that cannot run
 * the loop, which must answer in words.
 */
function withoutSliceSeam(controls: FakeControls): DebugPanelControls {
  return {
    heat: () => controls.heat(),
    setHeat: (value) => controls.setHeat(value),
    clearHeat: () => controls.clearHeat(),
    score: () => controls.score(),
    awardScore: (points) => controls.awardScore(points),
    prankIds: () => controls.prankIds(),
    firePrank: (prankId) => controls.firePrank(prankId),
    statusLines: () => controls.statusLines(),
    authorityStates: () => controls.authorityStates(),
    authorityState: () => controls.authorityState(),
    forceAuthorityState: (state) => controls.forceAuthorityState(state),
    ...(controls.storage === undefined ? {} : { storage: controls.storage }),
  };
}

/**
 * The same controls minus the CUT-004 seam — a shell that reports and runs everything else but hands the panel no
 * cutscene door. The row still mounts, because the panel cannot tell a shell that forgot the seam from one that
 * never had it; what it must not do is offer a `play` button that could only ever answer a refusal.
 */
function withoutCutsceneSeam(controls: FakeControls): DebugPanelControls {
  return {
    heat: () => controls.heat(),
    setHeat: (value) => controls.setHeat(value),
    clearHeat: () => controls.clearHeat(),
    score: () => controls.score(),
    awardScore: (points) => controls.awardScore(points),
    prankIds: () => controls.prankIds(),
    firePrank: (prankId) => controls.firePrank(prankId),
    statusLines: () => controls.statusLines(),
    authorityStates: () => controls.authorityStates(),
    authorityState: () => controls.authorityState(),
    forceAuthorityState: (state) => controls.forceAuthorityState(state),
    runSlice: () => controls.runSlice(),
    ...(controls.storage === undefined ? {} : { storage: controls.storage }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The panel's control rows, in the order DEV-001 lists its controls. */
function rows(root: FakeElement): FakeElement[] {
  return root.childElements.filter((child) => child.className === "debug-row");
}

function rowNamed(
  root: FakeElement,
  label: "heat" | "score" | "prank" | "authority" | "cutscene" | "loop → busted",
): FakeElement {
  const found = rows(root).find(
    (row) => row.childElements.find((child) => child.className === "debug-label")?.textContent === label,
  );
  if (found === undefined) throw new Error(`no ${label} row mounted`);
  return found;
}

/**
 * The authority row's buttons, in the order the shell named them. Unlike the other rows this one has no field or
 * select in its control slot — one button per state and nothing else — so `widgets()` (which assumes a leading
 * control) is the wrong reader here.
 */
function authorityButtons(root: FakeElement): FakeElement[] {
  const slot = rowNamed(root, "authority").childElements.find(
    (child) => child.className === "debug-controls",
  );
  if (slot === undefined) throw new Error("authority row is missing its controls slot");
  return slot.childElements;
}

/** What the authority row last printed — the current readout at mount, the shell's verdict after a click. */
function authorityOutcome(root: FakeElement): string {
  const outcome = rowNamed(root, "authority").childElements.find(
    (child) => child.className === "debug-outcome",
  );
  if (outcome === undefined) throw new Error("authority row is missing its outcome span");
  return outcome.textContent ?? "";
}

/**
 * The slice row's readers. Like the authority row this one has no field or select in its control slot — a single
 * `run` button — so `widgets()` is the wrong reader here too: it would hand the button back as the row's "control"
 * and an empty button list.
 */
function sliceButton(root: FakeElement): FakeElement {
  const slot = rowNamed(root, "loop → busted").childElements.find((child) => child.className === "debug-controls");
  if (slot === undefined) throw new Error("slice row is missing its controls slot");
  const [button] = slot.childElements;
  if (button === undefined) throw new Error("slice row offers no run button");
  return button;
}

/** What the slice row last printed — readiness at mount, the harness's whole sentence after a press. */
function sliceOutcome(root: FakeElement): string {
  const outcome = rowNamed(root, "loop → busted").childElements.find(
    (child) => child.className === "debug-outcome",
  );
  if (outcome === undefined) throw new Error("slice row is missing its outcome span");
  return outcome.textContent ?? "";
}

/** A row's interactive parts: its `input`/`select`, then its buttons in mount order, then its outcome span. */
function widgets(row: FakeElement): { control: FakeElement; buttons: FakeElement[]; outcome: FakeElement } {
  const controlsSlot = row.childElements.find((child) => child.className === "debug-controls");
  const outcome = row.childElements.find((child) => child.className === "debug-outcome");
  if (controlsSlot === undefined || outcome === undefined) throw new Error("row is missing its slots");
  const [control, ...buttonElements] = controlsSlot.childElements;
  if (control === undefined) throw new Error("row is missing its control");
  return { control, buttons: buttonElements, outcome };
}

function buttonNamed(buttons: FakeElement[], label: string): FakeElement {
  const found = buttons.find((button) => button.textContent === label);
  if (found === undefined) throw new Error(`no ${label} button`);
  return found;
}

function statusLine(root: FakeElement): FakeElement {
  const found = root.childElements.find((child) => child.className === "debug-status");
  if (found === undefined) throw new Error("no status readout mounted");
  return found;
}

function handleOf(root: FakeElement): FakeElement {
  const found = root.childElements.find((child) => child.className === "debug-handle");
  if (found === undefined) throw new Error("no drag handle mounted");
  return found;
}

describe("DEV-001 overlay text keeps its contract next to the panel", () => {
  it("writes the live line into #debug-text without disturbing the root", () => {
    const root = new FakeElement();
    const text = new FakeElement("pre");
    text.id = DEBUG_PANEL_TEXT_ID;
    const error = new FakeElement("div");
    error.id = "debug-error";
    root.appendChild(text);
    root.appendChild(error);

    writeDebugOverlay(root as unknown as HTMLElement, "frame 42 | heat 1.00");

    expect(text.textContent).toBe("frame 42 | heat 1.00");
    expect(root.childElements).toHaveLength(2);
  });

  it("falls back to the root's own text where no panel made a slot", () => {
    // What every `boot.test.ts` fake root is: an object with a textContent and nothing DOM-like about it.
    const root = { textContent: "" } as unknown as FakeElement;

    writeDebugOverlay(root as unknown as HTMLElement, "frame 1 | boot");

    expect((root as unknown as { textContent: string }).textContent).toBe("frame 1 | boot");
  });

  it("carries pre-existing text into the slot the panel creates", () => {
    const root = new FakeElement();
    root.id = "debug-root";
    root.childNodes.push(new FakeTextNode("save loaded: slot 0"));
    vi.stubGlobal("window", new FakeWindow());

    attachDebugPanel(root as unknown as HTMLElement, new FakeControls());

    const slot = root.querySelector(`#${DEBUG_PANEL_TEXT_ID}`);
    expect(slot).not.toBeNull();
    expect(slot?.textContent).toBe("save loaded: slot 0");
  });
});

describe("DEV-001 mounting the panel", () => {
  it("does nothing at all to a root that cannot host DOM", () => {
    // The `boot.test.ts` shape: textContent only. Touching it would break boot's own assertions.
    const bare = { textContent: "frame 1" } as unknown as HTMLElement;

    expect(() => attachDebugPanel(bare, new FakeControls())).not.toThrow();
    expect((bare as unknown as { textContent: string }).textContent).toBe("frame 1");

    // A root that can hold children but has no factory and no document behind it is no better.
    const childOnly = { childNodes: [] as unknown[], appendChild(child: unknown) { (this as { childNodes: unknown[] }).childNodes.push(child); return child; } };
    expect(() => attachDebugPanel(childOnly as unknown as HTMLElement, new FakeControls())).not.toThrow();
    expect(childOnly.childNodes).toHaveLength(0);
  });

  it("mounts the handle, the six control rows and the status readout", () => {
    const { root } = mount();

    expect(handleOf(root).textContent).toContain("drag");
    // DEV-001's three rows keep their order; AUTH-004 appended a fourth, LOOP-001 a fifth and CUT-004 a sixth
    // rather than any of them renumbering the panel, so a developer's muscle memory for the heat row survives.
    expect(rows(root).map((row) => row.childElements[0]?.textContent)).toEqual([
      "heat",
      "score",
      "prank",
      "authority",
      "cutscene",
      "loop → busted",
    ]);
    expect(statusLine(root).textContent).toBe("heat 1.25 (CAUTION)\nscore 1234");
  });

  it("refuses to stack a second panel onto one that is already mounted", () => {
    const { root, win } = mount();
    const before = root.childNodes.length;

    attachDebugPanel(root as unknown as HTMLElement, new FakeControls());

    expect(root.childNodes).toHaveLength(before);
    // One panel means one set of drag listeners; two would double every mousemove.
    expect(win.listeners.get("mousemove")).toHaveLength(1);
  });

  it("keeps an existing #debug-error element as a sibling of the panel", () => {
    const root = new FakeElement();
    root.id = "debug-root";
    const error = new FakeElement("div");
    error.id = "debug-error";
    error.textContent = "save error: quota";
    root.appendChild(error);
    vi.stubGlobal("window", new FakeWindow());

    attachDebugPanel(root as unknown as HTMLElement, new FakeControls());

    expect(root.querySelector("#debug-error")).toBe(error);
    expect(error.textContent).toBe("save error: quota");
  });

  it("never touches visibility — Backquote and the loop hook own that", () => {
    const { root } = mount();

    expect(root.hidden).toBe(false);
    expect([...root.styles.keys()]).not.toContain("display");

    const hiddenRoot = new FakeElement();
    hiddenRoot.id = "debug-root";
    hiddenRoot.hidden = true;
    vi.stubGlobal("window", new FakeWindow());
    attachDebugPanel(hiddenRoot as unknown as HTMLElement, new FakeControls());
    expect(hiddenRoot.hidden).toBe(true);
  });

  it("builds the panel on a page with no window, and just cannot drag or poll", () => {
    const { root } = mount({ withoutWindow: true });

    expect(rows(root)).toHaveLength(6);
    expect(handleOf(root).listeners.get("mousedown")).toBeUndefined();
  });
});

describe("AUTH-004 the authority row", () => {
  it("offers the states the shell names, on the state the shell reports", () => {
    const { root, controls } = mount();

    expect(authorityButtons(root).map((button) => button.textContent)).toEqual([
      "patrol",
      "suspicious",
      "chase",
    ]);
    expect(authorityOutcome(root)).toBe(controls.authorityText);
  });

  it("draws its buttons from the shell's list, not from a trio written here", () => {
    // The point of `authorityStates`: the panel does not decide what an authority can be. Were the three names
    // hard-coded, a shell that started reporting `return` would either gain a button silently or need a shell edit.
    const { root } = mount({ authorityList: ["patrol", "suspicious", "chase", "return"] });

    expect(authorityButtons(root).map((button) => button.textContent)).toEqual([
      "patrol",
      "suspicious",
      "chase",
      "return",
    ]);
  });

  it("asks the shell for the state it is told, and prints the verdict it gets", () => {
    const { root, controls } = mount();

    buttonNamed(authorityButtons(root), "chase").fire("click");

    expect(controls.forceAuthorityCalls).toEqual(["chase"]);
    expect(authorityOutcome(root)).toBe(controls.forceVerdict);
  });

  it("prints a refusal as a refusal", () => {
    // The panel has no idea whether a force is possible; it prints the answer. A row that showed `chase` after a
    // `refused` would be the panel claiming a state the shell never took.
    const { root, controls } = mount();
    controls.forceVerdict = "refused: no authority on screen (chase)";

    buttonNamed(authorityButtons(root), "chase").fire("click");

    expect(authorityOutcome(root)).toBe("refused: no authority on screen (chase)");
  });

  it("explains itself with no seam at all, and offers no button that could only be refused", () => {
    const { root } = mount({ noAuthority: true });

    expect(authorityButtons(root)).toHaveLength(0);
    expect(authorityOutcome(root)).toBe("authority not reported");
  });
});

describe("LOOP-001 the slice row", () => {
  it("offers one run button for the whole sequence and prints what the harness answers", () => {
    const { root, controls } = mount();

    expect(sliceButton(root).textContent).toBe("run");
    expect(sliceOutcome(root)).toBe("ready");

    sliceButton(root).fire("click");

    // One call and no argument: the row asks for the sequence and nothing else, because the order of stages is
    // `debug-slice.ts`'s decision and the panel neither knows nor guesses it. The sentence goes up as it arrived —
    // `test/debug-loop-slice.test.ts` is what proves that sentence describes a real game.
    expect(controls.sliceCalls).toEqual([0]);
    expect(sliceOutcome(root)).toBe(controls.sliceVerdict);
  });

  it("prints a stage that refused inside the sentence, unwritten-over", () => {
    // The common failure a developer actually sees: the button ran and one stage said no. The panel has to leave the
    // refusal in the line rather than show the stages that did occur, which is how `alarm: refused: …` stays readable
    // at a glance instead of looking like a slice that stopped early for no stated reason.
    const { root, controls } = mount();
    controls.sliceVerdict =
      "spawn: Roger moved to the boot placement · alarm: refused: cooldown_active (prank.fire_alarm) · frames driven: 0";

    sliceButton(root).fire("click");

    expect(sliceOutcome(root)).toBe(
      "spawn: Roger moved to the boot placement · alarm: refused: cooldown_active (prank.fire_alarm) · frames driven: 0",
    );
  });

  it("says the build has no slice wired — at mount and under a press", () => {
    // A panel mounted against a shell that grew no harness: the row still appears, because the row is where a
    // developer looks to find out whether this build can run the loop, and it answers in words both times.
    const { root, controls } = mount({ noSlice: true });

    expect(sliceOutcome(root)).toBe("loop slice not wired");

    sliceButton(root).fire("click");

    expect(sliceOutcome(root)).toBe("loop: no slice wired on this build");
    // And nothing on the shell was asked for a slice it never offered.
    expect(controls.sliceCalls).toEqual([]);
  });
});

describe("CUT-004 the cutscene row", () => {
  it("puts the shipped beat's own id on the panel, with the first selected", () => {
    const { root } = mount();
    const { control, outcome } = widgets(rowNamed(root, "cutscene"));

    // D-A05's exit criterion is that `cutscene.pause_catch` is triggerable "in a way a developer can find without
    // reading source". The id being legible on the open panel is the findable half of that; the loop row's `run`
    // button reaches the same beat through four stages and never names it.
    expect(control.childElements.map((option) => option.getAttribute("value"))).toEqual(["cutscene.pause_catch"]);
    expect(control.value).toBe("cutscene.pause_catch");
    expect(outcome.textContent).toBe("1 registered");
  });

  it("lists every registered id, in the order the manager listed them", () => {
    const { root } = mount({
      cutsceneList: ["cutscene.pause_catch", "cutscene.chase_transit", "cutscene.rival_arrives"],
    });
    const { control, outcome } = widgets(rowNamed(root, "cutscene"));

    // The row is not a menu of beats someone remembered to wire: `main.ts` forwards `CutsceneManager.list()`, so a
    // beat a content pack authors appears here by itself — and an id the manager would refuse is never offered.
    expect(control.childElements.map((option) => option.getAttribute("value"))).toEqual([
      "cutscene.pause_catch",
      "cutscene.chase_transit",
      "cutscene.rival_arrives",
    ]);
    expect(outcome.textContent).toBe("3 registered");
  });

  it("plays the selected id and prints the manager's verdict verbatim", () => {
    const { root, controls } = mount({ cutsceneList: ["cutscene.pause_catch", "cutscene.chase_transit"] });
    const { control, buttons, outcome } = widgets(rowNamed(root, "cutscene"));

    control.value = "cutscene.chase_transit";
    buttonNamed(buttons, "play").fire("click");

    // The row's whole job is the forward: the selected id, unchanged, to the seam `main.ts` wires to
    // `debugPlayCutscene(handle.cutscene, …)`. Whether the manager starts it is the manager's answer to print.
    expect(controls.playCutsceneCalls).toEqual(["cutscene.chase_transit"]);
    expect(outcome.textContent).toBe(
      "playing cutscene.pause_catch · simulation paused until it ends or is skipped",
    );
  });

  it("prints a refusal as a refusal, never as a run", () => {
    const { root, controls } = mount();
    controls.cutsceneVerdict = "refused: already playing (cutscene.pause_catch)";
    const { buttons, outcome } = widgets(rowNamed(root, "cutscene"));

    buttonNamed(buttons, "play").fire("click");

    // The debug trigger's one risk is looking like it worked when the manager said no. Replaying is CUT-001's rule
    // and the manager enforces it; the row only has to stop dressing the refusal up as a play.
    expect(outcome.textContent).toBe("refused: already playing (cutscene.pause_catch)");
  });

  it("forwards every press — deduplicating is not this row's call", () => {
    const { root, controls } = mount();
    const { buttons } = widgets(rowNamed(root, "cutscene"));
    const play = buttonNamed(buttons, "play");

    play.fire("click");
    play.fire("click");

    // Two presses, two forwards. A row that decided "that one is already running" would be a second owner of the
    // manager's refusal rule, and the developer would never see the answer that explains the unchanged screen.
    expect(controls.playCutsceneCalls).toEqual(["cutscene.pause_catch", "cutscene.pause_catch"]);
  });

  it("disables play rather than reporting a run when the pack registered nothing", () => {
    const { root, controls } = mount({ cutsceneList: [] });
    const { control, buttons, outcome } = widgets(rowNamed(root, "cutscene"));

    expect(control.childElements).toHaveLength(0);
    expect(outcome.textContent).toBe("no cutscene definitions registered");
    expect(buttonNamed(buttons, "play").getAttribute("disabled")).toBe("disabled");
    expect(controls.playCutsceneCalls).toEqual([]);
  });

  it("still mounts the row against a shell with no cutscene seam, and says so", () => {
    const { root, controls } = mount({ noCutscene: true });
    const { buttons, outcome } = widgets(rowNamed(root, "cutscene"));

    // The pre-CUT-004 handle is a shape the panel has to survive: the other five rows work, and this one answers
    // in words instead of throwing on a seam that is not there — the same rule the slice row follows.
    expect(outcome.textContent).toBe("cutscene not wired");
    expect(buttonNamed(buttons, "play").getAttribute("disabled")).toBe("disabled");
    expect(controls.playCutsceneCalls).toEqual([]);
  });
});

describe("DEV-001 parking: restore, clamp, persist", () => {
  // The fake root is 240x160 in a 1280x720 viewport, so the legal park box is x 8..1032, y 8..552.
  const MARGIN = 8;
  const MAX_X = 1280 - 240 - MARGIN;
  const MAX_Y = 720 - 160 - MARGIN;

  it("leaves a never-parked panel where the stylesheet put it", () => {
    const { root } = mount();

    expect(root.styles.size).toBe(0);
  });

  it("restores a stored park as the root's own left/top", () => {
    const { root } = mount({ stored: { x: 320, y: 200 } });

    expect(root.styles.get("left")).toBe("320px");
    expect(root.styles.get("top")).toBe("200px");
  });

  it("ignores a stored value that is not a position", () => {
    for (const junk of ["", "not json", "null", "[]", "{\"x\":\"wide\"}", "{\"x\":1}"]) {
      const { root } = mount({ stored: junk });
      expect(root.styles.size, junk).toBe(0);
    }
  });

  it("brings a park that is off-screen back inside the viewport", () => {
    // The panel was parked on a wider monitor, or someone hand-edited the key.
    const right = mount({ stored: { x: 99999, y: -4000 } });

    expect(right.root.styles.get("left")).toBe(`${String(MAX_X)}px`); // hard right → flush right
    expect(right.root.styles.get("top")).toBe(`${String(MARGIN)}px`); // above the top → flush top

    // The opposite overshoot clamps the other way: too far down sits flush with the bottom rather than lost
    // below it, so the handle stays reachable and the panel can always be dragged back.
    const below = mount({ stored: { x: -500, y: 99999 } });

    expect(below.root.styles.get("left")).toBe(`${String(MARGIN)}px`);
    expect(below.root.styles.get("top")).toBe(`${String(MAX_Y)}px`);
  });

  it("re-clamps a parked panel when the window shrinks without rewriting storage", () => {
    const { root, win, storage } = mount({ stored: { x: 900, y: 100 } });

    win.innerWidth = 1000;
    win.innerHeight = 800;
    win.fire("resize");

    expect(root.styles.get("left")).toBe(`${String(Math.max(MARGIN, 1000 - 240 - MARGIN))}px`);
    // The stored park is the one the developer made, not the corrected one: a resize fixes the screen, not
    // the save. The next drag is what writes the corrected spot.
    expect(storage.parked()).toEqual({ x: 900, y: 100 });
  });

  it("clamps a drag against how big the panel is now, not how big it was at mount", () => {
    const { root, win } = mount({ stored: { x: 300, y: 200 } });
    const handle = handleOf(root);

    handle.fire("mousedown", { clientX: 400, clientY: 300, preventDefault: () => undefined });

    // What a real page does to a `position: fixed` root with `width: auto` once it is parked near the right
    // edge: shrink-to-fit narrows it, and the narrower lines wrap it taller. DEV-001's browser smoke watched
    // exactly that happen mid-drag in Chrome (480x374 → 384x504); the extent snapshot the first cut took at
    // mount measured 376x205, so one drag to the bottom-right parked the body at y 506 in a 720px viewport.
    root.layout = { left: 300, top: 200, width: 200, height: 400 };
    win.fire("mousemove", { clientX: 1400, clientY: 1000 });

    // Legal against the *current* box: x ≤ 1280 − 200 − 8, y ≤ 720 − 400 − 8. Against the mount-time 240x160
    // the same drag answers 1032/552 — flush against a box the panel has already outgrown.
    expect(root.styles.get("left")).toBe(`${String(1280 - 200 - MARGIN)}px`);
    expect(root.styles.get("top")).toBe(`${String(720 - 400 - MARGIN)}px`);
  });

  it("drags by the handle only, and moves the root by the same delta", () => {
    const { root, win } = mount({ stored: { x: 300, y: 200 } });
    const handle = handleOf(root);

    win.fire("mousemove", { clientX: 500, clientY: 500 });
    expect(root.styles.get("left")).toBe("300px");

    handle.fire("mousedown", { clientX: 400, clientY: 300, preventDefault: () => undefined });
    win.fire("mousemove", { clientX: 460, clientY: 340 });

    expect(root.styles.get("left")).toBe("360px");
    expect(root.styles.get("top")).toBe("240px");
  });

  it("persists exactly the parked position on mouseup, once per drag", () => {
    const { root, win, storage } = mount();
    const handle = handleOf(root);

    handle.fire("mousedown", { clientX: 100, clientY: 100, preventDefault: () => undefined });
    win.fire("mousemove", { clientX: 140, clientY: 130 });
    // A drag in progress is not yet a park: nothing hits storage until the button comes up.
    expect(storage.parked()).toBeNull();

    win.fire("mouseup", {});
    expect(storage.parked()).toEqual({ x: 40, y: 30 });

    win.fire("mouseup", {});
    expect(storage.values.size).toBe(1);
  });

  it("persists a drag through the page's own localStorage when controls supply none", () => {
    // This is the path `main.ts` actually takes: it hands the panel controls, never a storage adapter.
    const win = new FakeWindow();
    const store = new FakeStorage();
    vi.stubGlobal("window", win);
    vi.stubGlobal("localStorage", store);
    const root = new FakeElement();
    root.id = "debug-root";

    attachDebugPanel(root as unknown as HTMLElement, new FakeControls());

    handleOf(root).fire("mousedown", { clientX: 20, clientY: 20, preventDefault: () => undefined });
    win.fire("mousemove", { clientX: 45, clientY: 42 });
    win.fire("mouseup", {});

    expect(store.parked()).toEqual({ x: 25, y: 22 });
  });

  it("drags for the session and forgets when the page has no storage", () => {
    const win = new FakeWindow();
    vi.stubGlobal("window", win);
    const root = new FakeElement();
    root.id = "debug-root";

    expect(() => attachDebugPanel(root as unknown as HTMLElement, new FakeControls())).not.toThrow();

    handleOf(root).fire("mousedown", { clientX: 10, clientY: 10, preventDefault: () => undefined });
    win.fire("mousemove", { clientX: 40, clientY: 40 });
    win.fire("mouseup", {});

    // Still parked for the session, and the panel says out loud that it will not remember this park.
    expect(root.styles.get("left")).toBe("30px");
    const slot = root.querySelector(`#${DEBUG_PANEL_TEXT_ID}`);
    expect(
      slot?.childElements.some((note) => String(note.textContent).includes("not remembered")),
    ).toBe(true);
  });
});

describe("DEV-001 heat row", () => {
  it("seeds the field and the readout from the live accumulator, not from storage", () => {
    const controls = new FakeControls();
    controls.heatValue = 0.4;
    const root = new FakeElement();
    root.id = "debug-root";
    const store = new FakeStorage({ [DEBUG_PANEL_POSITION_KEY]: JSON.stringify({ x: 10, y: 10 }) });
    vi.stubGlobal("window", new FakeWindow());
    vi.stubGlobal("localStorage", store);

    attachDebugPanel(root as unknown as HTMLElement, controls);

    const { control, outcome } = widgets(rowNamed(root, "heat"));
    expect(control.value).toBe("0.40");
    expect(outcome.textContent).toBe("live 0.40");
    // The parked position is the only thing storage holds: no heat, no score, no selected prank.
    expect(store.values.size).toBe(1);
  });

  it("sends an in-range value straight through and reads the answer back", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "heat"));

    control.value = "2";
    buttonNamed(buttons, "set").fire("click");

    expect(controls.setHeatCalls).toEqual([2]);
    expect(outcome.textContent).toBe("heat → 2.00");
  });

  it("clamps what a click can ask for and says which two numbers it argued about", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "heat"));

    control.value = "9";
    buttonNamed(buttons, "set").fire("click");
    expect(controls.setHeatCalls).toEqual([3]);
    expect(outcome.textContent).toBe("heat → 3.00 (clamped from 9)");

    control.value = "-2";
    buttonNamed(buttons, "set").fire("click");
    expect(controls.setHeatCalls).toEqual([3, 0]);
    expect(outcome.textContent).toBe("heat → 0.00 (clamped from -2)");
  });

  it("refuses a field that holds no number rather than sending NaN", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "heat"));

    control.value = "lots";
    buttonNamed(buttons, "set").fire("click");

    expect(controls.setHeatCalls).toEqual([]);
    expect(outcome.textContent).toBe("heat: not a number");
  });

  it("clears through HeatSystem's reset and reports the accumulator afterwards", () => {
    const { root, controls } = mount();
    const { buttons, outcome } = widgets(rowNamed(root, "heat"));

    buttonNamed(buttons, "clear").fire("click");

    expect(controls.clearHeatCalls).toHaveLength(1);
    expect(controls.setHeatCalls).toEqual([]);
    expect(outcome.textContent).toBe("heat → 0.00");
  });
});

describe("DEV-001 score row", () => {
  it("seeds the field from the live total", () => {
    const controls = new FakeControls();
    controls.scoreValue = 98765;
    const root = new FakeElement();
    root.id = "debug-root";
    vi.stubGlobal("window", new FakeWindow());

    attachDebugPanel(root as unknown as HTMLElement, controls);

    expect(widgets(rowNamed(root, "score")).control.value).toBe("98765");
  });

  it("awards the typed points and prints the total the system ended on", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "score"));

    control.value = "250";
    buttonNamed(buttons, "award").fire("click");

    expect(controls.awardCalls).toEqual([250]);
    expect(outcome.textContent).toBe("score → 1484");
  });

  it("hands a negative to the system as a penalty instead of filtering it", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "score"));

    control.value = "-40";
    buttonNamed(buttons, "award").fire("click");

    expect(controls.awardCalls).toEqual([-40]);
    expect(outcome.textContent).toBe("score → 1194");
  });

  it("prints the unchanged total for a zero award, which is how \"nothing happened\" says itself", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "score"));

    control.value = "0";
    buttonNamed(buttons, "award").fire("click");

    expect(controls.awardCalls).toEqual([0]);
    expect(outcome.textContent).toBe("score → 1234");
  });
});

describe("DEV-001 prank row", () => {
  it("offers exactly the registered ids, in registry order, with the first selected", () => {
    const { root } = mount();
    const { control, outcome } = widgets(rowNamed(root, "prank"));

    expect(control.childElements.map((option) => option.getAttribute("value"))).toEqual([
      "prank.fire_alarm",
      "prank.toilet_paper",
    ]);
    expect(control.value).toBe("prank.fire_alarm");
    expect(outcome.textContent).toBe("2 registered");
  });

  it("fires the selected id and prints the executor's verdict verbatim", () => {
    const { root, controls } = mount();
    const { control, buttons, outcome } = widgets(rowNamed(root, "prank"));

    control.value = "prank.toilet_paper";
    buttonNamed(buttons, "fire").fire("click");

    expect(controls.fireCalls).toEqual(["prank.toilet_paper"]);
    expect(outcome.textContent).toBe("fired prank.fire_alarm (+150 pts)");
  });

  it("prints a refusal as a refusal, never as a run", () => {
    const { root, controls } = mount();
    controls.fireVerdict = "refused: not_in_range (prank.fire_alarm)";
    const { buttons, outcome } = widgets(rowNamed(root, "prank"));

    buttonNamed(buttons, "fire").fire("click");

    expect(outcome.textContent).toBe("refused: not_in_range (prank.fire_alarm)");
  });

  it("disables fire rather than reporting a run when the registry is empty", () => {
    const { root, controls } = mount({ noPranks: true });
    const { control, buttons, outcome } = widgets(rowNamed(root, "prank"));

    expect(control.childElements).toHaveLength(0);
    expect(outcome.textContent).toBe("no prank definitions registered");
    expect(buttonNamed(buttons, "fire").getAttribute("disabled")).toBe("disabled");
    expect(controls.fireCalls).toEqual([]);
  });
});

describe("DEV-001 status readout", () => {
  it("renders one line per status entry, freshly read, on attach", () => {
    const controls = new FakeControls();
    controls.status = ["heat 2.00 (ALERT)", "score 42", "patrol PATROLLING", "crowd 12 of 20"];
    const root = new FakeElement();
    root.id = "debug-root";
    vi.stubGlobal("window", new FakeWindow());

    attachDebugPanel(root as unknown as HTMLElement, controls);

    expect(statusLine(root).textContent).toBe(
      "heat 2.00 (ALERT)\nscore 42\npatrol PATROLLING\ncrowd 12 of 20",
    );
  });

  it("refreshes from the controls on its timer", () => {
    const { root, win, controls } = mount();

    controls.status = ["heat 0.00 (CALM)", "score 0"];
    win.tickStatus();

    expect(statusLine(root).textContent).toBe("heat 0.00 (CALM)\nscore 0");
  });

  it("says so when a build wires no status sources", () => {
    // A handle with nothing to read: written as a literal because `statusLines` is optional on the contract,
    // and deleting it off a fake only removes an own property, not the one on the prototype.
    const controls: DebugPanelControls = {
      heat: () => 0,
      setHeat: () => undefined,
      clearHeat: () => undefined,
      score: () => 0,
      awardScore: () => undefined,
      prankIds: () => [],
      firePrank: (prankId: string) => `fired ${prankId}`,
    };
    const root = new FakeElement();
    root.id = "debug-root";
    const win = new FakeWindow();
    vi.stubGlobal("window", win);

    attachDebugPanel(root as unknown as HTMLElement, controls);

    expect(statusLine(root).textContent).toBe("no status sources wired");
    // And with no source to poll, it registers no timer to poll it with.
    expect(win.intervals).toHaveLength(0);
  });
});

