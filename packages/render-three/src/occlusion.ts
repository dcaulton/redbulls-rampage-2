/**
 * Camera occlusion pull-in (D-431, D-434, D-443, D-1023; RNDR-004 Deliverable 4).
 *
 * When something stands between the player and the chase camera, the camera comes in instead of drawing
 * the player through it — and it comes in *gradually*, because D-434 calls a hard cut "jarring". The
 * canonical behaviour is stated three times in the docs (D-431's ray pulls to the hit point, PAL-3's "the
 * camera pulls in instead of clipping through the wall", D-1023's "the camera pulls in over ~200 ms rather
 * than teleporting") and implemented nowhere: `grep -rn occlusion packages/render-three/src` is empty, and
 * D-1023's open item "no occlusion raycast (D-431)" is this file.
 *
 * Why a scale rather than a point: the arm length comes out of {@link orbitPosition}, which is the one
 * expression of chase geometry RNDR-001a fixed down and RNDR-005 will reuse. Shortening a *scale* leaves
 * the orbit math alone, keeps the eye on the orbit sphere for any yaw/pitch, and gives the smoothing
 * something monotonic to move. A controller that computed its own eye position would be a second chase
 * formula, which is the failure D-443 exists to prevent.
 *
 * Two rules the tests pin, both of which are ways this feature could be silently wrong:
 *
 *  - **A short clear distance shortens the arm rather than pulling the camera through.** D-434 says so
 *    explicitly, and `minArmMetres` implements it: a hit 5 cm from the head does not put the eye 5 cm from
 *    the head, it parks the arm at its floor. In `fps` framing the floor *is* the arm length, so that
 *    preset's zoom deliberately sits at the minimum and the clamp stops pulling.
 *  - **The probe is padded.** The ray stops `probePadding` short of the desired eye, so a wall the camera
 *    is already sitting inside — the normal state of a zoomed-out `close` preset — does not read as an
 *    occluder and permanently pin the arm at its floor. Without the padding, "the camera is inside the
 *    wall" and "the wall is in front of the camera" are the same query, and the camera never comes back out.
 */

import type { QualityTier, RayHit, Vector3 } from "@rbr2/shared";

/**
 * The scene ray this controller is allowed to fire.
 *
 * Shape-identical to `IRenderer.raycastScene` minus its optional filter, which is what lets the adapter
 * hand this the same cast whether the query arrives through the D-728 capability probe or from a rig that
 * owns the answer. `null` — "nothing between here and there" — is the only legal negative; a throw is the
 * caller's problem and propagates, because a scene ray that cannot answer has to be visible in a console
 * rather than read as "the corridor is clear" (D-728's absent-method rule).
 */
export type SceneRayFn = (origin: Vector3, dir: Vector3, maxDistance: number) => RayHit | null;

/** One tier's occlusion tuning. Distances are metres; rates are arm-scale units per second. */
export interface OcclusionTuning {
  /** How far short of the desired eye the probe stops. See the module note. */
  readonly probePadding: number;
  /** The shortest arm the clamp will accept. In `fps` framing this *is* the arm, so the clamp idles. */
  readonly minArmMetres: number;
  /** How fast the arm comes in, in scale units per second. 5/s is a full pull in 200 ms (D-1023). */
  readonly pullInScalePerSecond: number;
  /**
   * How fast the arm extends again once the way clears, in scale units per second.
   *
   * Deliberately slower than the pull-in: a flickering occluder (a door, a railing, another player
   * walking past) would otherwise produce a camera that breathes in and out at the flicker rate. Coming in
   * fast keeps the player visible; going out slowly stops the breathing from reading as two cameras
   * fighting. D-434 bans hard cuts in both directions, so this is a rate rather than a snap.
   */
  readonly releaseScalePerSecond: number;
  /** Arm-scale differences below this count as arrived, so a settled camera stops ticking. */
  readonly settleEpsilonScale: number;
}

/**
 * Per-tier occlusion tuning (06 "Quality tiers").
 *
 * Only the *cost* side varies by tier: the probe is one ray against the scene either way, so what the low
 * tier gives up is padding precision (a coarser probe tolerates a slightly deeper frame penetration) and a
 * faster release, which is fewer frames of easing to recompute. The pull-in rate is identical across tiers
 * — D-1023's ~200 ms is a legibility requirement, and a low-tier player with a snapping camera is not
 * getting the game.
 */
export const OCCLUSION_TUNING: Record<QualityTier, OcclusionTuning> = {
  low: {
    probePadding: 0.3,
    minArmMetres: 0.6,
    pullInScalePerSecond: 5,
    releaseScalePerSecond: 4,
    settleEpsilonScale: 0.01,
  },
  medium: {
    probePadding: 0.2,
    minArmMetres: 0.5,
    pullInScalePerSecond: 5,
    releaseScalePerSecond: 3,
    settleEpsilonScale: 0.005,
  },
  high: {
    probePadding: 0.15,
    minArmMetres: 0.45,
    pullInScalePerSecond: 5,
    releaseScalePerSecond: 2.5,
    settleEpsilonScale: 0.005,
  },
};


/**
 * D-410: the camera targets head height, not the feet.
 *
 * The player's authoritative transform is the base of the capsule — that is what Rapier's collider is
 * built from and what `playerRenderEntity` draws — so `CameraState.target` as shipped aimed the orbit at
 * the floor. The point is not cosmetic: D-410's complaint is that aiming at the feet "reduces visibility
 * of NPCs and interactables" and "makes the camera feel like it is tracking a box", and the yaw-0
 * coincidence that makes the error invisible while walking north is the reason nobody noticed it.
 *
 * The value is taken from the shipped player collider rather than invented: `PLAYER_CAPSULE`
 * (`packages/physics-rapier/src/backend.ts`) is `{ radius: 0.35, halfHeight: 0.6 }`, a 1.9 m capsule whose
 * mid-body sits at 0.95 m and whose top at 1.9 m. 1.2 puts the orbit's aim just above mid-body — shoulder
 * height for a body drawn 1.9 m tall — which is what D-410 asks for: not the floor, not the top of the
 * head, and not a number that has to be re-derived when `CHAR-001` owns stance.
 *
 * Living in `@rbr2/render-three` rather than next to the capsule is a dependency-direction fact, not a
 * preference: 07's package rules forbid `apps/web` from owning render geometry constants, which is exactly
 * why the pre-RNDR-004 `renderer-setup.ts` pitch — the one that silently overrode the rig's own pitch —
 * could not be moved from the inside.
 */
export const PLAYER_CAMERA_TARGET_OFFSET_Y = 1.2;

/** The point the orbit is measured from: the player's position raised to head height (D-410). */
export function cameraTargetFor(
  playerPosition: Vector3,
  offsetY: number = PLAYER_CAMERA_TARGET_OFFSET_Y,
): Vector3 {
  const y = Number.isFinite(playerPosition.y) ? playerPosition.y + offsetY : 0;
  return { x: playerPosition.x, y, z: playerPosition.z };
}

/** What one probe of the corridor between the player and the desired eye found. */
export interface OcclusionProbe {
  /** The arm scale the probe asks for, already clamped to `[minArm/armLength, 1]`. */
  readonly scale: number;
  /** The hit that caused the pull-in, or `null` for a clear corridor. */
  readonly hit: RayHit | null;
  /** The full arm length the probe measured against — the denominator of `scale`. */
  readonly armLength: number;
}

/**
 * Fires the one ray the chase camera needs and translates the answer into an arm scale.
 *
 * The probe runs from the head-height target outward along the orbit arm, stopping `probePadding` short
 * of where the camera wanted to be. A `null` answer means the corridor is clear and the arm keeps its
 * full length; a hit shortens the arm to just beyond the hit face, never below `minArmMetres`.
 *
 * An arm already at or below the minimum is answered without firing at all. That is not a shortcut to
 * save a raycast: at that length there is no corridor left to probe, and firing would ask "is something
 * in front of the camera?" of a camera already pulled in as far as the tuning allows — which is the
 * question that, answered yes, would hold the arm down forever.
 */
export function probeOcclusion(
  from: Vector3,
  desiredEye: Vector3,
  cast: SceneRayFn | null,
  tuning: OcclusionTuning,
): OcclusionProbe {
  const offset = {
    x: desiredEye.x - from.x,
    y: desiredEye.y - from.y,
    z: desiredEye.z - from.z,
  };
  const armLength = Math.hypot(offset.x, offset.y, offset.z);
  if (!Number.isFinite(armLength) || armLength <= tuning.minArmMetres) {
    return { scale: 1, hit: null, armLength: Number.isFinite(armLength) ? armLength : 0 };
  }
  if (cast === null) return { scale: 1, hit: null, armLength };
  const direction = { x: offset.x / armLength, y: offset.y / armLength, z: offset.z / armLength };
  const reach = armLength - tuning.probePadding;
  if (reach <= 0) return { scale: 1, hit: null, armLength };
  const hit = cast(from, direction, reach);
  if (hit === null) return { scale: 1, hit: null, armLength };
  const allowed = Math.max(tuning.minArmMetres, hit.distance + tuning.probePadding);
  return { scale: Math.min(1, allowed / armLength), hit, armLength };
}


/**
 * Moves `current` toward `target` by at most `rate * elapsedMs`, with a settle epsilon.
 *
 * Rate-limited rather than blended, because the quantity being moved is an arm *scale* the probe sets
 * from scratch every frame: blending toward a target that itself changes when the camera moves would make
 * the pull-in speed depend on the arm length and the yaw. A rate in scale-units-per-second gives D-1023
 * the property it actually states — worst case 200 ms, and the same 200 ms at every distance.
 */
export function approachArmScale(
  current: number,
  target: number,
  ratePerSecond: number,
  elapsedMs: number,
  epsilon: number,
): number {
  if (!Number.isFinite(current)) return target;
  if (!Number.isFinite(target)) return current;
  const delta = target - current;
  if (Math.abs(delta) <= epsilon) return target;
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || !Number.isFinite(ratePerSecond)) return current;
  const step = ratePerSecond * (elapsedMs / 1000);
  if (Math.abs(delta) <= step) return target;
  return current + Math.sign(delta) * step;
}

/** What {@link OcclusionClamp.resolve} answered, for the caller to record and the overlay to show. */
export interface OcclusionResolution {
  /** Where to put the eye this frame. */
  readonly eye: Vector3;
  /** The arm scale in force after this frame's easing. */
  readonly armScale: number;
  /** True when the arm is shorter than the framing asked for. */
  readonly blocked: boolean;
  /** What is blocking the view, or `null`. */
  readonly hitEntityId: string | null;
}

/**
 * One adapter's occlusion clamp: the probe plus the easing that makes the probe's answer playable.
 *
 * The clamp owns exactly one number — the arm scale — and one rate limit on it. It never writes a
 * `CameraState`, never touches a Three object, and never decides what the framing should be: the caller
 * hands it the eye the framing wanted (`orbitPosition` of the head-height target and the rig's own
 * distance/yaw/pitch) and takes back the eye to actually use. Keeping those apart is what lets Boundary
 * 5's zoom clamp and D-434's easing be tuned, tested and argued about separately, and it is why a test can
 * pin "blocked for 100 ms then clear" without a GPU.
 *
 * The scale survives across frames, which is the whole point: the probe answers a *target*, and D-434's
 * "over ~200 ms, not teleport" is a statement about the path to that target.
 */
export class OcclusionClamp {
  private scale = 1;
  private hit: RayHit | null = null;

  constructor(private readonly tuning: OcclusionTuning = OCCLUSION_TUNING.high) {}

  /** The arm scale in force. 1 means the framing's own distance is being used untouched. */
  get armScale(): number {
    return this.scale;
  }

  /** The hit that is currently blocking, or `null` — what the debug overlay's occlusion segment reads. */
  get lastHit(): RayHit | null {
    return this.hit;
  }

  /** Whether the arm is currently shorter than asked. */
  get blocked(): boolean {
    return this.scale < 1 - this.tuning.settleEpsilonScale;
  }

  /** Drops the pull-in. Called on respawn and on a preset change, where an inherited scale would be a lie. */
  reset(): void {
    this.scale = 1;
    this.hit = null;
  }

  /**
   * Probes the corridor and eases the arm toward the answer, returning the eye to use this frame.
   *
   * `cast` is `null` for a renderer with no scene ray (D-728's capability probe), which is the same input
   * as a clear corridor — the arm keeps its length. That equivalence is deliberate, and it is also the
   * documented cost of the optional method: no ray, no pull-in, and the packet says so rather than
   * inventing a proxy for level geometry.
   */
  resolve(
    from: Vector3,
    desiredEye: Vector3,
    cast: SceneRayFn | null,
    elapsedMs: number,
  ): OcclusionResolution {
    const probe = probeOcclusion(from, desiredEye, cast, this.tuning);
    const rate =
      probe.scale < this.scale ? this.tuning.pullInScalePerSecond : this.tuning.releaseScalePerSecond;
    this.scale = approachArmScale(
      this.scale,
      probe.scale,
      rate,
      elapsedMs,
      this.tuning.settleEpsilonScale,
    );
    this.hit = probe.hit;
    const arm = probe.armLength * this.scale;
    const eye =
      probe.armLength === 0
        ? { ...desiredEye }
        : {
            x: from.x + (desiredEye.x - from.x) * (arm / probe.armLength),
            y: from.y + (desiredEye.y - from.y) * (arm / probe.armLength),
            z: from.z + (desiredEye.z - from.z) * (arm / probe.armLength),
          };
    return {
      eye,
      armScale: this.scale,
      blocked: this.blocked,
      hitEntityId: probe.hit?.entityId ?? null,
    };
  }
}
