/**
 * @rbr2/audio — WebAudio buses, positional audio, barks/SFX/music, autoplay gate.
 *
 * ARCH-001 created this stub; AUD-001 delivered the implementation (D-404).
 *
 * The seams, in the order a reader probably wants them:
 * - `./audio-adapter` — the `IAudio` implementation. Start here.
 * - `./audio-buses` — one gain node per 06:231 bus, and the two mix rules (master mute, band separation).
 * - `./audio-assets` — id → URL → decoded buffer, and the record of what was missing.
 * - `./audio-context` — how the `AudioContext` gets created, and why that has to wait for a user gesture.
 * - `./webaudio-types` — the structural shapes those four are written against, so this package typechecks and
 *   its tests run under `node`, where no `AudioContext` exists.
 *
 * There is no `cutscene` entry in the bus table on purpose: `AudioBus` in `@rbr2/shared` does not have one, and
 * `packages/shared/**` is Architecture-owned (`docs/context/08_AGENT_WORKFLOW.md` §3.2). See AUD-001 Q4.
 */

export const AUDIO_PACKAGE = "@rbr2/audio";

export { AudioAdapter } from "./audio-adapter";
export type { AudioAdapterOptions, AudioLogger } from "./audio-adapter";

export {
  AUDIO_ASSET_BASE_URL,
  AUDIO_ASSET_FORMATS,
  AUDIO_ASSET_SAMPLE_RATE,
  AudioAssetLoader,
  audioAssetCandidates,
  audioAssetUrl,
  chooseAudioFormat,
} from "./audio-assets";
export type { AudioAssetLoaderOptions, AudioAssetResponseLike, AudioFormat, FetchLike } from "./audio-assets";

export {
  AUDIO_BUSES,
  BusGraph,
  clampLevel,
  DEFAULT_BUS_LEVEL,
  MUSIC_DUCK_AT_FULL_SEPARATION,
  REDBULLS_SEPARATION_RANGE,
} from "./audio-buses";
export type { BusGraphOptions } from "./audio-buses";

export { defaultAudioContextFactory, unavailableAudioContextFactory } from "./audio-context";
export type { AudioContextFactory } from "./audio-context";

export type {
  AudioBufferLike,
  AudioBufferSourceLike,
  AudioContextConstructorLike,
  AudioContextLike,
  AudioNodeLike,
  AudioParamLike,
  GainNodeLike,
  PannerNodeLike,
} from "./webaudio-types";

