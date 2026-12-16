/**
 * CUT-001 — the timeline parser (`timeline.ts`), 07:414's "cutscene timeline parser".
 *
 * The parser's job is to *not* trust a record: 07 "Content loading" makes the content pack player-
 * facing data, and a step with a typo in its `type` or a `wait` with no `ms` is indistinguishable at
 * runtime from a beat that was never authored. So every rejection here is asserted on two levels —
 * that it throws `CutsceneParseError`, and that the message names the id / step index / field, because
 * an unnamed rejection is what turns one bad file into a debugging session.
 *
 * The acceptance half matters just as much: `pauseGame`, `resumeGame`, `fadeIn`, `fadeOut` carry no
 * payload, `panel` carries no `ms`, and 07:366's own example bark uses a `voice.*` label rather than
 * a `bark.*` id. A parser that over-validates rejects canon.
 *
 * What is *not* here: the shipped JSON itself. A file under any package's `src` may import
 * `@rbr2/shared` only (07 "Dependency rule"), so content-schema/parse alignment is pinned by
 * `test/cutscene-pauses-and-skips.test.ts` in the integration project.
 */

import { describe, expect, it } from "vitest";
import type { CutsceneDefinition, CutsceneStepType } from "@rbr2/shared";
import {
  CHARACTER_ID_PREFIX,
  CUTSCENE_ID_PREFIX,
  CUTSCENE_STEP_TYPES,
  CutsceneParseError,
  isCutsceneStepType,
  parseCutsceneDefinition,
  parseCutsceneStep,
  parseCutsceneTimeline,
} from "./timeline";
import { CLASS_BORED, ROGER, record } from "./__tests__/cutscene-test-doubles";

/** Two parseable records, in the shape a pack file's `cutscenes` array carries. */
const packFile = (): Record<string, unknown> => ({
  $comment: "provenance note, like every file in packages/content/json/",
  cutscenes: [
    record({ id: CLASS_BORED, steps: [{ type: "pauseGame" }, { type: "wait", ms: 1200 }] }),
    record({
      id: "cutscene.roger_thinks",
      steps: [
        { type: "fadeOut", ms: 400 },
        { type: "fadeIn", ms: 400 },
      ],
    }),
  ],
});

const errorFrom = (action: () => unknown): string => {
  try {
    action();
  } catch (cause) {
    expect(cause).toBeInstanceOf(CutsceneParseError);
    return (cause as Error).message;
  }
  throw new Error("expected a CutsceneParseError, nothing was thrown");
};

describe("the step vocabulary", () => {
  it("is the nine types @rbr2/shared declares, in that order", () => {
    const canon: readonly CutsceneStepType[] = [
      "pauseGame",
      "resumeGame",
      "setCamera",
      "panel",
      "bark",
      "anim",
      "wait",
      "fadeOut",
      "fadeIn",
    ];
    expect(CUTSCENE_STEP_TYPES).toEqual(canon);
    expect(Object.isFrozen(CUTSCENE_STEP_TYPES)).toBe(true);
    expect(isCutsceneStepType("pauseGame")).toBe(true);
    expect(isCutsceneStepType("PauseGame")).toBe(false);
    expect(isCutsceneStepType("resume")).toBe(false);
  });

  it("names the prefixes it enforces", () => {
    expect(CUTSCENE_ID_PREFIX).toBe("cutscene.");
    expect(CHARACTER_ID_PREFIX).toBe("char.");
  });
});

describe("parseCutsceneStep — the payloads each type needs", () => {
  it("accepts a payload-free step and keeps only `type`", () => {
    expect(parseCutsceneStep({ type: "pauseGame" }, 0, CLASS_BORED)).toEqual({ type: "pauseGame" });
    expect(parseCutsceneStep({ type: "resumeGame" }, 1, CLASS_BORED)).toEqual({
      type: "resumeGame",
    });
  });

  it("accepts a fade with a duration and a panel without one (07:363-371)", () => {
    expect(parseCutsceneStep({ type: "fadeOut", ms: 400 }, 0, CLASS_BORED)).toEqual({
      type: "fadeOut",
      ms: 400,
    });
    // 07's example gives `panel` no `ms`: its duration comes from the `wait` that follows it.
    expect(
      parseCutsceneStep({ type: "panel", asset: "panel_class_bored_01" }, 0, CLASS_BORED),
    ).toEqual({ type: "panel", asset: "panel_class_bored_01" });
  });

  it("keeps an authored `$comment` out of the step it returns", () => {
    const step = parseCutsceneStep(
      { type: "wait", ms: 1200, $comment: "Roger stares at the clock" },
      3,
      CLASS_BORED,
    );
    expect(step).toEqual({ type: "wait", ms: 1200 });
  });

  it("returns a frozen step, so a holder of the definition cannot move the timeline", () => {
    expect(Object.isFrozen(parseCutsceneStep({ type: "wait", ms: 100 }, 0, CLASS_BORED))).toBe(true);
  });

  it("requires the payload fields, naming the step and the field", () => {
    expect(errorFrom(() => parseCutsceneStep({ type: "setCamera" }, 2, CLASS_BORED))).toContain(
      'cutscene "cutscene.class_bored" step 2: "preset" must be a non-empty string',
    );
    expect(errorFrom(() => parseCutsceneStep({ type: "panel" }, 4, CLASS_BORED))).toContain(
      'step 4: "asset" must be a non-empty string, got undefined',
    );
    expect(
      errorFrom(() => parseCutsceneStep({ type: "anim", actor: ROGER }, 2, CLASS_BORED)),
    ).toContain('step 2: "clip" must be a non-empty string');
    expect(errorFrom(() => parseCutsceneStep({ type: "bark", speaker: ROGER }, 1, CLASS_BORED))).toContain(
      'step 1: "barkId" must be a non-empty string',
    );
    expect(errorFrom(() => parseCutsceneStep({ type: "wait" }, 3, CLASS_BORED))).toContain(
      'step 3: "ms" must be a positive finite number, got undefined',
    );
  });

  it("types `speaker` and `actor` as characters, and leaves every other label loose", () => {
    expect(
      errorFrom(() =>
        parseCutsceneStep({ type: "bark", speaker: "npc.teacher", barkId: "voice.a" }, 0, CLASS_BORED),
      ),
    ).toContain('step 0: "speaker" must be a char.* content id');
    expect(
      errorFrom(() =>
        parseCutsceneStep({ type: "anim", actor: "entity.roger", clip: "c" }, 0, CLASS_BORED),
      ),
    ).toContain('step 0: "actor" must be a char.* content id');
    // `barkId` is deliberately *not* id-checked: 07:366's own sample is `voice.beulah.roger_shout`.
    expect(
      parseCutsceneStep(
        { type: "bark", speaker: ROGER, barkId: "voice.beulah.roger_shout" },
        0,
        CLASS_BORED,
      ).barkId,
    ).toBe("voice.beulah.roger_shout");
  });

  it("rejects a duration that is not a positive finite number", () => {
    for (const ms of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "1200", null, undefined]) {
      expect(errorFrom(() => parseCutsceneStep({ type: "wait", ms }, 0, CLASS_BORED))).toContain(
        '"ms" must be a positive finite number',
      );
    }
    // The smallest thing that is still a duration.
    expect(parseCutsceneStep({ type: "wait", ms: 0.5 }, 0, CLASS_BORED).ms).toBe(0.5);
  });

  it("rejects an unknown `type` and lists what is allowed", () => {
    const message = errorFrom(() => parseCutsceneStep({ type: "explode" }, 6, CLASS_BORED));
    expect(message).toContain("step 6: \"type\" must be one of pauseGame, resumeGame");
    expect(message).toContain('got the string "explode"');
    expect(errorFrom(() => parseCutsceneStep({}, 0, CLASS_BORED))).toContain('"type" must be one of');
    expect(errorFrom(() => parseCutsceneStep("wait", 0, CLASS_BORED))).toContain(
      'cutscene "cutscene.class_bored" step 0 must be an object, got the string "wait"',
    );
  });

  it("rejects a step field its type does not use, by name", () => {
    expect(
      errorFrom(() => parseCutsceneStep({ type: "wait", ms: 100, preset: "desk" }, 3, CLASS_BORED)),
    ).toContain('step 3: unknown step field "preset"');
    expect(
      errorFrom(() => parseCutsceneStep({ type: "pauseGame", ms: 100 }, 0, CLASS_BORED)),
    ).toContain('step 0: unknown step field "ms"');
    expect(
      errorFrom(() => parseCutsceneStep({ type: "panel", asset: "a", actor: ROGER }, 4, CLASS_BORED)),
    ).toContain('step 4: unknown step field "actor"');
  });
});

describe("parseCutsceneDefinition — one record", () => {
  it("reads id, cast and steps, and returns them frozen", () => {
    const parsed = parseCutsceneDefinition(
      record({ $comment: "provenance", steps: [{ type: "pauseGame" }, { type: "wait", ms: 1200 }] }),
    );
    expect(parsed.id).toBe(CLASS_BORED);
    expect(parsed.cast).toEqual([ROGER]);
    expect(parsed.steps.map((step) => step.type)).toEqual(["pauseGame", "wait"]);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.cast)).toBe(true);
    expect(Object.isFrozen(parsed.steps)).toBe(true);
  });

  it("allows an empty cast — a cutscene with nobody in it is still a timeline", () => {
    expect(parseCutsceneDefinition(record({ cast: [] })).cast).toEqual([]);
  });

  it("rejects fields the record shape does not have, including a hand-authored `trigger`", () => {
    // 02:461 leaves the trigger as an open "Ask", so no record may invent one (packet Note 6).
    expect(errorFrom(() => parseCutsceneDefinition(record({ trigger: "classroom_idle" })))).toContain(
      'cutscene definition: unknown field "trigger"',
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ title: "Bored" })))).toContain(
      'unknown field "title"',
    );
  });

  it("demands a `cutscene.*` id and says which prefix it found", () => {
    expect(errorFrom(() => parseCutsceneDefinition(record({ id: "char.roger" })))).toContain(
      'id" "char.roger" carries the "char." prefix; cutscene records must use "cutscene."',
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ id: "class_bored" })))).toContain(
      'id" "class_bored" is not a well-formed cutscene.* content id',
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ id: CUTSCENE_ID_PREFIX })))).toContain(
      "is not a well-formed cutscene.* content id",
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ id: "   " })))).toContain(
      '"id" must be a non-empty string',
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ id: 42 })))).toContain(
      '"id" must be a non-empty string, got number',
    );
  });

  it("holds the cast to character ids, naming the index", () => {
    expect(errorFrom(() => parseCutsceneDefinition(record({ cast: "char.roger" })))).toContain(
      'cutscene "cutscene.class_bored": "cast" must be an array, got the string "char.roger"',
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ cast: [ROGER, "teacher"] })))).toContain(
      'cast[1] must be a char.* content id (07:302), got the string "teacher"',
    );
    expect(errorFrom(() => parseCutsceneDefinition(record({ cast: [null] })))).toContain(
      "cast[0] must be a char.* content id",
    );
  });

  it("refuses a timeline with no steps", () => {
    expect(errorFrom(() => parseCutsceneDefinition(record({ steps: [] })))).toContain(
      'cutscene "cutscene.class_bored": "steps" must be a non-empty array, got an array',
    );
    expect(
      errorFrom(() => parseCutsceneDefinition(record({ steps: { 0: { type: "wait" } } }))),
    ).toContain('"steps" must be a non-empty array, got object');
  });

  it("rejects a record that is not an object", () => {
    expect(errorFrom(() => parseCutsceneDefinition("cutscene.class_bored"))).toContain(
      'cutscene definition must be an object, got the string "cutscene.class_bored"',
    );
    expect(errorFrom(() => parseCutsceneDefinition(null))).toContain(
      "cutscene definition must be an object, got null",
    );
  });

  it("passes a bad step's index through, so the failure points at one timeline entry", () => {
    expect(
      errorFrom(() =>
        parseCutsceneDefinition(
          record({
            steps: [{ type: "pauseGame" }, { type: "wait", ms: 1200 }, { type: "w8" }],
          }),
        ),
      ),
    ).toContain('cutscene "cutscene.class_bored" step 2');
  });
});

describe("parseCutsceneTimeline — a pack file, an array, or a single record", () => {
  it("unpacks the `cutscenes` wrapper and keeps record order", () => {
    const parsed: readonly CutsceneDefinition[] = parseCutsceneTimeline(packFile());
    expect(parsed.map((entry) => entry.id)).toEqual([
      "cutscene.class_bored",
      "cutscene.roger_thinks",
    ]);
    expect(Object.isFrozen(parsed)).toBe(true);
  });

  it("accepts a bare array, for a caller that already unpacked the pack", () => {
    const parsed = parseCutsceneTimeline([record({ steps: [{ type: "wait", ms: 100 }] })]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.steps[0]?.ms).toBe(100);
  });

  it("accepts a single record that is not wrapped", () => {
    const parsed = parseCutsceneTimeline(record({ steps: [{ type: "fadeIn", ms: 400 }] }));
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.steps[0]?.type).toBe("fadeIn");
  });

  it("rejects a wrapper whose `cutscenes` is not an array", () => {
    expect(errorFrom(() => parseCutsceneTimeline({ cutscenes: "nope" }))).toContain(
      'cutscene pack file: "cutscenes" must be an array, got the string "nope"',
    );
    expect(errorFrom(() => parseCutsceneTimeline("nope"))).toContain(
      "cutscene pack file must be an object, got the string",
    );
  });

  it("refuses two records claiming the same id, naming both entries", () => {
    const message = errorFrom(() =>
      parseCutsceneTimeline([
        record({ steps: [{ type: "wait", ms: 100 }] }),
        record({ steps: [{ type: "wait", ms: 200 }] }),
      ]),
    );
    expect(message).toContain(
      'duplicate cutscene id "cutscene.class_bored" (entries 0 and 1); content ids must be unique',
    );
  });

  it("parses the shipped v0.1 timeline shape end to end", () => {
    // Mirrors the twelve steps of packages/content/json/cutscenes/class_bored.json. That file cannot
    // be imported here (07 "Dependency rule"), so the byte-for-byte check belongs to the integration
    // project; what this pins is that the record's *shape* — payload-free steps, an unlabelled panel,
    // a camera change between fades — is something this parser accepts.
    const parsed = parseCutsceneTimeline({
      cutscenes: [
        {
          id: "cutscene.class_bored",
          cast: [ROGER],
          steps: [
            { type: "pauseGame" },
            { type: "setCamera", preset: "classroom_desk" },
            { type: "anim", actor: ROGER, clip: "bored_in_class" },
            { type: "wait", ms: 1200 },
            { type: "panel", asset: "panel_class_bored_01" },
            { type: "wait", ms: 1800 },
            { type: "panel", asset: "panel_class_bored_02" },
            { type: "wait", ms: 1600 },
            { type: "fadeOut", ms: 400 },
            { type: "setCamera", preset: "sandbox_follow" },
            { type: "fadeIn", ms: 400 },
            { type: "resumeGame" },
          ],
        },
      ],
    });
    const timeline: CutsceneDefinition | undefined = parsed[0];
    expect(timeline?.steps).toHaveLength(12);
    // The wall time the beat occupies: 5.4s of timeline, and no step beyond the twelve.
    expect(timeline?.steps.reduce((total, step) => total + (step.ms ?? 0), 0)).toBe(5400);
    expect(timeline?.steps[0]).toEqual({ type: "pauseGame" });
    expect(timeline?.steps[11]).toEqual({ type: "resumeGame" });
  });
});
