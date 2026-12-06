/**
 * Player preferences that outlive a page.
 *
 * Mute is the one that matters: a library played at night should stay quiet the
 * next time it opens, and re-deriving it from a fresh `useState(false)` meant
 * every visit started with sound. Kept out of `UiSettings` because that module
 * pushes values onto the document element; this is playback state, not theme.
 *
 * The settings page owns the switches; this module is the single normaliser, so
 * a hand-edited `localStorage` value can never put an unknown playback mode on
 * the request path.
 */
const KEY = 'localreel.player'

/** The speeds the console offers; the player only claims these. */
export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2]

/**
 * `auto` lets the server pick direct play, remux or transcode.
 * `compatible` asks for an HLS package every time: slower to start, but it
 * survives in-app browsers that grab a raw `<video>` source for their own
 * player (QQ browser's 畅播 is the one that brought this on).
 */
export type PlaybackMode = 'auto' | 'compatible'

export interface PlayerPreferences {
  /** The feed starts muted, as a scroll of clips should. */
  feedMuted: boolean
  /** A single file opens with sound; the toggle is remembered from there. */
  watchMuted: boolean
  /** Playback rate for the single-file player. */
  watchRate: number
  /** Output level, 0–1; the mute toggle is separate so it can be restored. */
  watchVolume: number
  /** How a file should be prepared for the browser. */
  playbackMode: PlaybackMode
  /** When a direct stream fails, retry it once through HLS. */
  autoFallback: boolean
  /** Count down to the next episode when a file ends. */
  autoNext: boolean
  /** Hold a screen wake lock while a video is actually playing. */
  keepAwake: boolean
}

export const DEFAULT_PLAYER_PREFERENCES: PlayerPreferences = {
  feedMuted: true,
  watchMuted: false,
  watchRate: 1,
  watchVolume: 1,
  playbackMode: 'auto',
  autoFallback: true,
  autoNext: true,
  keepAwake: true,
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** Turn whatever is in storage into a value the player can rely on. */
export function normalizePlayerPreferences(value: unknown): PlayerPreferences {
  const stored = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const rate =
    typeof stored.watchRate === 'number'
      ? stored.watchRate
      : DEFAULT_PLAYER_PREFERENCES.watchRate
  const volume =
    typeof stored.watchVolume === 'number' && Number.isFinite(stored.watchVolume)
      ? stored.watchVolume
      : DEFAULT_PLAYER_PREFERENCES.watchVolume
  return {
    feedMuted: booleanOr(stored.feedMuted, DEFAULT_PLAYER_PREFERENCES.feedMuted),
    watchMuted: booleanOr(stored.watchMuted, DEFAULT_PLAYER_PREFERENCES.watchMuted),
    watchRate: PLAYBACK_RATES.includes(rate)
      ? rate
      : DEFAULT_PLAYER_PREFERENCES.watchRate,
    watchVolume: Math.min(1, Math.max(0, volume)),
    playbackMode: stored.playbackMode === 'compatible' ? 'compatible' : 'auto',
    autoFallback: booleanOr(stored.autoFallback, DEFAULT_PLAYER_PREFERENCES.autoFallback),
    autoNext: booleanOr(stored.autoNext, DEFAULT_PLAYER_PREFERENCES.autoNext),
    keepAwake: booleanOr(stored.keepAwake, DEFAULT_PLAYER_PREFERENCES.keepAwake),
  }
}

export function loadPlayerPreferences(): PlayerPreferences {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_PLAYER_PREFERENCES }
    return normalizePlayerPreferences(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_PLAYER_PREFERENCES }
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
