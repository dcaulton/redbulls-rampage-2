/**
 * The mixer: one `GainNode` per entry of {@link AUDIO_BUSES}, all of them feeding one master.
 *
 * `docs/context/07_TECH_ARCHITECTURE.md:158` ("WebAudio: … bus mix (music, sfx, barks, Redbulls, UI,
 * ambience)") and `docs/context/06_AUDIO_AND_VISUAL_STYLE.md:21` ("a dedicated Redbulls bus … stays separate
 * from general SFX") are the rule; `MockAudio.busLevels` is the shape of the answer. The graph is deliberately
 * dull — seven gains, six fan-in wires, one wire to the destination — because every loudness decision in the
 * game is taken by a system talking to `IAudio`, and nothing is allowed to hang a compressor or an extra gain
 * between a bus and the speakers where this file would not see it.
 *
 * The Redbulls separation control (06:225, 06:287) is a *multiplier on two buses*, applied here so the authored
 * fader values survive it: at full separation the Redbulls bus is closed and the music bus is ducked by
 * {@link MUSIC_DUCK_AT_FULL_SEPARATION}. Muting is the same trick one level up — the master fader goes to zero
 * and every per-bus value keeps its author-set number, which is the difference between "muted" and "the user's
 * mix is gone", and the behaviour `MockAudio.setMasterMuted` is documented as reproducing.
 *
 * This file never creates a context and never touches a global: it is handed one, and it is built at `unlock()`
 * rather than at construction (`packages/audio/src/audio-context.ts` explains why).
 */

import type { AudioBus } from "@rbr2/shared";
import type { AudioContextLike, GainNodeLike } from "./webaudio-types";

/**
 * Bus names from `docs/context/06_AUDIO_AND_VISUAL_STYLE.md`. The Redbulls bus stays separate.
 *
 * The runtime list behind `@rbr2/shared`'s `AudioBus` union — 06:18-24's seven, in that order. 06:23 and the
 * audio-systems style sheet also name a `cutscene` bus; `AudioBus` (ARCH-001's contract, not this packet's to
 * widen) does not carry it, so nothing here invents one. See `docs/packets/AUD-001.md`'s findings.
 */
export const AUDIO_BUSES = [
  "master",
  "music",
  "sfx",
  "bark",
  "redbulls",
  "ui",
  "ambience",
] as const;

/** What a bus fader reads when nobody has touched it. */
export const DEFAULT_BUS_LEVEL = 1;

/**
 * How far the music bus is ducked when the Redbulls separation control is at full.
 *
 * A duck, not a close: 06:287's rule is that the separation control "pulls the Redbulls bus down relative to
 * the mix" so an enemy's kit stays audible *over* the music — the music is meant to recede, not to vanish.
 * Closing the music bus at `separation === 1` would silence the soundtrack for a player who asked to hear enemy
 * carts, and `AudioStatus.busLevels` would then report the music bus as though the user had set it there.
 */
export const MUSIC_DUCK_AT_FULL_SEPARATION = 0.25;

/**
 * How far the Redbulls bus is pulled at full separation: `level × (1 - separation × this)`, so `1` closes it
 * and `0` leaves the authored fader alone.
 */
export const REDBULLS_SEPARATION_RANGE = 1;

/** Levels to build the mixer at — the loaded settings, or a test's rig. */
export interface BusGraphOptions {
  readonly levels?: Partial<Record<AudioBus, number>>;
}

/** Folds every incoming level into `0 … 1`; a level outside that range is a bad number, not a louder bus. */
export function clampLevel(level: number): number {
  if (!(level > 0)) return 0; // NaN, negatives and `-0` land here.
  return level > 1 ? 1 : level;
}

/**
 * The seven bus gains, wired to the master, with the authored level, the mute and the separation control behind
 * them.
 *
 * Constructed with a live context only. Everything it exposes is idempotent: setting the same level, the same
 * mute, or the same separation twice writes the same numbers to the same nodes.
 */
export class BusGraph {
  private readonly nodes = new Map<AudioBus, GainNodeLike>();
  private readonly authored = new Map<AudioBus, number>();
  private readonly master: GainNodeLike;
  private mutedValue = false;
  private separationValue = 0;

  constructor(context: AudioContextLike, options: BusGraphOptions = {}) {
    // Master first, so the fan-in below has something to wire into without a `Map.get` in the way.
    this.master = context.createGain();
    this.nodes.set("master", this.master);
    for (const bus of AUDIO_BUSES) {
      if (bus === "master") continue;
      const node = context.createGain();
      this.nodes.set(bus, node);
      node.connect(this.master);
    }
    for (const bus of AUDIO_BUSES) {
      this.authored.set(bus, clampLevel(options.levels?.[bus] ?? DEFAULT_BUS_LEVEL));
    }
    // The one and only wire to the speakers: nothing downstream of here exists.
    this.master.connect(context.destination);
    this.apply();
  }

  /** The bus a sound connects to, or `undefined` for a name that is not a bus. */
  node(bus: AudioBus): GainNodeLike | undefined {
    return this.nodes.get(bus);
  }

  /** The name's authored fader — what `AudioStatus.busLevels` reports, before mute and separation. */
  level(bus: AudioBus): number {
    return this.authored.get(bus) ?? DEFAULT_BUS_LEVEL;
  }

  /** Every authored fader, as a snapshot a caller may keep. */
  levels(): ReadonlyMap<AudioBus, number> {
    return new Map(this.authored);
  }

  /** The number actually on the node: the authored level after mute and separation. */
  effectiveLevel(bus: AudioBus): number {
    const authored = this.level(bus);
    if (bus === "master") return this.mutedValue ? 0 : authored;
    if (bus === "redbulls") return authored * (1 - this.separationValue * REDBULLS_SEPARATION_RANGE);
    if (bus === "music") return authored * (1 - this.separationValue * MUSIC_DUCK_AT_FULL_SEPARATION);
    return authored;
  }

  /** Is the master closed? Per-bus faders are untouched either way. */
  get muted(): boolean {
    return this.mutedValue;
  }

  /** The separation control's position, `0 … 1`. */
  get separation(): number {
    return this.separationValue;
  }

  /** Set one bus's authored level and re-apply it. Levels outside `0 … 1` are clamped, never invented. */
  setLevel(bus: AudioBus, level: number): void {
    if (!this.nodes.has(bus)) return;
    this.authored.set(bus, clampLevel(level));
    this.applyBus(bus);
  }

  /** Close the master without touching any per-bus fader. */
  setMuted(muted: boolean): void {
    if (this.mutedValue === muted) return;
    this.mutedValue = muted;
    this.applyBus("master");
  }

  /** Move the Redbulls separation control; the two buses it touches re-apply, the other five do not. */
  setSeparation(separation: number): void {
    const clamped = clampLevel(separation);
    if (this.separationValue === clamped) return;
    this.separationValue = clamped;
    this.applyBus("redbulls");
    this.applyBus("music");
  }

  /**
   * Unwire everything and forget the graph.
   *
   * Closing the context is the adapter's job; this releases only what this file connected, so `dispose()` reads
   * as the mirror of the constructor rather than as a list of things that happened to be in scope.
   */
  dispose(): void {
    // `master` is in the map, so this one loop unwires it with the six buses that feed it.
    for (const node of this.nodes.values()) node.disconnect();
    this.nodes.clear();
    this.authored.clear();
  }

  /** Writes one bus's computed gain to its node. */
  private applyBus(bus: AudioBus): void {
    const node = this.nodes.get(bus);
    if (node === undefined) return;
    node.gain.value = this.effectiveLevel(bus);
  }

  /** Writes every bus's computed gain — the constructor's turn to reach a known state. */
  private apply(): void {
    for (const bus of AUDIO_BUSES) this.applyBus(bus);
  }
}