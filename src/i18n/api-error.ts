import { ApiError } from '../data/client'
import { dictionaries } from './translate'
import type { TranslationKey } from './dict.en'

/**
 * Say what the server meant in the reader's language.
 *
 * Every API error carries a code and an English sentence. The sentence is the
 * fallback; the codes below are the ones a person can actually act on, and they
 * used to reach the screen verbatim - a Chinese console showing "invalid input:
 * password must be at least 8 characters".
 */
const CODE_KEYS: Record<string, TranslationKey> = {
  username_length: 'api.error.username_length',
  username_start: 'api.error.username_start',
  username_chars: 'api.error.username_chars',
  password_short: 'api.error.password_short',
  password_long: 'api.error.password_long',
  media_missing: 'api.error.media_missing',
  prepare_failed: 'api.error.prepare_failed',
  busy: 'api.error.busy',
  sign_in_required: 'api.error.sign_in_required',
  unauthorized: 'api.error.unauthorized',
  forbidden: 'api.error.forbidden',
  not_found: 'api.error.not_found',
  invalid_package: 'api.error.invalid_package',
  digest_mismatch: 'api.error.digest_mismatch',
  empty_package: 'api.error.empty_package',
}

/** The translated sentence for an error, or the server's own text when unknown. */
export function apiErrorText(
  error: unknown,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
): string {
  if (error instanceof ApiError) {
    // The server's own key names the exact sentence, so it wins over the code:
    // `invalid_username or password` and `credentials too long` are both a 4xx
    // with a generic code but different advice.
    if (error.messageKey && error.messageKey in dictionaries.en) {
      return t(error.messageKey as TranslationKey, error.params)
    }
    const key = CODE_KEYS[error.code]
    if (key) return t(key)
    return error.message
  }
  if (error instanceof Error) return error.message
  return String(error)
}

/** The same for a playback response, which carries a code rather than a throw. */
export function playbackErrorText(
  playback: { code?: string; message?: string } | null,
  t: (key: TranslationKey) => string,
): string {
  const key = playback?.code ? CODE_KEYS[playback.code] : undefined
  if (key) return t(key)
  return playback?.message ?? ''
}