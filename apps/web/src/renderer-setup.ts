import {
  buildHallwayMainStub,
  cameraFrameFor,
  createThreeRenderer,
  DEFAULT_CAMERA_PRESET_ID,
  HALLWAY_MAIN_ZONE,
  httpCharacterAssetSource,
  isHallwayMainZone,
  zonePropStubBuilder,
  type BackendLoaderMap,
  type CharacterAssetSource,
  type ThreeRendererOptions,
  type ZonePropStubBuilder,
  type ZoneStub,
} from "@rbr2/render-three";
import { PLAYER_CAPSULE } from "@rbr2/physics-rapier";
// CRWD-001: the crowd member shape, which `crowdCharacterEntities` below converts into render entities. Types
// only — this module must not gain a game-core runtime dependency for a conversion that reads plain data.
// AUTH-001 adds the patrol snapshot on the same terms: `patrolCharacterRenderEntity` reads one, and nothing here
// constructs or steps a system.
import type { CrowdMember, CrowdPriority, CrowdStance, PatrolRouteSnapshot } from "@rbr2/game-core";
import type {
  ActiveZone,
  AuthorityState,
  CameraState,
  CharacterSlotName,
  CharacterStance,
  CharacterVisualState,
  EntityId,
  IRenderer,
  RendererBackend,
  RendererCapability,
  RenderEntity,
  RenderPrimitive,
  Transform,
  Vector3,
  ZoneId,
} from "@rbr2/shared";

/**
 * Mounting the real adapter (RNDR-001b).
 *
 * Everything here is a decision the composition root has to make before `IRenderer.init`
 * can be called, kept out of `boot.ts` so each one is reachable from a test (`boot.ts`
 * itself stays integration-only; see `boot.test.ts`'s header).
 */

/**
 * The zone the dev page renders. `hallway.main` is the blockout RNDR-001a ships
 * (`buildHallwayStub` — grey boxes, no art implied), and it is the zone ARCH-001 already
 * treats as the default route. A save further along names its own zone; any zone the
 * adapter has no content for is its own loud warning plus background only, so naming a
 * not-yet-built zone here is safe rather than fatal.
 */
export const DEFAULT_BOOT_ZONE_ID: ZoneId = HALLWAY_MAIN_ZONE;

/**
 * The zone ids of a content pack, in the order the pack lists them, deduplicated.
 *
 * A record's `id` is read, not cast: anything that is not a `zone.*` string is not a zone, and
 * inventing a `ZoneId` out of a malformed record would put a zone the renderer has never heard of
 * onto `setActiveZones`. Duplicates go to the first occurrence because `ActiveZone[]` is
 * id-keyed downstream — `MockRenderer.lastActiveZones` keeps the last write per id, so a repeat
 * would silently move a zone's weight rather than announce the collision.
 */
export function packZoneIds(contentZones: readonly Record<string, unknown>[]): ZoneId[] {
  const ids: ZoneId[] = [];
  for (const record of contentZones) {
    const id = record.id;
    if (typeof id !== "string" || id.startsWith("zone.") === false) continue;
    if ((ids as string[]).includes(id)) continue;
    ids.push(id as ZoneId);
  }
  return ids;
}

/**
 * The weight a zone the player can see into — but is not standing in — rides at (RNDR-011, CR-8A-1).
 *
 * It is `1` rather than a partial fade on purpose. `zone-roots.ts`'s `applyZoneWeight` treats anything below
 * its opaque threshold as a cross-fade: `transparent = true`, `depthWrite = false`, which is right for a
 * zone streaming in and wrong for a corridor the player is looking at — a half-faded hallway shows lockers
 * through its own far wall, so "contributes pixels" would be true of the pixel counter only. The sequence
 * doc allows either (`docs/ws8-amend/01_sequence.md`: "1.0 is fine; a partial weight is acceptable if the
 * fade is visible"); this takes the first option.
 *
 * The cost is that `weight === 1` stops being a unique mark for "the zone the player is in", which two
 * readers here and two labels in `boot.ts` rely on. {@link bootActiveZones} keeps that convention by
 * ordering instead of by weight: the player's zone is always the first entry, so the first `weight === 1`
 * match is still the player's zone. A follow-up that wants to drop the ordering dependency should add a
 * role to `ActiveZone` in `packages/shared` rather than invent a second weight scale here.
 */
export const ADJACENT_ZONE_WEIGHT = 1;

/**
 * The zone ids a zone record declares itself connected to, in the record's own order.
 *
 * RNDR-011's adjacency comes from the pack rather than from a table in the shell: `zone.schema.json` makes
 * `connections[]` a required field whose items carry a `toZoneId`, and 05 requires the edges to be explicit
 * and bidirectional — `packages/content`'s validator refuses a one-sided edge — so reading the near side is
 * enough and no content field had to be authored (CR-8A-2 stayed unfiled).
 *
 * Nothing here trusts the record: an absent or malformed `connections` block answers with no neighbours
 * rather than throwing, a non-`zone.*` target is dropped for the same reason `packZoneIds` drops it, and a
 * self-edge is ignored because it would put the boot zone in the list twice — which `ZoneRoots` reports as a
 * shell bug and resolves by taking the loudest weight.
 */
export function adjacentZoneIdsOf(
  contentZones: readonly Record<string, unknown>[],
  zoneId: ZoneId | undefined,
): ZoneId[] {
  const neighbours: ZoneId[] = [];
  if (zoneId === undefined) return neighbours;
  for (const record of contentZones) {
    if (record.id !== zoneId) continue;
    const connections = record.connections;
    if (!Array.isArray(connections)) return neighbours;
    for (const entry of connections as unknown[]) {
      if (typeof entry !== "object" || entry === null) continue;
      const target = (entry as Record<string, unknown>).toZoneId;
      if (typeof target !== "string" || target.startsWith("zone.") === false) continue;
      if (target === zoneId) continue;
      if ((neighbours as string[]).includes(target)) continue;
      neighbours.push(target as ZoneId);
    }
    return neighbours;
  }
  return neighbours;
}

/**
 * What to hand `IRenderer.setActiveZones` at boot.
 *
 * WRLD-002: the zones come from the content pack, in pack order, when the pack has any. The save's
 * current zone is the one at weight 1 — it is the zone the player was standing in — and the rest
 * ride at weight 0 so the renderer is told which zones exist without being told to load them all;
 * `weight` is "how much of this zone to hold", and `ThreeRenderer.setActiveZones` is still the
 * hallway-stub `zone-roots.ts`, which builds a scene per zone id it is handed. Which zones stream
 * by proximity is WRLD-004's question, not boot's.
 *
 * RNDR-011 amends the second half of that sentence. Weight 0 in `zone-roots.ts` means "resident but
 * invisible", and a zone next door — the hallway whose door stands in the courtyard — is not invisible to a
 * player standing at that door. So the zones the boot zone's own `connections` name ride at
 * {@link ADJACENT_ZONE_WEIGHT}, and only a zone that is neither the boot zone nor joined to it stays at 0.
 * The hallway's colliders are untouched: physics plans bodies from every prop record in
 * `world-colliders.ts` and never reads this list, which is the packet's "do not unload the hallway's
 * colliders" line.
 *
 * **The order of the returned list is load-bearing.** The player's zone leads, then its neighbours, then the
 * rest in pack order. `crowdBlockForActiveZone`, `patrolBlockForActiveZone` and boot's two overlay labels
 * all ask "which zone is the player in" with `find((zone) => zone.weight === 1)`, and now that a neighbour
 * rides at the same weight, first-match-wins is what keeps the crowd seeded, the monitor routed and both
 * overlay lines naming the courtyard — rather than whichever zone `@rbr2/content` concatenated first, the
 * same accident `boot-zone.ts`'s header records as WRLD-006's reason for existing. This is not a re-sort by
 * proximity and it names no zone: which ids lead comes from the pack's `connections`, and the rest keeps the
 * pack's sequence.
 *
 * When the pack carries no usable zone, boot falls back to the labelled hallway stub — the
 * pre-WRLD-002 behaviour, unchanged — so a content failure costs a zone, not the game. `boot()`
 * labels the difference on the overlay (`content: FALLBACK stub`), which is the whole point of
 * keeping the path: D-723's "no silent hallway fallback" is satisfied by *saying* hallway, not by
 * refusing to boot.
 */
export function bootActiveZones(
  contentZones: readonly Record<string, unknown>[] | undefined,
  savedZoneId: ZoneId | undefined,
): readonly ActiveZone[] {
  const records = contentZones ?? [];
  const ids = packZoneIds(records);
  if (ids.length === 0) {
    return [{ zoneId: savedZoneId ?? DEFAULT_BOOT_ZONE_ID, weight: 1 }];
  }
  const first = ids[0] as ZoneId;
  const preferred: ZoneId =
    savedZoneId !== undefined && (ids as string[]).includes(savedZoneId) ? savedZoneId : first;
  // A connection to a zone this pack does not ship is skipped rather than listed: `ZoneRoots.load` has no
  // stub for an id the pack never offered, and would spend a warning on it to render nothing.
  const adjacent = adjacentZoneIdsOf(records, preferred).filter((zoneId) =>
    (ids as string[]).includes(zoneId),
  );
  const distant = ids.filter(
    (zoneId) => zoneId !== preferred && (adjacent as string[]).includes(zoneId) === false,
  );
  return [
    { zoneId: preferred, weight: 1 },
    ...adjacent.map((zoneId) => ({ zoneId, weight: ADJACENT_ZONE_WEIGHT })),
    ...distant.map((zoneId) => ({ zoneId, weight: 0 })),
  ];
}

/**
 * What the player contributes to {@link RenderFrame.camera} (RNDR-004).
 *
 * Before this packet the shell kept its own {@code DEFAULT_CHASE_CAMERA} literal and re-derived a complete
 * framing — distance, yaw, pitch, FOV — every single frame. That literal was a second source of camera
 * truth, and because `setCameraState` took the whole state it handed the frame authority over the rig: an
 * orbit a player performed was undone by the next frame's numbers (the behaviour RNDR-004 exists to close).
 * The literal is gone rather than moved, and the framing half of what it produced now comes from
 * `cameraFrameFor`, which reads the render package's own preset table.
 *
 * The framing in the returned state is therefore *descriptive, not authoritative*: it is what the preset
 * asked for at boot, re-sent every frame, and once the rig holds framing (the resolved `"shell"` mode, or
 * `"auto"` after a command or an initial framing claim) the rig reads only `target` off it. That is what
 * lets this keep being called every frame — D-732 keeps the player's position the sim's, and the frame
 * pump has no notion of who owns which field.
 *
 * The default is `over_shoulder`, D-726's shipped framing; `boot.ts` passes the preset it resolved from
 * `?cam=` / the save, so the boot-time framing and the rig's initial framing come from one decision.
 */
export function playerCameraFraming(
  player: Transform,
  presetId: string = DEFAULT_CAMERA_PRESET_ID,
): CameraState {
  return cameraFrameFor(player.position, presetId);
}

/**
 * The repository's one "there is no body to wear" character primitive (VIS-001).
 *
 * `playerRenderEntity`'s capsule, promoted to a named constant so the fallback a character drops to and the
 * fallback the player falls back to are stated once. `PLAYER_CAPSULE`'s own comment is why the height is not
 * `PLAYER_HEIGHT`: the renderer centres a built capsule on its transform, so this body is already lifted and
 * must not be lifted again — and where a glTF hangs a whole body *below* its transform (decision P5-3), this
 * one needs `height / 2` added to stand on the ground point.
 *
 * Explicit and labelled on purpose: D-735's rule is that the missing thing stays visible as the thing it is,
 * so this shape is never handed out without the descriptor saying which character wanted to be somewhere else.
 */
export const CHARACTER_FALLBACK_CAPSULE = {
  kind: "capsule",
  radius: PLAYER_CAPSULE.radius,
  height: 2 * (PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius),
} as const satisfies RenderPrimitive;

/**
 * The player as a `RenderEntity`: the physics capsule, re-described, never re-measured.
 *
 * `RenderPrimitive` capsule `height` is tip-to-tip (`entity-visuals.ts:63-72` documents
 * that it equals the physics side's `2 * halfHeight + 2 * radius`), so visual and collider
 * agree by construction — the reason this reads `PLAYER_CAPSULE` instead of a literal.
 *
 * The entity id is the one `bootPhysicsInput` and `playerCharacter` already use, so the
 * renderer, the physics body and the WGLD-001 entity snapshot are three views of one
 * thing. `debugLabel` is the same id: it only ever reaches a dev-build surface (07:131
 * step 11), and a name is what makes a draw-call dump readable.
 */
export function playerRenderEntity(
  entityId: EntityId,
  transform: Transform,
  stance: CharacterStance = "stand",
): RenderEntity {
  return {
    entityId,
    // VIS-001: this is the fallback shape, and it now has a name — the same body an authority patrol drops
    // to when the character asset source does not serve its bytes. `playerCharacterRenderEntity` below is
    // what the same entity looks like on the other route.
    primitive: CHARACTER_FALLBACK_CAPSULE,
    transform,
    debugLabel: entityId,
    // CHAR-006: the capsule route still has to say *whose* body it stands in for. `visualState` is ignored on
    // a built primitive, so this is the half of the role read that survives a deployment with no `.glb` tree.
    color: CHARACTER_ROLE_FALLBACK_COLORS.player,
    // PLY-007: the stance the movement system decided, re-described every frame. It arrives as a parameter
    // rather than being read from `input.held("crouch")` here so that the one system which also zeroes the
    // speed is the one that says what the body is doing — the shell cannot then render a crouch the physics
    // intent never asked for, or the other way round.
    stance,
  };
}

/**
 * A character record's `placement` block, read as data (PLY-005).
 *
 * `char.schema.json` owns what the block *means* — one instance, a **ground point** (the floor the character
 * stands on, not its centre), and the zone whose `bounds` contain it. This is only the reader: a record with
 * no block, or one not shaped like the schema's, yields `null` and places nothing. The shape test is
 * deliberately shallow (three fields of the right type, nothing else read) because the schema pass in
 * `tools/content-validate` is what refuses a malformed block; the shell's job is to be unable to invent a
 * position a record never stated.
 */
interface CharacterPlacement {
  readonly zoneId: string;
  readonly position: Vector3;
  readonly yawRadians: number;
}

/** {@link CharacterPlacement} off a content record, or `null` when the record places nothing. */
function placementOf(record: Record<string, unknown>): CharacterPlacement | null {
  const placement = record.placement;
  if (typeof placement !== "object" || placement === null) return null;
  const { zoneId, position, yawRadians } = placement as Record<string, unknown>;
  if (typeof zoneId !== "string" || zoneId === "") return null;
  if (typeof yawRadians !== "number" || !Number.isFinite(yawRadians)) return null;
  if (typeof position !== "object" || position === null) return null;
  const { x, y, z } = position as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { zoneId, position: { x, y, z }, yawRadians };
}

/** A record's `char.*` id, or `null` when it is not a usable character record. */
function characterIdOf(record: Record<string, unknown>): string | null {
  const id = record.id;
  return typeof id === "string" && id.startsWith("char.") && id.length > "char.".length ? id : null;
}

/**
 * Quaternion for a content yaw, in the pack's own convention (PLY-005).
 *
 * Every `yawRadians` in this pack — `spawnPoints[].yawRadians`, prop `yawRadians` — means "0 faces +Z,
 * positive toward +x", which is a rotation about +Y by that angle. A character visual is built facing the same
 * way (`tools/charpipe`'s `biped_v1` faces +Z — its `bounds.max[2]` is its front), so the record's number is
 * the node's yaw with no offset in the shell. A quaternion because that is what `Transform.rotation` holds.
 */
function yawQuaternion(yawRadians: number): Transform["rotation"] {
  return { x: 0, y: Math.sin(yawRadians / 2), z: 0, w: Math.cos(yawRadians / 2) };
}

/**
 * The ground point under a physics body's centre (PLY-005, decision P5-3).
 *
 * Rapier centres a capsule, so the transform `boot.ts` reads every frame sits `halfHeight + radius` above the
 * floor; `charpipe` refuses an asset whose lowest vertex is not `y = 0`, so the visual hangs *below* its own
 * transform's ground point. This is where those two conventions meet, and it converts with the same two
 * constants that built the body (`PLAYER_CAPSULE`, the argument to boot's `createCharacter` call), so the
 * conversion cannot drift from the collider that produced the number.
 */
export function characterFeetY(bodyCentreY: number): number {
  return bodyCentreY - (PLAYER_CAPSULE.radius + PLAYER_CAPSULE.halfHeight);
}

/**
 * The `char.*` id the player wears, read from the pack (PLY-005, decision P5-2).
 *
 * `char.roger` is not a string in `apps/web`'s production code: `char.schema.json`'s `playerCharacter` is the
 * field that says who the player is (02 D-201), `tools/content-validate` already enforces that at most one
 * record pack-wide sets it true, and this is the reader that finally makes the field load-bearing. Moving the
 * `true` to another record moves which asset the player renders as — acceptance test 4 — and that is why the
 * answer is an asset id rather than a boolean a caller then has to look up.
 *
 * No record claims it → `null`, and the caller keeps the capsule ({@link playerRenderEntity}): D-735's "the
 * capsule is the fallback, not the player", and what keeps the pre-content boot path honest about which path
 * it is exercising.
 */
export function playerCharacterAssetId(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
): string | null {
  for (const record of contentCharacters ?? []) {
    if (record.playerCharacter !== true) continue;
    const id = characterIdOf(record);
    if (id !== null) return id;
  }
  return null;
}

/**
 * The player's render entity when content says who the player is (PLY-005).
 *
 * Same entity id as the capsule path — `PLAYER_ENTITY_ID`, which the physics body, the camera-framing subject
 * and `e2e/smoke.spec.ts` all read — carrying a `char.*` mesh descriptor instead of a capsule. That split is
 * RNDR-005 R5-4's payoff: the renderer's character predicate keys on the descriptor's `meshId`, never on an
 * entity id, so the sim's subject keeps one id while the record decides what it looks like (decision P5-2).
 *
 * The transform is the body's, dropped to its feet by {@link characterFeetY} — and *only* this entity's. The
 * camera framing is built from the raw body transform in `boot.ts`, so giving the player a visual does not move
 * the lens (acceptance test 9).
 */
export function playerCharacterRenderEntity(
  entityId: EntityId,
  assetId: string,
  bodyTransform: Transform,
  stance: CharacterStance = "stand",
): RenderEntity {
  return {
    entityId,
    primitive: { kind: "mesh", meshId: assetId },
    transform: {
      position: {
        x: bodyTransform.position.x,
        y: characterFeetY(bodyTransform.position.y),
        z: bodyTransform.position.z,
      },
      rotation: bodyTransform.rotation,
    },
    debugLabel: entityId,
    // PLY-007: the dressed player is the body the game actually draws (`playerAssetId` set), so the stance
    // has to be carried here as much as on the capsule fallback above — a crouch that only reached the
    // placeholder box would be a crouch nobody ever sees in the shipped game.
    stance,
    // CHAR-006: and so does the role colour, for the same reason — the dressed body is the one the player
    // actually looks at. `jersey`/`jumpsuit`/`backpack` are Roger's slots; a body that authors fewer of them
    // draws the tints it can and keeps the rest as art committed them.
    visualState: characterRoleVisualState("player"),
  };
}

/* ---------------------------------------------------------------------------
 * CHAR-006: role colour — the one place `apps/web` says what a role looks like.
 *
 * The packet's ask is that the player, an authority and a student read apart by colour rather than by where
 * they happen to stand. The shell is the only place that knows which of the three a body is:
 * `playerCharacterRenderEntity` draws the sim's subject, `patrolCharacterRenderEntity` the boot zone's one
 * authority, `crowdCharacterEntities` the crowd's students, `placedCharacterEntities` whatever the pack parks
 * in a zone. `packages/render-three` is deliberately not told that roles exist — it paints the slots a
 * descriptor names and no more, which is what keeps a mock deployment and a shipped one on one renderer.
 *
 * `visualState.slots` is the channel, and it is the only one that works. `RenderEntity.color` cannot do this
 * job: `packages/shared/src/renderer.ts:140-152` rules that an unnamed slot "never falls back to
 * `RenderEntity.color`, which would repaint a nine-slot character with one tint", and `debugLabel` is a
 * dev-build affordance, not a colour. Slot names come from the shared nine-name union, so a typo here is a
 * type error in this file rather than a body that silently keeps its authored colour.
 *
 * *Which* slots get tinted is read off the five committed binders, not off the union: `roger_binder.json`
 * authors `skin jersey jumpsuit cap shoe backpack apron`, and `generic_hall_monitor` plus all three
 * `generic_student_*` author `skin hair jersey cap shoe backpack`. So `jersey` is the only slot both present
 * and drawn on every body — `cap`, `hair` and `backpack` are attachments whose `defaultVisible` is `false` on
 * the monitor and the students, so tinting one buys a material clone that paints nothing, and `skin` is
 * off-limits (`char.schema.json`'s `varySlots` omits it because the shared base keeps one skin). `jumpsuit` is
 * Roger's alone, which is why he is the only role with more than one tinted slot.
 *
 * One generic slot per generic body is also the clone budget talking: 06:189 counts a material clone per
 * varying slot, and the WebGL2 ceiling is 16 instances (`gltf-character.ts`'s `CHARACTER_INSTANCE_CEILING`),
 * so three tinted slots on a full crowd is 48 clones for a read one jersey settles by itself.
 * ------------------------------------------------------------------------- */

/** The character roles the shell can tell apart from the sources it already draws from. */
export type CharacterRole = "player" | "authority" | "student";

/** One role's per-slot tint, in the descriptor's numeric `0xRRGGBB` form. */
export type CharacterRoleSlots = Partial<Record<CharacterSlotName, number>>;

/**
 * The slot tint each role wears (`CHAR-006`).
 *
 * Three hue families rather than three shades — gold for the player, navy for the authority, olive for a
 * student — because the read has to survive chase-camera distance, where a silhouette does not change and a
 * 20-unit difference in one channel does not register. These are presentation values, not contract: art may
 * retune any of them, and what the packet's test holds is that the three roles differ from each other and
 * that each role's tint reaches `visualState.slots`.
 *
 * A slot a served body does not author is dropped by the tinter (`gltf-character.ts`), so `jumpsuit` and
 * `backpack` being Roger's is a look decision here, not a coupling to one asset: point the same role at a
 * body without them and it draws its other tints.
 */
export const CHARACTER_ROLE_SLOT_COLORS: Record<CharacterRole, CharacterRoleSlots> = {
  player: { jersey: 0xf2c230, jumpsuit: 0x2b3a67, backpack: 0xa32b37 },
  authority: { jersey: 0x2f6fb0 },
  student: { jersey: 0x8fa254 },
};

/**
 * The colour a role's fallback capsule takes when {@link CHARACTER_ROLE_SLOT_COLORS} gives it no `jersey`.
 *
 * Unreachable with the shipped table — all three roles author a jersey — and kept rather than inlined so the
 * table stays the single place a role's look is authored: adding a fourth role that tints only its `cap` then
 * draws a neutral capsule instead of failing to compile, and the neutral is named once if that ever happens.
 */
export const CHARACTER_FALLBACK_COLOR_DEFAULT = 0x9aa0a6;

/**
 * The colour the same role wears when its body was never served — {@link CHARACTER_FALLBACK_CAPSULE}.
 *
 * `visualState` is ignored on a built primitive, so without this the capsule route paints all three roles in
 * one grey and CHAR-006's read becomes the first thing a deployment without the `.glb` tree loses (D-735's
 * point is that the fallback stays legible as *itself*, and "itself" includes whose body it stands in for).
 * Each entry mirrors that role's `jersey` so a role has one colour to retune, with
 * {@link CHARACTER_FALLBACK_COLOR_DEFAULT} behind it for a role this table gives no jersey.
 */
export const CHARACTER_ROLE_FALLBACK_COLORS: Record<CharacterRole, number> = {
  player: CHARACTER_ROLE_SLOT_COLORS.player.jersey ?? CHARACTER_FALLBACK_COLOR_DEFAULT,
  authority: CHARACTER_ROLE_SLOT_COLORS.authority.jersey ?? CHARACTER_FALLBACK_COLOR_DEFAULT,
  student: CHARACTER_ROLE_SLOT_COLORS.student.jersey ?? CHARACTER_FALLBACK_COLOR_DEFAULT,
};

/**
 * A role's tint, freshly copied.
 *
 * The copy is the point: these descriptors are rebuilt every frame and handed to `IRenderer`, and
 * `CharacterVisualState`'s first rule is that no consumer writes back into a state it was given. Handing out
 * the table object itself would let one adapter call write a role's colour for every body that reads it after.
 */
export function characterRoleSlots(role: CharacterRole): CharacterRoleSlots {
  return { ...CHARACTER_ROLE_SLOT_COLORS[role] };
}

/**
 * The `visualState` a role's descriptor carries — `undefined` for a role that names no slot.
 *
 * `undefined` rather than `{}` because rule 3 of `CharacterVisualState` is that omission is the default and
 * there is deliberately no shared empty state to hand out; a role with nothing to say keeps drawing the
 * authored body it always drew.
 */
export function characterRoleVisualState(role: CharacterRole): CharacterVisualState | undefined {
  const slots = characterRoleSlots(role);
  return Object.keys(slots).length === 0 ? undefined : { slots };
}

/** Whether a content record is one of the crowd's student bodies — CRWD-001's own test, the `crowd` tag. */
function isCrowdRecord(record: Record<string, unknown>): boolean {
  const tags = record.tags;
  return Array.isArray(tags) && (tags as unknown[]).includes("crowd");
}

/**
 * The role a placed character record is drawn as (`CHAR-006`).
 *
 * Two branches, both content's own words rather than a name pattern: a record tagged `crowd` is a student
 * body — the same test {@link crowdBodiesFor} uses to build the body pool — and anything else the pack parks
 * in a zone is somebody the player has to route around. The `playerCharacter` branch is defensive:
 * {@link placedCharacterEntities} skips that record before it gets here, and a role table that could not name
 * the player if asked is a table a later caller will misuse.
 *
 * Flagged, not decided: the shipped pack contains one non-crowd placed body (the hall monitor), so "not a
 * student ⇒ authority" is a two-way default standing in for a distinction this pack has never had to draw. A
 * pack that places a janitor who is neither needs a fourth `CharacterRole`, which is an `apps/web` change
 * alone — no shared field, no renderer change.
 */
export function placedCharacterRole(record: Record<string, unknown>): CharacterRole {
  if (record.playerCharacter === true) return "player";
  return isCrowdRecord(record) ? "student" : "authority";
}

/**
 * One static render entity per character record that says where it stands (PLY-005, decisions P5-1 / P5-6).
 *
 * This is the whole of the shell's NPC job: read `placement`, transcribe it. The position arrives **unchanged**
 * — a ground point in, the same ground point out — because the feet convention (P5-3) is the one the asset
 * already obeys, so placing a second character needs no body height, no load-time measurement, and no number in
 * `apps/web`. The record's yaw becomes a +Y rotation by its own radians ({@link yawQuaternion}).
 *
 * A content record's `char.*` id *is* its render entity id (D-734) — no second namespace is minted here — which
 * is what makes PAL-5's named falsifier unreachable through this function: it cannot be pointed at an asset the
 * record does not name, and it cannot be placed where the record does not say.
 *
 * Two kinds of record are skipped: one with no `placement` (cast, not placed — four of the five shipped
 * records), and the `playerCharacter` record, whose entity is the simulation's subject and comes from
 * {@link playerCharacterRenderEntity} every frame instead. Sending it here too would give one subject two
 * entities and two transforms.
 *
 * What this does *not* produce is a physics body (P5-5): its output reaches `IRenderer` and nothing else, so the
 * overlay's `bodies` count and its `colliders: NN of MM props` segment cannot move because of a placed NPC.
 */
export function placedCharacterEntities(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
): RenderEntity[] {
  const entities: RenderEntity[] = [];
  for (const record of contentCharacters ?? []) {
    if (record.playerCharacter === true) continue;
    const assetId = characterIdOf(record);
    if (assetId === null) continue;
    const placement = placementOf(record);
    if (placement === null) continue;
    entities.push({
      entityId: assetId,
      primitive: { kind: "mesh", meshId: assetId },
      transform: {
        position: { x: placement.position.x, y: placement.position.y, z: placement.position.z },
        rotation: yawQuaternion(placement.yawRadians),
      },
      debugLabel: typeof record.displayName === "string" ? record.displayName : assetId,
      // CHAR-006: the record's role tint, so a placed monitor and a placed student do not read as the same
      // grey body. Deliberately no `color` on this route: it is always a `char.*` mesh, and a glTF body
      // ignores `RenderEntity.color` by contract — the slot map is the only colour that reaches it. (If this
      // route ever grows a capsule, {@link CHARACTER_ROLE_FALLBACK_COLORS} is where its colour comes from.)
      visualState: characterRoleVisualState(placedCharacterRole(record)),
    });
  }
  return entities;
}

/**
 * A zone record's `crowd` block, read as data (CRWD-001, decision D3).
 *
 * `zone.schema.json` owns what the block *means* — how many students the zone is trying to hold, the window
 * D-749's release schedule is spread across, and the polyline they walk. This is only the reader, in the
 * {@link placementOf} house style: a record with no block, or one whose fields are not the schema's shapes,
 * yields `null` and populates nothing. `tools/content-validate` is what refuses a malformed block; the shell's
 * job is to be unable to invent a student or a waypoint the record never stated.
 *
 * **`routes` is one route, not a list of routes** — D-749 is explicit ("the schema's `routes` is one array of
 * waypoints, not a list of routes"), and both shipped blocks are a flat `{x,y,z}` sequence. So the field is
 * returned as the waypoint list it is, keeping the schema's spelling rather than correcting it, so a reader who
 * compares the two finds the mismatch instead of losing a nesting level.
 *
 * `arrivalWindowSeconds` is optional in the schema, so it is `null` when absent rather than defaulted: the
 * default belongs to `crowdArrivalTimesSeconds` in game-core, which is where the schedule is decided.
 */
export interface CrowdBlockSource {
  readonly targetCount: number;
  /** `null` when the record does not state one — game-core's schedule owns the default. */
  readonly arrivalWindowSeconds: number | null;
  readonly priority: CrowdPriority;
  /** The one authored polyline, in order. Fewer than two points is inert in game-core, not here. */
  readonly routes: readonly Vector3[];
}

/** {@link CrowdBlockSource} off a zone record, or `null` when the record populates no crowd. */
export function crowdBlockOf(record: Record<string, unknown> | undefined): CrowdBlockSource | null {
  const crowd = record === undefined ? undefined : record.crowd;
  if (typeof crowd !== "object" || crowd === null) return null;
  const { targetCount, arrivalWindowSeconds, priority, routes } = crowd as Record<string, unknown>;
  // A target that is not a count is not a crowd: refusing the block is what stops `NaN` reaching the system and
  // a panel printing `crowd: NaN of NaN`. Fractions go down — half a student does not walk.
  if (typeof targetCount !== "number" || !Number.isFinite(targetCount) || targetCount < 0) return null;
  const windowStated = arrivalWindowSeconds !== undefined && arrivalWindowSeconds !== null;
  if (
    windowStated &&
    (typeof arrivalWindowSeconds !== "number" ||
      !Number.isFinite(arrivalWindowSeconds) ||
      arrivalWindowSeconds < 0)
  ) {
    return null;
  }
  // The schema's enum is the whole vocabulary; anything else is a content fault, and the inert reading is "no
  // crowd" rather than a schedule nobody authored.
  if (priority !== undefined && priority !== "boot" && priority !== "normal") return null;
  if (!Array.isArray(routes)) return null;
  const points: Vector3[] = [];
  for (const point of routes) {
    if (typeof point !== "object" || point === null) continue;
    const { x, y, z } = point as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") continue;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    points.push({ x, y, z });
  }
  return {
    targetCount: Math.floor(targetCount),
    arrivalWindowSeconds: windowStated ? (arrivalWindowSeconds as number) : null,
    priority: priority === "boot" ? "boot" : "normal",
    routes: points,
  };
}

/**
 * The boot zone's crowd, and which zone it came from (CRWD-001, decision D1) — `null` when the zone the player
 * is standing in populates none.
 *
 * Weight 1 is how {@link bootActiveZones} marks the zone it decided the player is in; the rest ride at weight 0
 * and are deliberately not populated, because D-749 is one zone's crowd per zone and CRWD-001 D1 is one system
 * instance, not one per zone. A zone change mid-session therefore does not re-seed the crowd: that is CRWD-002's
 * territory, and `GameHandle.crowd` is where a follow-up would re-seed from.
 */
export function crowdBlockForActiveZone(
  activeZones: readonly ActiveZone[],
  contentZones: readonly Record<string, unknown>[],
): { readonly zoneId: ZoneId; readonly block: CrowdBlockSource } | null {
  const active = activeZones.find((zone) => zone.weight === 1) ?? activeZones[0];
  if (active === undefined) return null;
  for (const record of contentZones) {
    if (record.id !== active.zoneId) continue;
    const block = crowdBlockOf(record);
    return block === null ? null : { zoneId: active.zoneId, block };
  }
  return null;
}

/**
 * Every `char.*` id the crowd may wear, in pack order (CRWD-002 / D-761: the pool the variants are dealt from).
 *
 * Not a hardcoded list of three: P5-1's rule is that the pack says who is on screen, and `tags` is the only place
 * a student is *called* a student. CR-5-5 (`docs/ws5/02_change_requests.md`) authors `char.generic_student_a|b|c`
 * with `["generic","student","crowd"]` and takes the `crowd` tag off CHAR-004's original record, so the shipped
 * pool is those three. Order is the pack's and not a sorted copy, because the sim deals the pool in blocks of
 * `poolSize` and the zone's seed only decides how each block is rotated — a re-sorted pool is a different crowd
 * on the same seed.
 *
 * `[]` means the pack has crowd numbers and no crowd bodies. Nothing here promotes a record to fill the gap:
 * `boot.ts` says so on its boot line and draws the students as capsules, which is D-735's labelled degradation
 * rather than a guess at a look.
 */
export function crowdBodiesFor(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
): string[] {
  const ids: string[] = [];
  for (const record of contentCharacters ?? []) {
    const id = characterIdOf(record);
    if (id === null) continue;
    const tags = record.tags;
    if (Array.isArray(tags) && (tags as unknown[]).includes("crowd")) ids.push(id);
  }
  return ids;
}

/**
 * The first crowd-tagged record, or `null` when the pack has none (CRWD-001, decision D2).
 *
 * Since CRWD-002 the pool is what matters and this is its head: {@link crowdCharacterEntities} uses it only for a
 * member the sim gave no body to — the wiring that hands the system no `variantPool` — so CRWD-001's shape keeps
 * working while a member with a body of its own wears that body.
 */
export function crowdAssetIdFor(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
): string | null {
  return crowdBodiesFor(contentCharacters)[0] ?? null;
}

/**
 * The height menu the crowd is drawn from: the first crowd-tagged record that authors one (CRWD-002).
 *
 * `prefab.variation.heightScaleRange` is content's, and `tools/content-validate/src/pack.test.ts` pins it at
 * `[0.85, 1.05]` because "02:34's crowd is teens, so it stops short of the adults". Handing it to the sim is what
 * keeps that ruling in the pack: `CROWD_HEIGHT_SCALE_RANGE` in game-core is the same pair as a default, so a
 * record that changes its menu moves the crowd with it rather than leaving the sim behind.
 *
 * `null` when no crowd record authors one, which lets `boot.ts` omit the option and take the default.
 */
export function crowdHeightScaleRangeFor(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
): readonly [number, number] | null {
  for (const record of contentCharacters ?? []) {
    if (characterIdOf(record) === null) continue;
    const tags = record.tags;
    if (!Array.isArray(tags) || !(tags as unknown[]).includes("crowd")) continue;
    const prefab = record.prefab;
    if (typeof prefab !== "object" || prefab === null) continue;
    const variation = (prefab as Record<string, unknown>).variation;
    if (typeof variation !== "object" || variation === null) continue;
    const range = (variation as Record<string, unknown>).heightScaleRange;
    if (!Array.isArray(range) || range.length !== 2) continue;
    const [low, high] = range as [unknown, unknown];
    if (typeof low !== "number" || typeof high !== "number") continue;
    if (!Number.isFinite(low) || !Number.isFinite(high) || low > high) continue;
    return [low, high];
  }
  return null;
}

/**
 * A record's `stance` read as the two numbers a contact capsule is built from (CRWD-003, **D-762**).
 *
 * `char.schema.json` authors `stance.capsuleRadiusMetres` / `stance.capsuleHalfHeightMetres`, and this is the only place
 * `apps/web` reads that object — field names verbatim, no unit conversion, no third copy of the numbers. `massKg` is
 * deliberately dropped: D-762's resolution is a position write, not a solver, so nothing in the row has a mass.
 *
 * Internal. `null` for a record that authors nothing usable — a missing object, a non-finite or non-positive number —
 * which lets the reader below fall through to the next record and, failing that, to the caller's default. A pack that
 * authors a bad stance therefore gets the shipped default body rather than a zero-radius student nobody can bump into.
 */
function stanceOfRecord(record: Record<string, unknown>): CrowdStance | null {
  const stance = record.stance;
  if (typeof stance !== "object" || stance === null) return null;
  const { capsuleRadiusMetres, capsuleHalfHeightMetres } = stance as Record<string, unknown>;
  if (typeof capsuleRadiusMetres !== "number" || typeof capsuleHalfHeightMetres !== "number") return null;
  if (!Number.isFinite(capsuleRadiusMetres) || capsuleRadiusMetres <= 0) return null;
  if (!Number.isFinite(capsuleHalfHeightMetres) || capsuleHalfHeightMetres <= 0) return null;
  return { capsuleRadiusMetres, capsuleHalfHeightMetres };
}

/**
 * The stance the crowd's contact capsules are sized from: the first crowd-tagged record that authors one (CRWD-003).
 *
 * This is D-762's "sized from its content record's `stance`" reaching the sim, and it is the shell's job for the same
 * reason {@link crowdBodiesFor} is: `@rbr2/game-core` stays content-blind, so the record has to be read here and the two
 * numbers handed over. The pool is searched rather than its head taken because a stance is a body fact and a pack is free
 * to author it on whichever record it likes; the shipped three crowd records author the same numbers, so the first match
 * is the whole answer today.
 *
 * `null` when no crowd record authors one, which lets `boot.ts` omit the option and take game-core's
 * `CROWD_STANCE_FALLBACK` — the shipped student's own numbers, so the fallback reads as "still the authored crowd".
 */
export function crowdStanceFor(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
): CrowdStance | null {
  for (const record of contentCharacters ?? []) {
    if (characterIdOf(record) === null) continue;
    const tags = record.tags;
    if (!Array.isArray(tags) || !(tags as unknown[]).includes("crowd")) continue;
    const stance = stanceOfRecord(record);
    if (stance !== null) return stance;
  }
  return null;
}

/* ---------------------------------------------------------------------------
 * CRWD-005: the crowd's presence cue, and the one channel it is allowed to ride.
 *
 * `docs/packets/CRWD-005.md` asks for one thing: `crowd.snapshot().live > 0` has to look different in the world,
 * not only on the panel. `boot.ts` already hands the renderer one descriptor per live member every frame
 * (`:2912-2918`), so the count was never the presentation problem — the sameness is. A crowd body is a cloned glTF
 * template with nothing moving it: `packages/render-three/src` contains no `AnimationMixer` and no clip, and
 * ANIM-001/002's procedural gait — `stepGait` and `CharacterJointRig`, exported at
 * `packages/render-three/src/index.ts:345,353` — has no caller in the shipped boot loop, because `boot.ts` never
 * builds a pose stream. A live crowd is therefore one freeze-frame per student, and the panel is the only surface
 * that says otherwise.
 *
 * The channels a render descriptor carries were checked one at a time before picking one:
 *
 *   · colour had no route to a glTF body when this was written, and it is why the bob went on the transform.
 *     `entity-visuals.ts` recorded that `RenderEntity.color` is ignored for glb entities and that slot tint
 *     waits for `visualState.slots`; `gltf-character.ts` said it again from the importer's side — a tint means
 *     cloning materials, which breaks the one-material-set rule that makes a crowd affordable — and
 *     `debugLabel` is a dev-build affordance (`render-three.ts:1077`), not a colour. CHAR-006 has since opened
 *     that route (per-slot clones, bounded by `asset.slotNames`), so the claim below about scale, visibility and
 *     transform still decides the *cue*; a student's *colour* now rides `visualState.slots`, and only the role
 *     colour, which says nothing about where a student is or whether it is moving.
 *   · scale does not exist on the descriptor at all — `packages/shared/src/renderer.ts:191-221` gives `RenderEntity`
 *     no scale field (only a `VfxCue` has one), which is why `CrowdMember.heightScale` is still unread here.
 *   · visibility and removal are the wrong verbs: not drawing a live crowd *is* the packet's falsifier, and
 *     removal is retirement's channel (`crowd-system.ts`'s `removed`, read at `boot.ts:2901-2906`).
 *   · transform is the one field the character path writes unconditionally: `applyTransform`
 *     (`entity-visuals.ts:399-403`) copies every descriptor's position and quaternion onto its node and "never
 *     reads it back", so an offset written here is not second-guessed by the renderer.
 *
 * Which leaves the transform, and the bob is the cue the sequence names first
 * (`docs/ws8/01_sequence.md:140`, "a subtle bob, a coloured marker, or a …"). It is ANIM-001's rule for a walk
 * phase — advance by `2π · distance / stride` (`packages/render-three/src/animation/gait.ts:11-12`) — rebuilt here
 * from the two fields a `CrowdMember` already publishes, because that package's phase is an *accumulator its caller
 * owns*: `stepGait` threads a state whose walk phase is "wrapped into `[0, 2π)` every frame" (`gait.ts:13-14`) and
 * is driven from a pose stream for a `biped_v1` rig, neither of which a per-frame crowd draw has. Accumulating here
 * would let the number of draws per tick move the crowd, so the phase is a pure function of the member's route
 * point instead: a student walking its route bobs, one standing at a waypoint stops, and a zone at `live = 0` sends
 * zero descriptors, which is the state the cue must not claim.
 *
 * What it deliberately does *not* do is change the simulation. D-904 (`docs/ws8/00_decisions.md:25`, "Presentation
 * packets do not change simulation") is the clause this is written against: `packages/game-core` is untouched,
 * `member.position` and `member.lanePosition` stay the only positions a student has, and the offset is added at the
 * last step into a descriptor that is rebuilt and thrown away every frame. CRWD-003's lane and contact push are the
 * nearby precedent — but they reach the shell as a *published* second point, `CrowdMember.lanePosition`
 * (`crowd-system.ts:94-97`), and this row adds no third one, published or stored. What contains the move is one
 * axis, one named bound, and `x` and `z` left exactly as the system reported them.
 * ------------------------------------------------------------------------- */

/** CRWD-005: how far a walking student is lifted at the top of its bob, in metres. A lift past a knee is a jump. */
export const CROWD_PRESENCE_BOB_LIFT_METRES = 0.045;

/** CRWD-005: how far a student travels in one bob cycle — the stride the phase runs over, in metres. */
export const CROWD_PRESENCE_BOB_STRIDE_METRES = 0.9;

/**
 * CRWD-005: the phase added per `CrowdMember.index` — the golden angle, `π(3 − √5)`.
 *
 * A rational fraction of a turn repeats: a third of a turn per student is a marching file, which is the opposite
 * of the claim. The golden angle never lands twice on the same phase in any batch this side of a hundred
 * students, so the opening batch does not move as one object.
 */
export const CROWD_PRESENCE_BOB_STAGGER_RADIANS = Math.PI * (3 - Math.sqrt(5));

/** The fields of a `CrowdMember` the cue reads — named so the cue cannot reach a sim field by accident. */
export type CrowdBobSource = Pick<CrowdMember, "index" | "position" | "yawRadians">;

/**
 * CRWD-005: where a student is in its walk cycle, in radians.
 *
 * game-core walks the polyline and reports the heading it walked, so the member's own yaw is its travel direction
 * and projecting its route point onto that heading accumulates the metres actually travelled — the same quantity
 * ANIM-001 divides by a stride (`packages/render-three/src/animation/gait.ts:11-12`), with no accumulator to go out
 * of step with a re-draw. `position` is read rather than `lanePosition` because the lane is the draw-side shift of
 * the walk; the walk belongs to the sim.
 */
export function crowdPresencePhaseRadians(member: CrowdBobSource): number {
  const travelledMetres =
    member.position.x * Math.sin(member.yawRadians) + member.position.z * Math.cos(member.yawRadians);
  return (
    (travelledMetres / CROWD_PRESENCE_BOB_STRIDE_METRES) * Math.PI * 2 +
    member.index * CROWD_PRESENCE_BOB_STAGGER_RADIANS
  );
}

/**
 * CRWD-005: the vertical offset the cue draws with, always inside `[0, CROWD_PRESENCE_BOB_LIFT_METRES]`.
 *
 * A raised cosine rather than a plain sine: a route waypoint is a ground point and the asset's feet are built to
 * stand on one, so the cue lifts off the floor and returns to it instead of burying half the crowd in it. The
 * cost of that shape is that a student at phase zero sits at exactly its lane height — which is why the
 * `live > 0` claim is tested off the descriptors, never off one student's number.
 */
export function crowdPresenceBobMetres(member: CrowdBobSource): number {
  return (CROWD_PRESENCE_BOB_LIFT_METRES * (1 - Math.cos(crowdPresencePhaseRadians(member)))) / 2;
}

/**
 * One render entity per live crowd member, re-described every frame (CRWD-001, decisions D2 / SC-7 / F-3).
 *
 * The shape is {@link placedCharacterEntities}' — a `char.*` mesh descriptor, a ground-point transform, the id
 * as `debugLabel` — with one difference that is the whole packet: these are written **again every frame**,
 * because the members move. The entity id comes straight from the sim (`crowd.<zone>.<n>`, minted in game-core
 * from `crowdIdPrefixFor`), and it is not a `char.*` id, because six students share one character *record* —
 * D-734's "`char.*` id is its entity id" is a rule about records, not about instances of one.
 *
 * Two fields of the member are CRWD-002's, and both are the sim's answer rather than the shell's. **Which body**:
 * `member.bodyAssetId` is the record the zone's seed dealt this student, so six students spread over CR-5-5's three
 * bodies instead of wearing one. **Where**: `member.lanePosition` is the member's position shifted sideways into
 * its lane, which is what stops three students abreast standing inside each other — `member.position` stays on the
 * authored polyline, and drawing that is what left the CRWD-001 crowd walking in single file.
 *
 * Positions pass through apart from CRWD-005's cue, which rides `y` alone: a route waypoint is a ground point
 * (`y = 0` in both shipped routes), which is the convention the asset already obeys (P5-3), so there is no body
 * height to subtract, no magic number in `apps/web`, and nothing on `x`/`z` that is not the system's own. The yaw
 * is the same +Y rotation {@link yawQuaternion} builds for a placement, so a student faces the way PLY-004's
 * `atan2(x, z)` convention says it is facing (`player/movement.ts:243-249`, restated at
 * `packages/game-core/src/crowd/crowd-system.ts:89`).
 *
 * `member.heightScale` is deliberately **not** applied here: `@rbr2/shared`'s `RenderEntity` / `Transform` carry no
 * scale channel and `packages/shared` is Architecture-owned — the request is filed in this packet's PR.
 *
 * CRWD-005 adds the presence cue to the `y` of every descriptor below: students at `live > 0` are drawn with
 * {@link crowdPresenceBobMetres}, and a crowd at `live = 0` reaches this function as an empty array and draws
 * nothing — so the panel's count and the world's crowd are the same fact twice, which is the packet's falsifier.
 *
 * With no body to wear — neither dealt nor authored — the primitive is a capsule of the player's stand-in size.
 * Not because a student is player-sized, but because nothing in the pack authors that body and
 * `playerRenderEntity`'s capsule is the one "no asset yet" shape the repository has. `boot.ts` names that fallback
 * on the boot line.
 */
export function crowdCharacterEntities(
  members: readonly CrowdMember[],
  options: { readonly assetId: string | null },
): RenderEntity[] {
  const capsule: RenderPrimitive = {
    kind: "capsule",
    radius: PLAYER_CAPSULE.radius,
    height: 2 * (PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius),
  };
  return members.map((member) => {
    // The dealt body wins, the pack's first crowd record is the fallback, and neither is the labelled capsule.
    const meshId = member.bodyAssetId ?? options.assetId;
    return {
      entityId: member.id,
      primitive: meshId === null ? capsule : { kind: "mesh", meshId },
      transform: {
        position: {
          x: member.lanePosition.x,
          // CRWD-005: the sim's ground point plus this student's bob — see `crowdPresenceBobMetres` above. The two
          // axes that carry position truth stay exactly as the system reported them; the vertical carries the cue.
          y: member.lanePosition.y + crowdPresenceBobMetres(member),
          z: member.lanePosition.z,
        },
        rotation: yawQuaternion(member.yawRadians),
      },
      debugLabel: member.id,
      // CHAR-006: the student role. Every member of a crowd is a student by definition, so the role is a
      // constant here — the variety the crowd needs is the bodies the seed dealt and the phases CRWD-005
      // staggers, not a per-member colour this file would have to invent. `color` covers the one student that
      // reaches the renderer as the labelled capsule (nothing dealt, nothing authored); on a dealt body the
      // slot map is what paints.
      color: CHARACTER_ROLE_FALLBACK_COLORS.student,
      visualState: characterRoleVisualState("student"),
    };
  });
}

/* ---------------------------------------------------------------------------
 * CRWD-004: the one statement of "how many of the crowd are there, and why is
 * that the number".
 *
 * `CrowdSystem#snapshot()` answers "how many" with two integers, and the same `live: 0` sits behind three
 * different situations: a zone that authors no `crowd` block at all, a zone whose students have not arrived
 * yet, and — before the loop's first tick — a crowd that exists on paper only. A row that prints
 * `crowd: 0 of 0` for all three tells a developer nothing, which is this packet. So the verdict is computed
 * from three facts rather than one, and every surface that reports the crowd — `boot.ts`'s `crowd:` overlay
 * segment and `main.ts`'s DEV status row — renders it through {@link crowdPresenceLine}, because two places
 * that describe one state are two places that can disagree (AUTH-004's shape, inverted: there the fix was to
 * stop comparing two numbers, here it is to stop wording one number twice).
 *
 * `apps/web` owns this because it is the surface that can answer "is it drawing them?" — the half game-core's
 * headless vitest lane can see neither the sim's intent nor the renderer's entities.
 * --------------------------------------------------------------------------- */

/** The three — and only three — answers to "where is the crowd?". */
export type CrowdPresenceVerdict = "none-authored" | "waiting" | "present";

/**
 * Everything {@link crowdPresenceLine} is allowed to know: the snapshot's own numbers, plus the one fact the
 * snapshot does not carry.
 *
 * `live`, `target`, `distinctBodyCount` and `bumpCount` are `CrowdSystem#snapshot()`'s fields passed through
 * untouched — the line is never allowed to count, only to word. `authored` and `zoneId` come from the source
 * `boot.ts` resolved (`crowdBlockOf(zone, …)`), because whether the zone asked for a crowd at all is not in
 * the snapshot: its `target` reads `0` both for "this zone authors no crowd" and for "this zone authored
 * nobody", and the row says `none authored` for either — the boot line already separates the two.
 */
export interface CrowdPresenceFacts {
  /** Whether the active zone's pack record carried a usable `crowd` block. */
  readonly authored: boolean;
  /** The active zone's id, so an empty readout names the stage it is empty on. */
  readonly zoneId: string;
  /** `snapshot().live`. */
  readonly live: number;
  /** `snapshot().target` — the zone's population target, and `0` exactly when nobody is wanted. */
  readonly target: number;
  /** `snapshot().distinctBodyCount` — bodies the live members are actually wearing. */
  readonly distinctBodyCount?: number;
  /** `snapshot().bumpCount` — cumulative crowd-on-player contact episodes (CRWD-003). */
  readonly bumpCount?: number;
}

/**
 * Which of the packet's three situations the facts describe.
 *
 * Counted members outrank the reason a zone is empty: a crowd standing there is a crowd standing there,
 * whatever its target claims. `CrowdSystem` keeps `live <= target` (`releaseDueMembers` refuses to pass it),
 * so that ordering only ever matters for a fabricated zone — and the honest reading of "one student walking
 * in a zone that wants none" is the student, not the zero.
 */
export function crowdPresenceVerdict(facts: CrowdPresenceFacts): CrowdPresenceVerdict {
  if (facts.live > 0) return "present";
  if (!facts.authored || facts.target <= 0) return "none-authored";
  return "waiting";
}

/**
 * The single line every crowd readout prints — `none authored for zone.x`, `0 of 6 (waiting)`, `2 of 6`.
 *
 * The `K` in the `K of N` form is `facts.live`, verbatim: the number a developer reads is the number the sim
 * reported, never a renderer tally, because "the panel says two, the sim says six" would be the same fault
 * wearing a different coat. The prefix is the caller's — the overlay and the panel both write `crowd: `, and
 * neither words the body.
 *
 * The `none-authored` case names the zone and stops: an empty zone has no count and no bodies to describe,
 * and a `0 of 0 · 0 bodies` would be the `· 0 bodies` suppression CRWD-002 argued for, printed twice over.
 */
export function crowdPresenceLine(facts: CrowdPresenceFacts): string {
  const verdict = crowdPresenceVerdict(facts);
  const parts: string[] = [
    verdict === "none-authored"
      ? `none authored for ${facts.zoneId}`
      : verdict === "waiting"
        ? `0 of ${String(facts.target)} (waiting)`
        : `${String(facts.live)} of ${String(facts.target)}`,
  ];
  // CRWD-002's and CRWD-003's suffixes, worded and suppressed exactly as before this packet moved them here:
  // a counter at zero stays off the row rather than reading as a fault. The bodies suffix is gated on
  // `present` because a crowd of nothing is wearing nothing — `distinctBodyCount` counts what is live.
  if (verdict === "present" && (facts.distinctBodyCount ?? 0) > 0) {
    parts.push(`${String(facts.distinctBodyCount)} bodies`);
  }
  if ((facts.bumpCount ?? 0) > 0) parts.push(`${String(facts.bumpCount)} bumps`);
  return parts.join(" · ");
}

/** What {@link writeCrowdCue} is claiming — a claim about pixels, not about the sim. */
export type CrowdCueState = "present" | "missing" | "waiting" | "none";

/**
 * The cue's inputs: what the sim says is there, and what the last rendered frame actually handed the renderer.
 *
 * `drawnCount` is the length of {@link crowdCharacterEntities}'s output for the frame just drawn — the same
 * descriptor list the `createOrUpdateEntity` calls were made from, so "at least one entry in that list" is
 * what {@link CrowdCueState} `"present"` means. `null` means no crowd frame has been drawn yet, which reads
 * as zero drawn; the cue is written on the first rendered frame, so a healthy boot never shows that reading.
 */
export interface CrowdCueFacts {
  readonly presence: CrowdPresenceFacts;
  readonly drawnCount: number | null;
}

/**
 * The cue's state: the cross-check itself, and the tripwire for the packet's falsifier.
 *
 * `"missing"` is the case that cannot happen and must not be quiet about it: the sim counts members while the
 * last rendered frame handed the renderer no `crowd.*` descriptor for them. The boot loop builds one descriptor
 * per member unconditionally, so the only routes here are a future frame loop that skips the crowd writes, or a
 * crowd that stopped being described after a D-714 adapter swap.
 *
 * `"waiting"` and `"none"` split the two empty readings with the same verdict the line uses, so the chip agrees
 * with the row beside it instead of inventing a third opinion.
 */
export function crowdCueState(facts: CrowdCueFacts): CrowdCueState {
  const verdict = crowdPresenceVerdict(facts.presence);
  if (verdict === "present") return (facts.drawnCount ?? 0) > 0 ? "present" : "missing";
  return verdict === "waiting" ? "waiting" : "none";
}

/** The cue's palette: green only when entities were drawn, red only when they should have been. */
const CROWD_CUE_COLOURS: Record<CrowdCueState, { readonly text: string; readonly background: string }> = {
  present: { text: "#052012", background: "#79d996" },
  missing: { text: "#fff2f0", background: "#c2361f" },
  waiting: { text: "#241a00", background: "#f6c344" },
  none: { text: "#9a9a9a", background: "#2a2a2a" },
};

/** The cue's text: a drawn count when there is one, and the state's name when there is not. */
function crowdCueLabel(state: CrowdCueState, facts: CrowdCueFacts): string {
  if (state === "present") return `crowd ×${String(facts.drawnCount ?? 0)}`;
  // Red, and it names the count it is contradicted by — a developer should not have to open the console to
  // find out how big the disagreement is.
  if (state === "missing") return `crowd ×0 of ${String(facts.presence.live)}`;
  return state === "waiting" ? "crowd waiting" : "crowd none";
}

/**
 * Paints the crowd presence cue: the chip that answers "is it drawing them?" beside the line that answers
 * "how many?".
 *
 * The cue deliberately does not restate the line's number as its own evidence. Its state is derived from the
 * renderer's descriptor list, so the pair reads "two, and they are drawn" or "two, and they are not" without
 * either source being asked to vouch for the other — the split {@link writeAuthorityCue} uses, with the second
 * source being `apps/web`'s own render writes rather than a second subsystem.
 *
 * Like {@link writeAuthorityCue} this is a labelled DOM element `main.ts` mounts — not a
 * `DevFlags.debugOverlays` visualisation, which draws and has nothing to say — because `apps/web`'s test lane is
 * headless and `renderer-setup.ts`'s rule has always been to be handed the surface rather than to own it.
 *
 * The root is written, never replaced: same one-property rule as {@link writeAuthorityCue}.
 */
export function writeCrowdCue(root: HTMLElement, facts: CrowdCueFacts): void {
  const state = crowdCueState(facts);
  root.textContent = crowdCueLabel(state, facts);
  const colours = CROWD_CUE_COLOURS[state];
  // The same two properties, in the same camelCase house style, as {@link writeAuthorityCue} three functions
  // down — both chips are `main.ts`-mounted and read by eye, and a writer that sets `background-color` on one and
  // `background` on the other is a difference with no reason behind it.
  root.style.color = colours.text;
  root.style.background = colours.background;
}

/**
 * A zone record's `patrol` block, read as data (AUTH-001, D-747).
 *
 * `zone.schema.json` owns what the block *means* — which authority walks it, the polyline, the authored speed,
 * the wait at each end. This is only the reader, in the {@link crowdBlockOf} house style: a record with no block,
 * or one whose fields are not the schema's shapes, yields `null` and puts nobody on screen.
 * `tools/content-validate` is what refuses a malformed block; the shell's job is to be unable to invent a walk,
 * a waypoint or a speed the record never stated — D-747's whole split, held at the seam.
 *
 * `waitSeconds` is optional in the schema, so it is `null` when absent rather than defaulted: 0 s at the ends is
 * `PatrolRouteOptions`' reading, and the default belongs to game-core, the same way
 * {@link CrowdBlockSource.arrivalWindowSeconds}'s belongs to `crowdArrivalTimesSeconds`.
 */
export interface PatrolBlockSource {
  /** The `char.*` id of the authority whose route this is — its look, and its entity id. */
  readonly authorityCharacterId: string;
  /** The one authored polyline, in order. Fewer than two points is inert in game-core, not here. */
  readonly waypoints: readonly Vector3[];
  readonly speedMps: number;
  /** `null` when the record does not state one — game-core's wait is zero seconds. */
  readonly waitSeconds: number | null;
}

/** {@link PatrolBlockSource} off a zone record, or `null` when the record populates no patrol. */
export function patrolBlockOf(record: Record<string, unknown> | undefined): PatrolBlockSource | null {
  const patrol = record === undefined ? undefined : record.patrol;
  if (typeof patrol !== "object" || patrol === null) return null;
  const { authorityCharacterId, waypoints, speedMps, waitSeconds } = patrol as Record<string, unknown>;
  // The schema's `^char\.` pattern is the only grammar an authority can have (D-731: the character files are the
  // only place a character can exist). A block naming anything else is a content fault, and the inert reading is
  // "nobody patrols" rather than an entity id nothing declares.
  if (typeof authorityCharacterId !== "string" || !authorityCharacterId.startsWith("char.")) return null;
  // A speed that is not a positive number would put a walk on screen that no clock could keep, and the record —
  // not a shell default — decides how fast an authority moves, so there is nothing to fall back to.
  if (typeof speedMps !== "number" || !Number.isFinite(speedMps) || speedMps <= 0) return null;
  const waitStated = waitSeconds !== undefined && waitSeconds !== null;
  if (waitStated && (typeof waitSeconds !== "number" || !Number.isFinite(waitSeconds) || waitSeconds < 0)) {
    return null;
  }
  if (!Array.isArray(waypoints)) return null;
  const points: Vector3[] = [];
  for (const point of waypoints) {
    if (typeof point !== "object" || point === null) continue;
    const { x, y, z } = point as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") continue;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    points.push({ x, y, z });
  }
  return {
    authorityCharacterId,
    waypoints: points,
    speedMps,
    waitSeconds: waitStated ? (waitSeconds as number) : null,
  };
}

/**
 * The boot zone's patrol, and which zone it came from — `null` when the zone the player is standing in populates
 * none.
 *
 * The same reading as {@link crowdBlockForActiveZone}: weight 1 is how {@link bootActiveZones} marks the zone it
 * decided the player is in, the rest ride at weight 0 and are deliberately not populated. One authority per
 * session, walking the route of the zone that was active at boot — a zone change mid-session does not re-seed the
 * walk, which is the same limit CRWD-001 D1 recorded for the crowd.
 */
export function patrolBlockForActiveZone(
  activeZones: readonly ActiveZone[],
  contentZones: readonly Record<string, unknown>[],
): { readonly zoneId: ZoneId; readonly block: PatrolBlockSource } | null {
  const active = activeZones.find((zone) => zone.weight === 1) ?? activeZones[0];
  if (active === undefined) return null;
  for (const record of contentZones) {
    if (record.id !== active.zoneId) continue;
    const block = patrolBlockOf(record);
    return block === null ? null : { zoneId: active.zoneId, block };
  }
  return null;
}

/**
 * The character record an authority patrol belongs to, or `null` when the pack carries no such body.
 *
 * The mirror of {@link crowdAssetIdFor} with the guessing taken out: a patrol block names its authority by id, so
 * this is a lookup, not a tag search. D-731 is why the lookup is required at all — `char.*` records are the only
 * place a character can exist, so a block naming an id the pack does not carry describes nobody, and `boot.ts`
 * leaves the walk unmade and says so on its boot line rather than drawing an asset nothing declares.
 *
 * A record marked `playerCharacter` is refused for the same reason {@link placedCharacterEntities} skips it: one
 * subject, one entity. The player is drawn under `PLAYER_ENTITY_ID`; a patrol under the record's own id would put
 * the same character on screen twice.
 */
export function patrolAuthorityFor(
  contentCharacters: readonly Record<string, unknown>[] | undefined,
  authorityCharacterId: string,
): { readonly assetId: string; readonly debugLabel: string } | null {
  for (const record of contentCharacters ?? []) {
    const id = characterIdOf(record);
    if (id !== authorityCharacterId) continue;
    if (record.playerCharacter === true) return null;
    return {
      assetId: id,
      debugLabel: typeof record.displayName === "string" ? record.displayName : id,
    };
  }
  return null;
}

/**
 * What the frame pump is allowed to draw for the one authority patrol on screen (AUTH-001 + VIS-001).
 *
 * `assetId: null` is the *deployment's* answer, not the pack's: {@link patrolAuthorityFor} always names the
 * record the zone claims, and only the character asset source — the same one the renderer is handed — gets to
 * say its bytes are not there. D-735's rule decides what `null` draws: an explicitly labelled placeholder,
 * never a silent stand-in and never nothing at all.
 */
export interface PatrolCharacterDraw {
  /** The `char.*` body this authority wears, or `null` to draw the labelled fallback capsule. */
  readonly assetId: string | null;
  /** The record's display name, so the entity says who it wanted to be (VIS-001 gate 4's "labelled"). */
  readonly debugLabel?: string;
}

/**
 * The one render entity an authority patrol is drawing this frame (AUTH-001, exit gate 2).
 *
 * {@link crowdCharacterEntities}' shape — a `char.*` mesh descriptor, a ground-point transform, the +Y yaw — with
 * the crowd's `crowd.*` id namespace taken out: an authority patrol has **one** body, and its id is the character
 * record's own id, because D-734's "`char.*` id is its entity id" is exactly in force here — one record, one body,
 * no instances to mint. That is also what holds the count at one: the shipped route's authority is the same id
 * {@link placedCharacterEntities} already used for the static hall monitor, so the frame write moves that
 * character instead of adding a second one.
 *
 * VIS-001 adds the other half of the primitive: with an asset the body is the glTF the id names; without one it is
 * {@link CHARACTER_FALLBACK_CAPSULE}, which is why `y` is no longer a plain pass-through. A glTF hangs its whole
 * body below its transform (decision P5-3), so the route's ground point goes in unchanged. A built capsule is
 * centred on its own transform, so the fallback stands it on the ground point with half its height — the same
 * correction the crowd's placeholder capsule makes, read off the shape actually being drawn rather than fixed.
 */
export function patrolCharacterRenderEntity(
  snapshot: PatrolRouteSnapshot,
  options: PatrolCharacterDraw,
): RenderEntity {
  const fallback = options.assetId === null;
  return {
    entityId: snapshot.entityId,
    primitive: fallback ? CHARACTER_FALLBACK_CAPSULE : { kind: "mesh", meshId: options.assetId },
    transform: {
      position: {
        x: snapshot.position.x,
        y: fallback
          ? snapshot.position.y + CHARACTER_FALLBACK_CAPSULE.height / 2
          : snapshot.position.y,
        z: snapshot.position.z,
      },
      rotation: yawQuaternion(snapshot.yawRadians),
    },
    debugLabel: options.debugLabel ?? snapshot.entityId,
    // CHAR-006: the authority role, on both routes. `visualState` is what tints the monitor's glTF body;
    // `color` is what colours the labelled fallback capsule this function drops to when the asset source does
    // not serve its bytes — the same navy either way, so an unserved deployment loses the body, not the read
    // that this body is not a student.
    color: CHARACTER_ROLE_FALLBACK_COLORS.authority,
    visualState: characterRoleVisualState("authority"),
  };
}

/**
 * Which half of VIS-001's choice one character subject landed on, as the shell decided it.
 *
 * `gltf` is the body its `char.*` id names; `capsule` is {@link CHARACTER_FALLBACK_CAPSULE} standing in with its
 * name on it. The crowd sits deliberately outside this vocabulary — CRWD-005 owns those bodies and the shell does
 * not choose them per instance — so a caller reading these notes is reading the two subjects `boot.ts` decides
 * for: the player and the boot zone's authority.
 */
export interface CharacterVisualNote {
  /** The entity being drawn, which for an authority is the character record's own id (D-734). */
  readonly entityId: EntityId;
  /** The body it would wear, or `null` when no record claims it. */
  readonly assetId: string | null;
  readonly route: "gltf" | "capsule";
  /** Only set on the `capsule` route: which kind of "not there" this is. */
  readonly fallback?: "binding-missing" | "asset-not-served";
}

/**
 * The notes as one debug line — VIS-001's character fallback report, in the compact form a status row carries.
 *
 * The same terms as {@link formatCrowdPresence}'s tail and for the same reason: someone comparing two boots has
 * to see *why* a body is a capsule, not only that it is one. `no character record` is the pack's fault (PLY-005's
 * D-735 case), `… not served` the deployment's (a tree without the .glb, D-736), and the entity keeps its name in
 * both so the row says who is missing rather than how many.
 */
export function characterVisualLine(notes: readonly CharacterVisualNote[]): string {
  return notes
    .map((note) => {
      if (note.route === "gltf") return `${note.entityId} glTF`;
      const reason =
        note.fallback === "asset-not-served"
          ? `${note.assetId ?? "its body"} not served`
          : note.fallback === "binding-missing"
            ? "no character record"
            : "no asset";
      return `${note.entityId} capsule (${reason})`;
    })
    .join(" · ");
}

/**
 * Where the committed character tree is served from — D-736's "the only production source" base url.
 *
 * `apps/web/public/assets/characters/` is *generated*, not authored: `pnpm assets:sync` lays it from the
 * committed root `assets/characters/` tree, and root `pnpm dev` / `pnpm build` run the sync first
 * (WRLD-005). That is why this is a url rather than a path — the browser reads what the dev server (or the
 * build) laid, and `test/character-assets-serve-consistency.test.ts` is the assertion that the layout
 * {@link defaultCharacterAssetSource} derives is the layout actually served. A dev server that skipped the
 * sync 404s every character, which lands on the named `missing` fallback rather than a boot failure
 * (07:190: degradation is visual only).
 */
export const CHARACTER_ASSET_BASE_URL = "/assets/characters";

/**
 * The character asset source the game uses when a caller does not supply one (RNDR-005 / D-736).
 *
 * It is the exact call the decision names — `httpCharacterAssetSource({ baseUrl: "/assets/characters" })` —
 * with no manifest round-trip in front of the first character frame: `characterAssetPaths` is the layout,
 * and the serve-consistency test is what pins it to the committed manifest (R5-1).
 *
 * `fetchImpl` exists for the same reason the base url is a parameter: an `apps/web` test can watch the two
 * urls one asset asks for without a network, and a caller that ever wants manifest-driven paths supplies its
 * own source to {@link createRendererAdapter} rather than teaching the renderer about manifests.
 */
export function defaultCharacterAssetSource(
  options: {
    readonly baseUrl?: string;
    readonly fetchImpl?: typeof globalThis.fetch;
  } = {},
): CharacterAssetSource {
  return httpCharacterAssetSource({
    baseUrl: options.baseUrl ?? CHARACTER_ASSET_BASE_URL,
    ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
  });
}

/**
 * Builds the adapter for the backend the shell decided on.
 *
 * The package takes the decision as a constructor argument — `createThreeRenderer` reads
 * `backend`/`qualityTier` off the capability — and `init()` refuses a
 * `RendererOptions.forceBackend` that contradicts it (`BackendConflictError`). `boot.ts`
 * therefore passes the decided backend in both places: the adapter never gets to second-guess
 * `capability.backend`, and a substituted factory that builds the wrong one fails the boot
 * instead of misreporting itself on the overlay.
 *
 * `backendLoaders` is injectable because the vitest projects run in `node`, where no canvas or
 * GPU exists (both configs say `environment: "node"`); every test of this path hands in fakes,
 * and the real loaders are the package's own `DEFAULT_BACKEND_LOADERS`.
 *
 * The three camera options are RNDR-004's and are forwarded rather than defaulted here: which framing the
 * rig should come up in (`initialCameraFraming`, from `?cam=` / the save), whether the shell is declaring
 * itself the framing source (`cameraAuthority`, whose package default `"auto"` is what lets a shell that
 * never claims framing keep driving the camera through `CameraState`), and how often the rig steps its
 * easing (`cameraStepMs`) are boot's decisions, made once next to the save and the flags. Forwarding them
 * through a `Pick` is what keeps `apps/web` from needing the rig's types anywhere else.
 *
 * `zonePropStubBuilder` is WRLD-004's, and it is the only place the two renderer options that carry content
 * prop geometry are allowed to be set together: the builder *is* the `zoneStubFor` the adapter draws zones
 * with, and its `.source` is what makes `stats.propGeometry` report the records behind that geometry rather
 * than a number guessed from the scene graph. Setting one without the other is how a prop ends up drawn
 * twice or counted twice, so `boot.ts` hands this function the builder and never sets either field itself.
 *
 * RNDR-008 adds `placeholderExterior`, and it is set here rather than defaulted in the package for the same
 * reason RNDR-005 sets the placement here: D-771's claim is about *the game's* opening view — "turn north at
 * the doors and see plate, horizon and a defined edge instead of a colour" (`01_sequence.md:152-153`) — and
 * `apps/web` is the game. The package's own default stays off, so `apps/character-designer`'s preview and the
 * budget assertions written before this packet still get the scene they were written against; a shell that
 * wants the void back passes `placeholderExterior: false` rather than editing the adapter.
 *
 * RNDR-005 adds the two character options, and this function is the only place in the repository that sets
 * them. `characterVisualPlacement: "camera-rig"` is unconditional: D-735 is a rule about *the game's*
 * characters, `apps/web` is the game, and the renderer's own default stays `"world"` so
 * `apps/character-designer`'s preview — whose subject is itself a `char.*` descriptor framed by its own
 * camera — needs no opt-out (R5-4). `characterAssetSource` is the seam D-735's cost clause asked for: a
 * caller (always a test here) supplies one to drive the success path or the fallback path, and unset means
 * the game reads the served tree at {@link CHARACTER_ASSET_BASE_URL}.
 */
export function createRendererAdapter(
  capability: RendererCapability,
  backendLoaders: BackendLoaderMap | undefined,
  options: Pick<
    ThreeRendererOptions,
    "warn" | "initialCameraFraming" | "cameraAuthority" | "cameraStepMs"
  > & {
    /** Content-fed zone geometry for every zone the content pack holds prop records for (WRLD-004). */
    readonly zonePropStubBuilder?: ZonePropStubBuilder;
    /** Where `char.*` bytes come from; unset means {@link defaultCharacterAssetSource} (RNDR-005). */
    readonly characterAssetSource?: CharacterAssetSource;
    /** D-771's backdrop and ground plate (RNDR-008); on unless a caller explicitly asks for the void. */
    readonly placeholderExterior?: boolean;
  } = {},
): IRenderer {
  const rendererOptions: ThreeRendererOptions = {
    ...(backendLoaders !== undefined ? { backends: backendLoaders } : {}),
    ...(options.warn !== undefined ? { warn: options.warn } : {}),
    ...(options.initialCameraFraming !== undefined
      ? { initialCameraFraming: options.initialCameraFraming }
      : {}),
    ...(options.cameraAuthority !== undefined ? { cameraAuthority: options.cameraAuthority } : {}),
    ...(options.cameraStepMs !== undefined ? { cameraStepMs: options.cameraStepMs } : {}),
    ...(options.zonePropStubBuilder !== undefined
      ? {
          zoneStubFor: options.zonePropStubBuilder,
          propGeometrySource: options.zonePropStubBuilder.source,
        }
      : {}),
    characterVisualPlacement: "camera-rig",
    characterSource: options.characterAssetSource ?? defaultCharacterAssetSource(),
    // D-771's placeholder exterior: unconditional here, opt-in in the package. It is the only geometry this
    // adapter adds that no content record asked for, which is why it hangs off its own root (`exterior.ts`).
    ...(options.placeholderExterior === false ? {} : { placeholderExterior: true }),
  };
  return createThreeRenderer(capability, rendererOptions);
}

/**
 * The hand-written blockout, and only for the zone it was written for — WRLD-004 **D8**'s demotion.
 *
 * `@rbr2/render-three` uses exactly this as its own default `zoneStubFor`. `boot.ts` passes it here, and
 * only on the labelled `FALLBACK stub` path, so the pre-content world keeps drawing while a pack that ships
 * two zones does not also get a hallway bolted onto zones the pack never described.
 */
export function hallwayFallbackStub(zoneId: string): ZoneStub | null {
  return isHallwayMainZone(zoneId) ? buildHallwayMainStub() : null;
}

/**
 * The content pack's prop records as the renderer's zone stub builder (WRLD-004).
 *
 * Thin on purpose — `zonePropStubBuilder` does the grouping, the caching and the reporting, and this is the
 * one place `apps/web` decides which rungs are in play:
 *
 * - **records exist** → every zone the pack holds prop records for is built from those records; any other
 *   zone resolves to `null`, which the adapter reports as "no scene stub for zone" and renders nothing for.
 *   It does *not* silently become a hallway: with a pack loaded, an unknown zone is a content fault, and a
 *   hallway drawn in its place hides it.
 * - **no records at all** (the `FALLBACK stub` boot) → `fallbackFor` is what keeps the pre-content world on
 *   screen, and `boot.ts` supplies it only there.
 *
 * A zone that *has* records but yields no usable geometry stays `null` and warns — the builder's own rule,
 * not this function's: papering over a content fault with a generic box is how CONTENT-001's 52 records
 * stopped being checkable.
 */
export function zonePropSourceFromRecords(
  contentProps: readonly Record<string, unknown>[],
  options: {
    readonly warn?: (message: string) => void;
    readonly fallbackFor?: (zoneId: string) => ZoneStub | null;
  } = {},
): ZonePropStubBuilder {
  return zonePropStubBuilder(contentProps, options);
}

/**
 * The capability to boot after losing the current backend's device (D-714: "fallback
 * within one frame, no restart").
 *
 * Always WebGL2, including when WebGL2 is what was lost: rebuilding it is the only way to
 * ask the browser for a replacement context, and the alternative — leaving the frame dead
 * — is what D-714 exists to avoid. The original diagnostics are carried over untouched
 * rather than rewritten to look healthy, so the report still says what the machine was
 * actually capable of when the boot began.
 */
export function recoveryCapability(
  capability: RendererCapability,
  lostBackend: RendererBackend,
  degrade?: (capability: RendererCapability) => RendererCapability,
): RendererCapability {
  // A machine that loses a WebGL2 context has proven it cannot hold that context, not that it has
  // no GPU: `recoverToWebgl2` asks for a replacement with the same backend and quality. Only a
  // `webgpu` boot degrades, and only by one tier — D-714's "degrade one tier, no restart".
  if (capability.backend === "webgl2") {
    return {
      ...capability,
      backend: "webgl2",
      reason: `${capability.reason}; webgl2 fallback after ${lostBackend} device loss (D-714)`,
    };
  }
  const next: RendererCapability = degrade?.(capability) ?? capability;
  return {
    ...next,
    backend: next.backend === "webgpu" ? "webgl2" : next.backend,
    reason: `${next.reason}; webgl2 fallback after ${lostBackend} device loss (D-714)`,
  };
}

/** A `Vector3` from a JSON value, or null when the value cannot say a position. */
function vec3(value: unknown): Vector3 | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, z } = value as { x?: unknown; y?: unknown; z?: unknown };
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return { x, y, z };
}

export interface PropEntityPlan {
  /** One box `RenderEntity` per usable record the zone path did **not** claim, in pack order. */
  readonly entities: readonly RenderEntity[];
  /**
   * The same boxes for the records whose zone the renderer's stub builder owns (WRLD-004 **D7**).
   *
   * These are deliberately *not* handed to `createOrUpdateEntity`: the zone root already carries the geometry
   * those records describe, so drawing the global box over it is the double-draw D7 exists to prevent. They
   * stay in the plan so the boot line can add both paths together and a prop cannot vanish from the total.
   */
  readonly zoneOwned: readonly RenderEntity[];
  /** Records the shell could not place, by content id, in pack order. */
  readonly unusable: readonly string[];
}

/**
 * The zone a prop record belongs to, or `null` when the record names none.
 *
 * Read off `zoneId`, which `@rbr2/content`'s validator requires on every prop record — never off the
 * `prop.<kind>.<instance>` id, whose kind segment is a semantic tag and whose instance part is free text.
 * Plain `string` rather than `ZoneId`: content records arrive as JSON, and the stub builder keys its buckets
 * by that same unwidened string (`prop-geometry.ts`), so widening here would only move the cast.
 */
function recordZoneId(record: Record<string, unknown>): string | null {
  return typeof record.zoneId === "string" && record.zoneId !== "" ? record.zoneId : null;
}

/**
 * Prop records → box `RenderEntity`s, the WRLD-002 hand-off.
 *
 * This is the props reaching the render path, not prop geometry. The box is exactly the record's
 * `bounds` AABB: size from the span, transform at the bounds centre. The centre is deliberate and
 * it is not the record's `position` — `position` is a ground anchor (a door sits at `y 0` with
 * bounds spanning `y 0…2.6`), so a mesh centred on it is buried to its middle in the slab. WRLD-001
 * states the same rule for colliders, and both the render box and the collider body have to agree
 * about where a prop is or the first smoke test disagrees with the overlay.
 *
 * Zone geometry is WRLD-004's, and it changes *who draws* a prop, not where it is: pass
 * `zoneFedZones` — the zones the renderer's stub builder holds records for, read off
 * `zonePropSourceFromRecords(...).source.propZoneIds` — and the usable records inside those zones move
 * from `entities` to `zoneOwned`, so boot stops sending the global box for something the zone root now
 * draws. Records in a zone the builder does not own, and every record when no set is passed (the
 * labelled fallback boot), keep the behaviour above unchanged. Colliders are WRLD-001's and are
 * unaffected by the split. Nothing here reads `kind`, `floor` or `interactable`.
 *
 * A record with no usable id, or without a `bounds` pair whose max exceeds its min on every axis,
 * is listed in `unusable` and gets no entity. No default size, no default position: a prop that
 * cannot be placed is a Content finding the boot line reports, not a grey box at the origin.
 */
export function planPropEntities(
  contentProps: readonly Record<string, unknown>[],
  zoneFedZones?: ReadonlySet<string>,
): PropEntityPlan {
  const entities: RenderEntity[] = [];
  const zoneOwned: RenderEntity[] = [];
  const unusable: string[] = [];
  contentProps.forEach((record, index) => {
    const id = typeof record.id === "string" && record.id !== "" ? record.id : `record ${index}`;
    const bounds = record.bounds;
    const min =
      typeof bounds === "object" && bounds !== null
        ? (bounds as { min?: unknown }).min
        : undefined;
    const max =
      typeof bounds === "object" && bounds !== null
        ? (bounds as { max?: unknown }).max
        : undefined;
    const lo = vec3(min);
    const hi = vec3(max);
    if (lo === null || hi === null || hi.x <= lo.x || hi.y <= lo.y || hi.z <= lo.z) {
      unusable.push(id);
      return;
    }
    const entity: RenderEntity = {
      entityId: id as EntityId,
      primitive: { kind: "box", size: { x: hi.x - lo.x, y: hi.y - lo.y, z: hi.z - lo.z } },
      transform: {
        position: { x: (lo.x + hi.x) / 2, y: (lo.y + hi.y) / 2, z: (lo.z + hi.z) / 2 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      },
      debugLabel: id,
      visible: true,
    };
    // D7: one prop, one drawer. A zone the stub builder owns draws its props from the same records, so
    // the box drops out of the global list — but stays counted, which is what `zoneOwned` is for.
    const zoneId = recordZoneId(record);
    if (zoneFedZones !== undefined && zoneId !== null && zoneFedZones.has(zoneId)) {
      zoneOwned.push(entity);
    } else {
      entities.push(entity);
    }
  });
  return { entities, zoneOwned, unusable };
}

/** `formatDebugOverlay` joins its segments with two spaces (`packages/game-core/debug-overlay.ts`). */
const OVERLAY_SEGMENT_SEPARATOR = "  ";

/**
 * Swap one `key:` segment of a formatted overlay line for the shell's own.
 *
 * The line is one string, so the substitution has to be per segment. A regex sweep over it is not
 * a substitution, it is an erasure: a pattern of `content:` plus "everything after" runs to the end
 * of the line and takes the `save:` segment with it — measured, not theorised, when this packet's
 * first draft turned CORE-001b's `save: ok · empty` and `save: error` assertions red. game-core
 * owns the formatter and its segments (`packages/game-core/**` is no-touch here), so the shell
 * replaces only the segments the formatter has no producer for, and leaves every other segment
 * exactly as formatted. If a segment is absent the shell's is appended rather than dropped.
 *
 * WRLD-001 generalised what started as `withContentSegment` so the collider count could get a
 * segment of its own instead of being folded into the pack line.
 */
export function withOverlaySegment(overlay: string, prefix: string, segment: string): string {
  const segments = overlay.split(OVERLAY_SEGMENT_SEPARATOR);
  const index = segments.findIndex((candidate) => candidate.startsWith(prefix));
  if (index === -1) segments.push(segment);
  else segments[index] = segment;
  return segments.join(OVERLAY_SEGMENT_SEPARATOR);
}

/** {@link withOverlaySegment} pinned to the `content:` slot — the name WRLD-002 shipped with. */
export function withContentSegment(overlay: string, contentSegment: string): string {
  return withOverlaySegment(overlay, "content:", contentSegment);
}

/**
 * AUTH-004 — the authority's state as the developer sees it and forces it (D-803).
 *
 * This is the presentation half of `docs/ws7/01_sequence.md`'s AUTH-004 owned list ("`state → label
 * colour`"). The decision half stays where it is: `packages/game-core/src/authorities/state-machine.ts`
 * owns `patrol → suspicious → chase → returning → patrol`, and nothing here advances it. What lives here
 * is the single table both the on-screen chip and the panel row read, so the word and the colour a
 * developer sees for `chase` are the same word and colour, and so `boot.ts` has a named place to ask what
 * a forced state looks like instead of matching strings at the paint site.
 *
 * Why a DOM chip and not something in-world: the sequence offers "a label or a coloured marker the
 * renderer already supports", and the honest answer, measured on this tree, is that the renderer supports
 * neither for this case. `RenderThreeAdapter.debugLabels` (`render-three.ts:1073`) says it out loud —
 * labels are registered and queryable, but "drawing them as in-world text needs a sprite/font pipeline no
 * packet owns yet" — and `RenderEntity.color` reaches only the built primitives (`entity-visuals.ts:247`,
 * `:293`), not a glTF rig's materials, so tinting the shipped monitor model would be a cue that is inert
 * on the pack that actually ships. The chip is the primitive that works today; the in-world label is
 * filed as a finding, not invented here.
 */
export const AUTHORITY_FORCE_STATES = ["patrol", "suspicious", "chase"] as const;

/** The three states the debug panel may force, in the order the panel lists them. */
export type AuthorityForceState = (typeof AUTHORITY_FORCE_STATES)[number];

/**
 * Whether a value from outside the type system (a `<select>`, a panel row) names a forceable state.
 *
 * The panel hands boot a bare string and boot keeps that string, because `refused: not_an_authority_state`
 * has to be distinguishable from `refused: authority not live`: a caller that mistyped `chace` should be
 * told it has a typo rather than be shown the same line as a zone with no monitor in it.
 */
export function isAuthorityForceState(value: unknown): value is AuthorityForceState {
  return typeof value === "string" && (AUTHORITY_FORCE_STATES as readonly string[]).includes(value);
}

/**
 * The chip's colours and wording for one state, or for `null`, which means no authority on screen at all.
 *
 * The colours are the wave's semantic stack (green calm, amber curious, red hot) rather than a palette
 * choice with a story: a developer glancing at the corner of the screen is reading temperature, not art.
 *
 * It is keyed on the shared `AuthorityState`, not on the three forceable names, because the chip reports what
 * the system reports: `PatrolRouteSnapshot.state` is an `AuthorityState`, and the moment AUTH-002 lets it say
 * `return` the shell must have a way to say so instead of falling back to `patrol` and calling a returning
 * monitor calm. `idle` is the live-but-off-route shorthand `PatrolRouteSystem.snapshot().activity` reports,
 * shown grey so it never masquerades as one of the contract states.
 */
export interface AuthorityStateCue {
  /** The state word, or `none` when there is no authority to report. */
  readonly label: string;
  /** CSS colour for the chip's background. */
  readonly background: string;
  /** CSS colour for the chip's text. */
  readonly foreground: string;
}

const AUTHORITY_STATE_CUES: Record<AuthorityState | "idle", Omit<AuthorityStateCue, "label">> = {
  patrol: { background: "#14532d", foreground: "#bbf7d0" },
  suspicious: { background: "#78350f", foreground: "#fde68a" },
  chase: { background: "#7f1d1d", foreground: "#fecaca" },
  return: { background: "#1e3a8a", foreground: "#bfdbfe" },
  idle: { background: "#1f2937", foreground: "#9ca3af" },
};

const NO_AUTHORITY_CUE: AuthorityStateCue = {
  label: "none",
  background: "#3f3f46",
  foreground: "#d4d4d8",
};

/** The chip for a state name; anything the table does not know reads as `idle`, never as `patrol`. */
export function authorityStateCue(state: AuthorityState | "idle" | null): AuthorityStateCue {
  if (state === null) return NO_AUTHORITY_CUE;
  const colours = AUTHORITY_STATE_CUES[state] ?? AUTHORITY_STATE_CUES.idle;
  return { label: state, ...colours };
}

/**
 * The patrol entity's debug label under a forced state — the descriptor's only force-sensitive field.
 *
 * `patrolAuthorityFor` is deliberately not involved: the override must not leak into the system, and the
 * renderer draws no label text, so this string is for an inspector reading `userData.debugLabel`
 * (`render-three.ts:1083`) and for whichever packet later gains the sprite pipeline that would draw it. It
 * is a pure join so a test can pin the format without a scene.
 */
export function authorityEntityLabel(baseLabel: string, state: AuthorityForceState | null): string {
  return state === null ? baseLabel : `${baseLabel} · ${state}`;
}

/** What the on-screen chip is being asked to report, read off the systems by `boot.ts`. */
export interface AuthorityCueFacts {
  /**
   * The state to show. `null` is "no authority on screen" — a zone that authored no patrol, which the chip
   * says out loud in grey rather than leaving whatever the last zone's monitor was showing up.
   */
  readonly state: AuthorityState | "idle" | null;
  /** Whether {@link state} is the debug override rather than what the system reported. */
  readonly forced: boolean;
}

/**
 * Paint the authority chip: the state word on the colour that means it (AUTH-004 deliverable 1).
 *
 * `writeDebugOverlay`'s shape, for the reason DEV-001 gave: the caller owns which element it hands over, and
 * this one never clears siblings, so it cannot take the debug panel's markup with it. The two colours are
 * written per call rather than parked in `styles.css` because `index.html` and `styles.css` are
 * Architecture's (D-816 note 3, kept by AUTH-001's F-1) and the state table above is the packet's — the
 * element's position is the mount's business (`main.ts`), its meaning is this file's.
 *
 * The chip is a fixed corner element, not a label tethered to the monitor: no method on `IRenderer`
 * converts a world position to a screen position, so "beside the entity" would need a shared-contract
 * addition, which is Architecture-owned. The state word, the colour and the `forced` flag are what D-803
 * asks a developer to be able to read at a glance; the entity id and the route activity stay on the
 * `authorities:` overlay segment, where AUTH-001 put them.
 */
export function writeAuthorityCue(root: HTMLElement, facts: AuthorityCueFacts): void {
  const cue = authorityStateCue(facts.state);
  root.textContent = facts.forced ? `authority ${cue.label} · forced` : `authority ${cue.label}`;
  root.style.background = cue.background;
  root.style.color = cue.foreground;
}

