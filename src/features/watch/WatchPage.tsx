import { desktop, useReturnPath } from '../../desktop/desktop'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type SyntheticEvent } from 'react'

import { navigate, Link } from '../../app/router'
import {
  fetchFeed,
  fetchMediaDetail,
  fetchPreviewVtt,
  fetchSeriesDetail,
  thumbnailUrl,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { Playback } from '../../data/types'
import { useSettings } from '../../app/settings'
import { landingPath, navAllowed, pageAllowsSection, useExperienceComposition } from '../experience/composition'
import { useT } from '../../i18n'
import { playbackErrorText } from '../../i18n/api-error'
import { formatDuration } from '../../lib/format'
import { parsePreviewVtt, cueAt, cueStyle, ratioOf } from '../../lib/preview'
import { episodeHeading } from '../../lib/text'
import { resumeTarget } from '../../lib/resume'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Menu, MenuItem, MenuLabel, MenuHint } from '../../ui/Menu'
import { Icon } from '../../ui/Icons'
import { Spinner } from '../../ui/Spinner'
import { usePlayback } from '../player/usePlayback'
import {
  loadPlayerPreferences,
  PLAYBACK_RATES,
  savePlayerPreferences,
} from '../player/preferences'
import { useSavedState } from '../player/useSavedState'
import { useProgressIndex } from '../library/useProgress'
import { useVideoElement } from '../player/useVideoElement'
import { ShareDialog } from '../share/ShareDialog'
import styles from './Watch.module.css'
import { WatchRail, type RailTab } from './WatchRail'

const NEXT_EPISODE_SECONDS = 5
const MISSING_SKIP_SECONDS = 3
const MAX_MISSING_SKIPS = 3

/** Absolute form of a server-relative stream URL, for an external player. */
function absoluteUrl(url: string): string {
  try {
    return new URL(url, window.location.href).href
  } catch {
    return url
  }
}

/** Consecutive skips, module-level so it survives the remount per episode. */
let missingSkips = 0

/** Share, like and favourite: the same three buttons in both layouts. */
function PlayerActions({
  saved,
  onShare,
  className,
}: {
  saved: ReturnType<typeof useSavedState>
  onShare: () => void
  className?: string
}) {
  const t = useT()
  const button = className ? `${styles.circleButton} ${className}` : styles.circleButton
  return (
    <>
      <button
        type="button"
        className={button}
        data-action="share"
        aria-label={t('share.action')}
        title={t('share.action')}
        onClick={onShare}
      >
        <Icon name="external" size={17} />
      </button>
      <button
        type="button"
        className={button}
        aria-pressed={saved.state?.liked ?? false}
        aria-label={t(saved.state?.liked ? 'player.liked' : 'player.like')}
        title={t(saved.state?.liked ? 'player.liked' : 'player.like')}
        onClick={saved.toggleLike}
      >
        <Icon name="heart" size={18} />
      </button>
      <button
        type="button"
        className={button}
        aria-pressed={saved.state?.favorite ?? false}
        aria-label={t(saved.state?.favorite ? 'player.favorited' : 'player.favorite')}
        title={t(saved.state?.favorite ? 'player.favorited' : 'player.favorite')}
        onClick={saved.toggleFavorite}
      >
        <Icon name="bookmark" size={18} />
      </button>
    </>
  )
}

export function WatchPage({ id }: { id: string }) {
  const mediaId = Number(id)
  const defaultBack = useReturnPath()
  const composition = useExperienceComposition()
  const canReels = navAllowed(composition?.routes, 'reels')
  const flow = composition?.mediaFlow
  const flowPlayer = flow?.watch
  const showMeta = flowPlayer ? flowPlayer.presentation === 'inline' : pageAllowsSection(composition, 'watch', 'meta')
  const showRail = !flowPlayer && pageAllowsSection(composition, 'watch', 'rail')
  const t = useT()
  const { settings } = useSettings()
  const accent = settings.accent
  const openWindow = (
    window as {
      localreelDesktop?: { openWindow?: (target: string) => Promise<boolean> }
    }
  ).localreelDesktop?.openWindow

  // The player is a dark surface — its <main> carries data-theme="dark" — but a
  // portalled menu or dialog renders on <body>, outside that scope. The rate
  // menu came out light on the dark player for exactly that reason. Carry the
  // theme up to the document while this screen is mounted, and put the app's own
  // theme back when it unmounts.
  useEffect(() => {
    const root = document.documentElement
    const theme = root.dataset.theme
    const rootAccent = root.dataset.accent
    root.dataset.theme = 'dark'
    root.dataset.accent = accent
    return () => {
      if (theme) root.dataset.theme = theme
      else delete root.dataset.theme
      if (rootAccent) root.dataset.accent = rootAccent
      else delete root.dataset.accent
    }
  }, [accent])

  const [prefs] = useState(() => loadPlayerPreferences())
  const [audio, setAudio] = useState<number | null>(null)
  const [resumeAt, setResumeAt] = useState<number | null>(null)
  const [muted, setMuted] = useState(prefs.watchMuted)
  const [volume, setVolume] = useState(prefs.watchVolume)
  const [rate, setRate] = useState(prefs.watchRate)
  const [episodesOpen, setEpisodesOpen] = useState(false)
  // The series rail is a desktop affordance. Its open state persists per
  // browser; narrow windows keep the existing bottom sheet for the list.
  const [railOpen, setRailOpen] = useState(() => {
    try {
      const preference = window.localStorage.getItem('localreel.watchRail')
      return preference === null ? !desktop : preference !== '0'
    } catch {
      return true
    }
  })
  const [railTab, setRailTab] = useState<RailTab>('episodes')

  useEffect(() => {
    try {
      window.localStorage.setItem('localreel.watchRail', railOpen ? '1' : '0')
    } catch {
      // Private mode or a locked-down storage: the rail still works for this page.
    }
  }, [railOpen])
  // Seconds until the next episode starts by itself; null when nothing pending.
  const [nextIn, setNextIn] = useState<number | null>(null)
  const [skippedMissing, setSkippedMissing] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [shareOpen, setShareOpen] = useState(false)
  const [hoverRatio, setHoverRatio] = useState<number | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const hideTimer = useRef<number | null>(null)
  const seeded = useRef(false)
  const frameRef = useRef<HTMLDivElement | null>(null)

  const playback = usePlayback(mediaId, {
    audio,
    format: prefs.playbackMode === 'compatible' ? 'compatible' : 'auto',
  })
  const saved = useSavedState(mediaId)
  const detail = useQuery(`detail:${mediaId}`, () => fetchMediaDetail(mediaId), { staleTime: 60_000 })
  const feed = useQuery('feed:200', () => fetchFeed(200), { staleTime: 30_000 })
  const previewText = useQuery(
    `preview:${mediaId}`,
    () => fetchPreviewVtt(mediaId).then(text => (text ? parsePreviewVtt(text) : null)),
    { staleTime: 300_000 },
  )
  const preview = previewText.data ?? null

  const savedPosition = saved.state?.position ?? 0
  const savedDuration = saved.state?.duration ?? detail.data?.duration ?? 0

  // Seed the first seek from the stored position, once.
  useEffect(() => {
    if (seeded.current) return
    if (!saved.state) return
    seeded.current = true
    setResumeAt(resumeTarget(saved.state.position, saved.state.duration || savedDuration))
  }, [saved.state, savedDuration])

  const feedItem = useMemo(
    () => feed.data?.items.find(item => item.id === mediaId),
    [feed.data, mediaId],
  )
  const nextId = flowPlayer ? null : feedItem?.next_id ?? null

  // The episode list belongs to the series, not to the item, so it is fetched
  // from the same endpoint the show page uses and only when there is a series.
  const seriesId = detail.data?.series_id ?? null
  const destination = (target: 'detail' | 'start') => target === 'detail' && seriesId
    ? '/show/' + encodeURIComponent(seriesId) : landingPath(flow?.start)
  const back = flowPlayer ? destination(flowPlayer.back) : defaultBack
  const endPath = flowPlayer ? destination(flowPlayer.ended) : null
  const series = useQuery(
    `series:${seriesId}`,
    () => fetchSeriesDetail(seriesId as string),
    { enabled: seriesId != null, staleTime: 60_000 },
  )
  const episodes = series.data?.episodes ?? []
  const episodeIndex = episodes.findIndex(entry => entry.id === mediaId)
  const progressIndex = useProgressIndex()

  const goNext = useCallback(() => {
    setNextIn(null)
    if (nextId) navigate(`/watch/${nextId}${desktop ? location.search : ''}`)
  }, [nextId])

  const onEnded = useCallback(() => {
    if (endPath) navigate(endPath, { replace: true })
    else if (nextId && prefs.autoNext) setNextIn(NEXT_EPISODE_SECONDS)
  }, [endPath, nextId, prefs.autoNext])

  useEffect(() => {
    if (nextIn == null) return
    if (nextIn <= 0) {
      goNext()
      return
    }
    const timer = window.setTimeout(
      () => setNextIn(value => (value == null ? null : value - 1)),
      1000,
    )
    return () => window.clearTimeout(timer)
  }, [goNext, nextIn])

  // A file that is gone from disk should not stop a binge: skip it once, say
  // so, and stop after a few in a row so a whole broken folder does not scroll
  // past unnoticed.
  useEffect(() => {
    if (playback.error?.code !== 'media_missing' || !nextId) return
    if (missingSkips >= MAX_MISSING_SKIPS) return
    missingSkips += 1
    setSkippedMissing(true)
    setNextIn(MISSING_SKIP_SECONDS)
  }, [playback.error?.code, nextId])

  useEffect(() => {
    if (playback.status === 'ready') missingSkips = 0
  }, [playback.status])


  // Keep the last playable source while a new one prepares (an audio switch, a
  // retry, an HLS repackage). Dropping it unmounted the <video>, which blanked
  // the player to a spinner and lost the position for a moment.
  const [lastReady, setLastReady] = useState<Playback | null>(null)
  useEffect(() => {
    if (playback.status === 'ready' && playback.playback) setLastReady(playback.playback)
    if (playback.status === 'failed') setLastReady(null)
  }, [playback.playback, playback.status])
  const source = playback.status === 'ready' ? playback.playback : lastReady

  // A media error the element reports after it started (a dropped connection, a
  // codec the decoder refuses mid-file) is not visible to the playback poller.
  // It is caught twice: the hook watches the element, and this flag watches the
  // element React owns, so the error panel cannot be lost to a handler that was
  // re-attached a moment earlier.
  const [runtimeFailed, setRuntimeFailed] = useState(false)

  const video = useVideoElement({
    playback: source,
    startAt: resumeAt,
    muted,
    volume,
    keepAwake: prefs.keepAwake,
    preferHlsJs: playback.hlsForced,
    onProgress: (position, duration) => {
      if (position > 0) saved.save({ position, duration })
    },
    onFlush: (position, duration) => saved.flush(position, duration),
    onEnded,
  })

  // Speed is a preference, applied whenever a new source becomes playable.
  useEffect(() => {
    if (playback.status === 'ready') video.setRate(rate)
  }, [playback.status, rate, video])

  // Playing again after an error clears the flag, so a retry that works does not
  // leave the panel on top of the picture.
  useEffect(() => {
    if (video.state.playing) setRuntimeFailed(false)
  }, [video.state.playing])

  const ready = Boolean(source?.url) && playback.status !== 'failed'
  const failed = playback.status === 'failed' || video.state.failed || runtimeFailed
  const preparing = playback.status === 'preparing'
  const externalUrl = source?.url ? absoluteUrl(source.url) : null

  // A direct stream the browser refuses gets one retry as an HLS package. Only
  // the element knows it failed, so this bridges that state to the hook; an
  // HLS source that fails again is left alone (the button is still there), and
  // the ref keeps a server that answers with a direct URL again from looping.
  const autoSwitched = useRef(false)
  const { status: playbackStatus, hls: playbackHls, switchToHls } = playback
  useEffect(() => {
    if (autoSwitched.current) return
    if (!prefs.autoFallback || !video.state.failed) return
    if (playbackStatus !== 'ready' || playbackHls) return
    autoSwitched.current = true
    switchToHls()
  }, [prefs.autoFallback, video.state.failed, playbackStatus, playbackHls, switchToHls])

  // The auto-hide timer outlives the render that started it, so it must not read
  // `playing` from that render's closure: pausing within the 3.2 s window used to
  // hide the controls anyway, leaving a paused player with no controls on screen.
  const playingRef = useRef(false)
  playingRef.current = video.state.playing

  const showControls = () => {
    setControlsVisible(true)
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => {
      if (!playingRef.current) return
      setControlsVisible(false)
    }, 3200)
  }

  useEffect(() => () => {
    if (hideTimer.current) window.clearTimeout(hideTimer.current)
  }, [])

  // Keyboard: the surface is a player, so the usual shortcuts apply.
  //
  // The handler reads through a ref and the listener is registered once. It used
  // to have no dependency list, which removed and re-added a window listener on
  // every render — and this component renders several times a second while a
  // video plays.
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {})
  keyHandler.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
    if (document.querySelector('[aria-modal="true"]')) return
    if (desktop && event.key === 'Escape' && !document.fullscreenElement && !document.querySelector('[role="menu"]')) {
      navigate(back)
      return
    }
    if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="slider"], [role="menu"]')) return
    if (event.key === ' ' || event.key === 'k') {
      event.preventDefault()
      video.toggle()
      showControls()
    } else if (event.key === 'ArrowRight') {
      video.seek(video.state.currentTime + 10)
    } else if (event.key === 'ArrowLeft') {
      video.seek(video.state.currentTime - 10)
    } else if (event.key === 'm') {
      setMuted(value => !value)
    } else if (event.key === 'f') {
      video.toggleFullscreen()
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keyHandler.current(event)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const chooseAudio = (trackId: number | null) => {
    const current = video.videoRef.current?.currentTime
    if (current && current > 1) setResumeAt(current)
    setAudio(trackId)
  }

  const duration = video.state.duration || savedDuration || detail.data?.duration || 0
  // Once the element reports a duration, its clock is the truth — including 0,
  // which is what "seeked back to the start" means. Falling back to the saved
  // position after that showed the old resume point on the bar.
  const position = video.state.duration > 0 ? video.state.currentTime : savedPosition
  const ratio = duration > 0 ? Math.min(1, position / duration) : 0
  const bufferedRatio = duration > 0 ? Math.min(1, video.state.buffered / duration) : 0

  const heading =
    detail.data?.metadata?.title ??
    (detail.data ? episodeHeading(detail.data, t) : `#${mediaId}`)

  const openRailSheet = (tab: RailTab) => {
    setRailTab(tab)
    setEpisodesOpen(true)
  }

  const onBarPointer = (event: React.PointerEvent<HTMLDivElement>) => {    const rect = event.currentTarget.getBoundingClientRect()
    const value = ratioOf(event.clientX, rect.left, rect.width)
    if (duration <= 0) return
    video.seek(value * duration)
  }

  return (
    <main className={styles.stage} data-theme="dark" data-accent={accent}>
      <header className={styles.top} data-hidden={!controlsVisible && video.state.playing}>
        {/* The visible text names the link; a second, different `aria-label`
            made the accessible name disagree with what is on screen. */}
        <Link to={back} className={styles.backButton}>
          <Icon name="chevron-left" size={16} />
          {t(desktop || flowPlayer ? 'common.back' : 'reels.backToLibrary')}
        </Link>
        {desktop && <strong className={styles.windowTitle}>{heading}</strong>}
        <div className={styles.topSpacer} />
        {/* Narrow windows float these over the picture; a wide one puts them in
            the side column, where they line up with the title. */}
        <div className={styles.topActions}>
          {openWindow ? (
            <button
              type="button"
              className={styles.railToggle}
              aria-label={t('player.openWindow')}
              title={t('player.openWindow')}
              onClick={async () => {
                const player = document.querySelector('main video')
                if (await openWindow(`${window.location.pathname}${window.location.search}`)) {
                  if (player instanceof HTMLVideoElement) player.pause()
                }
              }}
            >
              <Icon name="external" size={18} />
            </button>
          ) : null}
          {showRail && (
            <button
              type="button"
              className={styles.railToggle}
              aria-pressed={railOpen}
              aria-label={t(railOpen ? 'rail.close' : 'rail.open')}
              title={t(railOpen ? 'rail.close' : 'rail.open')}
              onClick={() => setRailOpen(open => !open)}
            >
              <Icon name="list" size={18} />
            </button>
          )}
          <PlayerActions
            saved={saved}
            onShare={() => setShareOpen(true)}
            className={styles.circleButton}
          />
        </div>
      </header>

      <div className={railOpen && showRail ? `${styles.watchBody} ${styles.watchBodyRail}` : styles.watchBody}>
        <div className={styles.mainColumn}>
      <div
        ref={frameRef}
        data-presentation={flowPlayer?.presentation}
        style={flowPlayer?.presentation === 'fullscreen' ? {
          margin: 0, border: 0, borderRadius: 0, height: '100dvh', maxHeight: 'none',
        } : undefined}
        className={!ready || failed ? `${styles.frame} ${styles.frameStatus}` : styles.frame}
        onPointerMove={showControls}
        onPointerLeave={() => setHoverRatio(null)}
      >
        {ready ? (
          <video
            ref={video.attachVideo}
            className={styles.video}
            style={flowPlayer?.presentation === 'fullscreen' ? { maxHeight: '100dvh', height: '100dvh' } : undefined}
            poster={detail.data ? (thumbnailUrl(detail.data) ?? undefined) : undefined}
            playsInline
            webkit-playsinline="true"
            x5-playsinline="true"
            x5-video-player-type="h5-page"
            x5-video-player-fullscreen="false"
            autoPlay
            onPlaying={desktop ? showControls : undefined}
            onPause={desktop ? showControls : undefined}
            onClick={() => {
              video.toggle()
              showControls()
            }}
            onDoubleClick={video.toggleFullscreen}
            onError={(event: SyntheticEvent<HTMLVideoElement>) => {
              // Detaching a source (navigation, episode switch) also fires
              // `error`; only a failure on a real source is the user's problem.
              if (event.currentTarget.getAttribute('src')) setRuntimeFailed(true)
            }}
          />
        ) : null}

        {!ready || failed ? (
          <div className={styles.status} role="status">
            {failed ? (
              <>
                <p className={styles.statusTitle}>
                  {playback.error?.message === 'busy' ? t('player.error.busy') : t('player.failed')}
                </p>
                {playback.error && playback.error.message !== 'busy' ? (
                  <p className={styles.statusBody}>
                    {playbackErrorText(playback.playback, t)}
                  </p>
                ) : null}
                {playback.error?.detail ? (
                  <details className={styles.details}>
                    <summary>{t('common.details')}</summary>
                    <pre>{playback.error.detail}</pre>
                  </details>
                ) : null}
                {playback.needsAuthorization ? (
                  <p className={styles.statusBody}>{t('player.authorizeOriginalHint')}</p>
                ) : null}
                <div className={styles.statusActions}>
                  {playback.needsAuthorization ? (
                    <Button variant="secondary" icon="play" onClick={playback.authorizeOriginal}>
                      {t('player.authorizeOriginal')}
                    </Button>
                  ) : null}
                  <Button variant="secondary" icon="refresh" onClick={playback.retry}>
                    {t('player.retry')}
                  </Button>
                  {!playback.hls ? (
                    <Button variant="ghost" icon="film" onClick={playback.switchToHls}>
                      {t('player.compatible')}
                    </Button>
                  ) : null}
                  {externalUrl ? (
                    <Button
                      variant="ghost"
                      icon="external"
                      onClick={() =>
                        window.open(externalUrl, '_blank', 'noopener,noreferrer')
                      }
                    >
                      {t('player.openExternal')}
                    </Button>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <Spinner large />
                <p className={styles.statusBody}>
                  {preparing && playback.playback?.message === 'waiting for a transcode slot'
                    ? t('player.queued')
                    : t('player.preparing')}
                </p>
                {audio != null ? <p className={styles.sub}>{t('player.audioHint')}</p> : null}
                {/* The one-shot compatible fallback replaces the error with a
                    spinner while it repackages. Keep a way out on screen: a
                    failed element must always leave the user an action. */}
                {autoSwitched.current ? (
                  <div className={styles.statusActions}>
                    <Button variant="ghost" icon="refresh" onClick={playback.retry}>
                      {t('player.retry')}
                    </Button>
                    {externalUrl ? (
                      <Button
                        variant="ghost"
                        icon="external"
                        onClick={() =>
                          window.open(
                            externalUrl,
                            '_blank',
                            'noopener,noreferrer',
                          )
                        }
                      >
                        {t('player.openExternal')}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {nextIn != null ? (
          <div className={styles.nextOverlay} role="status">
            {skippedMissing ? (
              <p className={styles.nextNote}>{t('player.skippedMissing')}</p>
            ) : null}
            <p className={styles.nextTitle}>{t('player.nextIn', { seconds: nextIn })}</p>
            <div className={styles.nextActions}>
              <Button variant="primary" icon="play" onClick={goNext}>
                {t('player.playNextNow')}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setNextIn(null)
                  setSkippedMissing(false)
                }}
              >
                {t('player.cancelNext')}
              </Button>
            </div>
          </div>
        ) : null}

        {ready ? (
          <div
            className={controlsVisible ? styles.controls : `${styles.controls} ${styles.controlsHidden}`}
          >
            <div className={styles.row}>
              {(flowPlayer?.controls ?? ['toggle']).map(control => control === 'toggle' ? (
              <button
                key={control}
                type="button"
                className={styles.controlButton}
                onClick={video.toggle}
                aria-label={t(video.state.playing ? 'player.pause' : 'player.play')}
              >
                <Icon name={video.state.playing ? 'pause' : 'play'} size={20} />
              </button>
              ) : (
                <button key={control} type="button" className={styles.controlButton}
                  onClick={() => video.seek(Math.max(0, Math.min(duration, position + (control === 'rewind' ? -10 : 10))))}>
                  {control === 'rewind' ? '−10' : '+10'}
                </button>
              ))}
              <span className={styles.time}>
                {formatDuration(position)} / {formatDuration(duration)}
              </span>
              <span className={styles.grow} />

              {!flowPlayer && episodes.length > 1 ? (
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => openRailSheet('episodes')}
                >
                  {t('player.episodes')} {episodeIndex + 1}/{episodes.length}
                </button>
              ) : null}

              <Menu
                label={t('player.rate')}
                icon="clock"
                className={styles.controlButton}
                align="right"
                side="top"
              >
                <MenuLabel>{t('player.rate')}</MenuLabel>
                {PLAYBACK_RATES.map(value => (
                  <MenuItem
                    key={value}
                    checked={Math.abs(rate - value) < 0.01}
                    onClick={() => {
                      setRate(value)
                      savePlayerPreferences({ watchRate: value })
                      video.setRate(value)
                    }}
                  >
                    {value}×
                  </MenuItem>
                ))}
              </Menu>

              <Menu
                label={t('player.audio')}
                icon="list"
                className={`${styles.controlButton} ${styles.narrowHidden}`}
                align="right"
              >
                <MenuLabel>{t('player.audio')}</MenuLabel>
                <MenuItem checked={audio == null} onClick={() => chooseAudio(null)}>
                  {t('player.audioDefault')}
                </MenuItem>
                {playback.tracks.map(track => (
                  <MenuItem
                    key={track.id}
                    checked={audio === track.id}
                    onClick={() => chooseAudio(track.id)}
                  >
                    {[track.language, track.title].filter(Boolean).join(' · ') || `#${track.id}`}
                  </MenuItem>
                ))}
                <MenuHint>{t('player.audioHint')}</MenuHint>
              </Menu>

              <button
                type="button"
                className={`${styles.textButton} ${styles.narrowHidden}`}
                aria-pressed={playback.hls}
                disabled={playback.hls}
                onClick={playback.switchToHls}
                title={t('player.hlsHint')}
              >
                {t(playback.hls ? 'player.hlsActive' : 'player.hls')}
              </button>

              <button
                type="button"
                className={`${styles.textButton} ${styles.narrowHidden}`}
                disabled
                title={t('player.subtitlesSoon')}
              >
                {t('player.subtitles')}
              </button>

              <div className={styles.volumeGroup}>
                <button
                  type="button"
                  className={styles.controlButton}
                  onClick={() => {
                    setMuted(value => {
                      savePlayerPreferences({ watchMuted: !value })
                      return !value
                    })
                  }}
                  aria-label={t(muted ? 'player.unmute' : 'player.mute')}
                >
                  <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={18} />
                </button>
                <input
                  type="range"
                  className={styles.volumeSlider}
                  style={{ '--level': `${(muted ? 0 : volume) * 100}%` } as CSSProperties}
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  aria-label={t('player.volume')}
                  onChange={event => {
                    const next = Number(event.currentTarget.value)
                    setVolume(next)
                    if (next > 0 && muted) setMuted(false)
                    savePlayerPreferences({
                      watchVolume: next,
                      ...(next > 0 && muted ? { watchMuted: false } : {}),
                    })
                  }}
                />
              </div>
              <button
                type="button"
                className={styles.controlButton}
                onClick={video.toggleFullscreen}
                aria-label={t(video.fullscreen ? 'player.exitFullscreen' : 'player.fullscreen')}
              >
                <Icon name={video.fullscreen ? 'collapse' : 'expand'} size={18} />
              </button>
              {nextId ? (
                <button
                  type="button"
                  className={styles.controlButton}
                  onClick={goNext}
                  aria-label={t('player.next')}
                  title={t('player.next')}
                >
                  <Icon name="chevron-right" size={20} />
                </button>
              ) : null}
            </div>

            <div
              className={styles.bar}
              data-scrubbing={scrubbing}
              role="slider"
              tabIndex={0}
              aria-label={t('player.progress')}
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(position)}
              aria-valuetext={`${formatDuration(position)} / ${formatDuration(duration)}`}
              onPointerMove={event => {
                const rect = event.currentTarget.getBoundingClientRect()
                setHoverRatio(ratioOf(event.clientX, rect.left, rect.width))
              }}
              onPointerDown={event => {
                event.currentTarget.setPointerCapture(event.pointerId)
                setScrubbing(true)
                onBarPointer(event)
              }}
              onPointerMoveCapture={event => {
                if (!scrubbing) return
                onBarPointer(event)
              }}
              onPointerUp={() => setScrubbing(false)}
              onPointerLeave={() => setHoverRatio(null)}
              onKeyDown={event => {
                if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
                event.preventDefault()
                event.stopPropagation()
                if (event.key === 'ArrowRight') video.seek(position + 5)
                if (event.key === 'ArrowLeft') video.seek(position - 5)
                if (event.key === 'Home') video.seek(0)
                if (event.key === 'End') video.seek(duration)
              }}
            >
              <div className={styles.barTrack}>
                <div className={styles.barBuffered} style={{ width: `${bufferedRatio * 100}%` }} />
                <div className={styles.barFill} style={{ width: `${ratio * 100}%` }} />
              </div>
              <span className={styles.barThumb} style={{ left: `${ratio * 100}%` }} aria-hidden="true" />
            </div>

            {preview && hoverRatio != null && duration > 0
              ? (() => {
                  const cue = cueAt(preview, hoverRatio * duration)
                  if (!cue) return null
                  return (
                    <div
                      className={styles.preview}
                      style={{ left: `${Math.min(Math.max(hoverRatio, 0.05), 0.95) * 100}%` }}
                      aria-hidden="true"
                    >
                      <div className={styles.previewImage} style={cueStyle(preview, cue)} />
                      <p className={styles.previewTime}>{formatDuration(hoverRatio * duration)}</p>
                    </div>
                  )
                })()
              : null}
          </div>
        ) : null}
      </div>

      {showMeta && <section className={styles.meta}>
        <div className={styles.metaHead}>
          <h1 className={styles.title}>{heading}</h1>
          <div className={styles.sideActions}>
            <PlayerActions saved={saved} onShare={() => setShareOpen(true)} />
          </div>
        </div>

        <div className={styles.mobileRail}>
          <button type="button" onClick={() => openRailSheet('episodes')}>
            {t('rail.episodes')}
            {episodes.length > 1 ? ` ${episodeIndex + 1}/${episodes.length}` : ''}
          </button>
          <button type="button" onClick={() => openRailSheet('details')}>
            {t('rail.details')}
          </button>
          <button type="button" onClick={() => openRailSheet('categories')}>
            {t('rail.categories')}
          </button>
        </div>
        <p className={styles.sub}>
          {[
            detail.data?.video_codec,
            detail.data?.width && detail.data?.height
              ? `${detail.data.width}×${detail.data.height}`
              : null,
            formatDuration(duration),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {detail.data?.metadata?.overview ? (
          <p className={styles.overview}>{detail.data.metadata.overview}</p>
        ) : null}

        <div className={styles.metaActions}>
          {nextId ? (
            <Button variant="primary" iconAfter="chevron-right" onClick={goNext}>
              {t('player.next')}
            </Button>
          ) : (
            // Not an action: a disabled button reads as a broken control. Say it
            // as what it is — there is nothing after this one.
            <span className={styles.noNext}>{t('player.noNext')}</span>
          )}
          {canReels && (
            <Link to={desktop ? '/reels?from=' + encodeURIComponent(back) : '/reels'}>
              <Button variant="secondary" icon="reels">
                {t('home.reelsCta')}
              </Button>
            </Link>
          )}
        </div>
      </section>}
        </div>

        {railOpen && showRail ? (
          <aside className={styles.rail} aria-label={t('rail.title')}>
            <WatchRail
              series={series.data?.series ?? null}
              episodes={episodes}
              currentId={mediaId}
              detail={detail.data ?? null}
              progress={progressIndex}
              tab={railTab}
              onTab={setRailTab}
              onClose={() => setRailOpen(false)}
              onSelectEpisode={id => {
                if (id !== mediaId) navigate(`/watch/${id}${desktop ? location.search : ''}`)
              }}
            />
          </aside>
        ) : null}
      </div>

      {showRail && <Dialog
        open={episodesOpen}
        title={t('rail.title')}
        description={
          series.data ? t('player.episodesOf', { title: series.data.series.title }) : undefined
        }
        onClose={() => setEpisodesOpen(false)}
        placement="bottom"
        closeLabel={t('common.close')}
      >
        <WatchRail
          embedded
          series={series.data?.series ?? null}
          episodes={episodes}
          currentId={mediaId}
          detail={detail.data ?? null}
          progress={progressIndex}
          tab={railTab}
          onTab={setRailTab}
          onClose={() => setEpisodesOpen(false)}
          onSelectEpisode={id => {
            setEpisodesOpen(false)
            if (id !== mediaId) navigate(`/watch/${id}${desktop ? location.search : ''}`)
          }}
        />
      </Dialog>}

      <ShareDialog
        mediaId={mediaId}
        open={shareOpen}
        onClose={() => setShareOpen(false)}
      />
    </main>
  )
}
