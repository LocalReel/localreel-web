import { desktop } from './desktop/desktop'
import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'

import App from './app/App'
import { ErrorBoundary } from './app/ErrorBoundary'
import { SettingsProvider } from './app/settings'
import { AuthGate } from './features/auth/AuthGate'
import { PublicSharePage } from './features/share/PublicSharePage'
import { adoptCspNonce } from './lib/csp'
import { ConfirmProvider, ToastProvider } from './ui/Feedback'

// Tailwind first: it declares the cascade-layer order, and `base.css` joins the
// `base` layer it declares. `tokens.css` stays unlayered on purpose — an
// unlayered declaration outranks a layered one, which is what makes the house
// scale win over Tailwind's defaults of the same name.
import './styles/tailwind.css'
import '../vendor/design/css/fonts.css'
import '../vendor/design/css/tokens.css'
import './ui/base.css'

// The document was served with a CSP nonce, and the policy allows only that
// nonce's styles. See `lib/csp.ts` for what has to be adopted and why.
adoptCspNonce()
if (desktop) document.documentElement.dataset.cinema = desktop.platform ?? 'win32'

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')

// A share link is read by people who have no account here, so it never goes
// through the authentication gate: one page, one endpoint, nothing to sign in.
const shareToken = window.location.pathname.match(/^\/s\/([^/]+)\/?$/)?.[1]

// The component catalogue, at `/__ui`.
//
// Development only, and not only by convention: `import.meta.env.DEV` is a
// literal `false` in a production build, so the branch is dead code and the
// page is never emitted into the bundle the server embeds. The check is on the
// import, not on the render, which is what makes that true.
//
// `VITE_CATALOGUE=1` builds a bundle that still has it, which is how the CSP
// acceptance run exercises every component under the real policy — a dev server
// has no CSP, so it cannot answer that question.
const showCatalogue =
  (import.meta.env.DEV || import.meta.env.VITE_CATALOGUE === '1') &&
  window.location.pathname === '/__ui'

const DevCatalogue = showCatalogue ? lazy(() => import('./dev/SpikePage')) : null

createRoot(root).render(
  <StrictMode>
    {DevCatalogue ? (
      <Suspense fallback={null}>
        <DevCatalogue />
      </Suspense>
    ) : (
      <SettingsProvider>
        <ToastProvider>
          <ConfirmProvider>
            {/* Inside the providers so the fallback can be translated, outside the
                app so a failure in any page cannot take the whole window down. */}
            <ErrorBoundary>
              {shareToken ? (
                <PublicSharePage token={shareToken} />
              ) : (
                <AuthGate>
                  <App />
                </AuthGate>
              )}
            </ErrorBoundary>
          </ConfirmProvider>
        </ToastProvider>
      </SettingsProvider>
    )}
  </StrictMode>,
)
