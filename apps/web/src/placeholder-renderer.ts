import type {
  ActiveZone,
  CameraState,
  EntityId,
  IRenderer,
  RenderEntity,
  RenderFrame,
  RendererOptions,
  VfxCue,
  QualityTier,
  RendererBackend,
} from "@rbr2/shared";

/**
 * Temporary renderer used until RNDR-001 delivers packages/render-three.
 *
 * It satisfies the IRenderer contract so the boot sequence, the driver loop, and
 * integration tests are real rather than pseudo-code. It draws nothing.
 *
 * When render-three lands, apps/web selects it here and this file is deleted.
 */
export class PlaceholderRenderer implements IRenderer {
  readonly backend: RendererBackend;
  qualityTier: QualityTier;

  private canvas: HTMLCanvasElement | null = null;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private disposed = false;
  private deviceLostHandler: (() => void) | null = null;

  /** Observable by the debug overlay and tests. */
  readonly stats = {
    initCalls: 0,
    renderCalls: 0,
    updateCalls: 0,
    resizeCalls: 0,
    entityCount: 0,
    vfxCount: 0,
    zoneSwitches: 0,
    lastCamera: null as CameraState | null,
  };

  constructor(backend: RendererBackend, qualityTier: QualityTier) {
    this.backend = backend;
    this.qualityTier = qualityTier;
  }

  async init(canvas: HTMLCanvasElement, _options: RendererOptions): Promise<void> {
    this.throwIfDisposed();
    this.canvas = canvas;
    this.stats.initCalls += 1;
  }

  resize(width: number, height: number, dpr: number): void {
    this.throwIfDisposed();
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.stats.resizeCalls += 1;
  }

  async setActiveZones(zones: readonly ActiveZone[]): Promise<void> {
    this.throwIfDisposed();
    this.stats.zoneSwitches += 1;
    void zones;
  }

  update(frame: RenderFrame): void {
    this.throwIfDisposed();
    this.stats.updateCalls += 1;
    void frame;
  }

  render(frame: RenderFrame): void {
    this.throwIfDisposed();
    this.stats.renderCalls += 1;
    this.stats.lastCamera = frame.camera;
  }

  createOrUpdateEntity(entity: RenderEntity): void {
    this.throwIfDisposed();
    this.stats.entityCount += 1;
    void entity;
  }

  removeEntity(entityId: EntityId): void {
    this.throwIfDisposed();
    this.stats.entityCount = Math.max(0, this.stats.entityCount - 1);
    void entityId;
  }

  spawnVfx(cue: VfxCue): void {
    this.throwIfDisposed();
    this.stats.vfxCount += 1;
    void cue;
  }

  setCameraState(state: CameraState): void {
    this.throwIfDisposed();
    this.stats.lastCamera = state;
  }

  onDeviceLost(handler: () => void): void {
    this.deviceLostHandler = handler;
  }

  /** Test/dev hook to exercise the D-714 device-lost recovery path. */
  simulateDeviceLost(): void {
    this.deviceLostHandler?.();
  }

  dispose(): void {
    this.disposed = true;
    this.canvas = null;
  }

  get surface(): { width: number; height: number; dpr: number; attached: boolean } {
    return { width: this.width, height: this.height, dpr: this.dpr, attached: this.canvas !== null };
  }

  private throwIfDisposed(): void {
    if (this.disposed) throw new Error("PlaceholderRenderer has been disposed");
  }
}

/**
 * What the shell puts on screen while a placeholder renderer is mounted.
 *
 * An unpainted canvas is the honest state of the ARCH-001 shell, but it is
 * indistinguishable from a broken build without a label. apps/web reveals this
 * only while a PlaceholderRenderer is what actually booted, so the day
 * render-three lands (RNDR-001) the notice hides itself with no other edits.
 */
export function placeholderNoticeText(backend: RendererBackend, qualityTier: QualityTier): string {
  return (
    `${backend}/${qualityTier} selected — renderer is a placeholder stub that draws nothing. ` +
    "A visible scene arrives with RNDR-001 / GRND-001."
  );
}
