/**
 * @rbr2/render-three — Three.js WebGPU/WebGL2 adapter implementing IRenderer.
 *
 * The only package permitted to import `three`. ARCH-001 created this stub;
 * RNDR-001 delivers the adapter. Until then apps/web uses PlaceholderRenderer.
 */

export const RENDER_THREE_PACKAGE = "@rbr2/render-three";

/** Device-pixel-ratio caps per quality tier (D-704). Degradation is visual only. */
export const QUALITY_DPR_CAP = { high: 2, medium: 1.5, low: 1 } as const;
