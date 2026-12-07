import { useCallback, useEffect, useState } from 'react'

import { Icon } from '../../ui/Icons'
import { Button } from '../../ui/Button'
import { Spinner } from '../../ui/Spinner'
import { useT } from '../../i18n'

export interface PublicShare {
  title: string
  filename: string
  duration: number | null
  width: number | null
  height: number | null
  series_title: string | null
  episode: number | null
  allow_download: boolean
  expires_at: number | null
  stream: string
  /** Present only when the link allows saving the file. */
  download: string | null
}

type PageState =
  | { phase: 'loading' }
  | { phase: 'ready'; share: PublicShare }
  | { phase: 'gone' }
  | { phase: 'error' }

/**
 * The page behind a share link.
 *
 * Deliberately outside the signed-in application: no rail, no account menu and
 * no session calls. It talks to one endpoint and plays one file, which is the
 * whole promise of a link.
 *
 * A link is opened by people who cannot open the console, so every failure has
 * to explain itself here: a blank page with no way forward is the one outcome
 * this page cannot afford.
 */
export function PublicSharePage({ token }: { token: string }) {
  const t = useT()
  const [state, setState] = useState<PageState>({ phase: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [mediaFailed, setMediaFailed] = useState(false)

  const reload = useCallback(() => {
    setMediaFailed(false)
    setState({ phase: 'loading' })
    setAttempt(value => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    fetch(`/api/v1/share/${encodeURIComponent(token)}`, { headers: { Accept: 'application/json' } })
      .then(async response => {
        if (cancelled) return
        if (response.status === 404) {
          setState({ phase: 'gone' })
          return
        }
        if (!response.ok) {
          setState({ phase: 'error' })
          return
        }
        setState({ phase: 'ready', share: (await response.json()) as PublicShare })
      })
      .catch(() => {
        if (!cancelled) setState({ phase: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [token, attempt])

  return (
    <main className="grid min-h-dvh place-items-center bg-[color:var(--bg)] p-6 text-[color:var(--fg)] max-[40rem]:p-3">
      <div className="grid w-[min(64rem,100%)] gap-4">
        <header className="flex items-baseline gap-3">
          <span className="text-2xs font-semibold tracking-[0.14em] text-[color:var(--accent)] uppercase">{t('home.kicker')}</span>
          <span className="font-[family-name:var(--font-display)] text-lg tracking-[-0.02em]">LocalReel</span>
        </header>

        {state.phase === 'loading' ? (
          <div className="grid min-h-48 place-items-center">
            <Spinner />
          </div>
        ) : state.phase === 'gone' ? (
          <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-4 text-sm text-[color:var(--fg-muted)]">
            <Icon name="alert" size={18} />
            <p>{t('share.gone')}</p>
          </div>
        ) : state.phase === 'error' ? (
          <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-4 text-sm text-[color:var(--fg-muted)]">
            <Icon name="alert" size={18} />
            <p>{t('share.error')}</p>
            <Button variant="secondary" icon="refresh" onClick={reload}>
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <>
            {mediaFailed ? (
              <div className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] p-4 text-sm text-[color:var(--fg-muted)]">
                <Icon name="alert" size={18} />
                <p>{t('share.playbackFailed')}</p>
                <Button variant="secondary" icon="refresh" onClick={reload}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : (
              <video
                className="w-full max-h-[72dvh] rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--media-void)]"
                src={state.share.stream}
                controls
                playsInline
                webkit-playsinline="true"
                x5-playsinline="true"
                x5-video-player-type="h5"
                preload="metadata"
                controlsList={state.share.allow_download ? undefined : 'nodownload'}
                onError={() => setMediaFailed(true)}
              />
            )}
            <div className="grid gap-1">
              <h1 className="font-[family-name:var(--font-display)] text-xl leading-[var(--leading-tight)] font-medium max-[40rem]:text-lg">
                {state.share.series_title && state.share.episode
                  ? `${state.share.series_title} · ${t('library.episode', { number: state.share.episode })}`
                  : state.share.title}
              </h1>
              <p className="font-[family-name:var(--font-mono)] text-xs text-[color:var(--fg-muted)]">
                {state.share.width && state.share.height
                  ? `${state.share.width}×${state.share.height}`
                  : null}
                {state.share.expires_at
                  ? ` · ${t('share.expires', { date: new Date(state.share.expires_at * 1000).toLocaleDateString() })}`
                  : null}
              </p>
              {state.share.download ? (
                <a className="mt-2 inline-flex items-center gap-1 justify-self-start rounded-[var(--radius-pill)] border border-[color:var(--line-strong)] px-[0.7rem] py-[0.3rem] text-xs text-[color:var(--fg-muted)] hover:border-[color:var(--fg-faint)] hover:text-[color:var(--fg)]" href={state.share.download}>
                  <Icon name="download" size={14} />
                  {t('share.download')}
                </a>
              ) : null}
            </div>
          </>
        )}

        <footer className="text-2xs text-[color:var(--fg-faint)]">{t('share.footer')}</footer>
      </div>
    </main>
  )
}