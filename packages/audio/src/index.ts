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

export { AudioAdapter, isLoopingCuePlayer, isMusicBedControls } from "./audio-adapter";
export type {
  AudioAdapterOptions,
  AudioLogger,
  AudioVoiceHandle,
  LoopingCuePlayer,
  MusicBedControls,
} from "./audio-adapter";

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

// The generated beds (AUD-002): the tables a bar is written from, the rig that hands notes to the graph, and the
// scheduler that decides when. `AudioAdapter` owns all three at runtime — these are exported for its tests, the boot
// debug overlay, and `MusicDirector`, which reads the status shape rather than the machinery behind it.
export {
  MUSIC_BARS_PER_LOOP,
  MUSIC_BEATS_PER_BAR,
  MUSIC_DEFAULT_KEY_LABEL,
  MUSIC_DEFAULT_KEY_NAME,
  MUSIC_DEFAULT_TEMPO_BPM,
  MUSIC_DUCK_GAIN,
  MUSIC_DUCK_HOLD_SEC,
  MUSIC_DUCK_MAX_SEC,
  MUSIC_DUCK_RELEASE_SEC,
  MUSIC_LAYER_REST_LEVEL,
  MUSIC_LOOKAHEAD_BARS,
} from "./music/types";
export type {
  AudioMusicStatus,
  MusicBar,
  MusicDuckRequest,
  MusicLayerKind,
  MusicLayerStatus,
  MusicLogger,
  MusicNote,
  MusicVoiceKind,
  TempoTable,
} from "./music/types";

export { MusicBed, MUSIC_MAX_BARS_PER_PUMP, MUSIC_START_LEAD_SEC } from "./music/scheduler";
export type { MusicBedOptions } from "./music/scheduler";

export { SynthRig } from "./music/synth-rig";
export type { SynthRigOptions } from "./music/synth-rig";

export {
  barForLoop,
  midiForDegree,
  midiToFrequencyHz,
  musicBarStats,
  NATURAL_MINOR_SEMITONES,
  SCORE_BAR_DEGREES,
  SCORE_TABLE,
  secondsPerBar,
  secondsPerBeat,
  withTempo,
} from "./music/tables";
export type { MusicTableStats } from "./music/tables";

export { AMBIENCE_TABLE, ambienceBarForLoop, createAmbienceBed } from "./music/ambience";

// The zone bed (AMB-001): the hallway recipe promoted to one of several, chosen from a zone's own tags. Exported for
// `apps/web`'s host helper and its tests — `boot()` names a zone, never a room, so the vocabulary in
// `./music/zone-ambience` is the only place a tag acquires a meaning, and `./zone-ambience-controls` is the seam.
export {
  AMBIENCE_TAG_PREFIX,
  ENTRANCE_AMBIENCE,
  ENTRANCE_AMBIENCE_RECIPE_ID,
  ENTRANCE_ZONE_TAGS,
  HALLWAY_AMBIENCE,
  HALLWAY_ZONE_TAGS,
  OUTDOOR_AMBIENCE,
  OUTDOOR_AMBIENCE_RECIPE_ID,
  OUTDOOR_ZONE_TAGS,
  SCHOOL_DEFAULT_AMBIENCE_RECIPE,
  ZONE_AMBIENCE_RECIPES,
  ambienceRecipeForZoneTags,
  createZoneAmbienceBed,
  hallwayBedRecipe,
  zoneAmbienceBarFor,
  zoneAmbienceTableFor,
} from "./music/zone-ambience";
export type { ZoneAmbienceLayer, ZoneAmbienceRecipe } from "./music/zone-ambience";

export { isZoneAmbienceControls } from "./zone-ambience-controls";
export type { ActiveZoneAmbience, ZoneAmbienceControls } from "./zone-ambience-controls";

