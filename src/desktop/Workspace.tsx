import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Clapperboard,
  Clock3,
  Compass,
  Folder,
  FolderOpen,
  FolderPlus,
  House,
  LibraryBig,
  UserCircle,
  MonitorPlay,
  PanelLeft,
  Plus,
  Search,
  Settings2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Link, navigate, useLocation } from '../app/router'
import type { RouteMatch } from '../app/match'
import { Menu, MenuItem } from '../ui/Menu'
import { addSource, fetchLibraryFolders, scanSource } from '../data/client'
import { cache } from '../data/cache'
import { useQuery } from '../data/hooks'
import { useAuth } from '../features/auth/context'
import { openLocalBrowser } from '../features/browse/LocalBrowseHost'
import { pickLocalFile } from '../features/direct/DirectPlaybackHost'
import {
  landingPath,
  navAllowed,
  searchDestination,
  useExperienceComposition,
} from '../features/experience/composition'
import { ScanActivityBanner } from '../features/jobs/ScanActivityBanner'
import { useT } from '../i18n'
import { useToast } from '../ui/Feedback'
import { desktop, selection, useCopy, usePreference, type Clip } from './desktop'
import { Collection, Episodes, Home } from './Collection'
import { QuickLook } from './Clips'
import './desktop.css'

function SearchBox({ initial }: { initial: string }) {
  const c = useCopy()
  const [text, setText] = useState(initial)
  return (
    <form
      className="lr-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        const q = text.trim()
        navigate(q ? `/library?q=${encodeURIComponent(q)}` : '/library')
      }}
    >
      <Search size={16} />
      <input
        type="search"
        id="global-search"
        aria-label={c('搜索媒体库', 'Search library')}
        placeholder={c('搜索视频、文件名', 'Search titles and files')}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setText(initial)
            e.currentTarget.blur()
          }
        }}
      />
      {text ? (
        <button
          type="button"
          aria-label={c('清除搜索', 'Clear search')}
          onClick={() => {
            setText('')
            if (initial) navigate('/library')
            document.getElementById('global-search')?.focus()
          }}
        >
          <X size={15} />
        </button>
      ) : (
        <kbd>Ctrl K</kbd>
      )}
    </form>
  )
}

export function Desktop({ match, children }: { match: RouteMatch; children: ReactNode }) {
  const { user, signOut, requireSignIn } = useAuth()
  const admin = user.role === 'admin'
  const t = useT()
  const c = useCopy()
  const toast = useToast()
  const composition = useExperienceComposition()
  const routes = composition?.routes
  const destination = landingPath(composition?.start)
  const canHome = navAllowed(routes, 'home')
  const canLibrary = navAllowed(routes, 'library')
  const canReels = navAllowed(routes, 'reels')
  const canSettings = navAllowed(routes, 'settings')
  const url = useLocation()
  const home = match.name === 'home'
  const library = match.name === 'library'
  const series = library && new URLSearchParams(location.search).get('series') === '1'
  const query = selection(location.search)
  const folders = useQuery('library:folders', fetchLibraryFolders, { staleTime: 60_000 })
  const [rail, setRail] = usePreference('localreel.desktop.rail', ['open', 'small'] as const)
  const [expanded, setExpanded] = usePreference('localreel.desktop.folders', ['open', 'closed'] as const)
  const [folderSearch, setFolderSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [peek, setPeek] = useState<Clip | null>(null)
  const [menu, setMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const [hasUpdate, setHasUpdate] = useState(false)
  useEffect(() => {
    const update = desktop?.update
    if (!update) return
    let active = true
    let changed = false
    function show(state: { phase?: string } | null) {
      if (active) setHasUpdate(state?.phase === 'update_available' || state?.phase === 'ready')
    }
    const unsubscribe = update.onState?.(state => { changed = true; show(state) })
    void update.status().then(state => { if (!changed) show(state) }).catch(() => {})
    return () => { active = false; unsubscribe?.() }
  }, [])
  const collapse = rail === 'small'
  const local = c('浏览文件夹', 'Browse folder')
  const open = c('打开视频', 'Open video')
  const add = t('desktop.addFolder')
  const addFolder = async () => {
    if (!desktop || adding || !admin || !canLibrary) return
    setAdding(true)
    try {
      const path = await desktop.pickFolder()
      if (!path) return
      const source = await addSource(path)
      cache.invalidate('sources')
      await scanSource(source.id)
      cache.invalidate('jobs:')
      navigate('/library')
    } catch (error) {
      toast.push(error instanceof Error ? error.message : String(error), 'danger')
    } finally {
      setAdding(false)
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        document.querySelector('[aria-modal="true"], [role="alertdialog"], dialog[open]')
      )
        return
      if (e.key === 'Escape') {
        setMenu(false)
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setMenu(false)
        const input = document.querySelector<HTMLInputElement>('#global-search')
        if (input) {
          input.focus()
          input.select()
          return
        }
        navigate(searchDestination(routes, composition?.start))
        window.setTimeout(() => {
          const next = document.querySelector<HTMLInputElement>('#library-search')
          next?.focus()
        }, 30)
      } else if (e.key.toLowerCase() === 'o') {
        e.preventDefault()
        pickLocalFile()
      }
    }
    const outside = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', outside)
    window.addEventListener('focusin', outside)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('focusin', outside)
    }
  }, [composition?.start, routes])
  const nav = (Icon: LucideIcon, label: string, to: string, active: boolean, count?: number) => (
    <Link
      className="lr-nav"
      key={to}
      to={to}
      title={label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
    >
      <Icon size={18} />
      <span>{label}</span>
      {count != null && <small>{count.toLocaleString()}</small>}
    </Link>
  )
  const allFolders = folders.data?.folders ?? []
  const folderItems = allFolders.filter((item) =>
    item.path.toLocaleLowerCase().includes(folderSearch.trim().toLocaleLowerCase()),
  )
  const toggle = c('切换侧栏', 'Toggle sidebar')
  const addLabel = c('打开或添加', 'Open or add')
  return (
    <div className="lr-desk" data-rail={rail}>
      <a href="#main" className="skip-link">
        {t('nav.skip')}
      </a>
      <aside className="lr-sidebar">
        <div className="lr-brand">
          <Link to={destination} aria-label="LocalReel">
            <svg width="33" height="33" viewBox="0 0 100 100" fill="currentColor" aria-hidden="true">
              <path d="M12 23Q13 18 18 18H28L17 79Q16 83 12 83H2ZM35 23Q36 18 41 18H51L40 79Q39 83 35 83H25ZM58 22Q59 16 65 20L96 46Q101 50 95 54L53 81Q46 85 48 77Z" />
            </svg>
            <strong>LocalReel</strong>
          </Link>
        </div>
        <nav className="lr-links" aria-label={t('nav.primary')}>
          {canHome && nav(House, t('nav.home'), '/', home)}
          {canReels &&
            nav(
              Compass,
              c('发现', 'Discover'),
              '/reels?from=' +
                encodeURIComponent(canHome || canLibrary ? url : destination),
              false,
            )}
          {canLibrary && (
            <>
              {nav(
                LibraryBig,
                c('全部视频', 'All videos'),
                '/library',
                library && !series && query.folder === undefined && query.filter === 'all',
                folders.data?.total.clips,
              )}
              <p className="lr-group">{c('我的片库', 'My library')}</p>
              {nav(
                Clock3,
                t('library.filter.continue'),
                '/library?filter=continue',
                library && query.filter === 'continue',
              )}
              {nav(
                Bookmark,
                c('我的收藏', 'Saved'),
                '/library?filter=favorites',
                library && query.filter === 'favorites',
              )}
              {nav(
                Clapperboard,
                c('系列', 'Series'),
                '/library?series=1',
                match.name === 'show' || series,
              )}
              <div className="lr-group lr-folders">
                <button
                  onClick={() => setExpanded(expanded === 'open' ? 'closed' : 'open')}
                  aria-expanded={expanded === 'open'}
                >
                  {c('文件夹', 'Folders')}
                  <ChevronDown size={13} />
                </button>
                {admin && (
                  <button disabled={adding} onClick={addFolder} title={add} aria-label={add}>
                    <Plus size={16} />
                  </button>
                )}
              </div>
              {expanded === 'open' && !collapse && allFolders.length > 8 && (
                <input
                  className="lr-folder-search"
                  type="search"
                  placeholder={c('筛选文件夹', 'Filter folders')}
                  aria-label={c('筛选文件夹', 'Filter folders')}
                  value={folderSearch}
                  onChange={(e) => setFolderSearch(e.target.value)}
                />
              )}
              {expanded === 'open' &&
                !collapse &&
                folderItems.map((item) =>
                  nav(
                    Folder,
                    item.path || c('根目录', 'Root folder'),
                    `/library?folder=${encodeURIComponent(item.path || '.')}`,
                    library && query.folder === item.path,
                    item.count,
                  ),
                )}
            </>
          )}
          <button className="lr-nav" onClick={openLocalBrowser} title={local} aria-label={local}>
            <FolderOpen size={18} />
            <span>{local}</span>
          </button>
        </nav>
        <div className="lr-foot">
          {canSettings && (
            <Link className="lr-nav lr-settings-link" to="/settings" title={t('nav.settings')} aria-label={t('nav.settings')}>
              <Settings2 size={18} />
              <span>{t('nav.settings')}</span>
              {hasUpdate && <i className="lr-update-badge" role="img" aria-label={c('有可用更新', 'Update available')} />}
            </Link>
          )}
          {requireSignIn && (
          <Menu label={t('nav.account')} side="top" align="left" className="lr-nav"
              trigger={<><UserCircle size={18} aria-label={t('nav.account')} /><span>{user.username}</span></>}>
              {canSettings && (
                <MenuItem icon="settings" onClick={() => navigate('/settings?panel=account')}>{t('nav.account')}</MenuItem>
              )}
              <MenuItem icon="signout" onClick={() => void signOut()}>{t('nav.signOut')}</MenuItem>
            </Menu>
          )}
        </div>
      </aside>
      <div className="lr-page">
        <header className="lr-toolbar">
          <button
            className="lr-icon"
            title={toggle}
            aria-label={toggle}
            aria-expanded={!collapse}
            onClick={() => setRail(collapse ? 'open' : 'small')}
          >
            <PanelLeft size={18} />
          </button>
          <button
            className="lr-icon"
            title={t('common.back')}
            aria-label={t('common.back')}
            onClick={() => history.back()}
          >
            <ArrowLeft size={18} />
          </button>
          <button
            className="lr-icon"
            title={c('前进', 'Forward')}
            aria-label={c('前进', 'Forward')}
            onClick={() => history.forward()}
          >
            <ArrowRight size={18} />
          </button>
          {canLibrary && <SearchBox key={url} initial={query.q ?? ''} />}
          <div className="lr-add" ref={menuRef}>
            <button className="lr-btn" aria-expanded={menu} onClick={() => setMenu(!menu)} title={addLabel}>
              <Plus size={17} />
              {c('打开', 'Open')}
              <ChevronDown size={14} />
            </button>
            {menu && (
              <div className="lr-pop" onClick={() => setMenu(false)}>
                <button onClick={pickLocalFile}>
                  <MonitorPlay size={17} />
                  {open}
                  <kbd>Ctrl O</kbd>
                </button>
                <button onClick={openLocalBrowser}>
                  <FolderOpen size={17} />
                  {local}
                </button>
                {admin && canLibrary && (
                  <button disabled={adding} onClick={addFolder}>
                    <FolderPlus size={17} />
                    {add}
                  </button>
                )}
              </div>
            )}
          </div>
        </header>
        <main id="main" tabIndex={-1} className="lr-content">
          <ScanActivityBanner />
          {home ? (
            <Home look={setPeek} add={admin ? addFolder : undefined} adding={adding} />
          ) : library ? (
            <Collection key={url} look={setPeek} />
          ) : match.name === 'show' ? (
            <Episodes id={match.params.id} look={setPeek} />
          ) : (
            children
          )}
        </main>
      </div>
      {peek && <QuickLook clip={peek} close={() => setPeek(null)} />}
    </div>
  )
}
