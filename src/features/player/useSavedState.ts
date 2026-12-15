import { useCallback, useRef } from 'react'

import { fetchState, saveState, saveStateKeepalive, type StatePatch } from '../../data/client'
import { cache } from '../../data/cache'
import { useQuery } from '../../data/hooks'
import { useToast } from '../../ui/Feedback'
import { useT } from '../../i18n'
import type { MediaState } from '../../data/types'

/**
 * The signed-in account's state for one media item.
 *
 * Writes are optimistic: the cache is patched first so a like flips instantly,
 * then the server answer replaces it. A failed write is repaired rather than
 * hidden — see `save` — because a like that silently did nothing is worse than a
 * message saying it did nothing.
 */
export function useSavedState(mediaId: number) {
  const query = useQuery(`state:${mediaId}`, () => fetchState(mediaId), { staleTime: 10_000 })
  const key = `state:${mediaId}`
  const toast = useToast()
  const t = useT()
  // Writes can overlap: a like followed by a seek is two requests, and the first
  // answer may arrive last. Only the newest write may replace what is on screen.
  const writeTicket = useRef(0)

  const save = useCallback(
    (patch: StatePatch, options: { report?: boolean } = {}) => {
      const ticket = (writeTicket.current += 1)
      cache.patch<MediaState>(key, current => ({
        user_id: current?.user_id ?? 0,
        media_id: mediaId,
        liked: current?.liked ?? false,
        favorite: current?.favorite ?? false,
        position: current?.position ?? 0,
        duration: current?.duration ?? 0,
        updated_at: Math.floor(Date.now() / 1000),
        ...patch,
      }))
      void saveState(mediaId, patch)
        .then(next => {
          if (ticket === writeTicket.current) cache.put(key, next)
          if (patch.favorite != null) {
            cache.invalidate('feed:')
            cache.invalidate('media:desk:')
          }
        })
        .catch(() => {
          // Progress is written every few seconds and the next read corrects it,
          // so a dropped one is not worth interrupting playback for. A like or a
          // favourite is a deliberate action: leaving the optimistic value on
          // screen would show a state the server never received, so the entry is
          // marked stale (the reader refetches the truth) and the failure is
          // reported.
          if (!options.report) return
          cache.invalidate(key)
          toast.push(t('player.saveFailed'), 'danger')
        })
    },
    [key, mediaId, t, toast],
  )

  /** Write the last position even if the page is unloading. */
  const flush = useCallback(
    (position: number, duration: number) => {
      if (!Number.isFinite(position) || position <= 0) return
      saveStateKeepalive(mediaId, {
        position,
        duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
      })
    },
    [mediaId],
  )

  const toggleLike = useCallback(() => {
    const current = cache.get<MediaState>(key)
    const liked = current.status === 'success' ? !current.data?.liked : true
    save({ liked }, { report: true })
  }, [key, save])

  const toggleFavorite = useCallback(() => {
    const current = cache.get<MediaState>(key)
    const favorite = current.status === 'success' ? !current.data?.favorite : true
    save({ favorite }, { report: true })
  }, [key, save])

  return {
    state: query.data,
    loading: query.loading,
    save,
    flush,
    toggleLike,
    toggleFavorite,
  }
}