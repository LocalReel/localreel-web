/**
 * Player preferences that outlive a page.
 *
 * Mute is the one that matters: a library played at night should stay quiet the
 * next time it opens, and re-deriving it from a fresh `useState(false)` meant
 * every visit started with sound. Kept out of `UiSettings` because that module
 * pushes values onto the document element; this is playback state, not theme.
 */
const KEY = 'localreel.player'

/** The speeds the console offers; the player only claims these. */
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]

export interface PlayerPreferences {
  /** The feed starts muted, as a scroll of clips should. */
  feedMuted: boolean
  /** A single file opens with sound; the toggle is remembered from there. */
  watchMuted: boolean
  /** Playback rate for the single-file player. */
  watchRate: number
}

const DEFAULTS: PlayerPreferences = { feedMuted: true, watchMuted: false, watchRate: 1 }

export function loadPlayerPreferences(): PlayerPreferences {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULTS }
    const parsed = JSON.parse(raw) as Partial<PlayerPreferences>
    const rate = typeof parsed.watchRate === 'number' ? parsed.watchRate : DEFAULTS.watchRate
    return {
      feedMuted: typeof parsed.feedMuted === 'boolean' ? parsed.feedMuted : DEFAULTS.feedMuted,
      watchMuted: typeof parsed.watchMuted === 'boolean' ? parsed.watchMuted : DEFAULTS.watchMuted,
      watchRate: PLAYBACK_RATES.includes(rate) ? rate : DEFAULTS.watchRate,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function savePlayerPreferences(patch: Partial<PlayerPreferences>): void {
  try {
    const next = { ...loadPlayerPreferences(), ...patch }
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Persisting is a nicety; the session keeps working without it.
  }
}
