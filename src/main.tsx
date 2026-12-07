import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from './app/App'
import { ErrorBoundary } from './app/ErrorBoundary'
import { SettingsProvider } from './app/settings'
import SpikePage from './dev/SpikePage'
import { AuthGate } from './features/auth/AuthGate'
import { PublicSharePage } from './features/share/PublicSharePage'
import { adoptCspNonce } from './lib/csp'
import { ConfirmProvider, ToastProvider } from './ui/Feedback'

// Tailwind first: it declares the cascade-layer order, and `base.css` joins the
// `base` layer it declares. `tokens.css` stays unlayered on purpose — an
// unlayered declaration outranks a layered one, which is what makes the house
// scale win over Tailwind's defaults of the same name.
import './styles/tailwind.css'
import './fonts/fonts.css'
import '../vendor/design/css/tokens.css'
import './ui/base.css'

// The document was served with a CSP nonce, and the policy allows only that
// nonce's styles. See `lib/csp.ts` for what has to be adopted and why.
adoptCspNonce()

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing from index.html')

// A share link is read by people who have no account here, so it never goes
// through the authentication gate: one page, one endpoint, nothing to sign in.
const shareToken = window.location.pathname.match(/^\/s\/([^/]+)\/?$/)?.[1]

// The component-stack probe. Temporary: it exists to prove the framework under
// the nonce policy and goes away with `src/dev/SpikePage.tsx`.
const spike = window.location.pathname === '/__ui'

createRoot(root).render(
  <StrictMode>
    {spike ? (
      <SpikePage />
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
