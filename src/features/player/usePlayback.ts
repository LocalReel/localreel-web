import { useCallback, useEffect, useState } from 'react'

import { ApiError, describeError, fetchTracks, preparePlayback } from '../../data/client'
import type {
  Playback,
  PlaybackNegotiationPreferences,
  Track,
} from '../../data/types'
import {
  buildNegotiationRequest,
  classifyPlaybackResponse,
  isAuthorizationRequired,
  loadNegotiatePreference,
  normalizeBandwidthBps,
  normalizeNegotiationPreferences,
} from './playbackCapabilities'

export type PlaybackStatus = 'preparing' | 'ready' | 'failed'

export interface PlaybackState {
  status: PlaybackStatus
  playback: Playback | null
  tracks: Track[]
  /** True when the current source is an HLS playlist. */
  hls: boolean
  /**
   * True when HLS was requested deliberately (the compatible preference or the
   * player's own button), not chosen by the server for a file that needs it.
   */
  hlsForced: boolean
  error: { message: string; detail?: string; code?: string } | null
  /** Restart from the top: used by "try direct play" after a failure. */
  retry: () => void
  /** Ask the server to repackage as HLS. */
  switchToHls: () => void
  /**
   * True when a negotiated prepare answer was `failed` /
   * `authorization_required` with a T04 decision: the server needs the user to
   * allow trying the original even though a client capability is unknown.
   * Only a negotiated request can produce this; old server responses never do.
   */
  needsAuthorization: boolean
  /**
   * Explicit user confirmation for {@link needsAuthorization}: retry this item
   * with `preferences.allow_try_original_on_unknown = true`. Never called
   * automatically; the hook does not opt the user in on its own.
   */
  authorizeOriginal: () => void
}

const POLL_MS = 1500
const MAX_POLLS = 80

/**
 * Resolve how to play one file, and keep polling while the server prepares it.
 *
 * The server answers `preparing` (202) while a transcode runs, `404` with a
 * failed body when the file is gone, and `503 busy` under memory pressure. All
 * three are normal outcomes a player has to render, not exceptions.
 */
export interface PlaybackOptions {
  audio?: number | null
  /**
   * `compatible` asks for an HLS package even when the file could be streamed
   * directly. The single-file player exposes it as a per-device preference for
   * browsers whose own video player gets in the way.
   */
  format?: 'auto' | 'compatible'
  /**
   * T05 per-device opt-in for capability negotiation. Defaults to `false`:
   * the old request is sent with no body and no `Content-Type`. When omitted,
   * the stored device flag (`localreel.playback.negotiate`) is consulted and
   * is also off unless someone explicitly set it. This option is never
   * derived from probing, and the hook never enables negotiation itself.
   */
  negotiate?: boolean
  /**
   * Negotiation preferences (T04 subset); sent only when negotiation is on and
   * probing succeeded. Omitted fields keep the server's defaults.
   */
  preferences?: PlaybackNegotiationPreferences
  /**
   * Measured downlink in bits/s. The Web client has no bandwidth estimator, so
   * leaving this unset keeps bandwidth unknown and sends no `network` object;
   * a value is forwarded only when a caller actually measured one.
   */
  bandwidthBps?: number | null
}

export function usePlayback(mediaId: number, options: PlaybackOptions = {}): PlaybackState {
  const audio = options.audio ?? null
  const compatible = options.format === 'compatible'
  // Explicit option wins; otherwise the stored per-device flag may turn
  // negotiation on. Both default to off, so an untouched browser keeps the
  // legacy request path.
  const negotiate = options.negotiate ?? loadNegotiatePreference()
  // Callers may pass a fresh preferences object every render; the effect keys
  // off the serialized value so it only re-runs when the content changes.
  const preferencesKey = JSON.stringify(
    normalizeNegotiationPreferences(options.preferences) ?? null,
  )
  const bandwidth = normalizeBandwidthBps(options.bandwidthBps)
  const [attempt, setAttempt] = useState(0)
  // Only a manual retry may override a failure the server remembered; a poll
  // must keep reporting it, or a broken file would restart work forever.
  const [forceRetry, setForceRetry] = useState(false)
  const [forceHls, setForceHls] = useState(false)
  // Original-trial consent is scoped to the item the user gave it for; it is
  // never reused for another item and never persisted.
  const [authorizedMediaId, setAuthorizedMediaId] = useState<number | null>(null)
  const [status, setStatus] = useState<PlaybackStatus>('preparing')
  const [playback, setPlayback] = useState<Playback | null>(null)
  const [tracks, setTracks] = useState<Track[]>([])
  const [error, setError] = useState<{ message: string; detail?: string; code?: string } | null>(
    null,
  )

  // Switching items drops any earlier authorization; during the render that
  // switches, `authorized` is already false because the stored id differs.
  useEffect(() => {
    setAuthorizedMediaId(null)
  }, [mediaId])

  const authorized = authorizedMediaId === mediaId

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    let polls = 0

    setStatus('preparing')
    setError(null)
    setPlayback(null)

    // Decide once per attempt whether a negotiation body goes out. The probe
    // only runs when the device opted in; a failed probe yields `undefined` and
    // the request is exactly the legacy POST. Polling reuses the same body.
    const negotiationPreferences =
      preferencesKey === 'null'
        ? null
        : (JSON.parse(preferencesKey) as PlaybackNegotiationPreferences)
    const negotiation = buildNegotiationRequest({
      negotiate,
      preferences: negotiationPreferences,
      bandwidthBps: bandwidth,
      authorizeOriginal: authorized,
    })

    const resolve = async () => {
      try {
        const next = await preparePlayback(mediaId, {
          format: forceHls || compatible ? 'hls' : undefined,
          audio,
          retry: forceRetry || undefined,
          negotiate: negotiation,
        })
        if (cancelled) return

        const outcome = classifyPlaybackResponse(next)

        if (outcome.status === 'failed') {
          setStatus('failed')
          setPlayback(next)
          setError(outcome.error)
          return
        }

        if (outcome.status === 'preparing') {
          setStatus('preparing')
          setPlayback(next)
          polls += 1
          if (polls > MAX_POLLS) {
            setStatus('failed')
            setError({ message: next.message ?? 'preparing', code: next.code })
            return
          }
          timer = window.setTimeout(() => void resolve(), POLL_MS)
          return
        }

        // The override was for one attempt: a later failure must be reported,
        // not silently retried on every poll.
        setForceRetry(false)
        setPlayback(next)
        setStatus('ready')
      } catch (cause) {
        if (cancelled) return
        if (cause instanceof ApiError && cause.status === 503) {
          setStatus('failed')
          setError({ message: 'busy' })
          return
        }
        const parts = describeError(cause)
        setStatus('failed')
        setError(parts)
      }
    }

    void resolve()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [
    audio,
    attempt,
    forceHls,
    compatible,
    forceRetry,
    mediaId,
    negotiate,
    preferencesKey,
    bandwidth,
    authorized,
  ])

  useEffect(() => {
    let stopped = false
    fetchTracks(mediaId)
      .then(list => {
        if (!stopped) setTracks(list.filter(track => track.kind === 'audio'))
      })
      .catch(() => {
        if (!stopped) setTracks([])
      })
    return () => {
      stopped = true
    }
  }, [mediaId])

  const retry = useCallback(() => {
    setForceHls(false)
    setForceRetry(true)
    setAttempt(value => value + 1)
  }, [])

  const switchToHls = useCallback(() => {
    setForceHls(true)
    setAttempt(value => value + 1)
  }, [])

  const authorizeOriginal = useCallback(() => {
    // Record consent for this item and retry; the next request carries
    // `allow_try_original_on_unknown: true`. Nothing calls this on its own.
    setAuthorizedMediaId(mediaId)
    setAttempt(value => value + 1)
  }, [mediaId])

  const hls = Boolean(playback?.url && /\.m3u8(\?|$)/i.test(playback.url))
  const hlsForced = forceHls || compatible
  // Derived from the rendered answer: a new attempt clears `playback` and
  // moves to `preparing`, so stale authorization prompts disappear at once.
  const needsAuthorization = status === 'failed' && isAuthorizationRequired(playback)

  return {
    status,
    playback,
    tracks,
    hls,
    hlsForced,
    error,
    retry,
    switchToHls,
    needsAuthorization,
    authorizeOriginal,
  }
}

/** Poll interval exposed for tests of the calling surface. */
export const PLAYBACK_POLL_MS = POLL_MS
