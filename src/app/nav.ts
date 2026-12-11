import type { IconName } from '../ui/Icons'
import type { TranslationKey } from '../i18n/dict.en'
import type { RouteName } from './match'

export interface NavItem {
  to: string
  route: RouteName
  labelKey: TranslationKey
  icon: IconName
  /** Only administrators see this destination. */
  adminOnly?: boolean
}

/**
 * The content destinations. The console is not one of them: it lives in the
 * rail's foot as a group that expands, so managing the machine never competes
 * with watching it.
 */
export const primaryNav: NavItem[] = [
  { to: '/', route: 'home', labelKey: 'nav.home', icon: 'home' },
  { to: '/library', route: 'library', labelKey: 'nav.library', icon: 'library' },
  { to: '/reels', route: 'reels', labelKey: 'nav.reels', icon: 'reels' },
  // The plugin module is its own destination from here on, not a console tab.
  // It stays administrator-only until it has a viewer-facing surface; showing
  // an entry that always answers 403 would be worse than hiding it.
  { to: '/plugins', route: 'plugins', labelKey: 'nav.plugins', icon: 'puzzle', adminOnly: true },
]

export interface AdminTab {
  to: string
  route: RouteName
  labelKey: TranslationKey
  icon: IconName
}

/** The console's sections, one page each, listed in the rail's foot. */
export const consoleNav: AdminTab[] = [
  { to: '/admin/overview', route: 'admin.overview', labelKey: 'admin.tab.overview', icon: 'activity' },
  { to: '/admin/sources', route: 'admin.sources', labelKey: 'admin.tab.sources', icon: 'folder' },
  { to: '/admin/jobs', route: 'admin.jobs', labelKey: 'admin.tab.jobs', icon: 'clock' },
  { to: '/admin/settings', route: 'admin.settings', labelKey: 'admin.tab.settings', icon: 'settings' },
]
