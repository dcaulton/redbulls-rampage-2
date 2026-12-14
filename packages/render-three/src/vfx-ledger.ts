/**
 * VFX cue bookkeeping (RNDR-001a).
 *
 * 06 "VFX rules": pool frequently used VFX, keep them readable and short-lived. 07
 * says a VFX cue references a content id (`VfxId`) rather than an effect class, and
 * `VfxCue` carries only `{ vfxId, position, attachTo?, scale? }` — no particle data,
 * no duration. So this ledger does the three things that can be done honestly with
 * that shape:
 *   1. place a stand-in marker at the cue position (one shared geometry + material for
 *      every cue, i.e. pooled rather than per-cue allocation),
 *   2. expire it after `VFX_LIFETIME_TICKS` so an abandoned cue cannot accumulate,
 *   3. count active cues against the 06 VFX budget and refuse to add more when the
 *      scene is at the ceiling — dropping a puff is a visual loss, freezing the frame
 *      is not.
 *
 * Two gaps are stated rather than papered over:
 *   - `attachTo` is not honoured: `RenderFrame` carries no entity transforms, so there
 *     is nothing to re-attach a marker to each frame. The cue id and position are
 *     recorded either way, and `attachedCueCount()` reports what was ignored.
 *   - Particle-level effects need the `art/vfx/*_particles.json` manifests (06 asset
 *     layout), which Art has not delivered; counting is per cue instance.
 */

import { Mesh, type Material, type Object3D, type BufferGeometry } from "three";
import type { VfxCue } from "@rbr2/shared";

/** Half a second at 60 Hz. 06: "Keep VFX readable and short-lived." */
export const VFX_LIFETIME_TICKS = 30;

/** Default size of a stand-in marker, in metres, when a cue omits `scale`. */
export const VFX_DEFAULT_SCALE = 0.4;

export interface VfxRecord {
  readonly cue: VfxCue;
  readonly spawnedTick: number;
  readonly object: Object3D;
}

/** Makes the marker for one cue. Injected so tests need no GPU resources. */
export type VfxMarkerFactory = (cue: VfxCue) => Object3D;

/** The pooled default: caller supplies the shared geometry + material. */
export function createPooledMarker(
  cue: VfxCue,
  geometry: BufferGeometry,
  material: Material,
): Mesh {
  const mesh = new Mesh(geometry, material);
  const scale = cue.scale ?? 1;
  mesh.scale.setScalar(VFX_DEFAULT_SCALE * scale);
  mesh.position.set(cue.position.x, cue.position.y, cue.position.z);
  mesh.name = `vfx:${cue.vfxId}`;
  return mesh;
}

export class VfxLedger {
  private records: VfxRecord[] = [];
  private dropped = 0;

  constructor(
    private readonly parent: Object3D,
    private readonly markerFor: VfxMarkerFactory,
    private readonly limit: number,
    private readonly warn: (message: string) => void = () => {},
    private readonly lifetimeTicks: number = VFX_LIFETIME_TICKS,
  ) {}

  activeCount(): number {
    return this.records.length;
  }

  /** Cues refused because the budget was already full. */
  droppedCount(): number {
    return this.dropped;
  }

  attachedCueCount(): number {
    return this.records.filter((record) => record.cue.attachTo !== undefined).length;
  }

  active(): readonly VfxRecord[] {
    return this.records;
  }

  /**
   * Spawns a cue, or returns `null` when the budget is full. The budget is checked
   * before any object is created so an over-budget scene allocates nothing.
   */
  spawn(cue: VfxCue, tick: number): VfxRecord | null {
    if (this.records.length >= this.limit) {
      this.dropped += 1;
      this.warn(
        `VFX budget full (${this.limit} active, 06 performance budgets); dropped ${cue.vfxId} at tick ${tick}`,
      );
      return null;
    }
    const object = this.markerFor(cue);
    this.parent.add(object);
    const record: VfxRecord = { cue, spawnedTick: tick, object };
    this.records.push(record);
    return record;
  }

  /**
   * Expires cues older than the lifetime. Driven by `update(frame)`, so expiry follows
   * simulation time rather than wall-clock — a paused or throttled tab does not silently
   * clear the player's smoke.
   */
  age(tick: number): number {
    const survivors: VfxRecord[] = [];
    let expired = 0;
    for (const record of this.records) {
      if (tick - record.spawnedTick >= this.lifetimeTicks) {
        this.expire(record);
        expired += 1;
      } else {
        survivors.push(record);
      }
    }
    this.records = survivors;
    return expired;
  }

  private expire(record: VfxRecord): void {
    record.object.parent?.remove(record.object);
    // The marker's geometry and material are the pooled pair owned by the adapter's
    // ResourceLedger, so only the node itself is dropped.
  }

  clear(): void {
    for (const record of this.records) this.expire(record);
    this.records = [];
  }
}
