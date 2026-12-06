import { useCallback, useEffect, useState } from 'react'

import { ApiError, describeError, fetchTracks, preparePlayback } from '../../data/client'
import type { Playback, Track } from '../../data/types'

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
}

export function usePlayback(mediaId: number, options: PlaybackOptions = {}): PlaybackState {
  const audio = options.audio ?? null
  const compatible = options.format === 'compatible'
  const [attempt, setAttempt] = useState(0)
  // Only a manual retry may override a failure the server remembered; a poll
  // must keep reporting it, or a broken file would restart work forever.
  const [forceRetry, setForceRetry] = useState(false)
  const [forceHls, setForceHls] = useState(false)
  const [status, setStatus] = useState<PlaybackStatus>('preparing')
  const [playback, setPlayback] = useState<Playback | null>(null)
  const [tracks, setTracks] = useState<Track[]>([])
  const [error, setError] = useState<{ message: string; detail?: string; code?: string } | null>(
    null,
  )

  useEffect(() => {
    let cancelled = false
    let timer: number | undefined
    let polls = 0

    setStatus('preparing')
    setError(null)
    setPlayback(null)

    const resolve = async () => {
      try {
        const next = await preparePlayback(mediaId, {
          format: forceHls || compatible ? 'hls' : undefined,
          audio,
          retry: forceRetry || undefined,
        })
        if (cancelled) return

        if (next.mode === 'failed') {
          setStatus('failed')
          setPlayback(next)
          setError({ message: next.message ?? '', detail: next.detail, code: next.code })
          return
        }

        if (next.mode === 'preparing') {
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
  }, [audio, attempt, forceHls, compatible, forceRetry, mediaId])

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

  const hls = Boolean(playback?.url && /\.m3u8(\?|$)/i.test(playback.url))
  const hlsForced = forceHls || compatible

  return { status, playback, tracks, hls, hlsForced, error, retry, switchToHls }
}

/** Poll interval exposed for tests of the calling surface. */
export const PLAYBACK_POLL_MS = POLL_MS
