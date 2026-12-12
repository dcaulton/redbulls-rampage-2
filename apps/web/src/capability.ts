import type { QualityTier, RendererBackend, RendererCapability } from "@rbr2/shared";

/**
 * Renderer backend + quality-tier detection.
 *
 * Canon (07 "Renderer abstraction"):
 *   Selection order is WebGPU -> WebGL2 -> fail with a clear error screen.
 *   The selected backend and quality tier are recorded at startup (D-704).
 *
 * This is architecture-owned: render-three supplies the implementations, but the
 * decision of *which* one boots happens here.
 */

/** Minimal structural type so this file compiles without WebGPU DOM lib types. */
interface GPUAdapterLike {
  readonly name?: string;
  isFallbackAdapter?: boolean;
}

interface GPULike {
  requestAdapter(): Promise<GPUAdapterLike | null>;
}

export interface CapabilityProbe {
  /** Returns the browser's `navigator.gpu`, or undefined when unsupported. */
  readonly gpu: GPULike | undefined;
  /** Attempts to create a WebGL2 context; returns null when unavailable. */
  readonly createWebGL2Context: () => unknown | null;
  readonly devicePixelRatio: number;
  readonly hardwareConcurrency: number;
  readonly isDevToolsOpen?: boolean;
}

export interface DetectOptions {
  /** Skip probing and use this backend. Used by tests and the debug overlay. */
  readonly forceBackend?: RendererBackend;
  readonly forceQualityTier?: QualityTier;
  readonly probe?: CapabilityProbe;
}

function defaultProbe(): CapabilityProbe {
  const nav = globalThis.navigator as (Navigator & { gpu?: GPULike }) | undefined;
  return {
    gpu: nav?.gpu,
    createWebGL2Context: () => {
      if (typeof document === "undefined") return null;
      try {
        return document.createElement("canvas").getContext("webgl2");
      } catch {
        return null;
      }
    },
    devicePixelRatio: globalThis.devicePixelRatio ?? 1,
    hardwareConcurrency:
      (globalThis.navigator as Navigator | undefined)?.hardwareConcurrency ?? 4,
  };
}

/**
 * Heuristic starting tier. The renderer may degrade further at runtime, but
 * degradation must not change gameplay (07: "Renderer degradation must not
 * change gameplay").
 */
export function suggestQualityTier(probe: CapabilityProbe, backend: RendererBackend): QualityTier {
  const cores = probe.hardwareConcurrency;
  const dpr = probe.devicePixelRatio;
  const isWebGpu = backend === "webgpu";

  if (!isWebGpu && (cores <= 4 || dpr >= 2.5)) return "low";
  if (isWebGpu && cores >= 8 && dpr <= 2) return "high";
  if (cores >= 8 || dpr <= 1.5) return "medium";
  return "low";
}

export async function detectRenderer(options: DetectOptions = {}): Promise<RendererCapability> {
  const probe = options.probe ?? defaultProbe();

  const gpuAdapter = probe.gpu ? await probe.gpu.requestAdapter() : null;
  const webgl2Context = probe.createWebGL2Context();

  const webgpu = gpuAdapter
    ? { backend: "webgpu" as const, reason: `WebGPU adapter: ${gpuAdapter.name ?? "unknown"}` }
    : null;
  const webgl2 = webgl2Context
    ? { backend: "webgl2" as const, reason: "WebGL2 context created" }
    : null;

  const selected =
    options.forceBackend === "webgpu"
      ? webgpu
      : options.forceBackend === "webgl2"
        ? webgl2
        : (webgpu ?? webgl2);

  if (!selected) {
    throw new RendererUnavailableError({
      webgpu: {
        adapterPresent: false,
        error: probe.gpu ? "navigator.gpu present but requestAdapter() returned null" : "navigator.gpu is undefined",
      },
      webgl2: { available: false, error: "getContext('webgl2') returned null" },
    });
  }

  return {
    backend: selected.backend,
    qualityTier: options.forceQualityTier ?? suggestQualityTier(probe, selected.backend),
    reason: selected.reason,
    webgpu: gpuAdapter
      ? { adapterPresent: true }
      : {
          adapterPresent: false,
          error: probe.gpu ? "requestAdapter() returned null" : "navigator.gpu is undefined",
        },
    webgl2: webgl2Context
      ? { available: true }
      : { available: false, error: "getContext('webgl2') returned null" },
  };
}

/** Thrown when neither backend works. The shell renders a hard error screen. */
export class RendererUnavailableError extends Error {
  readonly webgpu: { adapterPresent: boolean; error?: string };
  readonly webgl2: { available: boolean; error?: string };

  constructor(info: {
    webgpu: { adapterPresent: boolean; error?: string };
    webgl2: { available: boolean; error?: string };
  }) {
    super("No supported renderer backend. WebGPU and WebGL2 are both unavailable.");
    this.name = "RendererUnavailableError";
    this.webgpu = info.webgpu;
    this.webgl2 = info.webgl2;
  }
}
