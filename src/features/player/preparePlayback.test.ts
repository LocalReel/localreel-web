import assert from 'node:assert/strict'
import test from 'node:test'

import type {
  ClientPlaybackCapabilities,
  Playback,
  PlaybackDecision,
  PlaybackNegotiationBody,
  PlaybackNegotiationPreferences,
} from '../../data/types.ts'
import { ApiError, preparePlayback, setCsrfToken } from '../../data/client.ts'
import {
  buildNegotiationRequest,
  classifyPlaybackResponse,
  isAuthorizationRequired,
  type PlaybackProbeEnvironment,
} from './playbackCapabilities.ts'

// --- fetch capture ----------------------------------------------------------

interface CapturedRequest {
  url: string
  method: string
  headers: Headers
  body: string | undefined
  credentials: RequestCredentials | undefined
}

type Responder = (request: CapturedRequest) => Response

/**
 * Replace `fetch` for the duration of one test. `request()` in client.ts uses
 * the global, so this captures exactly what the real code would send without
 * opening a socket.
 */
async function withFetch<T>(
  responder: Responder,
  run: (calls: CapturedRequest[]) => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch
  const calls: CapturedRequest[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const captured: CapturedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: typeof init?.body === 'string' ? init.body : undefined,
      credentials: init?.credentials,
    }
    calls.push(captured)
    return responder(captured)
  }) as typeof fetch
  try {
    return await run(calls)
  } finally {
    globalThis.fetch = original
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function errorResponse(status: number, code: string, message: string): Response {
  return jsonResponse({ error: { code, message } }, status)
}

// --- fixtures ---------------------------------------------------------------

const ALL_PROBES_OFF: PlaybackProbeEnvironment = {
  canPlayType: () => '',
  mediaSource: false,
}

const FULL_PROBES: PlaybackProbeEnvironment = {
  canPlayType: () => 'probably',
  mediaSource: true,
  embeddedSubtitles: false,
  sidecarSubtitles: false,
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

function authorizationResponse(): Playback {
  return {
    mode: 'failed',
    code: 'authorization_required',
    message: 'trying the original requires user authorization',
    decision: decisionFixture({
      status: 'needs_authorization',
      action: 'direct',
      reasons: ['try_original_requires_authorization'],
      unknowns: [
        'client_audio_codec',
        'client_bit_depth_limit',
        'client_bitrate_limit',
        'client_container',
        'client_resolution_limit',
        'client_video_codec',
      ],
      requires_authorization: true,
    }),
  }
}

function negotiatedBody(
  environment: PlaybackProbeEnvironment,
  preferences?: PlaybackNegotiationPreferences | null,
  authorizeOriginal = false,
): PlaybackNegotiationBody {
  const body = buildNegotiationRequest({
    negotiate: true,
    environment,
    preferences,
    authorizeOriginal,
  })
  assert.ok(body, 'expected a negotiation body')
  return body
}

function capabilitiesOf(body: PlaybackNegotiationBody): ClientPlaybackCapabilities {
  return body.capabilities
}

// --- legacy request path ----------------------------------------------------

test('legacy request is unchanged: POST, no body, no Content-Type', async () => {
  await withFetch(
    () => jsonResponse({ mode: 'direct', url: '/api/v1/media/7/stream' }),
    async calls => {
      const result = await preparePlayback(7)
      assert.deepEqual(result, { mode: 'direct', url: '/api/v1/media/7/stream' })
      assert.equal(calls.length, 1)
      const call = calls[0]
      assert.equal(call.url, '/api/v1/media/7/playback')
      assert.equal(call.method, 'POST')
      assert.equal(call.body, undefined)
      assert.equal(call.headers.get('content-type'), null)
      assert.equal(call.credentials, 'same-origin')
    },
  )
})

test('legacy query parameters are preserved exactly', async () => {
  await withFetch(
    () => jsonResponse({ mode: 'direct', url: '/api/v1/media/9/stream' }),
    async calls => {
      await preparePlayback(9, { format: 'hls', audio: 2, retry: true })
      assert.equal(
        calls[0].url,
        '/api/v1/media/9/playback?format=hls&audio=2&retry=true',
      )
      assert.equal(calls[0].body, undefined)
      assert.equal(calls[0].headers.get('content-type'), null)
    },
  )
})

test('an explicit null negotiation is the legacy request', async () => {
  await withFetch(
    () => jsonResponse({ mode: 'direct', url: '/stream' }),
    async calls => {
      await preparePlayback(7, { negotiate: null })
      assert.equal(calls[0].headers.has('x-localreel-processing-trial'), false)
      assert.equal(calls[0].body, undefined)
      assert.equal(calls[0].headers.get('content-type'), null)
    },
  )
})

// --- negotiation request path ----------------------------------------------

test('negotiation request posts the body as JSON with Content-Type application/json', async () => {
  const body = negotiatedBody(
    FULL_PROBES,
    { allow_direct: true, allow_remux: false },
    false,
  )
  const expectedBody = JSON.stringify(body)

  await withFetch(
    () =>
      jsonResponse({
        mode: 'direct',
        url: '/api/v1/media/7/stream',
        decision: decisionFixture(),
      }),
    async calls => {
      const result = await preparePlayback(7, { audio: 2, negotiate: body })
      assert.equal(result.decision?.status, 'executable')
      assert.equal(result.decision?.action, 'direct')
      assert.equal(calls.length, 1)
      const call = calls[0]
      assert.equal(call.url, '/api/v1/media/7/playback?audio=2')
      assert.equal(call.method, 'POST')
      assert.equal(call.headers.get('content-type'), 'application/json')
      assert.equal(call.headers.get('x-localreel-processing-trial'), '1')
      assert.equal(call.body, expectedBody)
      assert.deepEqual(JSON.parse(call.body as string), JSON.parse(expectedBody))
      assert.equal(call.credentials, 'same-origin')
    },
  )
})

test('negotiation body with bandwidth and authorization flag serializes as contract JSON', async () => {
  const body = negotiatedBody(
    ALL_PROBES_OFF,
    { allow_direct: true, allow_remux: true },
    true,
  )
  await withFetch(
    () => jsonResponse({ mode: 'direct', url: '/stream', decision: decisionFixture() }),
    async calls => {
      await preparePlayback(7, { negotiate: body })
      const parsed = JSON.parse(calls[0].body as string) as PlaybackNegotiationBody
      assert.equal(parsed.version, 1)
      assert.deepEqual(Object.keys(parsed), ['version', 'capabilities', 'preferences'])
      assert.deepEqual(parsed.preferences, {
        allow_direct: true,
        allow_remux: true,
        allow_try_original_on_unknown: true,
      })
      // Unknown stays unknown on the wire; nothing is rewritten to unsupported.
      assert.deepEqual(parsed.capabilities.containers, { state: 'unknown' })
      assert.deepEqual(parsed.capabilities.video_codecs, { state: 'unknown' })
      assert.deepEqual(parsed.capabilities.audio_codecs, { state: 'unknown' })
      assert.deepEqual(parsed.capabilities.hdr, { state: 'unknown' })
      for (const field of [
        'max_width',
        'max_height',
        'max_bit_depth',
        'max_bitrate_bps',
      ] as const) {
        assert.deepEqual(parsed.capabilities[field], { state: 'unknown' }, field)
      }
      assert.equal(parsed.capabilities.embedded_subtitles, 'unknown')
      assert.equal(parsed.capabilities.sidecar_subtitles, 'unknown')
      assert.equal(parsed.capabilities.hls, 'unsupported')
    },
  )
})

test('retry query and negotiation body can coexist without changing the query', async () => {
  const body = negotiatedBody(FULL_PROBES)
  await withFetch(
    () => jsonResponse({ mode: 'ready', url: '/transcodes/x.mp4' }),
    async calls => {
      await preparePlayback(7, { retry: true, negotiate: body })
      assert.equal(calls[0].url, '/api/v1/media/7/playback?retry=true')
      assert.equal(calls[0].headers.get('content-type'), 'application/json')
      assert.ok(calls[0].body)
    },
  )
})

test('CSRF header is attached to both request shapes', async () => {
  setCsrfToken('csrf-test-token')
  try {
    await withFetch(
      () => jsonResponse({ mode: 'direct', url: '/stream' }),
      async calls => {
        await preparePlayback(7)
        await preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) })
        assert.equal(calls.length, 2)
        assert.equal(calls[0].headers.get('x-localreel-csrf'), 'csrf-test-token')
        assert.equal(calls[0].headers.get('content-type'), null)
        assert.equal(calls[1].headers.get('x-localreel-csrf'), 'csrf-test-token')
        assert.equal(calls[1].headers.get('content-type'), 'application/json')
      },
    )
  } finally {
    setCsrfToken(null)
  }
})

// --- response handling ------------------------------------------------------

test('old server response (no decision) is parsed and classified as before', async () => {
  await withFetch(
    () => jsonResponse({ mode: 'direct', url: '/api/v1/media/7/stream' }),
    async () => {
      const result = await preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) })
      assert.equal('decision' in result, false)
      assert.deepEqual(classifyPlaybackResponse(result), {
        status: 'ready',
        error: null,
        needsAuthorization: false,
      })
    },
  )
})

test('404 media_missing keeps its success-shaped body (no throw, old error path)', async () => {
  await withFetch(
    () =>
      jsonResponse(
        { mode: 'failed', code: 'media_missing', message: 'media file is missing' },
        404,
      ),
    async () => {
      const result = await preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) })
      assert.equal(result.mode, 'failed')
      assert.equal(result.code, 'media_missing')
      const outcome = classifyPlaybackResponse(result)
      assert.equal(outcome.status, 'failed')
      assert.equal(outcome.needsAuthorization, false)
      assert.equal(outcome.error?.message, 'media file is missing')
      assert.equal(outcome.error?.code, 'media_missing')
    },
  )
})

test('202 preparing still returns the body and classifies as preparing', async () => {
  await withFetch(
    () => jsonResponse({ mode: 'preparing', job_id: 'job-42', message: 'waiting' }, 202),
    async () => {
      const result = await preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) })
      assert.equal(result.mode, 'preparing')
      assert.equal(result.job_id, 'job-42')
      assert.deepEqual(classifyPlaybackResponse(result), {
        status: 'preparing',
        error: null,
        needsAuthorization: false,
      })
    },
  )
})

test('authorization_required without a decision stays an ordinary failure', async () => {
  await withFetch(
    () =>
      jsonResponse({
        mode: 'failed',
        code: 'authorization_required',
        message: 'authorization required',
      }),
    async () => {
      const result = await preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) })
      assert.equal(isAuthorizationRequired(result), false)
      const outcome = classifyPlaybackResponse(result)
      assert.equal(outcome.status, 'failed')
      assert.equal(outcome.needsAuthorization, false)
      assert.equal(outcome.error?.code, 'authorization_required')
    },
  )
})

// --- authorization retry ----------------------------------------------------

test('authorization_required with decision -> authorizeOriginal retry carries the flag', async () => {
  const preferences: PlaybackNegotiationPreferences = {
    allow_direct: true,
    allow_remux: true,
  }
  // Unknown profile: all empty probe answers (J03 "unknown capability").
  const firstBody = negotiatedBody(ALL_PROBES_OFF, preferences, false)
  const retryBody = negotiatedBody(ALL_PROBES_OFF, preferences, true)
  const firstSnapshot = JSON.stringify(firstBody)

  assert.notEqual(
    firstBody.preferences?.allow_try_original_on_unknown,
    true,
    'first attempt must not pre-authorize the original',
  )
  assert.equal(retryBody.preferences?.allow_try_original_on_unknown, true)
  assert.deepEqual(retryBody.capabilities, firstBody.capabilities)
  assert.equal(JSON.stringify(firstBody), firstSnapshot, 'building the retry must not mutate the first body')
  assert.equal(preferences.allow_try_original_on_unknown, undefined)

  let callsSoFar = 0
  await withFetch(
    () => {
      callsSoFar += 1
      if (callsSoFar === 1) return jsonResponse(authorizationResponse())
      return jsonResponse({
        mode: 'direct',
        url: '/api/v1/media/7/stream',
        decision: decisionFixture(),
      })
    },
    async calls => {
      // Attempt 1: unknown capabilities, no authorization flag yet.
      const first = await preparePlayback(7, { negotiate: firstBody })
      assert.equal(first.mode, 'failed')
      assert.equal(first.code, 'authorization_required')
      assert.equal(isAuthorizationRequired(first), true)
      const firstOutcome = classifyPlaybackResponse(first)
      assert.equal(firstOutcome.status, 'failed')
      assert.equal(firstOutcome.needsAuthorization, true)
      assert.equal(firstOutcome.error?.code, 'authorization_required')
      assert.equal(first.decision?.status, 'needs_authorization')
      assert.equal(first.decision?.requires_authorization, true)

      // Attempt 2: the user explicitly authorized trying the original.
      const second = await preparePlayback(7, { negotiate: retryBody })
      assert.equal(second.mode, 'direct')
      assert.equal(second.url, '/api/v1/media/7/stream')
      const secondOutcome = classifyPlaybackResponse(second)
      assert.equal(secondOutcome.status, 'ready')
      assert.equal(secondOutcome.needsAuthorization, false)

      assert.equal(calls.length, 2)
      assert.equal(calls[0].url, calls[1].url)
      assert.equal(calls[0].url, '/api/v1/media/7/playback')
      assert.equal(calls[0].headers.get('content-type'), 'application/json')
      assert.equal(calls[1].headers.get('content-type'), 'application/json')

      const firstSent = JSON.parse(calls[0].body as string) as PlaybackNegotiationBody
      const retrySent = JSON.parse(calls[1].body as string) as PlaybackNegotiationBody
      assert.equal(firstSent.version, 1)
      assert.equal(retrySent.version, 1)
      assert.equal(firstSent.preferences?.allow_try_original_on_unknown, undefined)
      assert.equal(retrySent.preferences?.allow_try_original_on_unknown, true)
      assert.deepEqual(retrySent.capabilities, firstSent.capabilities)
      assert.deepEqual(retrySent.preferences, {
        allow_direct: true,
        allow_remux: true,
        allow_try_original_on_unknown: true,
      })
    },
  )
})

test('an ordinary retry after the authorization retry does not leak the consent', async () => {
  const preferences: PlaybackNegotiationPreferences = { allow_remux: false }
  const authorized = negotiatedBody(ALL_PROBES_OFF, preferences, true)
  const ordinary = negotiatedBody(ALL_PROBES_OFF, preferences, false)
  await withFetch(
    () => jsonResponse(authorizationResponse()),
    async calls => {
      await preparePlayback(7, { negotiate: authorized })
      await preparePlayback(7, { retry: true, negotiate: ordinary })
      const sent = calls.map(
        call => JSON.parse(call.body as string) as PlaybackNegotiationBody,
      )
      assert.equal(sent[0].preferences?.allow_try_original_on_unknown, true)
      assert.equal(sent[1].preferences?.allow_try_original_on_unknown, undefined)
      assert.deepEqual(sent[1].preferences, { allow_remux: false })
      assert.equal(calls[1].url, '/api/v1/media/7/playback?retry=true')
    },
  )
})

// --- errors -----------------------------------------------------------------

test('503 busy still throws ApiError with the old code and status', async () => {
  await withFetch(
    () => errorResponse(503, 'busy', 'server is busy'),
    async () => {
      await assert.rejects(
        preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) }),
        (error: unknown) => {
          assert.ok(error instanceof ApiError)
          assert.equal(error.status, 503)
          assert.equal(error.code, 'busy')
          return true
        },
      )
    },
  )
})

test('a rejected negotiation body surfaces the server error as ApiError', async () => {
  await withFetch(
    () => errorResponse(400, 'bad_request', 'version must be 1'),
    async () => {
      await assert.rejects(
        preparePlayback(7, { negotiate: negotiatedBody(FULL_PROBES) }),
        (error: unknown) => {
          assert.ok(error instanceof ApiError)
          assert.equal(error.status, 400)
          assert.equal(error.code, 'bad_request')
          assert.equal(error.message, 'version must be 1')
          return true
        },
      )
    },
  )
})

test('an old server that ignores the body cannot crash the client', async () => {
  // Simulates a pre-T05 server: unknown body ignored, old-shaped answer, no
  // decision. The client parses it and follows the old path.
  await withFetch(
    () => jsonResponse({ mode: 'ready', url: '/transcodes/legacy.mp4' }),
    async () => {
      const result = await preparePlayback(7, {
        negotiate: negotiatedBody(ALL_PROBES_OFF),
      })
      assert.equal(result.mode, 'ready')
      assert.equal(result.url, '/transcodes/legacy.mp4')
      assert.equal('decision' in result, false)
      assert.equal(classifyPlaybackResponse(result).status, 'ready')
    },
  )
})

test('capabilities sent by a client never carry an unprobed unsupported stand-in', () => {
  // The all-empty probe (all-unknown profile) plus the full probe: both declare
  // HDR, bit depth, resolution and bitrate ceilings as unknown.
  for (const environment of [ALL_PROBES_OFF, FULL_PROBES]) {
    const body = negotiatedBody(environment)
    const capabilities = capabilitiesOf(body)
    assert.deepEqual(capabilities.hdr, { state: 'unknown' })
    assert.deepEqual(capabilities.max_width, { state: 'unknown' })
    assert.deepEqual(capabilities.max_height, { state: 'unknown' })
    assert.deepEqual(capabilities.max_bit_depth, { state: 'unknown' })
    assert.deepEqual(capabilities.max_bitrate_bps, { state: 'unknown' })
  }
})
