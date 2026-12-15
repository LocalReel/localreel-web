import { useEffect, useRef, useState } from 'react'
import { Bookmark, Eye, Film, Play, X } from 'lucide-react'
import { Link } from '../app/router'
import { fetchPreviewVtt, thumbnailUrlOf } from '../data/client'
import { useQuery } from '../data/hooks'
import { useT } from '../i18n'
import { formatBytes, formatDuration } from '../lib/format'
import { cueAt, parsePreviewVtt, ratioOf } from '../lib/preview'
import { mediaHeading } from '../lib/text'
import { usePlayback } from '../features/player/usePlayback'
import { useSavedState } from '../features/player/useSavedState'
import { useVideoElement } from '../features/player/useVideoElement'
import type { ProgressInfo } from '../features/library/useProgress'
import { useCopy, watchPath, type Clip, type Look } from './desktop'

export function quality(item: Clip) {
  if (!item.height || !item.width) return ''
  const h = Math.min(item.height, item.width)
  return h >= 2160 ? '4K' : `${h}p`
}

export function Artwork({ clip, eager = false }: { clip: Pick<Clip, 'thumbnail_path'>; eager?: boolean }) {
  const url = thumbnailUrlOf(clip.thumbnail_path)
  const [failed, setFailed] = useState('')
  return url && url !== failed ? (
    <img src={url} loading={eager ? 'eager' : 'lazy'} alt="" onError={() => setFailed(url)} />
  ) : (
    <span className="lr-missing">
      <Film size={32} strokeWidth={1.25} />
    </span>
  )
}

// Mount only after a deliberate hover. Scrubbing reads the cached contact sheet,
// without opening a player, creating transcode jobs or changing the watch state.
function Scrub({ id, ratio }: { id: number; ratio: number }) {
  const { data } = useQuery(
    `preview:${id}`,
    async () => parsePreviewVtt((await fetchPreviewVtt(id)) ?? ''),
    { staleTime: 120_000 },
  )
  if (!data) return null
  const cue = cueAt(data, ratio * data.cues[data.cues.length - 1].end)
  if (!cue || !cue.width || !cue.height) return null
  const image = URL.parse(data.url, location.origin)
  if (!image || image.origin !== location.origin) return null
  return (
    <svg
      className="lr-scrub"
      viewBox={`${cue.x} ${cue.y} ${cue.width} ${cue.height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <image href={image.href} />
    </svg>
  )
}

export function Tile({ clip, progress, look }: { clip: Clip; progress?: ProgressInfo; look: Look }) {
  const t = useT()
  const c = useCopy()
  const title = mediaHeading(clip, t)
  const missing = 'missing_at' in clip && clip.missing_at != null
  const [hover, setHover] = useState(false)
  const [ratio, setRatio] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const position = progress?.position ?? ('position' in clip ? clip.position : 0)
  const duration = clip.duration || progress?.duration || 0
  if (missing)
    return (
      <article className="lr-tile lr-unavailable">
        <div className="lr-tile-link">
          <div className="lr-art">
            <Artwork clip={clip} />
          </div>
          <div className="lr-description">
            <strong>{title}</strong>
            <small>{t('library.missing')}</small>
          </div>
        </div>
      </article>
    )
  const preview = c('快速预览', 'Quick look')
  return (
    <article
      className="lr-tile"
      onMouseEnter={() => {
        timer.current = window.setTimeout(() => setHover(true), 380)
      }}
      onMouseLeave={() => {
        clearTimeout(timer.current)
        setHover(false)
      }}
    >
      <Link
        className="lr-tile-link"
        aria-keyshortcuts="Space Enter"
        title={title}
        to={watchPath(clip.id)}
        onKeyDown={(event) => {
          if (event.key === ' ') {
            event.preventDefault()
            look(clip)
          }
        }}
      >
        <div
          className="lr-art"
          onMouseMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            setRatio(ratioOf(event.clientX, rect.left, rect.width))
          }}
        >
          <Artwork clip={clip} />
          {hover && <Scrub id={clip.id} ratio={ratio} />}
          <span className="lr-play">
            <Play size={19} fill="currentColor" />
          </span>
          {duration > 0 && <time>{formatDuration(duration)}</time>}
          {position > 0 && duration > 0 && (
            <progress value={position} max={duration} aria-label={t('library.filter.continue')} />
          )}
        </div>
        <div className="lr-description">
          <strong>{title}</strong>
          <small>
            {[
              quality(clip),
              'file_size' in clip && clip.file_size ? formatBytes(clip.file_size) : '',
              clip.series_title !== title && clip.series_title,
            ]
              .filter(Boolean)
              .join('  ·  ') || clip.filename}
          </small>
        </div>
        <span className="lr-list-info">{duration > 0 ? formatDuration(duration) : '—'}</span>
      </Link>
      <button
        className="lr-peek"
        title={`${preview} · Space`}
        aria-label={`${preview} · ${title}`}
        onClick={() => look(clip)}
      >
        <Eye size={17} />
      </button>
      {progress?.favorite && <Bookmark className="lr-bookmark" size={17} fill="currentColor" />}
    </article>
  )
}

export function QuickLook({ clip, close }: { clip: Clip; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const t = useT()
  const c = useCopy()
  const saved = useSavedState(clip.id)
  const playback = usePlayback(clip.id)
  const video = useVideoElement({ playback: playback.playback, startAt: null, muted: true })
  const title = mediaHeading(clip, t)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    return () => node?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="lr-look-title"
      className="lr-look"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' && e.target === dialog.current?.querySelector('header button')) {
          e.preventDefault()
          close()
        }
      }}
    >
      <div>
        <header>
          <Eye size={17} />
          {c('快速预览', 'Quick look')}
          <button className="lr-icon" aria-label={t('common.close')} onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="lr-screen">
          <video
            ref={video.attachVideo}
            poster={thumbnailUrlOf(clip.thumbnail_path) ?? undefined}
            muted
            autoPlay
            controls
            playsInline
          />
          {playback.status === 'failed' || video.state.failed ? (
            <button className="lr-btn" onClick={playback.switchToHls}>
              {c('尝试兼容播放', 'Try compatible playback')}
            </button>
          ) : (
            playback.status === 'preparing' && <span>{t('common.loading')}</span>
          )}
        </div>
        <footer>
          <div>
            <h2 id="lr-look-title">{title}</h2>
            <small>
              {[
                clip.width && clip.height ? `${clip.width} × ${clip.height}` : '',
                formatDuration(clip.duration),
                'file_size' in clip && clip.file_size ? formatBytes(clip.file_size) : '',
                clip.filename,
              ]
                .filter(Boolean)
                .join('  ·  ')}
            </small>
          </div>
          <button
            className="lr-icon"
            aria-label={t('player.favorite')}
            aria-pressed={!!saved.state?.favorite}
            disabled={!saved.state}
            onClick={saved.toggleFavorite}
          >
            <Bookmark size={20} fill={saved.state?.favorite ? 'currentColor' : 'none'} />
          </button>
          <Link className="lr-btn lr-primary" to={watchPath(clip.id)}>
            <Play size={15} fill="currentColor" />
            {c('播放', 'Play')}
          </Link>
        </footer>
      </div>
    </dialog>
  )
}
