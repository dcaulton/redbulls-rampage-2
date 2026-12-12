/**
 * Renderer adapter contract.
 *
 * Verbatim shape from 07_TECH_ARCHITECTURE.md "Renderer abstraction — IRenderer".
 *
 * Rules enforced by this file:
 *   - game-core never touches Three.js objects: entities are plain descriptors.
 *   - VFX cues reference content IDs, never Three.js classes.
 *   - The renderer owns quality-tier degradation and must not change gameplay.
 */

import type { EntityId, VfxId, ZoneId } from "./ids";
import type { Transform, Vector3 } from "./geometry";
import type { QualityTier, RendererBackend } from "./events";

export interface RendererOptions {
  /** Force a backend rather than auto-detecting. Used by tests and the debug overlay. */
  readonly forceBackend?: RendererBackend;
  readonly qualityTier?: QualityTier;
  /** Called with progress while capability detection / init runs. */
  readonly onStatus?: (message: string) => void;
}

export interface ActiveZone {
  readonly zoneId: ZoneId;
  /** 0..1 stream blend weight; 1 = fully loaded and visible. */
  readonly weight: number;
}

export type RenderPrimitive =
  | { readonly kind: "box"; readonly size: Vector3 }
  | { readonly kind: "sphere"; readonly radius: number }
  | { readonly kind: "capsule"; readonly radius: number; readonly height: number }
  | { readonly kind: "mesh"; readonly meshId: string };

export interface RenderEntity {
  readonly entityId: EntityId;
  readonly primitive: RenderPrimitive;
  readonly transform: Transform;
  /** Hex color, 0xRRGGBB. */
  readonly color?: number;
  readonly visible?: boolean;
  /** Debug label rendered in dev builds for interactables/entities. */
  readonly debugLabel?: string;
}

export interface VfxCue {
  readonly vfxId: VfxId;
  readonly position: Vector3;
  readonly attachTo?: EntityId;
  readonly scale?: number;
}

export interface CameraState {
  /** Third-person hybrid orbit. Canon: orbit input responds (09 acceptance). */
  readonly target: Vector3;
  readonly distance: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fieldOfViewDeg: number;
}

export interface RenderFrame {
  /** Simulation tick the frame is interpolated against. */
  readonly tick: number;
  /** Interpolation alpha in [0,1) between tick-1 and tick. */
  readonly alpha: number;
  readonly camera: CameraState;
}

export interface RendererCapability {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;
  readonly reason: string;
  readonly webgpu: {
    readonly adapterPresent: boolean;
    readonly error?: string;
  };
  readonly webgl2: {
    readonly available: boolean;
    readonly error?: string;
  };
}

export interface IRenderer {
  readonly backend: RendererBackend;
  readonly qualityTier: QualityTier;

  init(canvas: HTMLCanvasElement, options: RendererOptions): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  setActiveZones(zones: readonly ActiveZone[]): Promise<void>;
  update(frame: RenderFrame): void;
  render(frame: RenderFrame): void;

  createOrUpdateEntity(entity: RenderEntity): void;
  removeEntity(entityId: EntityId): void;
  spawnVfx(cue: VfxCue): void;
  setCameraState(state: CameraState): void;
  dispose(): void;

  onDeviceLost?: (handler: () => void) => void;
}
