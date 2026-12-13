import { boot, resolveShowDebugOverlay, type GameHandle } from "./boot";
import { fatalNoticeFor } from "./fatal-screen";
import { placeholderNoticeText, PlaceholderRenderer } from "./placeholder-renderer";
import type { QualityTier, RendererBackend } from "@rbr2/shared";

/**
 * Composition root.
 *
 * apps/web is the only place that knows which concrete adapters exist
 * (07: "apps/web wires together: renderer backend selection, audio
 * user-gesture gate, save adapter selection").
 */

interface DomRefs {
  readonly canvas: HTMLCanvasElement;
  readonly uiRoot: HTMLElement;
  readonly debugRoot: HTMLElement;
  readonly stubNotice: HTMLElement;
  readonly bootScreen: HTMLElement;
  readonly bootStatus: HTMLElement;
  readonly errorScreen: HTMLElement;
  readonly errorDetail: HTMLElement;
  readonly errorDiags: HTMLUListElement;
}

function requireDom(): DomRefs {
  const get = <T extends HTMLElement>(id: string): T => {
    const el = document.getElementById(id);
    if (!el) throw new Error(`Missing required element #${id}`);
    return el as T;
  };
  return {
    canvas: get<HTMLCanvasElement>("game-canvas"),
    uiRoot: get("ui-root"),
    debugRoot: get("debug-root"),
    stubNotice: get("stub-notice"),
    bootScreen: get("boot-screen"),
    bootStatus: get("boot-status"),
    errorScreen: get("error-screen"),
    errorDetail: get("error-detail"),
    errorDiags: get("error-diags"),
  };
}

/**
 * The save-error line under the one-line overlay.
 *
 * `index.html` is Architecture-owned and untouched by this packet, so it has no element
 * for the second line `formatDebugOverlayError` produces. The shell creates one as a
 * child of `#debug-root` instead: the panel's `hidden` flag then governs both lines
 * together, and a later ARCH packet can lift it into the markup without touching boot.
 */
function mountSaveErrorLine(debugRoot: HTMLElement): HTMLElement {
  const existing = debugRoot.querySelector("#debug-error");
  if (existing instanceof HTMLElement) return existing;
  const line = document.createElement("p");
  line.id = "debug-error";
  line.className = "debug-error";
  line.textContent = "none";
  debugRoot.appendChild(line);
  return line;
}

/**
 * Dev-only overrides: ?backend=webgpu|webgl2&quality=high|medium|low&debug=1
 * These are conveniences for local work, not a shipped configuration surface.
 */
function readDevParams(): {
  forceBackend?: RendererBackend;
  reducedQuality?: boolean;
  showDebug: boolean;
} {
  const params = new URLSearchParams(location.search);
  const backend = params.get("backend");
  const quality = params.get("quality");
  return {
    ...(backend === "webgpu" || backend === "webgl2" ? { forceBackend: backend } : {}),
    ...(quality === "low" ? { reducedQuality: true } : {}),
    showDebug: params.get("debug") !== "0",
  };
}

function showFatal(dom: DomRefs, error: unknown): void {
  dom.bootScreen.hidden = true;
  dom.errorScreen.hidden = false;

  // The copy — including the 07:399 "do not pretend the game is running" wording —
  // is decided in fatal-screen.ts so it is unit-testable without a DOM.
  const notice = fatalNoticeFor(error);
  dom.errorDetail.textContent = notice.detail;
  dom.errorDiags.replaceChildren(
    ...notice.diagnostics.map((text) => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    }),
  );

  console.error("[rbr2] fatal boot error", error);
}

function mountResizeHandler(canvas: HTMLCanvasElement, handle: GameHandle): () => void {
  const apply = (): void => {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    handle.renderer.resize(width, height, dpr);
  };
  apply();
  globalThis.addEventListener("resize", apply);
  return () => globalThis.removeEventListener("resize", apply);
}

async function main(): Promise<void> {
  const dom = requireDom();
  const dev = readDevParams();
  // The line exists before boot so `boot()` can already print the save status it is
  // about to read; the panel's visibility is settled once the envelope is in hand.
  const saveErrorLine = mountSaveErrorLine(dom.debugRoot);
  dom.debugRoot.hidden = true;

  try {
    const handle = await boot({
      canvas: dom.canvas,
      overlayRoot: dom.uiRoot,
      debugRoot: dom.debugRoot,
      debugErrorRoot: saveErrorLine,
      ...(dev.forceBackend ? { forceBackend: dev.forceBackend } : {}),
      ...(dev.reducedQuality ? { reducedQuality: true } : {}),
    });

    const unbindResize = mountResizeHandler(dom.canvas, handle);
    dom.bootScreen.hidden = true;
    dom.debugRoot.hidden = !resolveShowDebugOverlay(
      handle.save.current().settings.showDebugOverlay,
      dev.showDebug,
    );

    // The shell has nothing to draw yet: PlaceholderRenderer satisfies IRenderer
    // but paints no pixels, which otherwise looks identical to a broken build.
    // Gated on the concrete class on purpose — when RNDR-001 swaps in the
    // render-three adapter this check goes false and the notice retires itself.
    if (handle.renderer instanceof PlaceholderRenderer) {
      // Read the identity off the mounted renderer, not the boot report: BootReport
      // keeps backend/qualityTier nullable so a failed boot still has a shape, while
      // IRenderer (shared/src/renderer.ts) guarantees both once one is mounted.
      dom.stubNotice.textContent = placeholderNoticeText(
        handle.renderer.backend,
        handle.renderer.qualityTier,
      );
      dom.stubNotice.hidden = false;
    }

    const stop = handle.start();
    globalThis.addEventListener("beforeunload", () => {
      stop();
      unbindResize();
      // 03_CORE_LOOP.md "Save system": pending saves flush on tab close. `flush()`
      // returns a promise a `beforeunload` handler cannot await, but the localStorage
      // adapter's `setItem` runs synchronously inside it, so the bytes are in storage by
      // the time this handler returns — nothing to await, and nothing to lose.
      void handle.save.flush();
      handle.dispose();
    });

    // Recorded at startup per D-704; the debug overlay and any telemetry read this.
    // Line-scoped exception: no-console exists to catch leftover debug logging, and
    // this one is a spec'd boot record, not debug noise. Do not widen it.
    // eslint-disable-next-line no-console -- D-704: boot record is read by overlay/telemetry
    console.info("[rbr2] boot complete", handle.report);
    globalThis.__rbr2__ = handle;
  } catch (error) {
    showFatal(dom, error);
  }
}

declare global {
  var __rbr2__: GameHandle | undefined;
}

void main();

export type { QualityTier };
