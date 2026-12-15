import { useEffect, useState, type FormEvent, type ReactNode } from 'react'

import { consoleNav, primaryNav, type NavItem } from './nav'
import { navigate, Link } from './router'
import { isActive, sectionOf, type RouteMatch } from './match'
import { useSettings } from './settings'
import { useAuth } from '../features/auth/context'
import { useT } from '../i18n'
import { Icon } from '../ui/Icons'
import { Menu, MenuItem, MenuLabel } from '../ui/Menu'
import { ScanActivityBanner } from '../features/jobs/ScanActivityBanner'
import styles from './Shell.module.css'

/** The chrome every non-immersive page shares. */
export function Shell({ match, children }: { match: RouteMatch; children: ReactNode }) {
  const t = useT()

  // The desktop shell hides the OS title bar, so the app has to draw one and
  // say where a window may be dragged from. Detected here rather than injected,
  // because the same bundle is served to both: `data-shell` is what the
  // stylesheet keys on, and it is the only thing the desktop build adds.
  useEffect(() => {
    if (!/Electron/i.test(navigator.userAgent)) return
    const root = document.documentElement
    root.dataset.shell = 'desktop'
    // The window buttons float over the page. The shell knows how wide they
    // are — the page cannot measure them — and the stylesheet reserves exactly
    // that much, so the top bar's own controls never sit underneath them.
    const inset = (
      window as {
        localreel?: { titleBarInset?: { left: number; right: number } }
      }
    ).localreel?.titleBarInset
    if (inset?.right) root.style.setProperty('--window-controls-w', `${inset.right}px`)
    if (inset?.left) root.style.setProperty('--titlebar-left-w', `${inset.left}px`)
    return () => {
      delete root.dataset.shell
      root.style.removeProperty('--window-controls-w')
      root.style.removeProperty('--titlebar-left-w')
    }
  }, [])

  useEffect(() => {
    const bridge = (
      window as {
        localreelDesktop?: {
          toggleFullscreen?: () => Promise<boolean | null>
          openWindow?: (target: string) => Promise<boolean>
        }
      }
    ).localreelDesktop
    const focusSearch = () => {
      const input =
        (document.getElementById('global-search') as HTMLInputElement | null) ??
        (document.getElementById('library-search') as HTMLInputElement | null)
      if (input) {
        input.focus()
        input.select()
        return
      }
      navigate('/')
      window.setTimeout(() => {
        const next = document.getElementById('global-search') as HTMLInputElement | null
        next?.focus()
      }, 30)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        focusSearch()
        return
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.shiftKey &&
        event.key.toLowerCase() === 'n' &&
        bridge?.openWindow
      ) {
        event.preventDefault()
        void bridge.openWindow('/')
        return
      }
      if (event.key === 'F11' && bridge?.toggleFullscreen) {
        event.preventDefault()
        void bridge.toggleFullscreen()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className={styles.app}>
      <a className="skip-link" href="#main">
        {t('nav.skip')}
      </a>
      <Sidebar match={match} />
      <div className={styles.main}>
        <Topbar match={match} />
        <main id="main" className={styles.content} tabIndex={-1}>
          <ScanActivityBanner />
          {children}
        </main>
      </div>
      <BottomNav match={match} />
    </div>
  )
}

function visibleNav(admin: boolean): NavItem[] {
  return primaryNav.filter(item => !item.adminOnly || admin)
}

function Sidebar({ match }: { match: RouteMatch }) {
  const t = useT()
  const { user } = useAuth()
  const admin = user.role === 'admin'
  const section = sectionOf(match)
  const items = visibleNav(admin)

  return (
    <aside className={styles.rail} aria-label={t('nav.primary')}>
      {/* No `aria-label`: a link whose name is its own text is the one case
          where letting the content speak is both simpler and correct. A
          hand-written label here said "LocalReel" while the link visibly read
          "Screening room LocalReel", which is a WCAG 2.5.3 mismatch — someone
          using voice control says what they see, and it did not match. */}
      <Link to="/" className={styles.brand}>
        <span className={styles.brandKicker}>{t('home.kicker')}</span>
        <span className={styles.brandWord}>LocalReel</span>
        {/* Shown instead of the wordmark when the rail collapses to icons. The
            hidden word keeps the name meaningful in that state too. */}
        <span className={styles.brandMark} aria-hidden="true">
          LR
        </span>
        <span className="sr-only">LocalReel</span>
      </Link>

      <nav className={styles.nav}>
        {items.map(item => (
          <Link
            key={item.to}
            to={item.to}
            className={styles.navItem}
            aria-current={section === item.route.split('.')[0] || isActive(match, item.route) ? 'page' : undefined}
          >
            <Icon name={item.icon} size={18} />
            <span>{t(item.labelKey)}</span>
          </Link>
        ))}
      </nav>

      <div className={styles.railFoot}>
        {admin ? <ConsolePanel match={match} /> : null}
        <AccountMenu />
      </div>
    </aside>
  )
}

function Topbar({ match }: { match: RouteMatch }) {
  const t = useT()
  const [query, setQuery] = useState('')
  const showSearch = match.name !== 'library'
  const openWindow = (window as { localreelDesktop?: { openWindow?: (target: string) => Promise<boolean> } })
    .localreelDesktop?.openWindow

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = query.trim()
    navigate(trimmed ? `/library?q=${encodeURIComponent(trimmed)}` : '/library')
  }

  return (
    <header className={styles.topbar}>
      <div className={styles.topbarInner}>
        <Link to="/" className={styles.mobileBrand} aria-label="LocalReel">
          LocalReel
        </Link>

        {showSearch ? (
          <form className={styles.search} role="search" onSubmit={submit}>
            <Icon name="search" size={16} />
            <input
              id="global-search"
              name="q"
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder={t('common.search')}
              aria-label={t('common.search')}
            />
          </form>
        ) : null}

        {/* Preferences and the language switch live in the account menu, one
            click from the avatar, instead of as two more icons in the bar. */}
        <div className={styles.topActions}>
          {openWindow ? (
            <button
              type="button"
              aria-label={t('common.newWindow')}
              title={t('common.newWindow')}
              className="grid size-9 place-items-center rounded-[var(--radius-sm)] text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)]"
              onClick={() => void openWindow('/')}
            >
              <Icon name="layers" size={18} />
            </button>
          ) : null}
          <div className={styles.mobileAccount}>
            <AccountMenu compact />
          </div>
        </div>
      </div>
    </header>
  )
}

/**
 * The console in the rail's foot.
 *
 * One row when closed, the four sections when open. It starts open when the
 * console is on screen, so a deep link lands with its siblings visible.
 */
function ConsolePanel({ match }: { match: RouteMatch }) {
  const t = useT()
  const inConsole = sectionOf(match) === 'admin'
  const [open, setOpen] = useState(inConsole)

  useEffect(() => {
    if (inConsole) setOpen(true)
  }, [inConsole])

  return (
    <div className={styles.consolePanel}>
      <button
        type="button"
        className={styles.consoleToggle}
        aria-expanded={open}
        aria-controls="console-nav"
        aria-label={t('nav.admin')}
        onClick={() => setOpen(value => !value)}
      >
        <Icon name="console" size={18} />
        <span>{t('nav.admin')}</span>
        <span className={styles.consoleChevron}>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
        </span>
      </button>
      {open ? (
        <nav id="console-nav" className={styles.consoleNav} aria-label={t('nav.admin')}>
          {consoleNav.map(item => (
            <Link
              key={item.to}
              to={item.to}
              className={styles.consoleItem}
              aria-label={t(item.labelKey)}
              aria-current={isActive(match, item.route) ? 'page' : undefined}
            >
              <Icon name={item.icon} size={16} />
              <span>{t(item.labelKey)}</span>
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  )
}

function AccountMenu({ compact = false }: { compact?: boolean }) {
  const t = useT()
  const { user, signOut, requireSignIn } = useAuth()
  const { settings, update } = useSettings()
  const displayName = requireSignIn ? user.username : t('auth.localComputer')
  const displayRole = requireSignIn
    ? t(user.role === 'admin' ? 'auth.role.admin' : 'auth.role.user')
    : t('auth.localOnly')
  const initial = displayName.slice(0, 1)

  return (
    <Menu
      label={t('nav.account')}
      align="right"
      trigger={
        compact ? (
          <span className={styles.avatar} aria-hidden="true">{initial}</span>
        ) : (
          <>
            <span className={styles.avatar} aria-hidden="true">{initial}</span>
            <span className={styles.accountText}>
              <span className={styles.accountName}>{displayName}</span>
              <span className={styles.accountRole}>{displayRole}</span>
            </span>
          </>
        )
      }
      className={compact ? styles.iconButton : styles.accountButton}
    >
      <MenuLabel>
        {requireSignIn
          ? t('auth.signedInAs', { name: user.username })
          : t('auth.localNote')}
      </MenuLabel>
      <MenuItem
        icon="globe"
        onClick={() => update({ lang: settings.lang === 'zh' ? 'en' : 'zh' })}
      >
        {settings.lang === 'zh' ? 'English' : '中文'}
      </MenuItem>
      <MenuItem icon="settings" onClick={() => navigate('/settings')}>
        {t('nav.settings')}
      </MenuItem>
      {requireSignIn ? (
        <MenuItem icon="signout" onClick={() => void signOut()}>
          {t('nav.signOut')}
        </MenuItem>
      ) : null}
    </Menu>
  )
}

function BottomNav({ match }: { match: RouteMatch }) {
  const t = useT()
  const { user } = useAuth()
  const admin = user.role === 'admin'
  const section = sectionOf(match)
  // The rail's console panel has no bottom-bar equivalent on a phone, so the
  // console keeps a tab of its own there.
  const consoleItem: NavItem = {
    to: '/admin/overview',
    route: 'admin.overview',
    labelKey: 'nav.admin',
    icon: 'console',
  }
  const items = admin ? [...visibleNav(true), consoleItem] : visibleNav(false)

  return (
    <nav className={styles.bottomNav} aria-label={t('nav.primary')}>
      {items.map(item => {
        const key = item.route.split('.')[0]
        const active = section === key || isActive(match, item.route)
        return (
          <Link
            key={item.to}
            to={item.to}
            className={styles.bottomItem}
            aria-current={active ? 'page' : undefined}
          >
            <Icon name={item.icon} size={20} />
            <span>{t(item.labelKey)}</span>
          </Link>
        )
      })}
    </nav>
  )
}
