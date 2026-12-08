import { fileURLToPath, URL } from 'node:url'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The build leaves this token wherever a CSP nonce belongs, and the server
// replaces it with a nonce minted for that response (localreel-core:
// `crates/localreel-api/src/html.rs`). The dev server has no CSP, so the
// placeholder is simply inert there.
const CSP_NONCE_PLACEHOLDER = '__CSP_NONCE__'

// The dev server proxies API calls to the LocalReel server so the UI can use
// same-origin relative URLs in both development and production.
//
// The component dev server (`localreel-core/scripts/dev.ps1`) listens on 3101;
// an installed release listens on 3001. Override when you point the UI at
// something else:
//   $env:VITE_API_TARGET = 'http://127.0.0.1:3001'; npm run dev
const apiTarget = process.env.VITE_API_TARGET ?? 'http://127.0.0.1:3101'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  html: {
    cspNonce: CSP_NONCE_PLACEHOLDER,
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiTarget,
      '/thumbnails': apiTarget,
      '/transcodes': apiTarget,
    },
  },
})
