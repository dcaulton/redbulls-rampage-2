import { describe, expect, it, vi } from "vitest";

import {
  BACKEND_BUDGET_LIMITS,
  BudgetMonitor,
  checkBudget,
  formatBudgetViolations,
  type BudgetUsage,
} from "./budgets";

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
