import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { detectLang, type Lang } from '../i18n/detect'

/**
 * Appearance and language settings.
 *
 * The design ships one default preset (dark, tungsten, comfortable) and lets a
 * household change it: theme, accent, density and motion all live on the
 * document element as data attributes, so every token in `tokens.css` follows
 * without a rebuild and without inline styles (the server's CSP allows neither
 * `<style>` blocks nor style attributes).
 */

export type { Lang }
export type Theme = 'dark' | 'light'
export type Accent = 'tungsten' | 'mint' | 'rose' | 'steel'
export type Density = 'comfortable' | 'compact'
export type Motion = 'full' | 'reduced'

export interface UiSettings {
  lang: Lang
  theme: Theme
  accent: Accent
  density: Density
  motion: Motion
}

export const DEFAULT_SETTINGS: UiSettings = {
  lang: 'en',
  theme: 'dark',
  accent: 'tungsten',
  density: 'comfortable',
  motion: 'full',
}

const ACCENTS: readonly Accent[] = ['tungsten', 'mint', 'rose', 'steel']

const STORAGE_KEY = 'localreel.ui'
/** Language has its own key from before the settings object existed. */
const LANG_KEY = 'localreel.lang'

function detectInitialLang(): Lang {
  let saved: string | null
  try {
    saved = localStorage.getItem(LANG_KEY)
  } catch {
    saved = null
  }
  return detectLang(saved, typeof navigator !== 'undefined' ? navigator.language : null)
}

export function loadSettings(): UiSettings {
  let stored: Partial<UiSettings> = {}
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) stored = JSON.parse(raw) as Partial<UiSettings>
  } catch {
    stored = {}
  }
  // Never trust the store: one bad write (or a hand-edited key) must not put
  // unknown values on `data-theme`/`data-density`, where every token misses.
  return {
    lang: stored.lang === 'zh' || stored.lang === 'en' ? stored.lang : detectInitialLang(),
    theme: stored.theme === 'light' ? 'light' : DEFAULT_SETTINGS.theme,
    accent: ACCENTS.find(value => value === stored.accent) ?? DEFAULT_SETTINGS.accent,
    density: stored.density === 'compact' ? 'compact' : DEFAULT_SETTINGS.density,
    motion: stored.motion === 'reduced' ? 'reduced' : DEFAULT_SETTINGS.motion,
  }
}

export function saveSettings(settings: UiSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    localStorage.setItem(LANG_KEY, settings.lang)
  } catch {
    // Persisting is a nicety; the session keeps working without it.
  }
}

/** Push the settings onto the document so CSS can react to them. */
export function applySettings(settings: UiSettings): void {
  const root = document.documentElement
  root.dataset.theme = settings.theme
  root.dataset.accent = settings.accent
  root.dataset.density = settings.density
  root.dataset.motion = settings.motion
  root.lang = settings.lang === 'zh' ? 'zh-CN' : 'en'
  describeToShell()
}

/**
 * Tell the desktop window what it is wearing.
 *
 * The Electron frame and its window buttons are painted by the OS, from colours
 * the shell was given — they cannot read a CSS variable. So the page, which is
 * the only thing that knows which theme is active, hands them over. Read from
 * the computed style rather than from the token names: what matters is the
 * colour actually in use, including anything an accent rule changed.
 *
 * A no-op in a browser, where `window.localreel` does not exist.
 */
function describeToShell() {
  const bridge = (window as { localreel?: { setTheme?: (colors: unknown) => void } }).localreel
  if (!bridge?.setTheme) return
  const style = getComputedStyle(document.documentElement)
  bridge.setTheme({
    background: style.getPropertyValue('--bg').trim(),
    foreground: style.getPropertyValue('--fg').trim(),
    accent: style.getPropertyValue('--accent').trim(),
  })
}

export const SETTINGS_AREAS = ['lang', 'theme', 'accent', 'density', 'motion'] as const

interface SettingsContextValue {
  settings: UiSettings
  update: (patch: Partial<UiSettings>) => void
  reset: () => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UiSettings>(() => {
    const initial = loadSettings()
    // Applied during the first render so the first paint already has the theme
    // and the right `lang` attribute.
    if (typeof document !== 'undefined') applySettings(initial)
    return initial
  })

  useEffect(() => {
    applySettings(settings)
    saveSettings(settings)
  }, [settings])

  const update = useCallback((patch: Partial<UiSettings>) => {
    setSettings(current => ({ ...current, ...patch }))
  }, [])

  const reset = useCallback(() => {
    setSettings(current => ({ ...DEFAULT_SETTINGS, lang: current.lang }))
  }, [])

  const value = useMemo(() => ({ settings, update, reset }), [settings, update, reset])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const context = useContext(SettingsContext)
  if (!context) throw new Error('useSettings must be used inside SettingsProvider')
  return context
}
