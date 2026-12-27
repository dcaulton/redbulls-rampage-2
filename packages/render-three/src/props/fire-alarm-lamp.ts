/**
 * PRNK-003 — the fire-alarm lamp: the pull station's own prop, flashing red while the alarm rings.
 *
 * D-764 (`docs/ws5/00_decisions.md`) settled the shape, and every odd choice here follows from it:
 *
 * - **The lamp is the prop, not an effect.** `prop.fire_alarm.basic` already stands in `hallway.north_1` at
 *   `(-1.9, 0, 39.7)` with a housing and a gong (`props/prop-dressing.ts:245`). Adding a second mesh at the same
 *   coordinates would be a second object to stream, budget and dispose for a thing the scene already has, so this
 *   file borrows the prop's parts, paints them, and gives them back.
 * - **It is not in the VFX ledger.** `vfx-ledger.ts` spawns pooled markers with a lifetime and a cap; a fire alarm
 *   is none of those three things — it belongs to a prop, its length is authored in the prank (10.0 s), and one
 *   alarm in a hallway will never reach a cap. D-764 says render-side prop state, and prop state is what this is.
 * - **It holds no clock of its own.** Boot owns how long the alarm lasts — that is game time, and game-core's
 *   `PrankExecutor` already publishes it — because a lamp that switched itself off on wall time would disagree
 *   with the bell the moment the game paused. This class answers two questions only: *is it armed* (boot says so)
 *   and *what does the current instant look like* (the adapter's frame says so).
 * - **It restores what it borrows.** Every mesh's original material is remembered and handed back on the off
 *   phase, on stop, and on dispose. The pack's palette belongs to `PropMaterialCache`, which frees it on zone
 *   unload; the one material this class adds is its own, and it frees that itself.
 *
 * Blink rate is 1 Hz at a 50% duty cycle (D-764): half a second lit, half a second dark, measured off the
 * adapter's game clock, so pausing the game freezes the lamp mid-phase rather than letting it out-run the alarm.
 */

import { Color, MeshStandardMaterial, type Mesh, type Object3D } from "three";

/**
 * The prop whose silhouette becomes the lamp.
 *
 * `packages/content/json/props/hallway_north_1.json` is the only record with this id, and `prop-geometry.ts:951`
 * stamps `userData.propRecordId` onto every part it builds for a record — that tag, not a name lookup or a walk
 * down an assumed hierarchy, is how the parts are found.
 */
export const FIRE_ALARM_PROP_RECORD_ID = "prop.fire_alarm.basic";

/** Cycles per second while the alarm rings (D-764: 1 Hz). */
export const FIRE_ALARM_LAMP_BLINK_HZ = 1;

/**
 * The red of a lit alarm lens.
 *
 * Brighter than the pack's two fire-alignment reds — the housing's `0xa3251f` and the gong's `0xe8503f`
 * (`props/kind-palette.ts:56,88`) — because those are the colours of painted metal in a hallway and a lit lamp is
 * the brightest thing in the shot. Emissive as well as base colour: 06's baked lighting is a hemisphere plus one
 * key, and a lamp that only changed its diffuse colour would go *darker* when it should go brighter.
 */
export const FIRE_ALARM_LAMP_COLOR = 0xff2a1a;

/** How long one half of a blink lasts, in ms — the boundary the phase is measured against. */
export const FIRE_ALARM_LAMP_HALF_PERIOD_MS = 1000 / FIRE_ALARM_LAMP_BLINK_HZ / 2;

export interface FireAlarmLampOptions {
  /** The prop record to paint. Overridable so a test can drive a stand-in prop without authoring content. */
  readonly propRecordId?: string;
  /** The lit colour. Overridable for the same reason, and because Art may yet pick a different red. */
  readonly color?: number;
  /** Where warnings go — the adapter's own `warn`, so a lamp with nothing to light says so once. */
  readonly warn?: (message: string) => void;
}

export interface FireAlarmLampStatus {
  /** Whether boot has the alarm running. */
  readonly armed: boolean;
  /** Whether the lamp is red *right now* — `armed` and on this half of the blink. */
  readonly lit: boolean;
  /** How many prop parts are currently wearing the lamp's material. */
  readonly paintedMeshes: number;
}

/**
 * The fire alarm's blinking lamp, as render-side prop state.
 *
 * Constructed by `ThreeRenderer`, pumped by its `update(frame)`, and switched by its `setFireAlarmLamp(active)` —
 * the seam `apps/web`'s renderer port reaches, since `IRenderer` itself is Architecture-owned.
 */
export class FireAlarmLamp {
  private readonly propRecordId: string;
  private readonly color: number;
  private readonly warn: (message: string) => void;
  /** The prop's parts and the material each arrived with — what {@link restore} hands back, unchanged. */
  private readonly borrowed = new Map<Mesh, Mesh["material"]>();
  /** Made on the first blink, not in the constructor: a game that never pulls the alarm allocates nothing. */
  private lampMaterial: MeshStandardMaterial | null = null;
  private disposed = false;
  private armed = false;
  private lit = false;
  private warnedEmpty = false;

  /**
   * @param propRoots where to look for the prop's parts — the adapter's zone root, behind a getter, because zones
   * stream in and out and the alarm may be pulled in one that has not arrived yet.
   */
  constructor(
    private readonly propRoots: () => readonly Object3D[],
    options: FireAlarmLampOptions = {},
  ) {
    this.propRecordId = options.propRecordId ?? FIRE_ALARM_PROP_RECORD_ID;
    this.color = options.color ?? FIRE_ALARM_LAMP_COLOR;
    this.warn = options.warn ?? ((message: string) => console.warn(`[render-three] ${message}`));
  }

  get status(): FireAlarmLampStatus {
    return { armed: this.armed, lit: this.lit, paintedMeshes: this.borrowed.size };
  }

  /**
   * Start or stop the alarm's lamp.
   *
   * Asking twice is a no-op, which is what lets boot's alarm timer call this on its own boundaries without caring
   * whether a second prank already did. Stopping restores immediately: an alarm that has ended must not leave a red
   * prop standing in the hallway until the next blink happens to darken it.
   *
   * Arming with no prop in the scene still arms. The zone may stream in a second later, and an alarm pulled at the
   * far end of `hallway.north_1` should start flashing when its zone arrives rather than being lost because the
   * player could not see it yet.
   */
  setBlinking(active: boolean): void {
    if (this.disposed || this.armed === active) return;
    this.armed = active;
    if (!active) this.restore();
  }

  /**
   * Advance the blink to `elapsedMs`.
   *
   * The adapter passes its game clock — the same millisecond counter the camera rig eases against — so the phase is
   * a pure function of game time: a paused game holds the last phase, a rebuilt renderer starts a fresh one, and a
   * test can drive it by handing over instants instead of waiting for them.
   */
  update(elapsedMs: number): void {
    if (this.disposed || !this.armed) return;
    if (!Number.isFinite(elapsedMs)) return;
    const lit = Math.floor(elapsedMs / FIRE_ALARM_LAMP_HALF_PERIOD_MS) % 2 === 0;
    if (lit === this.lit) return;
    this.lit = lit;
    if (lit) this.paint();
    else this.restore();
  }

  /**
   * Hand every borrowed material back and free the lamp's own.
   *
   * The adapter calls this before it disposes its zone subtrees, so a subtree never carries a material this file is
   * about to free and `disposeSubtree` never frees one it does not own. Afterwards the lamp is inert — `setBlinking`
   * and `update` do nothing — and `status` says so rather than reporting the last prank's request.
   */
  dispose(): void {
    if (this.disposed) return;
    this.restore();
    this.disposed = true;
    this.armed = false;
    this.lit = false;
    this.lampMaterial?.dispose();
    this.lampMaterial = null;
  }

  /** Swap the prop's parts onto the lamp material. Idempotent per mesh, so a zone arriving mid-alarm is safe. */
  private paint(): void {
    const meshes = this.findParts();
    if (meshes.length === 0) {
      if (!this.warnedEmpty) {
        this.warnedEmpty = true;
        this.warn(
          `the fire-alarm lamp is ringing but no prop part carries propRecordId "${this.propRecordId}", so ` +
            "nothing is flashing — the zone is either not streamed in yet or the prop record is absent",
        );
      }
      return;
    }
    const material = this.material();
    if (material === null) return;
    for (const mesh of meshes) {
      const original = mesh.material;
      if (original === material) continue;
      // A mesh with a material array is not something this pack builds (`prop-geometry.ts:949` gives every part
      // exactly one), and swapping one would mean inventing a rule about which slot of it flashes.
      if (Array.isArray(original)) continue;
      this.borrowed.set(mesh, original);
      mesh.material = material;
    }
  }

  /** Give back every borrowed material and mark the lamp dark, whether or not it was mid-blink. */
  private restore(): void {
    for (const [mesh, original] of this.borrowed) mesh.material = original;
    this.borrowed.clear();
    this.lit = false;
  }

  /** The one material every painted part wears. Made on first use, freed by {@link dispose}. */
  private material(): MeshStandardMaterial | null {
    if (this.disposed) return null;
    if (this.lampMaterial === null) {
      this.lampMaterial = new MeshStandardMaterial({
        color: new Color(this.color),
        emissive: new Color(this.color),
        emissiveIntensity: 1,
      });
      this.lampMaterial.name = "rbr2.fire-alarm-lamp";
    }
    return this.lampMaterial;
  }

  /**
   * Every part of the alarm's prop currently in the scene graph, found by the tag `prop-geometry.ts` stamps.
   *
   * Called at most twice a second while the alarm rings, over a zone root of a few dozen groups — which is why it
   * traverses instead of caching: a cached list goes stale the moment `ZoneRoots` streams the hallway out and back
   * in, and a stale list is a lamp that stops working after the player walks away and returns.
   */
  private findParts(): Mesh[] {
    const found: Mesh[] = [];
    for (const root of this.propRoots()) {
      root.traverse((object) => {
        const candidate = object as Partial<Mesh> & { userData?: Record<string, unknown> };
        if (candidate.isMesh !== true) return;
        if (candidate.userData?.propRecordId !== this.propRecordId) return;
        found.push(object as Mesh);
      });
    }
    return found;
  }
}

