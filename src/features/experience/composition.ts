import { createContext, useContext } from 'react'

/** The selected main package's business route composition. */
export interface ExperiencePageDefinition {
  readonly sections?: readonly string[]
  /** Desktop-presentation sections; only home currently declares these. */
  readonly desktopSections?: readonly string[]
}

export interface ExperiencePages {
  readonly home?: ExperiencePageDefinition
  readonly library?: ExperiencePageDefinition
  readonly reels?: ExperiencePageDefinition
  readonly settings?: ExperiencePageDefinition
  readonly show?: ExperiencePageDefinition
  readonly watch?: ExperiencePageDefinition
  readonly plugins?: ExperiencePageDefinition
}

export interface ExperienceComposition {
  routes: readonly string[]
  start: string
  /** Routes of the optional extension center, or null when it was removed. */
  extensions: readonly string[] | null
  /** Host-rendered page sections declared by the selected package documents. */
  pages: ExperiencePages
  mediaFlow?: import('../../../vendor/experiences/flow').MediaFlow
}

export const ExperienceContext = createContext<ExperienceComposition | null>(null)

export function useExperienceComposition(): ExperienceComposition | null {
  return useContext(ExperienceContext)
}

export function navAllowed(routes: readonly string[] | undefined, route: string): boolean {
  return !routes || routes.includes(route)
}

/** A package without a page declaration keeps the host's complete page. */
export function pageAllowsSection(
  composition: ExperienceComposition | null,
  page: keyof ExperiencePages,
  section: string,
  presentation: 'web' | 'desktop' = 'web',
): boolean {
  const definition = composition?.pages?.[page]
  const sections = presentation === 'desktop' ? definition?.desktopSections : definition?.sections
  return !sections || sections.includes(section)
}

/** Personal settings panels in package order, falling back to the host order. */
export function orderedSettingsSections(
  composition: ExperienceComposition | null,
  desktop: boolean,
): string[] {
  const eligible = new Set(['playback', 'appearance', 'account', 'about', ...(desktop ? ['shortcuts'] : [])])
  const host = ['playback', 'appearance', ...(desktop ? ['shortcuts'] : []), 'account', 'about']
  const declared = composition?.pages?.settings?.sections
  if (!declared) return host
  return declared.filter(section => eligible.has(section))
}

/** Primary navigation is another composition surface: hidden routes must not
 * be shown as links that lead straight into the recovery screen. */
export function visibleNavItems<T extends { route: string; adminOnly?: boolean }>(
  items: readonly T[],
  routes: readonly string[] | undefined,
  admin: boolean,
): T[] {
  return items.filter(item => {
    if (item.adminOnly && !admin) return false
    // The host keeps the administration and recovery surfaces outside every
    // experience package; exactly the routes ExperienceHost already exempts.
    return navAllowed(routes, item.route) || (item.adminOnly && item.route.startsWith('admin.'))
  })
}

/** Keyboard search needs a route the selected package actually renders. */
export function searchDestination(
  routes: readonly string[] | undefined,
  start: string | undefined,
): string {
  if (navAllowed(routes, 'library')) return '/library'
  if (navAllowed(routes, 'home')) return '/'
  return landingPath(start)
}

export function landingPath(start: string | undefined): string {
  return !start || start === 'home' ? '/' : `/${start}`
}

/** Only the launch at `/` redirects to a package's non-home start route. */
export function initialLanding(route: string, start: string | undefined): string | null {
  return route === 'home' && start && start !== 'home' ? `/${start}` : null
}
