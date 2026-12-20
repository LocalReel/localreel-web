import { useEffect, useState } from 'react'
import { fetchMedia } from '../data/client'
import { useQuery } from '../data/hooks'
import type { FeedItem, Media } from '../data/types'
import { desktop, selection, useReturnPath } from './desktop'

function reel(item: Media): FeedItem {
  return {
    ...item,
    duration: item.duration ?? 0,
    series_key: item.series_key ?? null,
    series_title: item.series_title ?? null,
    episode: item.episode ?? null,
    position: 0,
    finished: false,
    favorite: false,
    liked: false,
    next_id: null,
    playback: 'direct',
  }
}

// A scoped session keeps the sort order and filter it started with, even if
// playback changes the user's continue-watching list while the feed is open.
export function useSelectionFeed(active: number) {
  const from = useReturnPath()
  const scoped = Boolean(desktop && new URLSearchParams(location.search).get('scope') === 'library')
  const [items, setItems] = useState<FeedItem[]>([])
  const [offset, setOffset] = useState(0)
  const [done, setDone] = useState(false)
  const load = scoped && !done && active >= items.length - 5
  const page = useQuery(
    load ? `desk:reels:${from}:${offset}` : null,
    () => fetchMedia({ ...selection(new URL(from, location.origin).search), limit: 40, offset }),
    { staleTime: 15_000 },
  )
  useEffect(() => {
    if (!load || !page.data || page.refreshing || page.error) return
    const batch = page.data.items
    setItems((previous) => {
      const seen = new Set(previous.map((item) => item.id))
      return previous.concat(batch.filter((item) => !seen.has(item.id)).map(reel))
    })
    setDone(batch.length === 0 || offset + batch.length >= page.data.total)
    setOffset(offset + batch.length)
  }, [load, offset, page.data, page.refreshing, page.error])
  return { scoped, items, page, done }
}
