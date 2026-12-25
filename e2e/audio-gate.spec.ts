import { expect, test, type Page } from "@playwright/test";

/**
 * AUD-001 — the audio user-gesture gate, in the browser that actually owns it.
 *
 * `01_sequence.md:293` names this file's whole reason to exist: the wave's mitigation for "Audio autoplay warnings
 * in CI e2e" is that "the e2e test clicks first and asserts `running` second". The unit side (`audio-gate.test.ts`,
 * `boot.test.ts`) can only prove the shell's half — that it listens, asks, and reports. Whether a Chromium tab given
 * a real click really moves an `AudioContext` from `suspended` to `running`, and whether asking for one *without* a
 * click draws Chrome's autoplay complaint, are things no `node` test can answer.
 *
 * So there are exactly two assertions here, in the order the sequence doc gives them, plus the console check:
 * the `audio:` segment of the debug line while nobody has touched the page, and the same segment after a click. This
 * spec deliberately asserts nothing about sound — there is no `assets/audio/` tree yet (Q2 is open), so the honest
 * outcome of a cue today is silence plus one warning, and `packages/audio/src/audio-adapter.test.ts` owns that claim.
 *
 * **`DEV-4`, declared in `docs/packets/AUD-001.md` before any code**: `e2e/**` is not on AUD-001's owned-paths list.
 * The human owner asked for this spec at pickup, and `01_sequence.md:293` pre-authorises its shape.
 */

/** `AudioStatus` — `packages/shared/src/audio.ts`. Structural: e2e is not admitted past the composition root. */
interface AudioStatus {
  readonly unlocked: boolean;
  readonly contextState: string;
  readonly sampleRate: number;
  readonly missingAssets: number;
}

interface BootReport {
  readonly reached: string;
  readonly messages: readonly string[];
}

/**
 * Boot the real app and refuse to continue past a fatal screen.
 *
 * `?renderer=webgl2` is authoritative (`apps/web/src/dev-flags.ts`): boot fails rather than substituting a backend,
 * so a machine with no WebGL2 goes red instead of quietly testing something nobody asked for. Copied from
 * `smoke.spec.ts`'s helper of the same name — the specs in this directory each carry their own rather than importing
 * one, and this file is not admitted past the composition root either, hence the cast below.
 */
async function bootGame(page: Page, search = "?renderer=webgl2&debug=1"): Promise<void> {
  await page.goto(`/${search}`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () =>
      globalThis.__rbr2__ !== undefined ||
      document.getElementById("error-screen")?.hidden === false,
    null,
    { timeout: 45_000 },
  );
  const fatal = await page.evaluate(() => ({
    shown: document.getElementById("error-screen")?.hidden === false,
    detail: document.getElementById("error-detail")?.textContent ?? "",
    diags: [...document.querySelectorAll("#error-diags li")].map((li) => li.textContent ?? ""),
  }));
  expect(fatal.shown, `fatal boot screen: ${fatal.detail} ${fatal.diags.join(" | ")}`).toBe(false);
  await page.waitForFunction(() => globalThis.__rbr2__ !== undefined, null, { timeout: 10_000 });
}

/**
 * The slice of `window.__rbr2__` this file reads: `GameHandle.report` and `GameHandle.audio` (`apps/web/src/boot.ts`),
 * which `apps/web/src/main.ts:206` publishes once boot completes — in every build, not only the dev one.
 *
 * Only ever used as a cast **inside** a `page.evaluate` callback: `page.evaluate` ships that function's own source to
 * the tab, so a Node-side helper standing here would be undefined by the time the callback runs. Read through a cast
 * rather than `smoke.spec.ts`'s `declare global`: that declaration types the handle as the slice *it* reads, and a
 * second `var __rbr2__` in the same program would be a redeclaration, not a widening.
 */
interface Rbr2Shell {
  report?: BootReport;
  audio?: {
    status(): AudioStatus;
  };
}

const readAudioStatus = (page: Page) => () =>
  page.evaluate(() => {
    const shell = (globalThis as unknown as { __rbr2__?: Rbr2Shell }).__rbr2__;
    if (shell === undefined || shell.audio === undefined) {
      throw new Error("__rbr2__.audio is missing — main.ts only publishes the handle once boot completes");
    }
    return shell.audio.status();
  });

const readReport = (page: Page) => () =>
  page.evaluate(() => {
    const shell = (globalThis as unknown as { __rbr2__?: Rbr2Shell }).__rbr2__;
    if (shell === undefined || shell.report === undefined) {
      throw new Error("__rbr2__.report is missing — main.ts only publishes the handle once boot completes");
    }
    return shell.report;
  });

/**
 * The debug line's `audio:` segment — everything from its label up to the next one.
 *
 * `boot.ts` swaps `audio:` in immediately **before** `input:`, so `input:` is the terminator here. That ordering is
 * this packet's, and it is asserted rather than assumed: INP-001's own spec reads `input:` to the end of the line, so
 * an appended segment would sit inside someone else's slice.
 */
async function audioSegment(page: Page): Promise<string> {
  const text = (await page.locator("#debug-root").textContent()) ?? "";
  const start = text.indexOf("audio:");
  if (start === -1) return "";
  const next = text.indexOf("input:", start);
  return (next === -1 ? text.slice(start) : text.slice(start, next)).trim();
}

test("the debug line waits for a gesture, a click opens the gate, and Chrome never complains", async ({
  page,
}) => {
  // Chrome's autoplay complaint is a console *warning*, which `smoke.spec.ts` deliberately does not collect
  // (SwiftShader prints honest GL notices at that level). So this collects one thing, narrowly: any console line
  // about autoplay, at any level, before or after the click. `boot()` constructs the adapter inert and resolves the
  // context inside `unlock()` (`packages/audio/src/audio-context.ts`), which is what keeps the pre-click half of
  // this list empty.
  const autoplay: string[] = [];
  page.on("console", (message) => {
    if (/autoplay|AudioContext was not allowed to start/i.test(message.text())) {
      autoplay.push(`${message.type()}: ${message.text()}`);
    }
  });

  await bootGame(page, "?renderer=webgl2&debug=1");

  // 1 — before any input. The panel is D8's whole point: "a gate nobody can see is exactly what this packet is
  // retiring". Nothing has been asked of the browser yet, so the context is still `suspended` and the page says so.
  await expect
    .poll(() => audioSegment(page), { timeout: 15_000 })
    .toBe("audio: locked (suspended) — awaiting gesture");
  expect(await readAudioStatus(page)()).toEqual({
    unlocked: false,
    contextState: "suspended",
    sampleRate: 0,
    missingAssets: 0,
  });

  // 2 — click first, assert `running` second (`01_sequence.md:293`). The canvas is what a player aiming the camera
  // actually presses, and `pointerdown` is one of the two events the gate listens for; whichever lands first opens
  // the gate and retires the other.
  await page.click("canvas");

  // Poll, not sleep: the answer is written after `IAudio.unlock()` settles, which is a `resume()` round-trip and
  // lands a frame or six later. The sample rate is whatever this Chrome chose — 48000 on most builds, 44100 on a box
  // already holding a 44.1 kHz stream — so only its presence is asserted, not its value.
  await expect.poll(() => audioSegment(page), { timeout: 15_000 }).toContain("audio: running @");
  await expect.poll(() => audioSegment(page), { timeout: 15_000 }).toMatch(/ @ \d+ Hz · missing \d+$/);
  await expect.poll(readAudioStatus(page), { timeout: 15_000 }).toMatchObject({
    unlocked: true,
    contextState: "running",
  });
  expect((await readAudioStatus(page)()).sampleRate).toBeGreaterThan(0);

  // The boot report keeps both halves, in order, and the gesture did not rewrite the stage the report reached: the
  // answer arrives through `messages.push`, not `record()` (`apps/web/src/audio-setup.ts`'s D8 note).
  const report = await readReport(page)();
  const gateLines = report.messages.filter((line) => line.startsWith("audio-gate:"));
  expect(gateLines).toHaveLength(2);
  expect(gateLines[0]).toBe("audio-gate: suspended, awaiting gesture — listening for pointerdown, keydown");
  expect(gateLines[1]).toMatch(
    /^audio-gate: running — unlocked by (pointerdown|keydown) @ \d+ Hz, \d+ cue\(s\) with no file$/,
  );
  expect(report.reached).toBe("loop-started");

  expect(autoplay).toEqual([]);
});
