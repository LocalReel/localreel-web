import { setNonce } from 'get-nonce'

/**
 * Adopt the CSP nonce the server put on this document.
 *
 * Under `style-src 'self' 'nonce-…'` a `<style>` element is only honoured when
 * it carries the document's nonce, and the component libraries reach for three
 * different mechanisms to insert one:
 *
 *   1. `react-style-singleton` (scroll locking behind dialogs and sheets) reads
 *      `getNonce()` from `get-nonce`, so it needs `setNonce` called first;
 *   2. `@radix-ui/react-select` builds its own `<style>` and never looks for a
 *      nonce at all;
 *   3. anything added later may be blind in the same way.
 *
 * One patch covers (2) and (3): every `<style>` created after this runs leaves
 * `document.createElement` already carrying the nonce. This is not a
 * loosening — a script able to create a style element can read the same
 * `<meta>` and insert a nonced one itself — but it does mean no library can
 * silently lose its styling to the policy.
 *
 * Returns the nonce, or null when the document was served without one (the dev
 * server, where there is no policy to satisfy).
 */
export function adoptCspNonce(): string | null {
  const nonce = document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce
  if (!nonce) return null

  setNonce(nonce)

  const createElement = document.createElement.bind(document)
  document.createElement = function createElementWithNonce(tag: string, options?: ElementCreationOptions) {
    const element = createElement(tag, options)
    if (tag.toLowerCase() === 'style') (element as HTMLStyleElement).nonce = nonce
    return element
  } as typeof document.createElement

  return nonce
}