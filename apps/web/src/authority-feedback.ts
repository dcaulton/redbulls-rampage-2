/**
 * AUTH-005 — the authority's state readable *in the world*, not only in the debug panel (D-903).
 *
 * AUTH-004 made the state legible on the screen that is not the game: the corner chip, the panel row, the
 * `authorities:` overlay segment. Its own header records why it stopped there — the renderer draws no in-world
 * label text (`render-three.ts:1073` registers labels and ships no sprite pipeline) and `RenderEntity.color`
 * reaches the built primitives but not a glTF rig's materials (`entity-visuals.ts:344-352`, per-slot colour
 * explicitly unimplemented per `gltf-character.ts:24-30`). Both of those live in `packages/render-three/**`,
 * which this packet may not touch. So the cue added here is the one channel that works today and asks nothing of
 * the renderer: **two small shell-owned `RenderEntity`s of a built primitive**, painted from the state the shell
 * is already reporting.
 *
 * What a player sees when a monitor is on screen:
 *
 * 1. a **state disc** flat on the floor under the monitor — the chip's hue, wider the hotter the state is;
 * 2. a **sight beacon** floating above its head — near-white while the authority has an unobstructed line to
 *    Roger, dark slate while that line is blocked, and *absent* when nothing can answer the question.
 *
 * Both are presentation of a state the shell already holds, never a state of their own. Nothing here advances
 * `packages/game-core/src/authorities/state-machine.ts`: a panel-forced `chase` paints a red disc and stops — no
 * event, no suspicion timer, no pursuit, no catch. AUTH-004's falsifier, inherited whole.
 *
 * Two choices worth stating rather than burying:
 *
 * - **The ids are namespaced `fx.`, not `char.` or `authority.`** — see
 *   {@link AUTHORITY_STATE_MARKER_ENTITY_ID}. D-748's "exactly one authority entity" is a rule about bodies, and
 *   AUTH-001's integration guard pins it by forbidding a second authority namespace; these two entities are
 *   effects drawn beside that one body, and naming them effects keeps that guard's teeth.
 * - **The colours come from AUTH-004's table** through {@link authorityStateCue} rather than a second palette: one
 *   statement of "green calm, amber curious, red hot" (`docs/ws8/00_decisions.md` D-903) read by two surfaces, so
 *   the chip and the world can never disagree about what `chase` looks like.
 */
import type {
  AuthorityState,
  EntityId,
  IPhysics,
  IRenderer,
  RenderEntity,
  Vector3,
} from "@rbr2/shared";

import { authorityStateCue } from "./renderer-setup";

/**
 * The disc on the floor under the monitor: the state as a hue and a size.
 *
 * `fx.` on purpose. The character-binding rules (D-734, D-748) make a `char.*` id a claim on a content record,
 * and AUTH-001's integration guard (`test/patrol-boot-render.test.ts:318`) fails on any extra `patrol.*` or
 * `authority.*` entity so a second monitor body cannot slip in. This is neither: a flat box with no record behind
 * it, named as an effect so that guard keeps reading as "no second body" rather than "no second anything". Not
 * `prop.` either — prop entities are the pack's, placed once at mount — a per-frame shell write wearing a content
 * prefix would be a lie.
 */
export const AUTHORITY_STATE_MARKER_ENTITY_ID: EntityId = "fx.authority_state_marker";

/** The beacon above the monitor's head: the line-of-sight answer. Same `fx.` reasoning as the marker's id. */
export const AUTHORITY_SIGHT_BEACON_ENTITY_ID: EntityId = "fx.authority_sight_beacon";

/**
 * How wide the state disc is, per state, in metres.
 *
 * Size carries the escalation so the cue survives a colour-blind reader and a grey afternoon: `patrol` is a small
 * tile under the monitor, `chase` a disc wide enough to read as "this one has seen you and is coming". `return`
 * sits between the two — hot, but cooling — and `idle` (live, off-route, waiting on a waypoint) is the smallest,
 * because it is the least claim being made.
 */
export const AUTHORITY_STATE_MARKER_SIZE_M: Record<AuthorityState | "idle", number> = {
  patrol: 0.45,
  suspicious: 0.7,
  chase: 0.95,
  return: 0.6,
  idle: 0.35,
};

/** The disc's thickness — thin enough to read as painted on the floor rather than as a crate. */
export const AUTHORITY_STATE_MARKER_THICKNESS_M = 0.06;

/**
 * How far the disc sits above the snapshot's ground point, in metres.
 *
 * `PatrolRouteSnapshot.position` is the ground point (`route.ts:74` — "Ground point, unchanged from the authored
 * waypoints"), and a built box is centred on its own transform (the same convention as the capsule lift at
 * `renderer-setup.ts:913-921`). Half the thickness plus a hair, so the tile clears the floor rather than
 * z-fighting with the hallway.
 */
export const AUTHORITY_STATE_MARKER_LIFT_M = 0.04;

/** How high above the same ground point the sight ray leaves the monitor — chest height for a standing rig. */
export const AUTHORITY_SIGHT_ORIGIN_HEIGHT_M = 1.1;

/** How far above the ground point the beacon floats — over the monitor's head, not inside its rig. */
export const AUTHORITY_SIGHT_BEACON_HEIGHT_M = 2.35;

/** The beacon's size per line-of-sight answer; a blocked line is answered with a smaller, darker beacon. */
export const AUTHORITY_SIGHT_BEACON_SIZE_M: Record<"in_sight" | "hidden", number> = {
  in_sight: 0.26,
  hidden: 0.16,
};

/** Beacon colours: near-white means it can see you, slate means it cannot. Deliberately not state hues. */
export const AUTHORITY_SIGHT_IN_SIGHT_COLOUR = 0xf8fafc;
export const AUTHORITY_SIGHT_HIDDEN_COLOUR = 0x475569;

/** Below this the two points are the same point, and a ray from a body to itself answers nothing. */
export const AUTHORITY_SIGHT_MIN_DISTANCE_M = 0.05;

/** The colour painted when a cue colour arrives unparseable — grey, the `idle` reading, never `patrol` green. */
export const AUTHORITY_CUE_FALLBACK_COLOUR = 0x9ca3af;

/**
 * Whether the authority currently has an unobstructed line to Roger.
 *
 * `unknown` is a real answer and it draws an absence: no beacon. It means the question could not be asked — no
 * physics world, no player position, or an adapter that threw. `docs/ws8/01_sequence.md` asks for the LOS half
 * only "if a line-of-sight or occlusion query already exists"; `IPhysics.raycast` does (`physics.ts:122`), so the
 * query is made, and what is *not* done is inventing an answer when the query cannot produce one.
 */
export type AuthoritySightSignal = "in_sight" | "hidden" | "unknown";

/** What `boot.ts` reads off its own systems each rendered frame — facts, not conclusions. */
export interface AuthorityWorldCueInput {
  /**
   * The state being reported, or `null` for "no authority on screen" — the same `null`
   * {@link authorityStateCue} means. This is `authorityOverride ?? patrol.snapshot().state`: the override first,
   * because AUTH-004 settled that the shell reports what the panel forced, and the world cue has to agree with
   * the chip or the two surfaces tell two stories.
   */
  readonly state: AuthorityState | "idle" | null;
  /** Whether {@link state} is the debug override rather than what a system reported. */
  readonly forced: boolean;
  /** The monitor's ground point, or `null` when there is no body to hang a cue on. */
  readonly anchor: Vector3 | null;
  /** The one authority body's id, excluded from the sight ray so the monitor never occludes itself. */
  readonly authorityEntityId: EntityId | null;
  /** Roger's body centre, or `null` when no player body exists yet. */
  readonly playerPosition: Vector3 | null;
  /** Roger's id, excluded from the sight ray for the same reason. */
  readonly playerEntityId: EntityId | null;
}

/** {@link AuthorityWorldCueInput} plus the resolved line-of-sight answer — the pure layer's input. */
export interface AuthorityWorldCueFacts extends AuthorityWorldCueInput {
  readonly sight: AuthoritySightSignal;
}

/** The cue the world is being asked to show, in renderer-independent terms. */
export interface AuthorityWorldCue {
  readonly state: AuthorityState | "idle";
  readonly forced: boolean;
  /** 0xRRGGBB, derived from AUTH-004's chip foreground for {@link AuthorityWorldCue.state}. */
  readonly markerColour: number;
  readonly markerSizeM: number;
  readonly sight: AuthoritySightSignal;
  /** `null` exactly when {@link AuthorityWorldCue.sight} is `unknown`: no answer, no beacon. */
  readonly beaconColour: number | null;
  readonly beaconSizeM: number | null;
}

/**
 * `"#bbf7d0"` → `0xbbf7d0`.
 *
 * The bridge that lets the world cue read AUTH-004's table instead of restating it: the chip needs CSS strings
 * for `style.background`, `RenderEntity.color` wants a number (`renderer.ts:195-200` — "Hex color, 0xRRGGBB").
 * Anything the pattern does not recognise falls back to grey rather than to `NaN`, because a `NaN` colour reaches
 * the renderer as a material that reads as black and looks like an intentional night-time cue.
 */
export function cssColourToNumber(
  colour: string,
  fallback: number = AUTHORITY_CUE_FALLBACK_COLOUR,
): number {
  const match = /^#?([0-9a-f]{6})$/i.exec(colour.trim());
  if (match === null) return fallback;
  const parsed = Number.parseInt(match[1] ?? "", 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** The chip's own colour for a state, in the number form a descriptor wants. */
export function authorityStateMarkerColour(state: AuthorityState | "idle"): number {
  return cssColourToNumber(authorityStateCue(state).foreground);
}

/**
 * The one cue selection — the packet's exit gate is "test covers cue selection", over every state pair.
 *
 * Returns `null` — nothing to draw — when there is no authority on screen or no body to anchor the cue to. The
 * disc is always drawn when there is a state to report, `patrol` included: D-903's readability argument is that
 * the states differ, and a cue that appears only when things go wrong would make "the monitor is calm" and
 * "there is no monitor" look identical from the player's seat — the packet's own falsifier.
 */
export function authorityWorldCue(facts: AuthorityWorldCueFacts): AuthorityWorldCue | null {
  if (facts.state === null || facts.anchor === null) return null;
  const state = facts.state;
  const beacon = facts.sight === "unknown" ? null : facts.sight;
  return {
    state,
    forced: facts.forced,
    markerColour: authorityStateMarkerColour(state),
    markerSizeM: AUTHORITY_STATE_MARKER_SIZE_M[state] ?? AUTHORITY_STATE_MARKER_SIZE_M.idle,
    sight: facts.sight,
    beaconColour: beacon === null ? null : beaconColour(beacon),
    beaconSizeM: beacon === null ? null : AUTHORITY_SIGHT_BEACON_SIZE_M[beacon],
  };
}

/**
 * The descriptors for one frame's cue.
 *
 * Zero, one, or two: none without an authority, the disc alone with no line-of-sight answer, both once the
 * physics world has answered. These are ordinary `RenderEntity` records — a built `box`, a transform, a colour, a
 * debug label — so the renderer needs to know nothing about authority states, and the entities land in
 * `render-three`'s ordinary per-entity visual path like any other built primitive.
 */
export function authorityWorldCueEntities(facts: AuthorityWorldCueFacts): RenderEntity[] {
  const cue = authorityWorldCue(facts);
  if (cue === null || facts.anchor === null) return [];
  const anchor = facts.anchor;
  const stateWord = `${cue.state}${cue.forced ? " · forced" : ""}`;
  const entities: RenderEntity[] = [
    {
      entityId: AUTHORITY_STATE_MARKER_ENTITY_ID,
      primitive: {
        kind: "box",
        size: { x: cue.markerSizeM, y: AUTHORITY_STATE_MARKER_THICKNESS_M, z: cue.markerSizeM },
      },
      transform: {
        position: { x: anchor.x, y: anchor.y + AUTHORITY_STATE_MARKER_LIFT_M, z: anchor.z },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      },
      color: cue.markerColour,
      debugLabel: `${AUTHORITY_STATE_MARKER_ENTITY_ID} · ${stateWord}`,
    },
  ];
  if (cue.beaconColour !== null && cue.beaconSizeM !== null) {
    entities.push({
      entityId: AUTHORITY_SIGHT_BEACON_ENTITY_ID,
      primitive: { kind: "box", size: { x: cue.beaconSizeM, y: cue.beaconSizeM, z: cue.beaconSizeM } },
      transform: {
        position: { x: anchor.x, y: anchor.y + AUTHORITY_SIGHT_BEACON_HEIGHT_M, z: anchor.z },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      },
      color: cue.beaconColour,
      debugLabel: `${AUTHORITY_SIGHT_BEACON_ENTITY_ID} · ${cue.sight}`,
    });
  }
  return entities;
}

/**
 * Ask the physics world whether the monitor can see Roger.
 *
 * A ray from the monitor's chest to his, no longer than the distance between them: `IPhysics.raycast`
 * (`physics.ts:122`) answers with the nearest hit within `maxDist` or `null`, so "no hit" *is* "unobstructed
 * line". Both bodies are excluded by id — a monitor that occludes itself, or a Roger standing inside his own
 * collider, would otherwise answer `hidden` forever.
 *
 * Two honest limits, both recorded in `docs/packets/AUTH-005.md`:
 *
 * - this is a *geometry* line, not the authority's sight cone. `inSightCone` (AUTH-003) is the semantic answer
 *   and the machine that owns it is still not constructed by this shell (CR-7-1), so there is no cone to ask. A
 *   student walking between the two flips the beacon, which is a defensible reading of "blocked" and the one an
 *   `IPhysics` line can actually support.
 * - no `onlySemanticTags` filter is applied: `apps/web` authors no `semanticTag` on the bodies it creates, so a
 *   tag filter would filter everything away.
 *
 * A missing query, a missing endpoint, a degenerate distance, or an adapter that throws all answer `unknown`
 * rather than throwing out of a render frame.
 */
export function authoritySightSignal(
  query: Pick<IPhysics, "raycast"> | null | undefined,
  from: Vector3 | null,
  to: Vector3 | null,
  excludeEntityIds: readonly EntityId[] = [],
): AuthoritySightSignal {
  if (!query || !from || !to) return "unknown";
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!Number.isFinite(distance) || distance < AUTHORITY_SIGHT_MIN_DISTANCE_M) return "unknown";
  const direction = { x: dx / distance, y: dy / distance, z: dz / distance };
  try {
    const hit = query.raycast(
      from,
      direction,
      distance,
      excludeEntityIds.length > 0 ? { excludeEntityIds } : undefined,
    );
    if (hit === null || hit === undefined) return "in_sight";
    return Number.isFinite(hit.distance) ? "hidden" : "unknown";
  } catch {
    return "unknown";
  }
}

/** Where the sight ray leaves the monitor, given its ground point — chest height, so the floor is never in the way. */
export function authoritySightOrigin(anchor: Vector3): Vector3 {
  return { x: anchor.x, y: anchor.y + AUTHORITY_SIGHT_ORIGIN_HEIGHT_M, z: anchor.z };
}

/** The facts the pure layer wants, with the line-of-sight question asked on the way in. */
export function resolveAuthorityWorldCueFacts(
  input: AuthorityWorldCueInput,
  physics?: Pick<IPhysics, "raycast"> | null,
): AuthorityWorldCueFacts {
  const signal = authoritySightSignal(
    physics,
    input.anchor === null ? null : authoritySightOrigin(input.anchor),
    input.playerPosition,
    exclusionsFor(input),
  );
  return { ...input, sight: signal };
}

/** The renderer to write through, and optionally the physics world to ask the line-of-sight question of. */
export interface AuthorityWorldCueTarget {
  readonly renderer: Pick<IRenderer, "createOrUpdateEntity" | "removeEntity">;
  /** Absent or `null` means no LOS readout this boot — the beacon is withheld, the disc still shows. */
  readonly physics?: Pick<IPhysics, "raycast"> | null;
}

/**
 * Write this frame's world cue: the one entry point `boot.ts` calls.
 *
 * Absences ride the same frame as presences, and unconditionally: `removeEntity` on an id the adapter never saw
 * does not throw (`render-three.ts:795` — the same reason the crowd's removals are re-sent on every render-only
 * frame in `boot.ts`), so a cue that is gone is a cue removed rather than a cue remembered. That is what makes
 * forcing `patrol` after `chase` revert the world instead of stranding a red disc under a calm monitor.
 *
 * Returns how many entities it wrote — `0` means "nothing on screen" — so a caller or a test can count what the
 * frame actually handed the renderer rather than trusting the intent.
 */
export function applyAuthorityWorldCue(
  target: AuthorityWorldCueTarget,
  input: AuthorityWorldCueInput,
): number {
  const entities = authorityWorldCueEntities(resolveAuthorityWorldCueFacts(input, target.physics));
  const wanted = new Set<string>(entities.map((entity) => entity.entityId));
  for (const entity of entities) {
    target.renderer.createOrUpdateEntity(entity);
  }
  for (const id of [AUTHORITY_STATE_MARKER_ENTITY_ID, AUTHORITY_SIGHT_BEACON_ENTITY_ID]) {
    if (!wanted.has(id)) target.renderer.removeEntity(id);
  }
  return entities.length;
}

function beaconColour(sight: "in_sight" | "hidden"): number {
  return sight === "in_sight" ? AUTHORITY_SIGHT_IN_SIGHT_COLOUR : AUTHORITY_SIGHT_HIDDEN_COLOUR;
}

/** The sight ray's exclusions, kept beside the facts they come from. */
function exclusionsFor(input: AuthorityWorldCueInput): EntityId[] {
  const ids: EntityId[] = [];
  if (input.authorityEntityId !== null) ids.push(input.authorityEntityId);
  if (input.playerEntityId !== null) ids.push(input.playerEntityId);
  return ids;
}


