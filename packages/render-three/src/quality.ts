/**
 * Device-pixel-ratio caps per quality tier (D-704). Degradation is visual only.
 *
 * Lives in its own module so the adapter can use it without importing the package
 * root (which re-exports the adapter — that would be a cycle). `apps/web` and the debug
 * overlay keep importing it from `@rbr2/render-three`.
 */
export const QUALITY_DPR_CAP = { high: 2, medium: 1.5, low: 1 } as const;

/**
 * The pixel ratio to hand a backend: never above the tier cap, never above what the
 * device offers, and never below 1 (a sub-1 ratio would render finer than the display
 * can show and buy nothing).
 */
export function cappedDevicePixelRatio(
  qualityTier: keyof typeof QUALITY_DPR_CAP,
  requestedDevicePixelRatio: number,
): number {
  const cap = QUALITY_DPR_CAP[qualityTier];
  const requested = Number.isFinite(requestedDevicePixelRatio) ? requestedDevicePixelRatio : 1;
  return Math.max(1, Math.min(cap, requested));
}
