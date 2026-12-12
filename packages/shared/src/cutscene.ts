/**
 * Cutscene controller contract.
 *
 * Canon:
 *   - D-315 cutscenes pause the game and can be skipped immediately.
 *   - D-710 custom lightweight cutscene system, no third-party timeline library.
 *   - 07: "Cutscenes never directly mutate authority/prank state except via
 *     typed events."
 */

import type { CutsceneId } from "./ids";

export type CutsceneStepType =
  | "pauseGame"
  | "resumeGame"
  | "setCamera"
  | "panel"
  | "bark"
  | "anim"
  | "wait"
  | "fadeOut"
  | "fadeIn";

/**
 * One step of a JSON cutscene timeline (07 "Cutscene architecture").
 * Kept intentionally loose: the cutscene package validates step payloads.
 */
export interface CutsceneStep {
  readonly type: CutsceneStepType;
  readonly preset?: string;
  readonly asset?: string;
  readonly speaker?: string;
  readonly barkId?: string;
  readonly actor?: string;
  readonly clip?: string;
  readonly ms?: number;
}

export interface CutsceneDefinition {
  readonly id: CutsceneId;
  readonly cast: readonly string[];
  readonly steps: readonly CutsceneStep[];
}

export type CutsceneState = "idle" | "playing" | "skipping" | "finished";

export interface ICutsceneController {
  readonly state: CutsceneState;
  readonly current: CutsceneId | null;

  /** Returns false when the definition is unknown or a cutscene is already playing. */
  request(cutsceneId: CutsceneId): boolean;
  /** Skip is live from frame one (D-315). */
  skip(): void;
  /** Drive the timeline; called from the app driver while playing. */
  advance(deltaMs: number): void;
  dispose(): void;
}
