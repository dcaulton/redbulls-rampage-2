import type { QualityTier, RendererBackend } from "@rbr2/shared";

/**
 * Dev-page boot flags (RNDR-001b) — `?renderer=`, `?quality=`, `?debug=`.
 *
 * ARCH-001's shell read these inline in `main.ts` (`?backend=`, and `?quality` that only
 * recognised `low`). Two things change here, both of which need the code to live outside
 * `main.ts`: `main.ts` calls `main()` on import, so nothing inline in it is reachable
 * from a test, and the flags are now inputs to a *decision* (which backend boots, which
 * quality tier is persisted) rather than cosmetic overrides.
 *
 * Two rules this file is written to hold:
 *
 *   1. `?renderer=` is an authoritative request, not a hint. `apps/web` owns backend
 *      selection (07 "Renderer abstraction"), so a request for a backend the machine
 *      cannot run must fail loudly through `detectRenderer`'s error screen rather than
 *      quietly booting something else — a dev who asks for `?renderer=webgpu` and gets a
 *      WebGL2 frame would otherwise conclude that WebGPU works.
 *   2. An unparseable value never changes behaviour. It produces a note the boot log and
 *      the dev notice print, and the flag falls back to "not requested". Silent-ignore is
 *      how `?quality=mdeium` ends up shipping as "the flag does nothing".
 *
 * `?renderer=auto` / `?quality=auto` are explicit: they mean "ignore anything remembered
 * and decide from detection", which differs from omitting the flag when a saved
 * preference exists.
 */

/** A `?quality=` value: a concrete tier, or `auto` = decide from detection. */
export type QualityFlag = QualityTier | "auto";

export interface DevFlags {
  /** Set only when a backend was requested; `detectRenderer` then refuses to substitute. */
  readonly forceBackend?: RendererBackend;
  /** Set when a concrete tier was requested; this is also the value worth remembering. */
  readonly requestedQualityTier?: QualityTier;
  /** True for `?quality=auto`: ignore the saved preference for this boot. */
  readonly qualityAuto: boolean;
  /** Which flag supplied `forceBackend`, so the boot log can name the source. */
  readonly backendSource?: "renderer" | "backend";
  /**
   * The panel's dev default for a save that never recorded `settings.showDebugOverlay`
   * (07:131 step 4 gives the saved setting precedence — see `resolveShowDebugOverlay`).
   */
  readonly showDebugDefault: boolean;
  /** Human-readable notes about unusable flag values; printed, never swallowed. */
  readonly notes: readonly string[];
  /** Every flag this parse understood, for the boot log's dev-flags line. */
  readonly applied: readonly string[];
}

const RENDERER_BACKENDS: readonly RendererBackend[] = ["webgpu", "webgl2"];
const QUALITY_TIERS: readonly QualityTier[] = ["high", "medium", "low"];
const FALSY = new Set(["0", "false", "off"]);
const TRUTHY = new Set(["1", "true", "on"]);

/**
 * `DevFlags` with `readonly` stripped, for the accumulator below. The exported shape stays
 * frozen — a caller must not be able to mutate a parsed flag set after `detectRenderer` has
 * acted on it — but the parse itself assigns each field as it validates one flag.
 */
type FlagDraft = { -readonly [K in keyof DevFlags]: DevFlags[K] };

/**
 * Parses a URL query string (`"?a=b&c=d"` or `"a=b"`) into boot flags.
 *
 * Pure by design — `main.ts` supplies `location.search`. That keeps the whole decision
 * table unit-testable in `node` (vitest.config.ts: no browser) instead of needing a DOM.
 */
export function parseDevFlags(search: string): DevFlags {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const notes: string[] = [];
  const applied: string[] = [];
  const flags: Pick<
    FlagDraft,
    "forceBackend" | "backendSource" | "requestedQualityTier" | "qualityAuto" | "showDebugDefault"
  > = {
    qualityAuto: false,
    showDebugDefault: true,
  };

  // 1. Backend. `?backend=` is ARCH-001's spelling; `?renderer=` is the one RNDR-001b
  // documents. Both are accepted, `?renderer=` wins, and a disagreement is worth a note.
  const rendererFlag = params.get("renderer");
  const backendAlias = params.get("backend");
  if (rendererFlag !== null && backendAlias !== null && rendererFlag !== backendAlias) {
    notes.push(
      `?renderer=${rendererFlag} and ?backend=${backendAlias} disagree; using ?renderer=. ` +
        "?backend= is the ARCH-001 spelling and is kept for old bookmarks.",
    );
  }
  const backendValue = rendererFlag ?? backendAlias;
  const backendSource: "renderer" | "backend" = rendererFlag !== null ? "renderer" : "backend";
  if (backendValue !== null && backendValue !== "" && backendValue !== "auto") {
    if ((RENDERER_BACKENDS as readonly string[]).includes(backendValue)) {
      flags.forceBackend = backendValue as RendererBackend;
      flags.backendSource = backendSource;
      applied.push(`renderer ${backendValue}`);
    } else {
      notes.push(
        `?${backendSource}=${backendValue} is not a renderer backend ` +
          `(${RENDERER_BACKENDS.join(", ")} or auto); ignoring the flag and auto-detecting.`,
      );
    }
  } else if (backendValue === "auto") {
    applied.push("renderer auto");
  }

  // 2. Quality tier.
  const qualityValue = params.get("quality");
  if (qualityValue !== null && qualityValue !== "" && qualityValue !== "auto") {
    if ((QUALITY_TIERS as readonly string[]).includes(qualityValue)) {
      flags.requestedQualityTier = qualityValue as QualityTier;
      applied.push(`quality ${qualityValue}`);
    } else {
      notes.push(
        `?quality=${qualityValue} is not a quality tier ` +
          `(${QUALITY_TIERS.join(", ")} or auto); ignoring the flag.`,
      );
    }
  } else if (qualityValue === "auto") {
    flags.qualityAuto = true;
    applied.push("quality auto");
  }

  // 3. Debug panel default.
  const debugValue = params.get("debug");
  if (debugValue === null || debugValue === "") {
    applied.push("debug panel on by default");
  } else if (FALSY.has(debugValue)) {
    flags.showDebugDefault = false;
    applied.push("debug off");
  } else if (TRUTHY.has(debugValue)) {
    flags.showDebugDefault = true;
    applied.push("debug on");
  } else {
    notes.push(`?debug=${debugValue} is not recognised (use 0 or 1); leaving the panel on.`);
  }

  return {
    ...(flags.forceBackend !== undefined ? { forceBackend: flags.forceBackend } : {}),
    ...(flags.requestedQualityTier !== undefined ? { requestedQualityTier: flags.requestedQualityTier } : {}),
    ...(flags.backendSource !== undefined ? { backendSource: flags.backendSource } : {}),
    qualityAuto: flags.qualityAuto,
    showDebugDefault: flags.showDebugDefault,
    notes,
    applied,
  };
}

/**
 * The line the shell prints for the flags in force, so a screenshot of the dev page says
 * what it was booted with. Notes follow the flags: a mistyped flag should read as a
 * mistake, not as a success.
 */
export function formatDevFlags(flags: DevFlags): string {
  const applied = flags.applied.length > 0 ? flags.applied.join(", ") : "none";
  return `dev flags: ${applied}${flags.notes.length > 0 ? ` — ${flags.notes.join(" | ")}` : ""}`;
}
