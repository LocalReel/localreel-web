/**
 * T05 Web playback capability probing and negotiation body building.
 *
 * Pure module: everything except {@link detectPlaybackEnvironment} is free of
 * browser access, so the probe and the request builders run under Node for
 * tests. The browser half is injectable through a `canPlayType` function.
 *
 * Recording policy (T04 tri-state capabilities):
 *
 *  - Only `HTMLVideoElement.canPlayType` answers are positive evidence. A
 *    dimension with at least one confirmed value is declared as
 *    `{state:'supported', values}`; T04 treats any unlisted value as
 *    unsupported by that declaration.
 *  - A dimension where *every* canonical probe answered `""` is declared
 *    `{state:'unknown'}`, never `unsupported`: a shortlist of empty answers
 *    cannot prove the client plays none of the values (headless/WebView
 *    environments answer empty for everything), and T04 turns `unknown` into
 *    "try the original after the user authorizes it" instead of a hard block.
 *  - HDR, bit depth, resolution and bitrate ceilings cannot be probed from a
 *    Web page, so they are always `unknown`. No screen size or codec guess is
 *    turned into a declared limit.
 *  - Embedded and sidecar subtitle display are application facts: this player
 *    has no subtitle-track UI yet, so the detected environment declares
 *    `unsupported`. An injected environment that does not state the fact leaves
 *    it `unknown`.
 *  - HLS: native playlist support (`canPlayType`) or MediaSource plus H.264/AAC
 *    (the hls.js fallback used by `useVideoElement`). When MediaSource could
 *    not be observed the answer stays `unknown`; only an observed absence of
 *    both native HLS and MediaSource is `unsupported`.
 *
 * Browser variance measured on headless Chrome 158 (2026-12-18, evidence
 * `T05/<ts>-05b/result.md`): `video/x-matroska` answers `maybe` and H.264/AAC
 * MKV really plays; `video/mp4; codecs="hvc1..."` is empty and HEVC does not
 * decode; `video/quicktime` is empty even though an H.264/AAC `.mov` plays
 * when served with that MIME, so `mov` is declared unsupported and the server
 * remuxes; the HLS playlist MIME answers `maybe` and the playlist played
 * natively.
 */

import type {
  ClientPlaybackCapabilities,
  Playback,
  PlaybackNegotiationBody,
  PlaybackNegotiationPreferences,
  PlaybackNetworkConditions,
  SupportList,
  SupportValue,
} from '../../data/types'

// --- probe environment ------------------------------------------------------

/** `HTMLMediaElement.canPlayType` bound to a probe element, or a test double. */
export type CanPlayType = (mime: string) => string

/**
 * Everything the probe depends on. Every field is injectable so the result is
 * testable without a DOM; `detectPlaybackEnvironment()` fills it in a browser.
 */
export interface PlaybackProbeEnvironment {
  /**
   * Bound `canPlayType`, or a test double. Missing/`null` means the browser
   * cannot be probed: clients then send no negotiation body at all.
   */
  canPlayType?: CanPlayType | null
  /**
   * `MediaSource` availability (required by hls.js). `undefined` means the
   * fact was not observed, so HLS stays `unknown` unless native HLS is present.
   */
  mediaSource?: boolean
  /** App fact: can this player render embedded container subtitles? */
  embeddedSubtitles?: boolean
  /** App fact: can this player render sidecar subtitle files? */
  sidecarSubtitles?: boolean
}

interface ListProbe {
  /** T04 capability tokens this probe confirms, in declaration order. */
  values: readonly string[]
  /** MIME/codec strings to ask `canPlayType`; any non-empty answer confirms. */
  mimes: readonly string[]
}

/**
 * Containers the server may put in front of a browser.
 *
 * `video/mp4` covers both `.mp4` and `.m4v` (same MP4 family, one MIME in
 * browsers); `video/x-m4v` is the legacy iOS spelling. `video/x-matroska` is
 * included because Chromium advertises it (`maybe`) and plays H.264/AAC MKV;
 * HEVC MKV still fails the separate codec probes. Containers the server knows
 * but browsers never advertise (`avi`, `flv`, `ts`, `m2ts`) are deliberately
 * not probed: T04 treats them as unsupported and remuxes/transcodes them.
 */
const CONTAINER_PROBES: readonly ListProbe[] = [
  { values: ['mp4', 'm4v'], mimes: ['video/mp4', 'video/x-m4v'] },
  { values: ['webm'], mimes: ['video/webm'] },
  { values: ['mov'], mimes: ['video/quicktime'] },
  { values: ['mkv'], mimes: ['video/x-matroska'] },
]

/**
 * Video codecs, probed through the container each one is normally delivered
 * in. The tokens match T04's normalization (`h264`, `hevc`, `vp8`, `vp9`,
 * `av1`), which are also its preferred transcode targets; codecs outside this
 * list (mpeg4, vc1, wmv3, theora, ...) are left undeclared and therefore
 * trigger a transcode when they are the source codec.
 */
const VIDEO_CODEC_PROBES: readonly ListProbe[] = [
  {
    values: ['h264'],
    mimes: ['video/mp4; codecs="avc1.42E01E"', 'video/mp4; codecs="avc1.64001F"'],
  },
  {
    values: ['hevc'],
    mimes: ['video/mp4; codecs="hvc1.1.6.L93.B0"', 'video/mp4; codecs="hev1.1.6.L93.B0"'],
  },
  { values: ['vp8'], mimes: ['video/webm; codecs="vp8"'] },
  {
    values: ['vp9'],
    mimes: ['video/webm; codecs="vp9"', 'video/mp4; codecs="vp09.00.10.08"'],
  },
  {
    values: ['av1'],
    mimes: ['video/webm; codecs="av01.0.04M.08"', 'video/mp4; codecs="av01.0.04M.08"'],
  },
]

/**
 * Audio codecs, probed through audio (or audio-capable video) MIME types. AC-3
 * and E-AC-3 are included because Safari can advertise them; other browsers
 * answer empty and the server transcodes to AAC/MP3/Opus/Vorbis.
 */
const AUDIO_CODEC_PROBES: readonly ListProbe[] = [
  {
    values: ['aac'],
    mimes: ['audio/mp4; codecs="mp4a.40.2"', 'audio/mp4; codecs="mp4a.40.5"'],
  },
  { values: ['mp3'], mimes: ['audio/mpeg', 'audio/mpeg; codecs="mp3"'] },
  {
    values: ['opus'],
    mimes: ['audio/webm; codecs="opus"', 'audio/ogg; codecs="opus"', 'audio/mp4; codecs="opus"'],
  },
  {
    values: ['vorbis'],
    mimes: ['audio/ogg; codecs="vorbis"', 'audio/webm; codecs="vorbis"'],
  },
  { values: ['flac'], mimes: ['audio/flac', 'audio/ogg; codecs="flac"'] },
  { values: ['ac3'], mimes: ['audio/mp4; codecs="ac-3"'] },
  { values: ['eac3'], mimes: ['audio/mp4; codecs="ec-3"'] },
]

/** Playlist MIME spellings; iOS Safari and recent Chromium advertise these. */
const HLS_NATIVE_MIMES = [
  'application/vnd.apple.mpegurl',
  'application/x-mpegURL',
] as const

/**
 * Snapshot the browser's probing surface.
 *
 * The player currently renders no subtitle tracks (the Watch page says they
 * arrive with the next server release), so both subtitle facts default to
 * `false`; change them here when subtitle rendering lands. Missing `document`
 * (SSR, Node tests) leaves `canPlayType` null, which makes the probe report
 * "unavailable" and keeps the legacy request path.
 */
export function detectPlaybackEnvironment(): PlaybackProbeEnvironment {
  const environment: PlaybackProbeEnvironment = {
    canPlayType: null,
    mediaSource: false,
    embeddedSubtitles: false,
    sidecarSubtitles: false,
  }
  if (typeof document !== 'undefined') {
    try {
      const video = document.createElement('video')
      if (video && typeof video.canPlayType === 'function') {
        environment.canPlayType = (mime: string) => video.canPlayType(mime)
      }
    } catch {
      // Leave canPlayType null: probing failed, so no body will be sent.
    }
  }
  if (typeof globalThis !== 'undefined') {
    environment.mediaSource =
      typeof (globalThis as { MediaSource?: unknown }).MediaSource === 'function'
  }
  return environment
}

function supportFromAppFact(fact: boolean | undefined): SupportValue {
  if (fact === true) return 'supported'
  if (fact === false) return 'unsupported'
  return 'unknown'
}

function probeHls(
  environment: PlaybackProbeEnvironment,
  plays: (mime: string) => boolean,
  videoCodecs: SupportList,
  audioCodecs: SupportList,
): SupportValue {
  // Native HLS first: Safari/iOS and recent Chromium report the playlist MIME
  // through canPlayType.
  if (HLS_NATIVE_MIMES.some(mime => plays(mime))) return 'supported'
  // hls.js needs MediaSource plus H.264/AAC segments: both the legacy HLS
  // packager and T04's `hls_packaging` backend emit H.264/AAC.
  const h264 =
    videoCodecs.state === 'supported' && videoCodecs.values.includes('h264')
  const aac = audioCodecs.state === 'supported' && audioCodecs.values.includes('aac')
  if (environment.mediaSource === true) {
    return h264 && aac ? 'supported' : 'unknown'
  }
  if (environment.mediaSource === false) return 'unsupported'
  return 'unknown'
}

/**
 * Probe the current player.
 *
 * Returns `undefined` when probing is unavailable (no `canPlayType`, or every
 * call threw): the caller must then send the old request without a body.
 * A working probe whose every answer is empty is *not* a failure; it produces
 * an all-`unknown` capability declaration so the server can ask the user to
 * authorize a trial of the original (J03 "unknown capability" profile).
 */
export function probePlaybackCapabilities(
  environment?: PlaybackProbeEnvironment | null,
): ClientPlaybackCapabilities | undefined {
  const env = environment === undefined ? detectPlaybackEnvironment() : environment
  if (!env || typeof env.canPlayType !== 'function') return undefined
  const canPlayType = env.canPlayType

  let answers = 0
  const plays = (mime: string): boolean => {
    try {
      const answer = canPlayType(mime)
      answers += 1
      return typeof answer === 'string' && answer.trim().length > 0
    } catch {
      // A throwing probe is not evidence of support; a canPlayType that throws
      // for everything is handled as "cannot probe" below.
      return false
    }
  }

  const probeList = (probes: readonly ListProbe[]): SupportList => {
    const values: string[] = []
    for (const probe of probes) {
      if (probe.mimes.some(mime => plays(mime))) values.push(...probe.values)
    }
    return values.length > 0 ? { state: 'supported', values } : { state: 'unknown' }
  }

  const containers = probeList(CONTAINER_PROBES)
  const videoCodecs = probeList(VIDEO_CODEC_PROBES)
  const audioCodecs = probeList(AUDIO_CODEC_PROBES)
  const hls = probeHls(env, plays, videoCodecs, audioCodecs)

  // Every canPlayType call threw: the browser cannot be probed.
  if (answers === 0) return undefined

  return {
    containers,
    video_codecs: videoCodecs,
    audio_codecs: audioCodecs,
    // Not observable from a Web page: never guessed, never marked unsupported.
    hdr: { state: 'unknown' },
    max_width: { state: 'unknown' },
    max_height: { state: 'unknown' },
    max_bit_depth: { state: 'unknown' },
    max_bitrate_bps: { state: 'unknown' },
    embedded_subtitles: supportFromAppFact(env.embeddedSubtitles),
    sidecar_subtitles: supportFromAppFact(env.sidecarSubtitles),
    hls,
  }
}

// --- request building -------------------------------------------------------

/**
 * Normalize the preferences subset: keep only the fields the version-1
 * contract accepts, with the expected JSON types. Invalid values are dropped
 * rather than sent; an empty result means "omit preferences" (server defaults).
 */
export function normalizeNegotiationPreferences(
  input?: PlaybackNegotiationPreferences | null,
): PlaybackNegotiationPreferences | undefined {
  if (!input || typeof input !== 'object') return undefined
  const out: PlaybackNegotiationPreferences = {}
  const booleanKeys = [
    'allow_try_original_on_unknown',
    'allow_direct',
    'allow_remux',
    'allow_audio_transcode',
    'allow_video_transcode',
    'allow_burn_in',
    'save_data',
  ] as const
  for (const key of booleanKeys) {
    if (typeof input[key] === 'boolean') out[key] = input[key]
  }
  if (
    input.degrade_acceptance === 'never' ||
    input.degrade_acceptance === 'quality_only' ||
    input.degrade_acceptance === 'allow_audio_only'
  ) {
    out.degrade_acceptance = input.degrade_acceptance
  }
  for (const key of ['max_width', 'max_height', 'max_video_bitrate_bps'] as const) {
    const value = input[key]
    if (value === null) out[key] = null
    else if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      out[key] = Math.floor(value)
    }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * A usable bandwidth measurement, or `undefined` when bandwidth is unknown.
 *
 * The Web client has no bandwidth estimator yet, so the default is unknown and
 * no `network` object is sent. Only an explicitly supplied positive finite
 * value is forwarded; it is never fabricated from a guess.
 */
export function normalizeBandwidthBps(value: number | null | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined
  return Math.floor(value)
}

/** Normalize `network`; unknown bandwidth omits the object entirely. */
export function normalizeNetworkConditions(
  network?: PlaybackNetworkConditions | null,
): PlaybackNetworkConditions | undefined {
  const bandwidth = normalizeBandwidthBps(network?.bandwidth_bps)
  return bandwidth === undefined ? undefined : { bandwidth_bps: bandwidth }
}

/**
 * Build the version-1 negotiation body.
 *
 * Returns `undefined` when there are no capabilities (probing unavailable) so
 * callers send the legacy request with no body and no `Content-Type`.
 */
export function buildNegotiationBody(
  capabilities: ClientPlaybackCapabilities | null | undefined,
  preferences?: PlaybackNegotiationPreferences | null,
  network?: PlaybackNetworkConditions | null,
): PlaybackNegotiationBody | undefined {
  if (!capabilities) return undefined
  const body: PlaybackNegotiationBody = { version: 1, capabilities }
  const normalizedPreferences = normalizeNegotiationPreferences(preferences)
  if (normalizedPreferences) body.preferences = normalizedPreferences
  const normalizedNetwork = normalizeNetworkConditions(network)
  if (normalizedNetwork) body.network = normalizedNetwork
  return body
}

/** Inputs for {@link buildNegotiationRequest}. */
export interface NegotiationRequestInput {
  /**
   * Per-device opt-in. Anything other than `true` sends the old request: the
   * request builder never enables negotiation on its own.
   */
  negotiate: boolean
  /** Injectable environment; omitted = detect the real browser. */
  environment?: PlaybackProbeEnvironment | null
  /**
   * Pre-probed capabilities (tests, or a caller that probed already).
   * `undefined` runs the probe; `null` means "no capabilities" and drops the
   * body.
   */
  capabilities?: ClientPlaybackCapabilities | null
  preferences?: PlaybackNegotiationPreferences | null
  /** Explicit network object; wins over `bandwidthBps` when both are given. */
  network?: PlaybackNetworkConditions | null
  /** Measured downlink in bits/s; shorthand for `network.bandwidth_bps`. */
  bandwidthBps?: number | null
  /**
   * `true` only after the user explicitly confirmed trying the original on an
   * `authorization_required` answer. Forces
   * `preferences.allow_try_original_on_unknown = true`; nothing else sets it.
   */
  authorizeOriginal?: boolean
}

/**
 * Full client-side negotiation decision: opt-in gate, probe, optional user
 * authorization, and body construction.
 *
 * `undefined` means "send the legacy request with no body". This is the one
 * place that decides whether a body is sent, so the hook cannot accidentally
 * probe or negotiate when the device switch is off.
 */
export function buildNegotiationRequest(
  input: NegotiationRequestInput,
): PlaybackNegotiationBody | undefined {
  if (input.negotiate !== true) return undefined
  const capabilities =
    input.capabilities !== undefined
      ? input.capabilities
      : probePlaybackCapabilities(input.environment)
  let preferences = normalizeNegotiationPreferences(input.preferences) ?? null
  if (input.authorizeOriginal === true) {
    // Never sent for an ordinary attempt: original-trial consent is explicit.
    preferences = { ...(preferences ?? {}), allow_try_original_on_unknown: true }
  }
  const network =
    input.network ??
    (input.bandwidthBps === undefined || input.bandwidthBps === null
      ? null
      : { bandwidth_bps: input.bandwidthBps })
  return buildNegotiationBody(capabilities, preferences, network)
}

// --- per-device opt-in flag -------------------------------------------------

/**
 * Storage key for the per-device negotiation switch. Missing/false keeps the
 * old request; nothing writes this key automatically. A future settings UI (or
 * an operator) can set it, and the hook honours it only when its `negotiate`
 * option is omitted.
 */
export const NEGOTIATE_STORAGE_KEY = 'localreel.playback.negotiate'

/** Just enough of `Storage` for the flag; keeps this module Node-friendly. */
export type NegotiateStorage = Pick<Storage, 'getItem' | 'setItem'>

function resolveStorage(storage: NegotiateStorage | null | undefined): NegotiateStorage | null {
  if (storage !== undefined) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/** Read the per-device opt-in; anything except an explicit on-value is off. */
export function loadNegotiatePreference(storage?: NegotiateStorage | null): boolean {
  try {
    const target = resolveStorage(storage)
    if (!target) return false
    const stored = target.getItem(NEGOTIATE_STORAGE_KEY)
    return stored === '1' || stored === 'true'
  } catch {
    return false
  }
}

/** Persist the per-device opt-in. Never called by the playback path itself. */
export function saveNegotiatePreference(
  enabled: boolean,
  storage?: NegotiateStorage | null,
): void {
  try {
    const target = resolveStorage(storage)
    if (!target) return
    target.setItem(NEGOTIATE_STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Persisting is a nicety; an unwritable store keeps negotiation off.
  }
}

// --- response handling ------------------------------------------------------

/** The error shape the hook renders for a `failed` prepare answer. */
export interface PlaybackErrorInfo {
  message: string
  detail?: string
  code?: string
}

export interface PlaybackResponseOutcome {
  status: 'preparing' | 'ready' | 'failed'
  error: PlaybackErrorInfo | null
  /** True only for a negotiated `needs_authorization` answer. */
  needsAuthorization: boolean
}

/**
 * True only for the negotiated "needs authorization" answer: the server kept
 * the legacy `failed`/`authorization_required` pair *and* attached its T04
 * decision. Without a decision (old server, or an old request) the same code
 * is an ordinary failure, exactly as before T05.
 */
export function isAuthorizationRequired(playback: Playback | null | undefined): boolean {
  return (
    playback != null &&
    playback.mode === 'failed' &&
    playback.code === 'authorization_required' &&
    playback.decision != null
  )
}

/**
 * Map a prepare response onto the hook's state.
 *
 * Old server responses (no `decision`) and old requests take the same paths as
 * before: `failed` becomes the error banner, `preparing` keeps polling, and
 * anything else is ready. New `needs_authorization` answers still surface as
 * `failed`, with `needsAuthorization` telling the hook to offer the explicit
 * "try the original" action instead of only the generic retry.
 */
export function classifyPlaybackResponse(playback: Playback): PlaybackResponseOutcome {
  if (playback.mode === 'failed') {
    return {
      status: 'failed',
      error: {
        message: playback.message ?? '',
        detail: playback.detail,
        code: playback.code,
      },
      needsAuthorization: isAuthorizationRequired(playback),
    }
  }
  if (playback.mode === 'preparing') {
    return { status: 'preparing', error: null, needsAuthorization: false }
  }
  return { status: 'ready', error: null, needsAuthorization: false }
}
