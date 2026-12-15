import { Desktop } from '../desktop/Workspace'
import { desktop, useDesktopWindow } from '../desktop/desktop'
import { useEffect } from 'react'
import { AdminPage } from '../features/admin/AdminPage'
import { PluginDetailPage } from '../features/plugins/PluginDetailPage'
import { PluginsPage } from '../features/plugins/PluginsPage'
import { HomePage } from '../features/home/HomePage'
import { DirectPlaybackHost } from '../features/direct/DirectPlaybackHost'
import { LocalBrowseHost } from '../features/browse/LocalBrowseHost'
import { LibraryPage } from '../features/library/LibraryPage'
import { NotFound } from '../features/notfound/NotFound'
import { PreferencesPage } from '../features/preferences/PreferencesPage'
import { ReelsPage } from '../features/reels/ReelsPage'
import { ShowPage } from '../features/show/ShowPage'
import { WatchPage } from '../features/watch/WatchPage'
import { cache } from '../data/cache'
import { invalidatedBy, openEventStream } from '../data/events'
import { useRoute, useScrollRestoration, navigate } from './router'
import { Shell } from './Shell'

/**
 * Route switch.
 *
 * Two surfaces own the whole viewport (the player and the vertical feed) and
 * deliberately skip the chrome; everything else shares the shell. Nothing here
 * knows about fetching: pages do that themselves through the query cache.
 */
export default function App() {
  const route = useRoute()
  useDesktopWindow(route.name === 'watch' || route.name === 'reels')
  useScrollRestoration()
  useServerEvents()

  // `/watch` was the vertical feed before this release and is still in a few
  // bookmarks; keep it working instead of answering with a 404 page.
  useEffect(() => {
    if (route.name === 'notfound' && route.path === '/watch') navigate('/reels', { replace: true })
  }, [route.name, route.path])

  // Plugins left the console and got their own rail destination. Old links
  // keep working, including a detail id.
  useEffect(() => {
    if (route.name !== 'notfound') return
    if (route.path !== '/admin/plugins' && !route.path.startsWith('/admin/plugins/')) return
    navigate(route.path.replace('/admin/plugins', '/plugins'), { replace: true })
  }, [route.name, route.path])

  // `/admin` was the console's single page; each section has its own path now.
  // The render below already shows the overview, so the address bar just has to
  // catch up without a second paint.
  useEffect(() => {
    if (route.name === 'admin.redirect') navigate('/admin/overview', { replace: true })
  }, [route.name])

  return (
    <>
      {route.name === 'watch' ? (
        <WatchPage key={route.params.id} id={route.params.id} />
      ) : route.name === 'reels' ? (
        <ReelsPage />
      ) : desktop ? (
        <Desktop match={route}>{render(route.name, route.params)}</Desktop>
      ) : (
        <Shell match={route}>
          {render(route.name, route.params)}
        </Shell>
      )}
      <LocalBrowseHost />
      <DirectPlaybackHost />
    </>
  )
}

function render(name: string, params: Record<string, string>) {
  switch (name) {
    case 'home':
      return <HomePage />
    case 'library':
      return <LibraryPage />
    case 'show':
      return <ShowPage id={params.id} />
    case 'settings':
      return <PreferencesPage />
    case 'admin.overview':
    case 'admin.redirect':
      return <AdminPage section="admin.overview" />
    case 'admin.sources':
    case 'admin.accounts':
    case 'admin.jobs':
    case 'admin.scans':
    case 'admin.cache':
    case 'admin.backup':
    case 'admin.audit':
    case 'admin.settings':
      return <AdminPage section={name} />
    case 'plugins':
    case 'plugin':
      return <PluginsRoute name={name} id={params.id} />
    default:
      return <NotFound />
  }
}

/**
 * The plugin module lives outside the console from 0.5.7 on: it has its own
 * destination in the rail, so it owns the whole content column instead of
 * sitting under the console's sub-navigation.
 */
function PluginsRoute({ name, id }: { name: string; id?: string }) {
  if (name === 'plugin') return <PluginDetailPage pluginId={id ?? ''} />
  return <PluginsPage />
}

/**
 * Turn the server's event stream into cache invalidations.
 *
 * Events are hints, not state: a slow reader silently misses frames, so the tab
 * also reloads everything when it becomes visible again.
 *
 * Invalidation is coalesced. A first scan of n files publishes around 3n job
 * events in a burst; refreshing once per event is what made the library blink.
 * One trailing flush per 250 ms window keeps the UI current without a request
 * storm, and `cache.invalidate` keeps the old rows on screen meanwhile.
 */
const INVALIDATION_WINDOW_MS = 250

function useServerEvents() {
  useEffect(() => {
    let pending = new Set<string>()
    let timer: number | null = null

    const flush = () => {
      timer = null
      const prefixes = [...pending]
      pending = new Set()
      for (const prefix of prefixes) cache.invalidate(prefix)
    }

    const schedule = (prefixes: string[]) => {
      if (prefixes.length === 0) return
      for (const prefix of prefixes) pending.add(prefix)
      if (timer != null) return
      timer = window.setTimeout(flush, INVALIDATION_WINDOW_MS)
    }

    const close = openEventStream({
      onEvent: event => schedule(invalidatedBy(event)),
      onReconnect: () => schedule(['']),
    })

    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule([''])
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      close()
      document.removeEventListener('visibilitychange', onVisible)
      if (timer != null) window.clearTimeout(timer)
    }
  }, [])
}
