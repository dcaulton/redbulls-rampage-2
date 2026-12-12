import type {
  ActiveZone,
  CameraState,
  EntityId,
  IRenderer,
  QualityTier,
  RenderEntity,
  RenderFrame,
  RendererBackend,
  RendererOptions,
  VfxCue,
} from "@rbr2/shared";

/**
 * Renderer test double.
 *
 * Records every call so integration tests can assert on adapter interaction
 * rather than pixels. `failInit` and `deviceLostAfterUpdate` exist so the
 * WebGL2-fallback and device-lost-recovery acceptance criteria (D-714) are
 * testable without real GPU contexts.
 */
export class MockRenderer implements IRenderer {
  readonly backend: RendererBackend;
  qualityTier: QualityTier;

  readonly calls: {
    init: RendererOptions[];
    resize: Array<{ width: number; height: number; dpr: number }>;
    setActiveZones: ActiveZone[][];
    update: RenderFrame[];
    render: RenderFrame[];
    entities: RenderEntity[];
    removed: EntityId[];
    vfx: VfxCue[];
    camera: CameraState[];
    dispose: number;
  };

  /** Set to make init() reject, exercising the fallback/error path. */
  failInit: Error | null = null;

  private deviceLostHandler: (() => void) | null = null;
  private disposed = false;

  constructor(backend: RendererBackend = "webgl2", qualityTier: QualityTier = "medium") {
    this.backend = backend;
    this.qualityTier = qualityTier;
    this.calls = {
      init: [],
      resize: [],
      setActiveZones: [],
      update: [],
      render: [],
      entities: [],
      removed: [],
      vfx: [],
      camera: [],
      dispose: 0,
    };
  }

  async init(_canvas: HTMLCanvasElement, options: RendererOptions): Promise<void> {
    if (this.failInit) throw this.failInit;
    this.calls.init.push(options);
  }

  resize(width: number, height: number, dpr: number): void {
    this.calls.resize.push({ width, height, dpr });
  }

  async setActiveZones(zones: readonly ActiveZone[]): Promise<void> {
    this.calls.setActiveZones.push([...zones]);
  }

  update(frame: RenderFrame): void {
    this.guard();
    this.calls.update.push(frame);
  }

  render(frame: RenderFrame): void {
    this.guard();
    this.calls.render.push(frame);
  }

  createOrUpdateEntity(entity: RenderEntity): void {
    this.guard();
    this.calls.entities.push(entity);
  }

  removeEntity(entityId: EntityId): void {
    this.guard();
    this.calls.removed.push(entityId);
  }

  spawnVfx(cue: VfxCue): void {
    this.guard();
    this.calls.vfx.push(cue);
  }

  setCameraState(state: CameraState): void {
    this.calls.camera.push(state);
  }

  onDeviceLost(handler: () => void): void {
    this.deviceLostHandler = handler;
  }

  /** Fire the device-lost handler the app registered (D-714 recovery path). */
  emitDeviceLost(): void {
    this.deviceLostHandler?.();
  }

  dispose(): void {
    this.disposed = true;
    this.calls.dispose += 1;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  get frameCount(): number {
    return this.calls.render.length;
  }

  get stats(): MockRendererStats {
    return {
      framesRendered: this.calls.render.length,
      framesUpdated: this.calls.update.length,
      resizes: this.calls.resize.length,
      zonesApplied: this.calls.setActiveZones.length,
      entitiesSynced: this.calls.entities.length,
      entitiesRemoved: this.calls.removed.length,
      vfxSpawned: this.calls.vfx.length,
      cameraUpdates: this.calls.camera.length,
      lastCamera: this.calls.camera.at(-1),
      lastZones: this.calls.setActiveZones.at(-1),
      disposed: this.disposed,
    };
  }

  private guard(): void {
    if (this.disposed) throw new Error("MockRenderer used after dispose");
  }
}

export interface MockRendererStats {
  readonly framesRendered: number;
  readonly framesUpdated: number;
  readonly resizes: number;
  readonly zonesApplied: number;
  readonly entitiesSynced: number;
  readonly entitiesRemoved: number;
  readonly vfxSpawned: number;
  readonly cameraUpdates: number;
  readonly lastCamera: CameraState | undefined;
  readonly lastZones: ActiveZone[] | undefined;
  readonly disposed: boolean;
}
