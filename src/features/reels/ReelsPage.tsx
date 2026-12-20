import { ChevronDown, ChevronUp } from 'lucide-react'
import { desktop, useReturnPath } from '../../desktop/desktop'
import { navAllowed, pageAllowsSection, useExperienceComposition } from '../experience/composition'
import { useSelectionFeed } from '../../desktop/useSelectionFeed'
import { navigate } from '../../app/router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Link } from '../../app/router'
import { fetchFeed, thumbnailUrlOf } from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { FeedItem } from '../../data/types'
import { useSettings } from '../../app/settings'
import { useT } from '../../i18n'
import { playbackErrorText } from '../../i18n/api-error'
import { formatDuration, watchedPercent } from '../../lib/format'
import { inSpeedZone, isLandscape, objectFitForFeedItem } from '../../lib/feed'
import { episodeHeading } from '../../lib/text'
import { resumeTarget } from '../../lib/resume'
import { Icon } from '../../ui/Icons'
import { Spinner } from '../../ui/Spinner'
import { usePlayback } from '../player/usePlayback'
import { loadPlayerPreferences, savePlayerPreferences } from '../player/preferences'
import { useSavedState } from '../player/useSavedState'
import { useVideoElement } from '../player/useVideoElement'
import styles from './Reels.module.css'

const EMPTY_ITEMS: FeedItem[] = []
const PRELOAD_DISTANCE = 1
const SPEED_STEPS = [2, 3]
/** How far a held press must travel to change gear. */
const SPEED_DRAG_PX = 48

const LONG_PRESS_MS = 480
const DOUBLE_TAP_MS = 300
const TAP_SLOP_PX = 12

/**
 * The vertical feed.
 *
 * One card per slide, but only the active slide and its immediate neighbours
 * mount a `<video>` (each one asks the server how to play, so mounting all of
 * them would fire hundreds of prepare requests). Scrolling itself is native
 * CSS scroll-snap; the gestures below only cover tap, double tap and hold.
 */
export function ReelsPage() {
  const t = useT()
  const back = useReturnPath()
  const composition = useExperienceComposition()
  const canLibrary = navAllowed(composition?.routes, 'library')
  const reelsFeed = pageAllowsSection(composition, 'reels', 'feed')
  const reelsNavigation = pageAllowsSection(composition, 'reels', 'navigation')
  const backLabel = t(desktop || !canLibrary ? 'common.back' : 'reels.backToLibrary')
  const { settings } = useSettings()
  const accent = settings.accent
  const scroller = useRef<HTMLDivElement | null>(null)
  const [active, setActive] = useState(0)
  const [prefs] = useState(() => loadPlayerPreferences())
  const [muted, setMutedState] = useState(prefs.feedMuted)
  // Choosing a mute state is a decision the feed should remember.
  const setMuted = useCallback((next: boolean) => {
    savePlayerPreferences({ feedMuted: next })
    setMutedState(next)
  }, [])
  const [ended, setEnded] = useState(false)
  const { scoped, items: selected, page, done } = useSelectionFeed(active)
  const feed = useQuery(scoped ? null : 'feed:200', () => fetchFeed(200), { staleTime: 30_000 })
  const items = scoped ? selected : feed.data?.items ?? EMPTY_ITEMS

  useEffect(() => {
    const element = scroller.current
    if (!element) return
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const index = Math.round(element.scrollTop / Math.max(1, element.clientHeight))
        setActive(Math.max(0, Math.min(items.length - 1, index)))
      })
    }
    element.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      element.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [items.length])

  const goTo = useCallback((index: number) => {
    const element = scroller.current
    if (!element) return
    element.scrollTo({ top: index * element.clientHeight, behavior: document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [])

  const advance = useCallback(
    (currentIndex: number) => {
      const item = items[currentIndex]
      if (!item) return false
      if (scoped && currentIndex + 1 < items.length) {
        goTo(currentIndex + 1)
        return true
      }
      if (item.next_id == null) return false
      const nextIndex = items.findIndex(entry => entry.id === item.next_id)
      if (nextIndex < 0) return false
      goTo(nextIndex)
      return true
    },
    [goTo, items, scoped],
  )

  useEffect(() => {
    if (!desktop) return
    const keys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || document.fullscreenElement) return
      if (document.querySelector('[aria-modal="true"]')) return
      if (event.key === 'Escape') navigate(back)
      if (event.key === ' ' && !(event.target as HTMLElement)?.closest('button, input, a, [role="slider"]')) {
        event.preventDefault()
        const player = scroller.current?.children[active]?.querySelector('video')
        if (player?.paused) void player.play().catch(() => {})
        else player?.pause()
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        goTo(Math.max(0, Math.min(items.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1))))
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [back, goTo, active, items.length])
  const error = scoped ? page.error : feed.error
  if (scoped ? !items.length && !error && !done : feed.loading && !feed.data) {
    return (
      <div className={styles.empty} data-theme="dark" data-accent={accent}>
        <Spinner large />
        <p>{t('common.loading')}</p>
      </div>
    )
  }

  if (error && !items.length) {
    return (
      <div className={styles.empty} data-theme="dark" data-accent={accent}>
        {desktop && reelsNavigation && <Link to={back} className={styles.back}>{backLabel}</Link>}
        <p className={styles.emptyTitle}>{t('reels.error')}</p>
        <p>{error instanceof Error ? error.message : String(error)}</p>
        <button type="button" className={styles.back} onClick={() => scoped ? page.reload() : feed.reload()}>
          {t('common.retry')}
        </button>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className={styles.empty} data-theme="dark" data-accent={accent}>
        <p className={styles.emptyTitle}>{t('reels.empty.title')}</p>
        <p>{t('reels.empty.body')}</p>
        {reelsNavigation && (
          <Link to={back} className={styles.back}>
            {backLabel}
          </Link>
        )}
      </div>
    )
  }

  return (
    // The feed is always dark; pin the palette so the controls are not painted
    // with a light theme's near-black `--fg` on top of black picture.
    <main data-theme="dark" data-accent={accent}>
      {reelsNavigation && <div className={styles.top}>
        <Link to={back} className={styles.back}>
          <Icon name="chevron-left" size={15} />
          {backLabel}
        </Link>
        <button
          type="button"
          className={styles.back}
          onClick={() => setMuted(!muted)}
          aria-pressed={muted}
          aria-label={t(muted ? 'player.unmute' : 'player.mute')}
        >
          <Icon name={muted ? 'mute' : 'volume'} size={16} />
        </button>
      </div>}

      {desktop && reelsNavigation && <div className={styles.paging}>
        <button aria-label={settings.lang === 'zh' ? '上一个视频' : 'Previous video'} disabled={!active} onClick={() => goTo(active - 1)}><ChevronUp size={20}/></button>
        <span>{active + 1} / {items.length}</span>
        <button aria-label={settings.lang === 'zh' ? '下一个视频' : 'Next video'} disabled={active + 1 >= items.length} onClick={() => goTo(active + 1)}><ChevronDown size={20}/></button>
        {scoped && !!error && <button onClick={() => page.reload()}>{t('common.retry')}</button>}
      </div>}
      {reelsFeed && <div className={styles.feed} ref={scroller}>
        {items.map((item, index) => {
          const near = Math.abs(index - active) <= PRELOAD_DISTANCE
          return near ? (
            <ReelCard
              key={item.id}
              item={item}
              index={index}
              active={index === active}
              muted={muted}
              compatible={prefs.playbackMode === 'compatible'}
              keepAwake={prefs.keepAwake}
              onMute={setMuted}
              onEnded={() => {
                if (!advance(index)) setEnded(true)
              }}
              onEndedReset={() => setEnded(false)}
              ended={ended && index === active}
            />
          ) : (
            <div key={item.id} className={styles.slide}>
              <Poster item={item} />
            </div>
          )
        })}
      </div>}
    </main>
  )
}

function Poster({ item }: { item: FeedItem }) {
  const poster = thumbnailUrlOf(item.thumbnail_path)
  return poster ? (
    <div className={styles.poster}>
      <img src={poster} alt="" loading="lazy" />
    </div>
  ) : null
}

function ReelCard({
  item,
  index: _index,
  active,
  muted,
  compatible,
  keepAwake,
  onMute,
  onEnded,
  onEndedReset,
  ended,
}: {
  item: FeedItem
  index: number
  active: boolean
  muted: boolean
  compatible: boolean
  keepAwake: boolean
  onMute: (muted: boolean) => void
  onEnded: () => void
  onEndedReset: () => void
  ended: boolean
}) {
  const t = useT()
  const saved = useSavedState(item.id)
  const playback = usePlayback(item.id, {
    format: compatible ? 'compatible' : 'auto',
  })
  const [speed, setSpeed] = useState(false)
  const [burst, setBurst] = useState(0)
  const [scrubbing, setScrubbing] = useState(false)
  const slideRef = useRef<HTMLElement | null>(null)
  const hasPlayed = useRef(false)

  const startAt = desktop && saved.state
    ? resumeTarget(saved.state.position, saved.state.duration || item.duration)
    : resumeTarget(item.position, item.duration)
  const ready = playback.status === 'ready' && Boolean(playback.playback?.url) && (!desktop || !saved.loading)

  const video = useVideoElement({
    playback: ready ? playback.playback : null,
    startAt,
    muted,
    keepAwake,
    preferHlsJs: playback.hlsForced,
    onProgress: (position, duration) => { if (active || !desktop) saved.save({ position, duration }) },
    onFlush: (position, duration) => { if (!desktop || hasPlayed.current) saved.flush(position, duration) },
    onEnded,
  })

  // Only the active slide plays; the neighbours stay paused and ready.
  useEffect(() => {
    if (!ready) return
    if (active) video.play()
    else video.pause()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ready])

  useEffect(() => {
    onEndedReset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  const [rate, setRate] = useState(1)
  const applyRate = (next: number) => {
    video.setRate(next)
    setRate(next)
    setSpeed(next > 1)
  }

  const press = useRef<{ x: number; y: number; long: boolean } | null>(null)
  const longTimer = useRef<number | null>(null)
  const tapTimer = useRef<number | null>(null)
  const lastTap = useRef(0)

  const clearLong = () => {
    if (longTimer.current) window.clearTimeout(longTimer.current)
    longTimer.current = null
  }

  // A pending single-tap must not survive the card: after scrolling away it used
  // to pause a video that is no longer on screen.
  useEffect(
    () => () => {
      if (longTimer.current) window.clearTimeout(longTimer.current)
      if (tapTimer.current) window.clearTimeout(tapTimer.current)
    },
    [],
  )

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    press.current = { x: event.clientX, y: event.clientY, long: false }
    const rect = event.currentTarget.getBoundingClientRect()
    if (inSpeedZone(event.clientX, rect)) {
      longTimer.current = window.setTimeout(() => {
        if (!press.current) return
        press.current.long = true
        applyRate(SPEED_STEPS[0])
      }, LONG_PRESS_MS)
    }
  }

  // While the hold is live, dragging right speeds up and dragging left slows
  // down: the same row of gears Douyin and Hongguo put under the thumb, without
  // a menu for something that lasts two seconds.
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!press.current) return
    if (press.current.long) {
      const dx = event.clientX - press.current.x
      const step = dx > SPEED_DRAG_PX ? 1 : dx < -SPEED_DRAG_PX ? -1 : 0
      const next = SPEED_STEPS[Math.min(SPEED_STEPS.length - 1, Math.max(0, 1 + step))]
      applyRate(next)
      return
    }
    if (
      Math.abs(event.clientX - press.current.x) > TAP_SLOP_PX ||
      Math.abs(event.clientY - press.current.y) > TAP_SLOP_PX
    ) {
      clearLong()
    }
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    clearLong()
    const started = press.current
    press.current = null
    if (!started) return
    if (started.long) {
      applyRate(1)
      return
    }
    if (
      Math.abs(event.clientX - started.x) > TAP_SLOP_PX ||
      Math.abs(event.clientY - started.y) > TAP_SLOP_PX
    ) {
      return
    }

    const now = Date.now()
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0
      if (tapTimer.current) {
        window.clearTimeout(tapTimer.current)
        tapTimer.current = null
      }
      saved.toggleLike()
      setBurst(value => value + 1)
      return
    }
    lastTap.current = now
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = null
      if (lastTap.current === now) video.toggle()
    }, 260)
  }

  const duration = video.state.duration || item.duration
  // After a real seek the element's clock wins, even at 0; the saved position is
  // only a placeholder until the first metadata arrives.
  const position = video.state.duration > 0 ? video.state.currentTime : item.position
  const ratio = duration > 0 ? Math.min(1, position / duration) : 0
  const fit = objectFitForFeedItem(item)
  const aspect =
    item.width && item.height && item.width > 0 && item.height > 0
      ? `${item.width} / ${item.height}`
      : '9 / 16'
  const poster = thumbnailUrlOf(item.thumbnail_path)
  const heading = item.series_title ?? episodeHeading(item, t)
  const viewport = useViewport()
  const fullscreen = useFullscreen(slideRef)
  // Douyin's desktop player sizes the picture from its own aspect and the
  // window, not from a phone column: a portrait clip stays a phone card, a
  // landscape clip becomes a wide stage, and fullscreen allows the whole
  // display. The overlay type and rail scale with the frame width below.
  const mediaRatio =
    item.width && item.height && item.width > 0 && item.height > 0
      ? item.width / item.height
      : 9 / 16
  const frame = frameSize(mediaRatio, viewport, fullscreen)

  return (
    <section
      className={styles.slide}
      aria-label={heading}
      ref={slideRef}
      data-fullscreen={fullscreen || undefined}
      style={
        {
          '--reel-aspect': aspect,
          '--frame-w': `${frame.width}px`,
        } as React.CSSProperties
      }
    >
      {poster ? (
        <div className={styles.backdrop} style={{ backgroundImage: `url("${poster}")` }} aria-hidden="true" />
      ) : null}
      <div className={mediaRatio >= 1 ? `${styles.frame} ${styles.frameWide}` : styles.frame} style={{ width: frame.width, height: frame.height }}>
        <video
          ref={video.attachVideo}
          className={`${styles.video} ${fit === 'cover' ? styles.cover : styles.contain}`}
          playsInline
          webkit-playsinline="true"
          x5-playsinline="true"
          x5-video-player-type="h5-page"
          x5-video-player-fullscreen="false"
          muted={muted}
          autoPlay={active}
          onPlaying={() => { hasPlayed.current = true }}
        />

        <div
          className={styles.stage}
          role="button"
          tabIndex={active ? 0 : -1}
          aria-label={t(video.state.playing ? 'player.pause' : 'player.play')}
          onKeyDown={event => {
            if (event.key !== ' ' && event.key !== 'Enter') return
            event.preventDefault()
            video.toggle()
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
          clearLong()
          press.current = null
          applyRate(1)
          }}
          onContextMenu={event => event.preventDefault()}
        />

        {!ready || video.state.failed ? (
          <div className={styles.status} role="status">
            {playback.status === 'failed' || video.state.failed ? (
              <>
                <p className={styles.statusTitle}>{t('player.failed')}</p>
                <button type="button" className={styles.back} onClick={playback.retry}>
                  {t('player.retry')}
                </button>
                {!playback.hls ? (
                  <button type="button" className={styles.back} onClick={playback.switchToHls}>
                    {t('player.compatible')}
                  </button>
                ) : null}
                {playback.error?.message && playback.error.message !== 'busy' ? (
                  <p>{playbackErrorText(playback.playback, t)}</p>
                ) : null}
                {playback.needsAuthorization ? (
                  <>
                    <p>{t('player.authorizeOriginalHint')}</p>
                    <button type="button" className={styles.back} onClick={playback.authorizeOriginal}>
                      {t('player.authorizeOriginal')}
                    </button>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <Spinner large />
                <p>{t('player.preparing')}</p>
              </>
            )}
          </div>
        ) : null}

        {speed ? (
        <span className={styles.badge}>
          {t('player.speed', { rate })}
        </span>
      ) : null}

        {isLandscape(item.width, item.height) ? (
          <button
            type="button"
            className={styles.fullscreenPill}
            onClick={() => {
              void slideRef.current?.requestFullscreen?.().catch(() => {})
            }}
          >
            <Icon name="expand" size={13} />
            {t('reels.fullscreen')}
          </button>
        ) : null}

        {burst > 0 ? (
          <span key={burst} className={styles.burst} aria-hidden="true">
            <Icon name="heart" size={96} />
          </span>
        ) : null}

        <div className={styles.overlay}>
          <div className={styles.info}>
            <p className={styles.series}>{heading}</p>
            {item.episode != null ? (
              <p className={styles.episode}>{t('library.episode', { number: item.episode })}</p>
            ) : null}
            <p className={styles.meta}>
              <span>{formatDuration(item.duration)}</span>
              {item.position > 0 ? (
                <span>{t('library.progress', { percent: watchedPercent(item.position, item.duration) })}</span>
              ) : null}
            </p>
          </div>

          <div className={styles.rail}>
            <button
              type="button"
              className={styles.action}
              aria-pressed={saved.state?.liked ?? false}
              onClick={saved.toggleLike}
            >
              <Icon name="heart" size={26} />
              <span>{t(saved.state?.liked ? 'player.liked' : 'player.like')}</span>
            </button>
            <button
              type="button"
              className={styles.action}
              aria-pressed={saved.state?.favorite ?? false}
              onClick={saved.toggleFavorite}
            >
              <Icon name="bookmark" size={24} />
              <span>{t(saved.state?.favorite ? 'player.favorited' : 'player.favorite')}</span>
            </button>
            <button
              type="button"
              className={styles.action}
              aria-pressed={muted}
              onClick={() => onMute(!muted)}
            >
              <Icon name={muted ? 'mute' : 'volume'} size={24} />
              <span>{t(muted ? 'player.unmute' : 'player.mute')}</span>
            </button>
          </div>
        </div>

        <div
          className={styles.progress}
          role="slider"
          tabIndex={active ? 0 : -1}
          aria-label={t('player.progress')}
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={position}
          aria-valuetext={`${formatDuration(position)} / ${formatDuration(duration)}`}
          onKeyDown={event => {
            if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            if (event.key === 'ArrowRight') video.seek(position + 5)
            if (event.key === 'ArrowLeft') video.seek(position - 5)
            if (event.key === 'Home') video.seek(0)
            if (event.key === 'End') video.seek(duration)
          }}
          onPointerDown={event => {
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            setScrubbing(true)
            const rect = event.currentTarget.getBoundingClientRect()
            if (duration > 0) video.seek(((event.clientX - rect.left) / rect.width) * duration)
          }}
          onPointerMove={event => {
            if (!scrubbing || duration <= 0) return
            const rect = event.currentTarget.getBoundingClientRect()
            const value = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
            video.seek(value * duration)
          }}
          onPointerUp={() => setScrubbing(false)}
          onPointerCancel={() => setScrubbing(false)}
        >
          <div className={styles.timeRow}>
            <span>{formatDuration(position)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
          <div className={styles.track}>
            <span className={styles.fill} style={{ width: `${ratio * 100}%` }} />
          </div>
        </div>

        {ended ? (
          <div className={styles.ended} role="status">
            <p className={styles.statusTitle}>{t('reels.ended')}</p>
            <button
              type="button"
              className={styles.back}
              onClick={() => {
                onEndedReset()
                video.seek(0)
                video.play()
              }}
            >
              {t('reels.replay')}
            </button>
          </div>
        ) : null}

        {fullscreen ? (
          <button
            type="button"
            className={styles.fullscreenExit}
            onClick={() => {
              void document.exitFullscreen?.().catch(() => {})
            }}
          >
            {t('reels.exitFullscreen')}
          </button>
        ) : null}
      </div>
    </section>
  )
}

/** Window size for sizing the card from the media's own aspect. */
function useViewport(): { width: number; height: number } {
  const [size, setSize] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }))
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return size
}

function useFullscreen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === ref.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [ref])
  return fullscreen
}

/**
 * The picture's box. A portrait clip keeps a phone width; a landscape clip is
 * as wide as the window allows at its own ratio; fullscreen gives it the whole
 * display and letterboxes the rest.
 */
function frameSize(
  aspect: number,
  viewport: { width: number; height: number },
  fullscreen: boolean,
): { width: number; height: number } {
  // A landscape clip is a stage, not a card. Giving it the same 94 % width and
  // 48 px margin the portrait case uses leaves dark bands either side of a
  // picture that is already wider than the column, and the 1 px frame border
  // then reads as a picture frame around a film. Wide clips go edge to edge and
  // letterbox vertically instead.
  const wide = aspect >= 1
  const margin = fullscreen || wide ? 0 : 48
  const maxHeight = Math.max(200, viewport.height - margin)
  const maxWidth = fullscreen || wide ? viewport.width : Math.min(viewport.width * 0.94, 1500)
  let width = Math.min(maxWidth, maxHeight * aspect)
  if (!fullscreen && !wide) width = Math.min(width, 460)
  return { width: Math.round(width), height: Math.round(width / aspect) }
}
