/**
 * Where a sound id's audio file lives, and how it gets decoded.
 *
 * **The URL rule is pure** ({@link audioAssetCandidates}) because the audio pack has no bytes in the tree yet:
 * AUD-001's acceptance is the *logged silence* path, and the only way to pin "the URL we asked for is the URL
 * the pack will ship under" without any bytes is to test the rule on its own. It is the same shape
 * `tools/asset-manifest` uses for meshes (`packages/render-three/src/gltf-character.ts`'s `characterAssetPaths`:
 * an id, a base, an extension), and `docs/context/06_AUDIO_AND_VISUAL_STYLE.md:239` names the containers.
 *
 * **The container is chosen from the context's sample rate** ({@link chooseAudioFormat}), because 06:241 fixes
 * the pack at 48 kHz and `docs/context/06_AUDIO_AND_VISUAL_STYLE.md:296` says so twice: "all audio is 48 kHz. No
 * exceptions." A buffer authored at that rate plays through a 48 kHz context as-is; through any other context the
 * browser resamples it on every voice, which is exactly the quality cost the rule exists to prevent — so a host
 * outside the canon asks for the MP3 fallback instead of the canonical Vorbis.
 *
 * **`fetchImpl` is the seam.** Nothing in this file reads a global at module scope, and a test hands in a fetch
 * that returns 404 (missing pack), one that rejects (offline), and one that returns bytes a fake context refuses
 * to decode (bad file) — the three failures the adapter has to survive without throwing at the caller.
 *
 * **A miss is remembered.** `docs/packets/AUD-001.md` Q1/Q2 are unresolved: no manifest entry and no bytes for
 * any audio id. Re-fetching `/assets/audio/cue.impact.ogg` on every footstep would turn that open question into
 * thousands of dead requests per session, so an id that fails every candidate is recorded and answered from the
 * record afterwards — one round of network, one log line, one entry of `AudioStatus.missingAssets` per id.
 */

import type { AudioBufferLike, AudioContextLike } from "./webaudio-types";

/** Where the audio pack is served from, relative to the site root — the sibling of `/assets/characters`. */
export const AUDIO_ASSET_BASE_URL = "/assets/audio";

/** A container the pack is allowed to ship (06:239: Ogg Vorbis primary, MP3 compatibility fallback). */
export type AudioFormat = ".ogg" | ".mp3";

/** Containers in fallback order: Vorbis primary, MP3 compatibility (06:239). */
export const AUDIO_ASSET_FORMATS: readonly AudioFormat[] = [".ogg", ".mp3"];

/**
 * The sample rate every audio asset is authored at — 06:241, "All audio: 48 kHz".
 *
 * An `AudioBuffer` played through a context at any other rate is resampled by the browser at play time, which
 * is a quality cost paid on every one-shot rather than once at bake time. The game-brass soundtrack is why the
 * doc is firm about it, so the loader refuses to request a Vorbis from a pack that was baked for a different
 * rate and asks for the MP3 instead — see {@link chooseAudioFormat}.
 */
export const AUDIO_ASSET_SAMPLE_RATE = 48000;

/**
 * Which container to ask this host's context for.
 *
 * Vorbis when the context runs at the authored 48 kHz; MP3 when it does not. The MP3 is not a rate converter
 * either — it is simply the container the style sheet names for hosts outside the canon, and a resampled
 * Vorbis would not do better. A mismatched context is worth a log line, and {@link AudioAssetLoader.sampleRateMismatch}
 * is how {@link AudioAdapter} raises exactly one.
 */
export function chooseAudioFormat(contextSampleRate: number): AudioFormat {
  return contextSampleRate === AUDIO_ASSET_SAMPLE_RATE ? ".ogg" : ".mp3";
}

/** One id + container + base → one URL. `cue.impact` → `/assets/audio/cue.impact.ogg`. */
export function audioAssetUrl(
  id: string,
  format: AudioFormat,
  baseUrl: string = AUDIO_ASSET_BASE_URL,
): string {
  return `${baseUrl.replace(/\/+$/, "")}/${id}${format}`;
}

/**
 * Every URL to try for one id, best container first.
 *
 * Exported for the boot overlay and for tests: "the request it tried is visible" is part of the missing-asset
 * rule, and this is the request list with no fetch in sight. The second entry is the fallback that gets tried
 * when the preferred file is not on the server at all — a pack that ships one container, not both, still plays.
 */
export function audioAssetCandidates(
  id: string,
  contextSampleRate: number = AUDIO_ASSET_SAMPLE_RATE,
  baseUrl: string = AUDIO_ASSET_BASE_URL,
): readonly string[] {
  const preferred = chooseAudioFormat(contextSampleRate);
  const fallback = AUDIO_ASSET_FORMATS.find((format) => format !== preferred) ?? preferred;
  return [audioAssetUrl(id, preferred, baseUrl), audioAssetUrl(id, fallback, baseUrl)];
}

/** The only part of `Response` this package reads. */
export interface AudioAssetResponseLike {
  readonly ok: boolean;
  readonly status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** The injectable fetch — a `fetch(url)` in the browser, a stub in a test. */
export type FetchLike = (url: string) => Promise<AudioAssetResponseLike>;

/** Resolved at call time, so importing this file under `node` stays safe. */
function browserFetch(): FetchLike {
  return (url: string) => {
    const globals = globalThis as { fetch?: (url: string) => Promise<AudioAssetResponseLike> };
    if (typeof globals.fetch !== "function") {
      return Promise.reject(new Error(`no fetch implementation is available to ask for "${url}"`));
    }
    return globals.fetch(url);
  };
}

/** Options for {@link AudioAssetLoader}. */
export interface AudioAssetLoaderOptions {
  /** Defaults to `globalThis.fetch` read at call time. */
  readonly fetchImpl?: FetchLike;
  /** Defaults to {@link AUDIO_ASSET_BASE_URL}. */
  readonly baseUrl?: string;
}

/**
 * id → decoded buffer, with the misses recorded alongside the hits.
 *
 * `load` never rejects and never throws: every candidate's failure is caught, recorded, and answered with
 * `null`. That is what lets {@link AudioAdapter} keep its promise ("calling this before `unlock()` or with a
 * missing asset must never throw") without a try/catch at each call site.
 */
export class AudioAssetLoader {
  private readonly fetchImpl: FetchLike;
  private readonly baseUrl: string;

  private readonly buffers = new Map<string, AudioBufferLike>();
  private readonly attempts = new Map<string, Promise<AudioBufferLike | null>>();
  private readonly misses = new Map<string, { reason: string; urls: readonly string[] }>();
  private readonly urls: string[] = [];
  private okCount = 0;
  private decodeCount = 0;

  constructor(options: AudioAssetLoaderOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? browserFetch();
    this.baseUrl = options.baseUrl ?? AUDIO_ASSET_BASE_URL;
  }

  /** Ids that failed every candidate, in the order they failed — the source of `AudioStatus.missingAssets`. */
  get missingIds(): readonly string[] {
    return [...this.misses.keys()];
  }

  /** How many ids are permanently missing. */
  get missingCount(): number {
    return this.misses.size;
  }

  /**
   * Why one id is missing, in a phrase fit for a log line (`"HTTP 404"`, `"the audio file did not decode"`).
   *
   * The adapter writes the sentence; this is the fact that belongs in it, so "the request it tried is visible"
   * says what came back rather than only that something came back.
   */
  missingReason(id: string): string | undefined {
    return this.misses.get(id)?.reason;
  }

  /** The candidate URLs that were asked for and failed for one id — the other half of that log line. */
  missingUrls(id: string): readonly string[] {
    return this.misses.get(id)?.urls ?? [];
  }

  /** How many ids have decoded bytes, so a test can prove bytes reached the graph rather than only a call. */
  get loadedCount(): number {
    return this.buffers.size;
  }

  /** Candidate URLs asked for so far, in order — the audit trail behind "the request it tried is visible". */
  get requestedUrls(): readonly string[] {
    return [...this.urls];
  }

  /** Candidate URLs that came back `ok`. */
  get okRequests(): number {
    return this.okCount;
  }

  /** Bodies handed to `decodeAudioData` — `okRequests` minus this is the decode-failure count. */
  get decodeFailures(): number {
    return this.okCount - this.decodeCount;
  }

  /**
   * Resolve the decoded buffer for one id, or `null` when no candidate URL produced one.
   *
   * Concurrent asks for the same id share one attempt, so a burst of the same cue in one frame is one round of
   * network rather than one per voice. The container tried first is the one this context wants
   * ({@link chooseAudioFormat}), so the rate rule is decided here rather than at each call site.
   */
  load(id: string, context: AudioContextLike): Promise<AudioBufferLike | null> {
    const cached = this.buffers.get(id);
    if (cached !== undefined) return Promise.resolve(cached);
    if (this.misses.has(id)) return Promise.resolve(null);
    const inflight = this.attempts.get(id);
    if (inflight !== undefined) return inflight;
    const attempt = this.attempt(id, context);
    this.attempts.set(id, attempt);
    const forget = (): void => {
      this.attempts.delete(id);
    };
    // Both arms, rather than `finally`, so the settled attempt is dropped whether it resolved or threw: a
    // rejected promise left in the map would be handed to every later caller as a permanent failure.
    void attempt.then(forget, forget);
    return attempt;
  }

  private async attempt(id: string, context: AudioContextLike): Promise<AudioBufferLike | null> {
    const urls = audioAssetCandidates(id, context.sampleRate, this.baseUrl);
    let reason = "no candidate URL was tried";
    for (const url of urls) {
      this.urls.push(url);
      try {
        const response = await this.fetchImpl(url);
        if (!response.ok) {
          reason = `HTTP ${response.status} from ${url}`;
          continue;
        }
        this.okCount += 1;
        const bytes = await response.arrayBuffer();
        reason = `${url} did not decode`;
        const buffer = await context.decodeAudioData(bytes);
        // Only after the decode: `decodeFailures` is `okRequests - decodeCount`, and a body the host refused is
        // precisely the case that counter exists to count.
        this.decodeCount += 1;
        this.buffers.set(id, buffer);
        return buffer;
      } catch {
        // `reason` already names the step this attempt reached, and arriving here means it failed there.
        if (reason === "no candidate URL was tried") reason = `the request for ${url} failed`;
      }
    }
    this.misses.set(id, { reason, urls });
    return null;
  }
}