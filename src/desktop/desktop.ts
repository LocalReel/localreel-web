import { useEffect, useState } from 'react'
import { useSettings } from '../app/settings'
import { cache } from '../data/cache'
import type { MediaPageQuery } from '../data/client'
import type { FeedItem, Media } from '../data/types'
import { landingPath, navAllowed, useExperienceComposition } from '../features/experience/composition'

export type StorageKey = 'data' | 'thumbnails' | 'transcodes'
export type DesktopPaths = {
  programDir: string
  dataRoot: string
  pending?: Partial<Record<StorageKey, string>> | null
}

export const desktop = (
  window as {
    localreelDesktop?: {
      pickFolder(): Promise<string | null>
      openWindow?(path: string): Promise<boolean>
      toggleFullscreen?(): Promise<boolean>
      update?: {
        status(): Promise<{ phase?: string } | null>
        onState?(callback: (state: { phase?: string }) => void): () => void
      }
      background?(enabled?: boolean): Promise<boolean | null>
      appPaths?(): Promise<DesktopPaths | null>
      changeStorage?(key: StorageKey, cancel: boolean): Promise<DesktopPaths | null>
      platform?: string
    }
  }
).localreelDesktop

export type Clip = Media | FeedItem
export type Look = (item: Clip) => void
export function useCopy() {
  const { settings } = useSettings()
  return (zh: string, en: string) => (settings.lang === 'zh' ? zh : en)
}

export function usePreference<T extends string>(key: string, options: readonly T[]) {
  const [value, set] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key)
      return options.find((option) => option === saved) ?? options[0]
    } catch {
      return options[0]
    }
  })
  return [
    value,
    (next: T) => {
      set(next)
      try {
        localStorage.setItem(key, next)
      } catch {
        /* Keep the current session usable. */
      }
    },
  ] as const
}

export const sorts = ['', 'title:asc', 'title:desc', 'duration:desc', 'duration:asc']
export function selection(search: string): MediaPageQuery {
  const params = new URLSearchParams(search)
  const folder = params.get('folder')
  const filter = params.get('filter')
  const sort = params.get('sort')
  return {
    folder: folder === '.' ? '' : (folder ?? undefined),
    filter: filter === 'favorites' || filter === 'continue' ? filter : 'all',
    q: params.get('q') || undefined,
    sort: sort && sorts.includes(sort) ? sort : undefined,
    include_archived: params.get('archived') === '1',
  }
}

// Only in-app routes are legal return destinations. Keep the original query
// intact, and never return to a route the selected experience does not render.
export function returnPath(routes?: readonly string[], start?: string) {
  const from = new URLSearchParams(location.search).get('from')
  if (desktop && from && /^(?:\/|\/library|\/reels|\/show\/[\w%-]+)(?:\?[^#]*)?$/.test(from)) {
    const path = from.split('?')[0]
    const route = path === '/' ? 'home' : path.split('/')[1]
    if (navAllowed(routes, route)) return from
  }
  return navAllowed(routes, 'library') ? '/library' : landingPath(start)
}

export function useReturnPath() {
  const composition = useExperienceComposition()
  return returnPath(composition?.routes, composition?.start)
}
export function watchPath(id: number) {
  return `/watch/${id}?from=${encodeURIComponent(location.pathname + location.search)}`
}
export function useDesktopWindow(immersive: boolean) {
  const composition = useExperienceComposition()
  useEffect(() => {
    if (!desktop) return
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        document.querySelector('[aria-modal="true"], [role="menu"], [role="alertdialog"], dialog[open]')
      )
        return
      if (e.key === 'F11' && desktop.toggleFullscreen) {
        e.preventDefault()
        void desktop.toggleFullscreen()
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        void desktop.openWindow?.(landingPath(composition?.start))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [composition?.start])
  useEffect(() => {
    if (!desktop || !immersive) return
    return () => {
      cache.invalidate('desk:reels:')
      cache.invalidate('series')
      cache.invalidate('feed:')
      cache.invalidate('media:desk:')
    }
  }, [immersive])
}
