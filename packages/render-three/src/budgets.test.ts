import { describe, expect, it, vi } from "vitest";

import {
  BACKEND_BUDGET_LIMITS,
  BudgetMonitor,
  checkBudget,
  formatBudgetViolations,
  type BudgetUsage,
} from "./budgets";
import { HALLWAY_STUB_RENDERABLES } from "./hallway-stub";
import { PROPART_COUNT_BY_TAG } from "./prop-geometry";
import { PROP_PALETTE } from "./prop-palette";
import { KIND_PALETTE_SLOTS } from "./props/kind-palette";
import { PROP_KIND_PART_COUNT } from "./props/prop-dressing";

describe("BACKEND_BUDGET_LIMITS", () => {
  it("mirrors the 06 table, with WebGPU strictly looser than the WebGL2 fallback", () => {
    expect(BACKEND_BUDGET_LIMITS.webgpu).toEqual({ drawCalls: 700, dynamicLights: 10, vfxInstances: 1500 });
    expect(BACKEND_BUDGET_LIMITS.webgl2).toEqual({ drawCalls: 450, dynamicLights: 5, vfxInstances: 800 });
    for (const key of ["drawCalls", "dynamicLights", "vfxInstances"] as const) {
      expect(BACKEND_BUDGET_LIMITS.webgpu[key]).toBeGreaterThan(BACKEND_BUDGET_LIMITS.webgl2[key]);
    }
  });
});

describe("checkBudget", () => {
  const limits = BACKEND_BUDGET_LIMITS.webgl2;

  it("reports nothing for an empty or under-limit scene", () => {
    expect(checkBudget(limits, {})).toEqual([]);
    expect(checkBudget(limits, { drawCalls: 100 })).toEqual([]);
  });

  it("treats a limit as inclusive", () => {
    expect(checkBudget(limits, { drawCalls: 450, dynamicLights: 5, vfxInstances: 800 })).toEqual([]);
  });

  it("reports every dimension one over its limit, with the numbers", () => {
    const usage: BudgetUsage = { drawCalls: 451, dynamicLights: 6, vfxInstances: 801 };
    expect(checkBudget(limits, usage).map((violation) => violation.dimension)).toEqual([
      "drawCalls",
      "dynamicLights",
      "vfxInstances",
    ]);
    expect(checkBudget(limits, usage)[0]).toEqual({ dimension: "drawCalls", used: 451, limit: 450 });
  });

  it("formats violations for a log line or the debug overlay", () => {
    const violations = checkBudget(limits, { drawCalls: 900, vfxInstances: 1000 });
    expect(formatBudgetViolations(violations)).toBe("drawCalls 900 > 450, vfxInstances 1000 > 800");
  });
});

describe("BudgetMonitor", () => {
  it("warns once per dimension while a limit stays exceeded", () => {
    const warnings: string[] = [];
    const monitor = new BudgetMonitor(BACKEND_BUDGET_LIMITS.webgl2, (message) => warnings.push(message));

    expect(monitor.check({ drawCalls: 900 })).toHaveLength(1);
    expect(monitor.check({ drawCalls: 900 })).toHaveLength(1);
    expect(monitor.check({ drawCalls: 900 })).toHaveLength(1);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("drawCalls 900 > 450");
    expect(warnings[0]).toContain("06_AUDIO_AND_VISUAL_STYLE.md");
    expect(monitor.dimensionsOverBudget).toEqual(["drawCalls"]);
  });

  it("warns separately for each dimension", () => {
    const warnings: string[] = [];
    const monitor = new BudgetMonitor(BACKEND_BUDGET_LIMITS.webgl2, (message) => warnings.push(message));
    monitor.check({ drawCalls: 900, dynamicLights: 40 });
    expect(warnings.map((w) => w.split(": ")[1]?.split(" ")[0])).toEqual(["drawCalls", "dynamicLights"]);
    expect(monitor.dimensionsOverBudget).toEqual(["drawCalls", "dynamicLights"]);
  });

  it("re-arms once a dimension comes back inside budget", () => {
    const warnings: string[] = [];
    const monitor = new BudgetMonitor(BACKEND_BUDGET_LIMITS.webgl2, (message) => warnings.push(message));

    monitor.check({ vfxInstances: 5000 });
    expect(monitor.dimensionsOverBudget).toEqual(["vfxInstances"]);
    expect(monitor.check({ vfxInstances: 10 })).toEqual([]);
    expect(monitor.dimensionsOverBudget).toEqual([]);
    monitor.check({ vfxInstances: 5000 });
    expect(warnings).toHaveLength(2);
  });

  it("stays silent for a scene inside budget", () => {
    const warnings: string[] = [];
    const monitor = new BudgetMonitor(BACKEND_BUDGET_LIMITS.webgpu, (message) => warnings.push(message));
    for (let frame = 0; frame < 10; frame += 1) {
      expect(monitor.check({ drawCalls: 300, dynamicLights: 2, vfxInstances: 20 })).toEqual([]);
    }
    expect(warnings).toEqual([]);
  });

  it("warns through console.warn when no sink is given", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const monitor = new BudgetMonitor(BACKEND_BUDGET_LIMITS.webgl2);
      monitor.check({ dynamicLights: 99 });
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.lastCall?.[0]).toContain("[render-three]");
    } finally {
      spy.mockRestore();
    }
  });
});

/**
 * The WRLD-004 prop scene, measured rather than eyeballed.
 *
 * `docs/design/06` owns the ceilings; this is the arithmetic that says the content-driven blockout
 * still fits under them. The histogram is the shipped pack's `semanticTag` distribution (CONTENT-001:
 * 24 records in `north_entrance`, 37 in `hallway_north_1`), the multipliers are the grammar's own part
 * table, and the additions are what the props share the scene with. The histogram is written as a
 * histogram — not read from the pack — because `packages/render-three` may not import `@rbr2/content`
 * (ESLint `SHARED_ONLY`); the records themselves are counted against the same table in
 * `test/boot-content.test.ts`, and if the two ever disagree that is a Content change nobody priced.
 *
 * ENVD-001 adds the second histogram: the same records cut by `kind` instead of by tag, multiplied by
 * `PROP_KIND_PART_COUNT`. Two tables rather than one bigger number, because they price two different things
 * — what WRLD-004's grammar costs, and what the dressing layer on top of it costs — and the row's whole
 * design rests on the second being additive (`docs/packets/ENVD-001.md` ED-1). A kind that adds a part
 * silently is a draw-call budget that grew silently, which is why the multiplier is the registry's own table
 * and not a number remembered from the packet. VIS-003 grew the entrance pack from 15 records to 24 with four
 * courtyard kinds that arrive on `decoration` and add no dressing part of their own — which is also why the
 * `decoration` row of the tag histogram is the one that moved.
 */
describe("the shipped prop scene against BACKEND_BUDGET_LIMITS", () => {
  const SHIPPED_TAG_HISTOGRAM = {
    floor: 14,
    wall: 12,
    locker: 9,
    equipment: 6,
    door: 4,
    sign: 3,
    furniture: 2,
    stair: 1,
    // 1 → 10 in VIS-003: the bus-stop pad plus the courtyard's planters, shrubs, bench and bollards, every
    // one of them `decoration` so none of them is a collider (D-723).
    decoration: 10,
  } as const;

  /**
   * The same 61 records by `kind` — `docs/packets/ENVD-001.md`'s Background, and the census
   * `props/prop-visuals.test.ts` V-1 checks the registry against. 28 of them are `generic`, which is the
   * pack's most common kind and, by ED-6, the cheapest: it adds nothing. The four VIS-003 kinds are the
   * courtyard's dressing, and they are cheap for the same reason — a planter is a record, not a part list.
   */
  const SHIPPED_KIND_HISTOGRAM = {
    generic: 28,
    locker: 9,
    pa_speaker: 4,
    notice_board: 3,
    door: 3,
    shrub: 3,
    vehicle: 1,
    storage: 1,
    stairwell: 1,
    fire_alarm: 1,
    bus_stop: 1,
    planter: 2,
    bench: 2,
    bollard: 2,
  } as const;

  type ShippedTag = keyof typeof SHIPPED_TAG_HISTOGRAM;
  type ShippedKind = keyof typeof SHIPPED_KIND_HISTOGRAM;
  const shippedTags = Object.keys(SHIPPED_TAG_HISTOGRAM) as ShippedTag[];
  const shippedKinds = Object.keys(SHIPPED_KIND_HISTOGRAM) as ShippedKind[];

  /**
   * `PROP_KIND_PART_COUNT` is keyed by `string` because it is read with whatever a record's `kind` field
   * carries, so indexing it here would type as `number | undefined`. Throwing is the honest fallback: a kind
   * the registry has never heard of means this arithmetic prices a scene that no longer exists, and reading it
   * as zero is exactly how a dressing would slip into the draw-call budget unnoticed.
   */
  const partCountOf = (kind: string): number => {
    const count = PROP_KIND_PART_COUNT[kind];
    if (count === undefined) throw new Error(`PROP_KIND_PART_COUNT has no entry for "${kind}"`);
    return count;
  };

  const propRecords = shippedTags.reduce((total, tag) => total + SHIPPED_TAG_HISTOGRAM[tag], 0);
  const kindRecords = shippedKinds.reduce((total, kind) => total + SHIPPED_KIND_HISTOGRAM[kind], 0);
  const baseParts = shippedTags.reduce(
    (total, tag) => total + SHIPPED_TAG_HISTOGRAM[tag] * PROPART_COUNT_BY_TAG[tag],
    0,
  );
  const dressingParts = shippedKinds.reduce(
    (total, kind) => total + SHIPPED_KIND_HISTOGRAM[kind] * partCountOf(kind),
    0,
  );
  /** What the shipped pack really draws per zone pair: WRLD-004's silhouette plus ENVD-001's detail. */
  const propParts = baseParts + dressingParts;

  /**
   * What the prop parts share the ceiling with: the hand-written hallway blockout the content-less
   * fallback still draws (`HALLWAY_STUB_RENDERABLES`), a few character instances, the adapter's
   * hemisphere plus key light, and the pooled markers one cue can put on screen.
   */
  const companions = (parts: number): BudgetUsage => ({
    drawCalls: parts + HALLWAY_STUB_RENDERABLES + 8,
    dynamicLights: 2,
    vfxInstances: 24,
  });

  it("turns 61 records into 152 base parts plus 35 dressings, which is what the arithmetic is built on", () => {
    expect(propRecords).toBe(61);
    // The two histograms are the same records cut two ways — if they ever stop agreeing, one of them has
    // been left behind by Content, and the arithmetic below prices a scene that no longer exists.
    expect(kindRecords).toBe(propRecords);
    expect(baseParts).toBe(152);
    expect(dressingParts).toBe(35);
    expect(propParts).toBe(187);
    // ED-6's cost sentence, widened by VIS-003: the pack's most common kind, the one flat banner it dresses
    // with colour rather than geometry, and the nine courtyard records all add no draw call beyond their own
    // box. 38 of 61 records are free of dressing parts.
    expect(
      SHIPPED_KIND_HISTOGRAM.generic * partCountOf("generic") +
        SHIPPED_KIND_HISTOGRAM.bus_stop * partCountOf("bus_stop") +
        SHIPPED_KIND_HISTOGRAM.planter * partCountOf("planter") +
        SHIPPED_KIND_HISTOGRAM.shrub * partCountOf("shrub") +
        SHIPPED_KIND_HISTOGRAM.bench * partCountOf("bench") +
        SHIPPED_KIND_HISTOGRAM.bollard * partCountOf("bollard"),
    ).toBe(0);
  });

  it("fits both backends' limits alongside the blockout, the characters and the lights", () => {
    // Dressed, not base: 187 prop parts + `HALLWAY_STUB_RENDERABLES` + 8 companions is 205 draw calls
    // against WebGL2's 450 — under half the ceiling, so VIS-003's nine extra records are paid for out of
    // slack rather than out of the blockout's headroom.
    expect(checkBudget(BACKEND_BUDGET_LIMITS.webgl2, companions(propParts))).toEqual([]);
    expect(checkBudget(BACKEND_BUDGET_LIMITS.webgpu, companions(propParts))).toEqual([]);
  });

  it("still trips when the prop load grows — the ceiling is a number, not a mood", () => {
    // A scene four packs deep does not fit WebGL2, and nothing here makes that quiet. The dressed 187 makes
    // it trip four packs sooner than the base 143 did: this is the row's own growth priced.
    expect(checkBudget(BACKEND_BUDGET_LIMITS.webgl2, companions(propParts * 4))).toEqual([
      { dimension: "drawCalls", used: 766, limit: 450 },
    ]);
  });

  it("bounds a zone's colours at the base palette plus what ENVD-001 is allowed to introduce", () => {
    // `test/boot-content.test.ts` checks each shipped zone's material count against `17 + 14` written out by
    // hand, because that project may not import this one. This is the half that keeps the 14 honest: both
    // halves of the bound are counted from the tables they come from, so a kind that starts introducing new
    // colours raises the census here and has to be argued for, rather than sliding under a stale 17.
    expect(new Set(Object.values(PROP_PALETTE)).size).toBe(17);
    expect(KIND_PALETTE_SLOTS).toBe(14);
    expect(Object.keys(PROP_PALETTE).length + KIND_PALETTE_SLOTS).toBe(31);
  });
});

