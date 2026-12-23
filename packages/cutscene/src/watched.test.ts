/**
 * CUT-002 — `createReplayableCutsceneWatchedStore`: the no-repeat rule (03:200, D-119) applied to the
 * story beats and lifted for the beat that presents a recurring world state.
 *
 * The wrapper's job is to be invisible for everything it was not told about — that is what lets `boot()`
 * hand it to `manager.ts` in place of the plain store — so both directions are asserted: a replayable id
 * is never recorded (and is hidden even when a save-backed store already carries it), and a story beat
 * still is. The last test is the one that would break if this ever grew a rule of its own instead of
 * deferring: the refusal belongs to `CutsceneRuntime.refusalFor`, and this store's only claim is that it
 * stops the mark from happening.
 */

import { describe, expect, it } from "vitest";
import type { CutsceneId } from "@rbr2/shared";
import { createCutsceneManager } from "./manager";
import { createInMemoryCutsceneWatchedStore, createReplayableCutsceneWatchedStore } from "./watched";
import {
  CLASS_BORED,
  FakeBus,
  definition,
  pauseGame,
  resumeGame,
  wait,
} from "./__tests__/cutscene-test-doubles";

const PAUSE_CATCH = "cutscene.pause_catch" as CutsceneId;

describe("replayable watched store (CUT-002)", () => {
  it("never records an id the host named as replayable", () => {
    const store = createReplayableCutsceneWatchedStore({ replayable: [PAUSE_CATCH] });
    store.mark(PAUSE_CATCH);
    expect(store.list()).toEqual([]);
  });

  it("passes every other id through to the backing store", () => {
    const backing = createInMemoryCutsceneWatchedStore();
    const store = createReplayableCutsceneWatchedStore({ replayable: [PAUSE_CATCH], backing });
    store.mark(CLASS_BORED);
    store.mark(PAUSE_CATCH);
    expect(backing.list()).toEqual([CLASS_BORED]);
    expect(store.list()).toEqual([CLASS_BORED]);
  });

  it("hides a replayable id a save-backed store already carries, so a save cannot restore the refusal", () => {
    const seeded = createInMemoryCutsceneWatchedStore([PAUSE_CATCH, CLASS_BORED]);
    const store = createReplayableCutsceneWatchedStore({ replayable: [PAUSE_CATCH], backing: seeded });
    expect(store.list()).toEqual([CLASS_BORED]);
  });

  it("keeps the manager's no-repeat gate for a story beat and lifts it for the named one", () => {
    const store = createReplayableCutsceneWatchedStore({ replayable: [PAUSE_CATCH] });
    const warnings: string[] = [];
    const manager = createCutsceneManager({
      bus: new FakeBus(),
      definitions: [
        definition(PAUSE_CATCH, [pauseGame, wait(100), resumeGame]),
        definition(CLASS_BORED, [pauseGame, wait(100), resumeGame]),
      ],
      watched: store,
      warn: (message) => warnings.push(message),
    });

    expect(manager.request(PAUSE_CATCH)).toBe(true);
    manager.advance(200);
    manager.dispose();

    // The same beat again is allowed: `pause_catch` presents a state a player passes through repeatedly,
    // and the mark that would refuse it never happened.
    const second = createCutsceneManager({
      bus: new FakeBus(),
      definitions: [definition(PAUSE_CATCH, [pauseGame, wait(100), resumeGame])],
      watched: store,
      warn: (message) => warnings.push(message),
    });
    expect(second.request(PAUSE_CATCH)).toBe(true);
    second.advance(200);
    second.dispose();

    // And the story beat still cannot repeat, so this wrapper has not quietly become `replayWatched`.
    const story = createCutsceneManager({
      bus: new FakeBus(),
      definitions: [definition(CLASS_BORED, [pauseGame, wait(100), resumeGame])],
      watched: store,
      warn: (message) => warnings.push(message),
    });
    expect(story.request(CLASS_BORED)).toBe(true);
    story.advance(200);
    expect(story.request(CLASS_BORED)).toBe(false);
    expect(warnings.join("\n")).toContain("already watched");
    story.dispose();
  });
});