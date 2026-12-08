import { dictionaries } from './translate.ts'
import type { TranslationKey } from './dict.en.ts'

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
  // The generic codes. A specific reason may arrive as `message_key`; when it
  // does not, these say something honest rather than showing the server's
  // English sentence to a reader who cannot do anything with it.
  bad_request: 'api.error.bad_request',
  conflict: 'api.error.conflict',
  internal: 'api.error.internal',
  payload_too_large: 'api.error.payload_too_large',
  update_unavailable: 'api.error.update_unavailable',
}

/** The translated sentence for an error, or the server's own text when unknown. */
export function apiErrorText(
  error: unknown,
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
): string {
  const server = asServerError(error)
  if (server) {
    // The server's own key names the exact sentence, so it wins over the code:
    // "invalid username or password" and "credentials are too long" are both a
    // 4xx with a generic code but different advice.
    if (server.messageKey && server.messageKey in dictionaries.en) {
      return t(server.messageKey as TranslationKey, server.params)
    }
    const key = server.code ? CODE_KEYS[server.code] : undefined
    if (key) return t(key)
    return server.message ?? ''
  }
  return String(error)
}

/**
 * What the server's error object looks like, structurally.
 *
 * Deliberately not `instanceof ApiError`: this module is about words, and it
 * should not drag the HTTP client (and its tests) into every dictionary test.
 */
type ServerError = {
  code?: string
  message?: string
  messageKey?: string
  params?: Record<string, string | number>
}

function asServerError(error: unknown): ServerError | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('message' in error) && !('code' in error)) return null
  return error as ServerError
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