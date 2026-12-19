import { createContext, useContext } from 'react'

/** The selected main package's business route composition. */
export interface ExperienceComposition {
  routes: readonly string[]
  start: string
}

export const ExperienceContext = createContext<ExperienceComposition | null>(null)

export function useExperienceComposition(): ExperienceComposition | null {
  return useContext(ExperienceContext)
}

export function navAllowed(routes: readonly string[] | undefined, route: string): boolean {
  return !routes || routes.includes(route)
}

export function landingPath(start: string | undefined): string {
  return !start || start === 'home' ? '/' : `/${start}`
}

/** Only the launch at `/` redirects to a package's non-home start route. */
export function initialLanding(route: string, start: string | undefined): string | null {
  return route === 'home' && start && start !== 'home' ? `/${start}` : null
}
