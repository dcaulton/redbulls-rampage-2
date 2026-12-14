/**
 * Renderer-side budget checks (RNDR-001a).
 *
 * Canon: 06_AUDIO_AND_VISUAL_STYLE.md "Performance budgets — proposed defaults"
 * gives one column for WebGPU and one for the WebGL2 fallback, and 07 lists
 * "Material/VFX budgets" as renderer-workstream owned. The adapter cannot control a
 * content author's scene, but it can measure what it built and say out loud when the
 * scene has grown past the table — which is what this file does. No degradation is
 * automated yet: 07:425 "Performance regression checks are manual until budgets
 * stabilize", so the response is a warning plus a value the debug overlay can show,
 * not a silent cull.
 *
 * Light limits are the sum of 06's two light rows: dynamic shadow-casting lights
 * (<=2 WebGPU / <=1 WebGL2) plus other dynamic lights (<=8 / <=4). The adapter itself
 * installs no shadow-casting light (06:88 "baked lighting"), so all of its lights
 * count against the combined ceiling.
 *
 * VFX: 06 budgets "Active VFX particles" (<=1,500 / <=800). `VfxCue` carries no
 * particle count — only a content id — so the ledger counts active cue instances
 * against that ceiling. That under-counts a multi-particle cue, so the dimension is
 * named `vfxInstances` rather than `vfxParticles`; the real particle count arrives
 * with the `art/vfx/*_particles.json` manifests (Art/Prank-owned).
 */

import type { RendererBackend } from "@rbr2/shared";

export interface BudgetLimits {
  readonly drawCalls: number;
  readonly dynamicLights: number;
  readonly vfxInstances: number;
}

export type BudgetDimension = keyof BudgetLimits;

export const BACKEND_BUDGET_LIMITS: Record<RendererBackend, BudgetLimits> = {
  webgpu: { drawCalls: 700, dynamicLights: 10, vfxInstances: 1500 },
  webgl2: { drawCalls: 450, dynamicLights: 5, vfxInstances: 800 },
};

export type BudgetUsage = BudgetLimits;

export interface BudgetViolation {
  readonly dimension: BudgetDimension;
  readonly used: number;
  readonly limit: number;
}

/** Every dimension currently over its limit, in declaration order. */
export function checkBudget(limits: BudgetLimits, usage: Partial<BudgetUsage>): BudgetViolation[] {
  const violations: BudgetViolation[] = [];
  for (const dimension of Object.keys(limits) as BudgetDimension[]) {
    const used = usage[dimension] ?? 0;
    const limit = limits[dimension];
    if (used > limit) violations.push({ dimension, used, limit });
  }
  return violations;
}

export function formatBudgetViolations(violations: readonly BudgetViolation[]): string {
  return violations
    .map((v) => `${v.dimension} ${v.used} > ${v.limit}`)
    .join(", ");
}

/**
 * Warns once per dimension while a limit stays exceeded, and re-arms once the
 * dimension comes back inside budget. A scene that is over budget for 600 frames is
 * one problem, not 600 log lines.
 */
export class BudgetMonitor {
  private readonly warned = new Set<BudgetDimension>();

  constructor(
    private readonly limits: BudgetLimits,
    private readonly warn: (message: string) => void = defaultWarn,
  ) {}

  get dimensionsOverBudget(): readonly BudgetDimension[] {
    return [...this.warned];
  }

  check(usage: Partial<BudgetUsage>): BudgetViolation[] {
    const violations = checkBudget(this.limits, usage);
    const stillViolated = new Set(violations.map((v) => v.dimension));
    for (const dimension of [...this.warned]) {
      if (!stillViolated.has(dimension)) this.warned.delete(dimension);
    }
    for (const violation of violations) {
      if (this.warned.has(violation.dimension)) continue;
      this.warned.add(violation.dimension);
      this.warn(
        `renderer budget exceeded: ${formatBudgetViolations([violation])} ` +
          "(06_AUDIO_AND_VISUAL_STYLE.md 'Performance budgets')",
      );
    }
    return violations;
  }
}

function defaultWarn(message: string): void {
  console.warn(`[render-three] ${message}`);
}
