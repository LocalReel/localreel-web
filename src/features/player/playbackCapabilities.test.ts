import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  ClientPlaybackCapabilities,
  Playback,
  PlaybackDecision,
  PlaybackNegotiationBody,
  PlaybackNegotiationPreferences,
} from '../../data/types.ts'
import {
  NEGOTIATE_STORAGE_KEY,
  buildNegotiationBody,
  buildNegotiationRequest,
  classifyPlaybackResponse,
  detectPlaybackEnvironment,
  isAuthorizationRequired,
  loadNegotiatePreference,
  normalizeBandwidthBps,
  normalizeNegotiationPreferences,
  probePlaybackCapabilities,
  saveNegotiatePreference,
  type NegotiateStorage,
  type PlaybackProbeEnvironment,
} from './playbackCapabilities.ts'

// --- fixtures ---------------------------------------------------------------

/** Every MIME/codec probe answers the way a "plays everything" client would. */
const FULL_ENV: PlaybackProbeEnvironment = {
  canPlayType: () => 'probably',
  mediaSource: true,
  embeddedSubtitles: true,
  sidecarSubtitles: true,
}

/** The J03 "full support" capability JSON for a HEVC/AAC MKV. */
const FULL_CAPABILITIES: ClientPlaybackCapabilities = {
  containers: { state: 'supported', values: ['mp4', 'm4v', 'webm', 'mov', 'mkv'] },
  video_codecs: { state: 'supported', values: ['h264', 'hevc', 'vp8', 'vp9', 'av1'] },
  audio_codecs: {
    state: 'supported',
    values: ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'ac3', 'eac3'],
  },
  hdr: { state: 'unknown' },
  max_width: { state: 'unknown' },
  max_height: { state: 'unknown' },
  max_bit_depth: { state: 'unknown' },
  max_bitrate_bps: { state: 'unknown' },
  embedded_subtitles: 'supported',
  sidecar_subtitles: 'supported',
  hls: 'supported',
}

/** The J03 "unknown capability" profile: nothing confirmed, nothing denied. */
const UNKNOWN_CAPABILITIES: ClientPlaybackCapabilities = {
  containers: { state: 'unknown' },
  video_codecs: { state: 'unknown' },
  audio_codecs: { state: 'unknown' },
  hdr: { state: 'unknown' },
  max_width: { state: 'unknown' },
  max_height: { state: 'unknown' },
  max_bit_depth: { state: 'unknown' },
  max_bitrate_bps: { state: 'unknown' },
  embedded_subtitles: 'unknown',
  sidecar_subtitles: 'unknown',
  hls: 'unknown',
}

function decisionFixture(overrides: Partial<PlaybackDecision> = {}): PlaybackDecision {
  return {
    status: 'executable',
    action: 'direct',
    target: null,
    legacy_preset: null,
    reasons: ['direct_compatible'],
    unknowns: [],
    constraints: [],
    requires_authorization: false,
    requires_new_job: false,
    subtitle: 'none',
    subtitle_stream: null,
    ...overrides,
  }
}

function needsAuthorizationFixture(overrides: Partial<Playback> = {}): Playback {
  return {
    mode: 'failed',
    code: 'authorization_required',
    message: 'trying the original requires user authorization',
    decision: decisionFixture({
      status: 'needs_authorization',
      reasons: ['try_original_requires_authorization'],
      unknowns: ['client_container', 'client_video_codec'],
      requires_authorization: true,
    }),
    ...overrides,
  }
}

function listValues(list: { state: string; values?: string[] }): string[] {
  assert.equal(list.state, 'supported')
  return list.values ?? []
}

function memoryStorage(initial: Record<string, string> = {}): {
  storage: NegotiateStorage
  data: Map<string, string>
} {
  const data = new Map(Object.entries(initial))
  const storage: NegotiateStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
  return { storage, data }
}

// --- probing ----------------------------------------------------------------

test('full support: every confirmed dimension is declared, unprobeable ones stay unknown', () => {
  const capabilities = probePlaybackCapabilities(FULL_ENV)
  assert.deepEqual(capabilities, FULL_CAPABILITIES)

  // The T04 serde field names, in order, and nothing extra.
  assert.deepEqual(Object.keys(capabilities as object), [
    'containers',
    'video_codecs',
    'audio_codecs',
    'hdr',
    'max_width',
    'max_height',
    'max_bit_depth',
    'max_bitrate_bps',
    'embedded_subtitles',
    'sidecar_subtitles',
    'hls',
  ])

  // HDR, resolution, bit depth and bitrate cannot be probed: explicit unknown,
  // never unsupported and never a made-up limit.
  for (const field of [
    'hdr',
    'max_width',
    'max_height',
    'max_bit_depth',
    'max_bitrate_bps',
  ] as const) {
    assert.deepEqual(capabilities?.[field], { state: 'unknown' }, field)
  }
  const json = JSON.stringify(capabilities)
  assert.ok(!json?.includes('"unsupported"'), 'unknown dimensions must not be sent as unsupported')
})

test('only-container-missing: HEVC/AAC still declared when MKV is not advertised', () => {
  const capabilities = probePlaybackCapabilities({
    canPlayType: mime => (mime.startsWith('video/x-matroska') ? '' : 'probably'),
    mediaSource: true,
    embeddedSubtitles: true,
    sidecarSubtitles: true,
  })
  assert.ok(capabilities)
  assert.deepEqual(capabilities.containers, {
    state: 'supported',
    values: ['mp4', 'm4v', 'webm', 'mov'],
  })
  // T04 semantics: an unlisted value is unsupported, so MKV is missing while
  // the codecs the media actually uses stay declared.
  assert.ok(!listValues(capabilities.containers).includes('mkv'))
  assert.ok(listValues(capabilities.video_codecs).includes('hevc'))
  assert.ok(listValues(capabilities.audio_codecs).includes('aac'))
  assert.equal(capabilities.hls, 'supported')
})

test('missing-audio: AAC absent while other audio codecs stay declared', () => {
  const capabilities = probePlaybackCapabilities({
    canPlayType: mime => (mime.includes('mp4a.') ? '' : 'probably'),
    mediaSource: true,
    embeddedSubtitles: true,
    sidecarSubtitles: true,
  })
  assert.ok(capabilities)
  assert.deepEqual(capabilities.audio_codecs, {
    state: 'supported',
    values: ['mp3', 'opus', 'vorbis', 'flac', 'ac3', 'eac3'],
  })
  assert.ok(!listValues(capabilities.audio_codecs).includes('aac'))
  assert.ok(listValues(capabilities.containers).includes('mkv'))
  assert.ok(listValues(capabilities.video_codecs).includes('hevc'))
})

test('missing-video: HEVC absent while H.264 and the other codecs stay declared', () => {
  const capabilities = probePlaybackCapabilities({
    canPlayType: mime => (mime.includes('hvc1') || mime.includes('hev1') ? '' : 'probably'),
    mediaSource: true,
    embeddedSubtitles: true,
    sidecarSubtitles: true,
  })
  assert.ok(capabilities)
  assert.deepEqual(capabilities.video_codecs, {
    state: 'supported',
    values: ['h264', 'vp8', 'vp9', 'av1'],
  })
  assert.ok(!listValues(capabilities.video_codecs).includes('hevc'))
  assert.ok(listValues(capabilities.containers).includes('mkv'))
  assert.ok(listValues(capabilities.audio_codecs).includes('aac'))
})

test('unknown stays unknown: an all-empty probe never turns into unsupported', () => {
  const capabilities = probePlaybackCapabilities({ canPlayType: () => '' })
  // The J03 "unknown capability" profile: `canPlayType` answered, but confirmed
  // nothing. Every dimension is explicit unknown, so T04 can ask the user to
  // authorize trying the original instead of hard-blocking.
  assert.deepEqual(capabilities, UNKNOWN_CAPABILITIES)
  const json = JSON.stringify(capabilities)
  assert.ok(json)
  assert.ok(!json.includes('"unsupported"'), 'empty answers must not be declared unsupported')
  assert.ok(!json.includes('"supported"'), 'empty answers must not be declared supported')
})

test('only an observed absence of both native HLS and MediaSource is unsupported', () => {
  // Native HLS advertised: supported even without MediaSource and codecs.
  const nativeOnly = probePlaybackCapabilities({
    canPlayType: mime => (mime.startsWith('application/') ? 'maybe' : ''),
    mediaSource: false,
  })
  assert.ok(nativeOnly)
  assert.equal(nativeOnly.hls, 'supported')
  assert.deepEqual(nativeOnly.containers, { state: 'unknown' })

  // No native HLS, MediaSource present and H.264/AAC declared: hls.js works.
  const mseFallback = probePlaybackCapabilities({
    canPlayType: mime =>
      mime.startsWith('application/') ||
      mime.includes('matroska') ||
      mime.includes('hvc1') ||
      mime.includes('hev1')
        ? ''
        : 'probably',
    mediaSource: true,
  })
  assert.ok(mseFallback)
  assert.equal(mseFallback.hls, 'supported')

  // MediaSource present but AAC cannot be confirmed: hls.js output is not
  // guaranteed, so HLS stays unknown rather than guessed.
  const mseWithoutAac = probePlaybackCapabilities({
    canPlayType: mime =>
      mime.startsWith('application/') || mime.includes('mp4a.') ? '' : 'probably',
    mediaSource: true,
  })
  assert.ok(mseWithoutAac)
  assert.equal(mseWithoutAac.hls, 'unknown')

  // MSE availability not observed: unknown.
  const unobservedMse = probePlaybackCapabilities({
    canPlayType: mime => (mime.startsWith('application/') ? '' : 'probably'),
  })
  assert.ok(unobservedMse)
  assert.equal(unobservedMse.hls, 'unknown')

  // Both native HLS and MediaSource confirmed absent: an explicit negative.
  const nothing = probePlaybackCapabilities({
    canPlayType: mime => (mime.startsWith('application/') ? '' : 'probably'),
    mediaSource: false,
  })
  assert.ok(nothing)
  assert.equal(nothing.hls, 'unsupported')
})

test('probe unavailable: no canPlayType or every call throws yields undefined', () => {
  assert.equal(probePlaybackCapabilities({ canPlayType: null }), undefined)
  assert.equal(probePlaybackCapabilities({}), undefined)
  assert.equal(probePlaybackCapabilities(null), undefined)
  assert.equal(
    probePlaybackCapabilities({
      canPlayType: () => {
        throw new Error('canPlayType exploded')
      },
    }),
    undefined,
  )
  // No DOM in Node: the real detection reports "cannot probe".
  const detected = detectPlaybackEnvironment()
  assert.equal(detected.canPlayType, null)
  assert.equal(probePlaybackCapabilities(), undefined)
})

test('a single throwing probe does not discard the rest of the answers', () => {
  const capabilities = probePlaybackCapabilities({
    canPlayType: mime => {
      if (mime.startsWith('video/x-matroska')) throw new Error('unsupported query')
      return 'probably'
    },
    mediaSource: true,
    embeddedSubtitles: true,
    sidecarSubtitles: true,
  })
  assert.ok(capabilities, 'other probes still answered')
  assert.ok(!listValues(capabilities.containers).includes('mkv'))
  assert.ok(listValues(capabilities.video_codecs).includes('hevc'))
})

test('subtitle support is an application fact: absent facts stay unknown', () => {
  const capabilities = probePlaybackCapabilities({ canPlayType: () => 'probably' })
  assert.ok(capabilities)
  assert.equal(capabilities.embedded_subtitles, 'unknown')
  assert.equal(capabilities.sidecar_subtitles, 'unknown')

  const detected = detectPlaybackEnvironment()
  // This player has no subtitle track UI yet, so the real environment declares
  // "unsupported" rather than guessing or promising a renderer it lacks.
  assert.equal(detected.embeddedSubtitles, false)
  assert.equal(detected.sidecarSubtitles, false)
})

// --- request body -----------------------------------------------------------

test('body shape: version 1, capabilities only, preferences and network optional', () => {
  const bare = buildNegotiationBody(FULL_CAPABILITIES)
  assert.deepEqual(bare, { version: 1, capabilities: FULL_CAPABILITIES })
  assert.deepEqual(Object.keys(bare as object), ['version', 'capabilities'])

  const preferences: PlaybackNegotiationPreferences = {
    allow_try_original_on_unknown: false,
    allow_direct: true,
    allow_remux: true,
    allow_audio_transcode: false,
    allow_video_transcode: false,
    allow_burn_in: false,
    degrade_acceptance: 'quality_only',
    save_data: false,
    max_width: null,
    max_height: null,
    max_video_bitrate_bps: null,
  }
  const full = buildNegotiationBody(FULL_CAPABILITIES, preferences, {
    bandwidth_bps: 2_000_000,
  })
  assert.deepEqual(full, {
    version: 1,
    capabilities: FULL_CAPABILITIES,
    preferences,
    network: { bandwidth_bps: 2_000_000 },
  })
  // The wire JSON keeps the T04/contract snake_case names.
  assert.deepEqual(JSON.parse(JSON.stringify(full)), {
    version: 1,
    capabilities: FULL_CAPABILITIES,
    preferences,
    network: { bandwidth_bps: 2_000_000 },
  })
})

test('no capabilities (probe unavailable or disabled) means no body at all', () => {
  assert.equal(buildNegotiationBody(undefined), undefined)
  assert.equal(buildNegotiationBody(null), undefined)
  assert.equal(buildNegotiationBody(undefined, { allow_direct: true }), undefined)
})

test('invalid preferences are dropped; explicit null limits are kept', () => {
  const bad = {
    allow_direct: 'yes',
    allow_remux: 1,
    degrade_acceptance: 'yolo',
    max_width: -1,
    max_height: Number.NaN,
    max_video_bitrate_bps: Number.POSITIVE_INFINITY,
    unknown_field: true,
  } as unknown as PlaybackNegotiationPreferences
  assert.equal(normalizeNegotiationPreferences(bad), undefined)
  assert.equal(buildNegotiationBody(FULL_CAPABILITIES, bad)?.preferences, undefined)

  const mixed = normalizeNegotiationPreferences({
    allow_direct: false,
    allow_remux: 'nope' as unknown as boolean,
    degrade_acceptance: 'never',
    max_width: null,
    max_height: 2160.9,
    max_video_bitrate_bps: 8_000_000,
    save_data: true,
  })
  assert.deepEqual(mixed, {
    allow_direct: false,
    save_data: true,
    degrade_acceptance: 'never',
    max_width: null,
    max_height: 2160,
    max_video_bitrate_bps: 8_000_000,
  })
})

test('bandwidth is only sent when measured; unknown is omitted, never zero', () => {
  assert.equal(normalizeBandwidthBps(2_000_000), 2_000_000)
  assert.equal(normalizeBandwidthBps(2_000_000.9), 2_000_000)
  for (const unknown of [undefined, null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(normalizeBandwidthBps(unknown), undefined, String(unknown))
  }

  for (const bandwidth of [undefined, null, 0, -5, Number.NaN]) {
    const body = buildNegotiationBody(FULL_CAPABILITIES, undefined, { bandwidth_bps: bandwidth })
    assert.equal(body?.network, undefined, `bandwidth ${String(bandwidth)} must not be sent`)
  }
  const measured = buildNegotiationBody(FULL_CAPABILITIES, undefined, { bandwidth_bps: 1_500_000 })
  assert.deepEqual(measured?.network, { bandwidth_bps: 1_500_000 })
})

test('input capabilities and preferences are not mutated', () => {
  const capabilities = JSON.parse(JSON.stringify(FULL_CAPABILITIES)) as ClientPlaybackCapabilities
  const preferences: PlaybackNegotiationPreferences = {
    allow_remux: false,
    max_width: 1920,
  }
  const beforeCapabilities = JSON.stringify(capabilities)
  const beforePreferences = JSON.stringify(preferences)
  const body = buildNegotiationBody(capabilities, preferences, { bandwidth_bps: 1_000_000 })
  assert.ok(body)
  assert.equal(JSON.stringify(capabilities), beforeCapabilities)
  assert.equal(JSON.stringify(preferences), beforePreferences)
  const retry = buildNegotiationRequest({
    negotiate: true,
    capabilities,
    preferences,
    authorizeOriginal: true,
  })
  assert.ok(retry)
  assert.equal(JSON.stringify(capabilities), beforeCapabilities)
  assert.equal(JSON.stringify(preferences), beforePreferences)
  assert.equal(preferences.allow_try_original_on_unknown, undefined)
})

// --- opt-in and retry -------------------------------------------------------

test('negotiation is opt-in: off never probes and never sends a body', () => {
  let probes = 0
  const environment: PlaybackProbeEnvironment = {
    ...FULL_ENV,
    canPlayType: mime => {
      probes += 1
      return mime ? 'probably' : ''
    },
  }
  assert.equal(
    buildNegotiationRequest({ negotiate: false, environment, preferences: { allow_direct: false } }),
    undefined,
  )
  assert.equal(probes, 0, 'switched-off negotiation must not probe the browser')
  assert.equal(
    buildNegotiationRequest({ negotiate: false, capabilities: FULL_CAPABILITIES }),
    undefined,
  )
})

test('opt-in on: a failed probe still sends the old request (no body)', () => {
  assert.equal(
    buildNegotiationRequest({ negotiate: true, environment: { canPlayType: null } }),
    undefined,
  )
  assert.equal(
    buildNegotiationRequest({ negotiate: true, environment: { canPlayType: () => '' }, capabilities: null }),
    undefined,
  )
})

test('opt-in on: body is built from the probe, preferences, and bandwidth', () => {
  const body = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    preferences: { allow_direct: true, allow_remux: false },
    bandwidthBps: 2_000_000,
  })
  assert.deepEqual(body, {
    version: 1,
    capabilities: FULL_CAPABILITIES,
    preferences: { allow_direct: true, allow_remux: false },
    network: { bandwidth_bps: 2_000_000 },
  })

  // No measurement -> no network object (bandwidth stays unknown, not zero).
  const noBandwidth = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    preferences: { allow_direct: true },
  })
  assert.equal(noBandwidth?.network, undefined)
  assert.deepEqual(noBandwidth?.preferences, { allow_direct: true })

  // An explicit network object wins over the shorthand.
  const explicitNetwork = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    bandwidthBps: 9_000_000,
    network: { bandwidth_bps: 1_200_000 },
  })
  assert.deepEqual(explicitNetwork?.network, { bandwidth_bps: 1_200_000 })
})

test('old server response without a decision takes the old path unchanged', () => {
  const direct: Playback = { mode: 'direct', url: '/api/v1/media/7/stream' }
  assert.deepEqual(classifyPlaybackResponse(direct), {
    status: 'ready',
    error: null,
    needsAuthorization: false,
  })

  const ready: Playback = { mode: 'ready', url: '/transcodes/a.mp4' }
  assert.equal(classifyPlaybackResponse(ready).status, 'ready')

  const preparing: Playback = { mode: 'preparing', job_id: 'job-1', message: 'waiting' }
  assert.deepEqual(classifyPlaybackResponse(preparing), {
    status: 'preparing',
    error: null,
    needsAuthorization: false,
  })

  // Pre-T05 failure: no decision, so it is an ordinary error with old retry.
  const oldFailure: Playback = {
    mode: 'failed',
    code: 'media_missing',
    message: 'file is missing',
  }
  const outcome = classifyPlaybackResponse(oldFailure)
  assert.deepEqual(outcome, {
    status: 'failed',
    error: { message: 'file is missing', detail: undefined, code: 'media_missing' },
    needsAuthorization: false,
  })
  assert.equal(isAuthorizationRequired(oldFailure), false)
})

test('authorization_required needs a decision; otherwise it is old-style failure', () => {
  const withDecision = needsAuthorizationFixture()
  assert.equal(isAuthorizationRequired(withDecision), true)
  const outcome = classifyPlaybackResponse(withDecision)
  assert.equal(outcome.status, 'failed')
  assert.equal(outcome.needsAuthorization, true)
  assert.equal(outcome.error?.code, 'authorization_required')
  assert.equal(outcome.error?.message, 'trying the original requires user authorization')

  // Same code without a decision cannot be a negotiated answer: stay old.
  const withoutDecision: Playback = {
    mode: 'failed',
    code: 'authorization_required',
    message: 'authorization required',
  }
  assert.equal(isAuthorizationRequired(withoutDecision), false)
  const plain = classifyPlaybackResponse(withoutDecision)
  assert.equal(plain.status, 'failed')
  assert.equal(plain.needsAuthorization, false)
  assert.equal(plain.error?.code, 'authorization_required')
})

test('blocked and probe_required failures keep the old error + retry behaviour', () => {
  const blocked: Playback = {
    mode: 'failed',
    code: 'playback_blocked',
    message: 'no allowed playback plan',
    decision: decisionFixture({
      status: 'blocked',
      action: 'direct',
      reasons: ['video_codec_unsupported_by_client', 'video_encoder_missing'],
    }),
  }
  const blockedOutcome = classifyPlaybackResponse(blocked)
  assert.equal(blockedOutcome.status, 'failed')
  assert.equal(blockedOutcome.needsAuthorization, false)
  assert.equal(blockedOutcome.error?.code, 'playback_blocked')
  assert.equal(blockedOutcome.error?.message, 'no allowed playback plan')

  const probeRequired: Playback = {
    mode: 'failed',
    code: 'probe_required',
    message: 'media facts need probing',
    decision: decisionFixture({
      status: 'needs_probe',
      reasons: ['media_container_unknown'],
    }),
  }
  const probeOutcome = classifyPlaybackResponse(probeRequired)
  assert.equal(probeOutcome.needsAuthorization, false)
  assert.equal(probeOutcome.error?.code, 'probe_required')
})

test('authorizeOriginal retry sets allow_try_original_on_unknown; ordinary attempts do not', () => {
  const base: PlaybackNegotiationPreferences = { allow_direct: true, allow_remux: false }
  const ordinary = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    preferences: base,
  })
  assert.ok(ordinary)
  const ordinaryPreferences = ordinary.preferences
  assert.equal(ordinaryPreferences?.allow_try_original_on_unknown, undefined)
  assert.deepEqual(ordinaryPreferences, { allow_direct: true, allow_remux: false })

  // An explicit false is preserved on an ordinary attempt; nothing flips it.
  const explicitFalse = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    preferences: { ...base, allow_try_original_on_unknown: false },
  })
  assert.equal(explicitFalse?.preferences?.allow_try_original_on_unknown, false)

  const authorized = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    preferences: base,
    authorizeOriginal: true,
  })
  assert.ok(authorized)
  assert.deepEqual(authorized.preferences, {
    allow_direct: true,
    allow_remux: false,
    allow_try_original_on_unknown: true,
  })
  assert.deepEqual(authorized.capabilities, FULL_CAPABILITIES)
  // The generic options and the first body were not mutated by the retry.
  assert.equal('allow_try_original_on_unknown' in base, false)
  assert.equal(
    JSON.stringify(ordinaryPreferences),
    JSON.stringify({ allow_direct: true, allow_remux: false }),
  )

  // With no preferences at all the retry carries just the authorization flag.
  const bareRetry = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    authorizeOriginal: true,
  })
  assert.deepEqual(bareRetry?.preferences, { allow_try_original_on_unknown: true })

  // Explicit false is overridden only when the user authorized the trial.
  const overridden = buildNegotiationRequest({
    negotiate: true,
    environment: FULL_ENV,
    preferences: { allow_try_original_on_unknown: false, save_data: true },
    authorizeOriginal: true,
  })
  assert.deepEqual(overridden?.preferences, {
    save_data: true,
    allow_try_original_on_unknown: true,
  })
})

test('J03 unknown profile: unknown capabilities survive both attempts and the retry stays pure', () => {
  // An all-empty probe produces the unknown profile; the request preserves every
  // `unknown` instead of filling in supported/unsupported guesses.
  const environment: PlaybackProbeEnvironment = { canPlayType: () => '' }
  const first = buildNegotiationRequest({
    negotiate: true,
    environment,
    preferences: { allow_direct: true, allow_remux: true },
  })
  assert.deepEqual(first, {
    version: 1,
    capabilities: UNKNOWN_CAPABILITIES,
    preferences: { allow_direct: true, allow_remux: true },
  })

  // First answer: needs authorization, surfaced as failed + prompt.
  const answer = needsAuthorizationFixture()
  const outcome = classifyPlaybackResponse(answer)
  assert.equal(outcome.status, 'failed')
  assert.equal(outcome.needsAuthorization, true)

  // User confirms: retry carries the flag and the same unknown capabilities.
  const retry = buildNegotiationRequest({
    negotiate: true,
    environment,
    preferences: { allow_direct: true, allow_remux: true },
    authorizeOriginal: true,
  })
  assert.deepEqual(retry, {
    version: 1,
    capabilities: UNKNOWN_CAPABILITIES,
    preferences: { allow_direct: true, allow_remux: true, allow_try_original_on_unknown: true },
  })
  for (const field of ['containers', 'video_codecs', 'audio_codecs', 'hdr'] as const) {
    assert.deepEqual(retry?.capabilities[field], { state: 'unknown' }, field)
  }
  assert.equal(retry?.capabilities.max_width.state, 'unknown')
  assert.equal(retry?.capabilities.embedded_subtitles, 'unknown')
  assert.equal(retry?.capabilities.hls, 'unknown')

  // Repeating the ordinary request after the retry does not leak the consent.
  const again = buildNegotiationRequest({
    negotiate: true,
    environment,
    preferences: { allow_direct: true, allow_remux: true },
  })
  assert.deepEqual(again, first)
})

test('probe results are not cached or shared between requests', () => {
  const full = buildNegotiationRequest({ negotiate: true, environment: FULL_ENV })
  const unknown = buildNegotiationRequest({
    negotiate: true,
    environment: { canPlayType: () => '' },
  })
  const fullAgain = buildNegotiationRequest({ negotiate: true, environment: FULL_ENV })
  assert.deepEqual(full?.capabilities, FULL_CAPABILITIES)
  assert.deepEqual(unknown?.capabilities, UNKNOWN_CAPABILITIES)
  assert.deepEqual(fullAgain, full, 'a later probe must not be contaminated by an earlier one')

  // A missing-audio probe cannot leak into a later full-support request.
  const missingAudio = buildNegotiationRequest({
    negotiate: true,
    environment: { canPlayType: mime => (mime.includes('mp4a.') ? '' : 'probably') },
  })
  assert.ok(!listValues(missingAudio!.capabilities.audio_codecs).includes('aac'))
  assert.ok(listValues(fullAgain!.capabilities.audio_codecs).includes('aac'))
})

test('repeated builds are deterministic and do not mutate the input environment', () => {
  const environment: PlaybackProbeEnvironment = { ...FULL_ENV }
  const first = buildNegotiationRequest({
    negotiate: true,
    environment,
    preferences: { allow_direct: true },
    bandwidthBps: 3_000_000,
  })
  const second = buildNegotiationRequest({
    negotiate: true,
    environment,
    preferences: { allow_direct: true },
    bandwidthBps: 3_000_000,
  })
  assert.deepEqual(first, second)
  assert.deepEqual(environment, FULL_ENV)
  assert.deepEqual(environment.canPlayType?.('video/mp4'), 'probably')
})

// --- stored per-device opt-in ----------------------------------------------

test('stored opt-in defaults off and only an explicit on-value enables it', () => {
  assert.equal(NEGOTIATE_STORAGE_KEY, 'localreel.playback.negotiate')
  assert.equal(loadNegotiatePreference(memoryStorage().storage), false)
  assert.equal(loadNegotiatePreference(memoryStorage({ [NEGOTIATE_STORAGE_KEY]: '1' }).storage), true)
  assert.equal(loadNegotiatePreference(memoryStorage({ [NEGOTIATE_STORAGE_KEY]: 'true' }).storage), true)
  assert.equal(loadNegotiatePreference(memoryStorage({ [NEGOTIATE_STORAGE_KEY]: '0' }).storage), false)
  assert.equal(loadNegotiatePreference(memoryStorage({ [NEGOTIATE_STORAGE_KEY]: 'yes' }).storage), false)
  assert.equal(loadNegotiatePreference(null), false)
  // Node tests have no localStorage: the flag is off, never an exception.
  assert.equal(loadNegotiatePreference(), false)

  const throwing: NegotiateStorage = {
    getItem: () => {
      throw new Error('storage blocked')
    },
    setItem: () => {
      throw new Error('storage blocked')
    },
  }
  assert.equal(loadNegotiatePreference(throwing), false)
  assert.doesNotThrow(() => saveNegotiatePreference(true, throwing))
})

test('saving the flag round-trips and off can be stored explicitly', () => {
  const { storage, data } = memoryStorage()
  saveNegotiatePreference(true, storage)
  assert.equal(data.get(NEGOTIATE_STORAGE_KEY), '1')
  assert.equal(loadNegotiatePreference(storage), true)
  saveNegotiatePreference(false, storage)
  assert.equal(data.get(NEGOTIATE_STORAGE_KEY), '0')
  assert.equal(loadNegotiatePreference(storage), false)
})

test('a device flag only matters when an explicit option does not override it', () => {
  // Mirrors the hook rule `options.negotiate ?? loadNegotiatePreference()`.
  const { storage } = memoryStorage({ [NEGOTIATE_STORAGE_KEY]: '1' })
  const resolveNegotiate = (option: boolean | undefined, store: NegotiateStorage) =>
    option ?? loadNegotiatePreference(store)
  assert.equal(resolveNegotiate(true, storage), true)
  assert.equal(resolveNegotiate(false, storage), false)
  assert.equal(resolveNegotiate(undefined, storage), true)
  // Default storage (no flag) keeps the old request even when the option is
  // omitted, which is what production callers that never opt in will see.
  assert.equal(resolveNegotiate(undefined, memoryStorage().storage), false)
})

// --- protocol examples used by the evidence file ----------------------------

test('protocol example: dual JSON bodies match the frozen contract shape', () => {
  const first: PlaybackNegotiationBody | undefined = buildNegotiationRequest({
    negotiate: true,
    environment: { canPlayType: () => '', mediaSource: false },
    preferences: { allow_direct: true, allow_remux: true },
  })
  assert.deepEqual(first, {
    version: 1,
    capabilities: { ...UNKNOWN_CAPABILITIES, hls: 'unsupported' },
    preferences: { allow_direct: true, allow_remux: true },
  })
  // The authorization retry only adds the opt-in flag to preferences.
  const retry = buildNegotiationRequest({
    negotiate: true,
    environment: { canPlayType: () => '', mediaSource: false },
    preferences: { allow_direct: true, allow_remux: true },
    authorizeOriginal: true,
  })
  assert.deepEqual(retry, {
    version: 1,
    capabilities: { ...UNKNOWN_CAPABILITIES, hls: 'unsupported' },
    preferences: {
      allow_direct: true,
      allow_remux: true,
      allow_try_original_on_unknown: true,
    },
  })
})
