/**
 * @rbr2/audio — WebAudio buses, positional audio, barks/SFX/music, autoplay gate.
 *
 * ARCH-001 created this stub; the audio packets deliver the implementation.
 */

export const AUDIO_PACKAGE = "@rbr2/audio";

/** Bus names from 06_AUDIO_AND_VISUAL_STYLE.md. The Redbulls bus stays separate. */
export const AUDIO_BUSES = [
  "master",
  "music",
  "sfx",
  "bark",
  "redbulls",
  "ui",
  "ambience",
] as const;
