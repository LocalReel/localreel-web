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

export const primaryNav: NavItem[] = [
  { to: '/', route: 'home', labelKey: 'nav.home', icon: 'home' },
  { to: '/library', route: 'library', labelKey: 'nav.library', icon: 'library' },
  { to: '/reels', route: 'reels', labelKey: 'nav.reels', icon: 'reels' },
  { to: '/settings', route: 'settings', labelKey: 'nav.settings', icon: 'settings' },
]
