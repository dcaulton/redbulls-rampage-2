/**
 * Typed event contracts for the whole game.
 *
 * Canon (07_TECH_ARCHITECTURE.md):
 *   - "Event-driven cross-system communication. Systems emit typed events;
 *     they do not call deep into each other's internals."
 *   - "Event payloads use shared types and content IDs, not raw objects from
 *     renderer/physics."
 *
 * The `EventBus` interface lives here (contract). The implementation lives in
 * packages/game-core (owned by the Game Core workstream).
 */

import type {
  BarkId,
  CharacterId,
  ContentId,
  CutsceneId,
  EntityId,
  ItemId,
  PrankId,
  WorldFlagId,
  ZoneId,
} from "./ids";
import type { Transform, Vector3 } from "./geometry";

/** Heat is a 0-3 scale. Canon: D-302. */
export type HeatLevel = 0 | 1 | 2 | 3;

/** Authority state machine states. Canon: D-307 patrol -> suspicious -> chase -> catch -> BUSTED -> return. */
export type AuthorityState = "patrol" | "suspicious" | "chase" | "return";

/** Renderer backends. Canon: D-701, D-714. */
export type RendererBackend = "webgpu" | "webgl2";

export type QualityTier = "high" | "medium" | "low";

/** Whether the world can attribute a detected event to Roger. Canon: D-304, D-305. */
export type SourceAttribution = "identified" | "unknown";

/** The five prank stages every prank must run. Canon: D-401. */
export type PrankStage = "interact" | "setup" | "trigger" | "effect" | "react";

/**
 * Full event map. Keys are the event groups listed in
 * 07_TECH_ARCHITECTURE.md "Event bus — key event groups".
 */
export interface GameEventMap {
  "player.moved": { entityId: EntityId; transform: Transform; speedMps: number; grounded: boolean };
  "player.landed": { entityId: EntityId; position: Vector3; fallSpeedMps: number };
  "player.ragdolled": { entityId: EntityId; position: Vector3; reason: string };

  "interaction.prompted": { entityId: EntityId; targetId: EntityId; contentId: ContentId; prompt: string };
  "prank.triggered": {
    prankId: PrankId;
    stage: PrankStage;
    actorId: EntityId;
    targetId?: EntityId;
    position: Vector3;
  };
  "prank.effect": { prankId: PrankId; position: Vector3; noisePriority: number };
  "prank.reacted": { prankId: PrankId; npcId: CharacterId; reaction: string };

  "heat.changed": { from: HeatLevel; to: HeatLevel; reason: string };
  "heat.capped": { level: HeatLevel; reason: string };

  "score.awarded": { points: number; reason: string; total: number };
  "score.summary": { total: number; breakdown: ReadonlyArray<{ reason: string; points: number }> };

  "authority.suspicious": { authorityId: CharacterId; position: Vector3; suspicion01: number };
  "authority.chase": { authorityId: CharacterId; position: Vector3; targetId: EntityId };
  "authority.caught": { authorityId: CharacterId; targetId: EntityId; position: Vector3 };
  "authority.lost": { authorityId: CharacterId; position: Vector3; reason: string };
  "authority.stateChanged": { authorityId: CharacterId; from: AuthorityState; to: AuthorityState };

  "busted.started": { reason: string; durationMs: number };
  "busted.finished": { respawnZoneId: ZoneId; heatCleared: boolean };

  "inventory.changed": { items: readonly ItemId[] };
  "locker.stashed": { lockerId: EntityId; items: readonly ItemId[] };
  "locker.retrieved": { lockerId: EntityId; items: readonly ItemId[] };

  "zone.entered": { zoneId: ZoneId };
  "zone.exited": { zoneId: ZoneId };
  "zone.streamed": { loaded: readonly ZoneId[]; unloaded: readonly ZoneId[] };

  "cutscene.requested": { cutsceneId: CutsceneId };
  "cutscene.started": { cutsceneId: CutsceneId };
  "cutscene.skipped": { cutsceneId: CutsceneId };
  "cutscene.finished": { cutsceneId: CutsceneId };

  "audio.bark": { barkId: BarkId; speaker: CharacterId };
  "audio.sfx": { cueId: ContentId; position?: Vector3 };
  "audio.music": { cueId: ContentId; playing: boolean };
  "audio.redbulls": { cueId: ContentId; separation: number };

  /** World flags: lunch, afternoon, motorcycle available, roof accessible, endgame available. */
  "world.flag.changed": { flagId: WorldFlagId; value: boolean | number | string };

  "save.requested": { reason: string };
  "save.completed": { updatedAt: string };
  "save.failed": { error: string };

  /** Emitted by the renderer adapter when the GPU device is lost. */
  "renderer.deviceLost": { backend: RendererBackend };
}

export type GameEventName = keyof GameEventMap;

export type GameEventPayload<K extends GameEventName> = GameEventMap[K];

export type GameEventListener<K extends GameEventName> = (payload: GameEventPayload<K>) => void;

/** Handle returned by `on`; call to detach the listener. */
export type Unsubscribe = () => void;

/**
 * Contract only. Implementation is owned by Game Core (packages/game-core).
 */
export interface EventBus {
  on<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe;
  once<K extends GameEventName>(name: K, listener: GameEventListener<K>): Unsubscribe;
  emit<K extends GameEventName>(name: K, payload: GameEventPayload<K>): void;
  off<K extends GameEventName>(name: K, listener?: GameEventListener<K>): void;
  clear(): void;
  /** Number of registered listeners; used by the debug overlay and leak tests. */
  listenerCount(name?: GameEventName): number;
}
