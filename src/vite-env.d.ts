/// <reference types="vite/client" />

import 'react'

/**
 * Video attributes understood by Tencent's X5 kernel (QQ browser, WeChat).
 *
 * React has no typings for them because they are vendor extensions; the
 * `playsinline` family keeps playback in the page instead of handing the media
 * URL to the browser's own player.
 */
declare module 'react' {
  interface VideoHTMLAttributes<_T> {
    'webkit-playsinline'?: string
    'x5-playsinline'?: string
    'x5-video-player-type'?: string
    'x5-video-player-fullscreen'?: string
  }
}
