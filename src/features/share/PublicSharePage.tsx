import { useCallback, useEffect, useState } from 'react'

import { Icon } from '../../ui/Icons'
import { Button } from '../../ui/Button'
import { Spinner } from '../../ui/Spinner'
import { useT } from '../../i18n'
import styles from './Share.module.css'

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
    <main className={styles.page}>
      <div className={styles.frame}>
        <header className={styles.head}>
          <span className={styles.kicker}>{t('home.kicker')}</span>
          <span className={styles.brand}>LocalReel</span>
        </header>

        {state.phase === 'loading' ? (
          <div className={styles.center}>
            <Spinner />
          </div>
        ) : state.phase === 'gone' ? (
          <div className={styles.notice}>
            <Icon name="alert" size={18} />
            <p>{t('share.gone')}</p>
          </div>
        ) : state.phase === 'error' ? (
          <div className={styles.notice}>
            <Icon name="alert" size={18} />
            <p>{t('share.error')}</p>
            <Button variant="secondary" icon="refresh" onClick={reload}>
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <>
            {mediaFailed ? (
              <div className={styles.notice}>
                <Icon name="alert" size={18} />
                <p>{t('share.playbackFailed')}</p>
                <Button variant="secondary" icon="refresh" onClick={reload}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : (
              <video
                className={styles.video}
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
            <div className={styles.meta}>
              <h1 className={styles.title}>
                {state.share.series_title && state.share.episode
                  ? `${state.share.series_title} · ${t('library.episode', { number: state.share.episode })}`
                  : state.share.title}
              </h1>
              <p className={styles.sub}>
                {state.share.width && state.share.height
                  ? `${state.share.width}×${state.share.height}`
                  : null}
                {state.share.expires_at
                  ? ` · ${t('share.expires', { date: new Date(state.share.expires_at * 1000).toLocaleDateString() })}`
                  : null}
              </p>
              {state.share.download ? (
                <a className={styles.download} href={state.share.download}>
                  <Icon name="download" size={14} />
                  {t('share.download')}
                </a>
              ) : null}
            </div>
          </>
        )}

        <footer className={styles.foot}>{t('share.footer')}</footer>
      </div>
    </main>
  )
}