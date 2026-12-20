import { useEffect, useState } from 'react'
import {
  ArrowDownWideNarrow,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  FolderOpen,
  FolderPlus,
  Grid2X2,
  List,
  Minus,
  MonitorPlay,
  Play,
  Plus,
  SearchX,
  X,
} from 'lucide-react'
import { Link, navigate, useQueryParam } from '../app/router'
import { routeHref } from '../app/match'
import { fetchFeed, fetchMedia, fetchSeries, fetchSeriesDetail } from '../data/client'
import { useQuery } from '../data/hooks'
import { openLocalBrowser } from '../features/browse/LocalBrowseHost'
import { pickLocalFile } from '../features/direct/DirectPlaybackHost'
import { pageAllowsSection, useExperienceComposition } from '../features/experience/composition'
import { useProgressIndex } from '../features/library/useProgress'
import { useT } from '../i18n'
import { formatDuration } from '../lib/format'
import { mediaHeading } from '../lib/text'
import { Artwork, quality, Tile } from './Clips'
import { selection, sorts, useCopy, usePreference, watchPath, type Clip, type Look } from './desktop'

function Message({ retry, empty }: { retry?: () => void; empty?: string }) {
  const c = useCopy()
  const t = useT()
  return (
    <div className="lr-message" role="status">
      {retry || empty ? <SearchX size={34} strokeWidth={1.5} /> : <span className="lr-spinner" />}
      <p>{retry ? c('暂时无法读取媒体库', 'Could not load the library') : empty || t('common.loading')}</p>
      {retry && (
        <button className="lr-btn" onClick={() => retry()}>
          {t('common.retry')}
        </button>
      )}
      {empty && (
        <Link className="lr-btn" to="/">
          {t('nav.home')}
        </Link>
      )}
    </div>
  )
}

function Spotlight({ items, look }: { items: Clip[]; look: Look }) {
  const t = useT()
  const c = useCopy()
  const [index, setIndex] = useState(0)
  const current = index % items.length
  const clip = items[current]
  const resume = 'position' in clip && clip.position > 0 && !clip.finished
  const title = mediaHeading(clip, t)
  return (
    <section className="lr-feature" aria-label={c('放映窗', 'Spotlight')}>
      <div className="lr-landscape" key={clip.id}>
        {clip.thumbnail_path && <Artwork clip={clip} eager />}
      </div>
      <div className="lr-caption">
        <div className="lr-kicker">
          <span />
          {resume ? t('library.filter.continue') : t('home.recent')}
        </div>
        <h1 title={title}>{title}</h1>
        <p>
          {[
            clip.series_title && clip.series_title !== title ? clip.series_title : '',
            quality(clip),
            clip.duration ? formatDuration(clip.duration) : '',
            resume
              ? c(`已看至 ${formatDuration(clip.position)}`, `Watched to ${formatDuration(clip.position)}`)
              : '',
          ]
            .filter(Boolean)
            .join('   ·   ')}
        </p>
        <div className="lr-actions">
          <Link className="lr-btn lr-primary" to={watchPath(clip.id)}>
            <Play size={16} fill="currentColor" />
            {resume ? c('继续播放', 'Resume') : c('立即播放', 'Play now')}
          </Link>
          <button className="lr-btn lr-glass" onClick={() => look(clip)}>
            <Eye size={17} />
            {c('快速预览', 'Quick look')}
          </button>
        </div>
      </div>
      {items.length > 1 && (
        <div className="lr-pager">
          <span>
            {String(current + 1).padStart(2, '0')} <small>/ {String(items.length).padStart(2, '0')}</small>
          </span>
          <button
            className="lr-icon"
            aria-label={c('上一个视频', 'Previous video')}
            onClick={() => setIndex((current + items.length - 1) % items.length)}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="lr-icon"
            aria-label={c('下一个视频', 'Next video')}
            onClick={() => setIndex((current + 1) % items.length)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </section>
  )
}

type HomeProps = { look: Look; add?: () => void; adding: boolean }
function Welcome({ add, adding }: Omit<HomeProps, 'look'>) {
  const c = useCopy()
  const t = useT()
  return (
    <div className="lr-welcome">
      <section className="lr-feature">
        <div className="lr-landscape" />
        <div className="lr-caption">
          <div className="lr-kicker">
            <span />
            LOCALREEL
          </div>
          <h1>{c('你的私人放映室', 'Your private cinema')}</h1>
          <p>
            {c(
              '拖入视频即可播放，或从一个文件夹开始。',
              'Drop a video here to play, or start with a folder.',
            )}
          </p>
          <div className="lr-actions">
            <button className="lr-btn lr-primary" onClick={pickLocalFile}>
              <Play size={16} fill="currentColor" />
              {c('打开视频', 'Open video')}
            </button>
            {add && (
              <button className="lr-btn lr-glass" onClick={add} disabled={adding}>
                <FolderPlus size={17} />
                {t('desktop.addFolder')}
              </button>
            )}
          </div>
        </div>
      </section>
      <h2>{c('从本机开始', 'Start on this device')}</h2>
      <div className="lr-start">
        <button onClick={openLocalBrowser}>
          <FolderOpen />
          <strong>{c('浏览文件夹', 'Browse a folder')}</strong>
          <span>
            {c(
              '按原有目录挑选视频，关闭后不留索引。',
              'Browse the original folders without indexing them.',
            )}
          </span>
          <ArrowUpRight />
        </button>
        {add && (
          <button onClick={add} disabled={adding}>
            <FolderPlus />
            <strong>{c('建立媒体库', 'Build your library')}</strong>
            <span>
              {c(
                '自动生成封面、记录进度，原文件留在原处。',
                'Index videos and save progress. Files stay in place.',
              )}
            </span>
            <ArrowUpRight />
          </button>
        )}
        <button onClick={pickLocalFile}>
          <MonitorPlay />
          <strong>{c('播放多个视频', 'Play several files')}</strong>
          <span>
            {c('多选文件组成临时队列，按顺序播放。', 'Select multiple videos to play them in order.')}
          </span>
          <ArrowUpRight />
        </button>
      </div>
    </div>
  )
}

function Shelf({ title, to, clips, look }: { title: string; to: string; clips: Clip[]; look: Look }) {
  const progress = useProgressIndex()
  const c = useCopy()
  if (!clips.length) return null
  return (
    <section className="lr-shelf">
      <header>
        <h2>{title}</h2>
        <Link to={to}>
          {c('查看全部', 'View all')}
          <ChevronRight size={15} />
        </Link>
      </header>
      <div className="lr-grid">
        {clips.map((clip) => (
          <Tile key={clip.id} clip={clip} progress={progress.get(clip.id)} look={look} />
        ))}
      </div>
    </section>
  )
}

export function Home({ look, add, adding }: HomeProps) {
  const c = useCopy()
  const t = useT()
  const composition = useExperienceComposition()
  const home = (section: string) => pageAllowsSection(composition, 'home', section, 'desktop')
  const feed = useQuery('feed:200', () => fetchFeed(200), { staleTime: 30_000 })
  const recent = useQuery('media:desk:recent', () => fetchMedia({ limit: 16 }))
  const latest = (recent.data?.items ?? []).filter((item) => item.missing_at == null)
  const ongoing = (feed.data?.items ?? []).filter((item) => item.position > 0 && !item.finished)
  const items = [...ongoing, ...latest.filter((item) => !ongoing.some((entry) => entry.id === item.id))]
  if (!items.length) {
    if (feed.error || recent.error)
      return (
        <Message
          retry={() => {
            feed.reload()
            recent.reload()
          }}
        />
      )
    if (!feed.data || !recent.data) return <Message />
    if (recent.data.total)
      return (
        <Message
          empty={c('当前视频暂不可用，请检查媒体来源。', 'Videos unavailable. Check the media sources.')}
        />
      )
    return <Welcome add={add} adding={adding} />
  }
  const featured = items.slice(0, 5)
  const remaining = latest.filter(
    (item) => item.id !== featured[0].id && !ongoing.slice(0, 6).some((entry) => entry.id === item.id),
  )
  return (
    <>
      {home('spotlight') && <Spotlight items={featured} look={look} />}
      {home('continue') && (
        <Shelf
          title={t('library.filter.continue')}
          to="/library?filter=continue"
          clips={ongoing.slice(1, 6)}
          look={look}
        />
      )}
      {home('recent') && (
        <Shelf title={c('最近添加', 'Recently added')} to="/library" clips={remaining} look={look} />
      )}
      {items.length === 1 && (
        <div className="lr-single">
          <button className="lr-btn" onClick={pickLocalFile}>
            <MonitorPlay size={17} />
            {t('desktop.openLocalFile')}
          </button>
          <button className="lr-btn" onClick={openLocalBrowser}>
            <FolderOpen size={17} />
            {t('desktop.browseLocal')}
          </button>
        </div>
      )}
      {(feed.error || recent.error) && (
        <Message
          retry={() => {
            feed.reload()
            recent.reload()
          }}
        />
      )}
    </>
  )
}

function Series() {
  const c = useCopy()
  const series = useQuery('series', () => fetchSeries())
  return (
    <>
      <div className="lr-heading">
        <h1>{c('系列', 'Series')}</h1>
        <small>{series.data?.total}</small>
      </div>
      {series.data?.items.length ? (
        <div className="lr-grid">
          {series.data.items.map((show) => (
            <Link className="lr-series" key={show.id} to={routeHref('show', { id: show.id })}>
              <div className="lr-art">
                <Artwork clip={show} />
              </div>
              <strong>{show.title}</strong>
              <small>
                {c(
                  `已看 ${show.watched_count} / ${show.episode_count} 集`,
                  `${show.watched_count} of ${show.episode_count} watched`,
                )}
              </small>
            </Link>
          ))}
        </div>
      ) : (
        <Message
          retry={series.error ? series.reload : undefined}
          empty={series.data ? c('媒体库里暂时没有系列', 'No series in this library yet') : undefined}
        />
      )}
    </>
  )
}

export function Collection({ look }: { look: Look }) {
  const [series] = useQueryParam('series')
  return series === '1' ? <Series /> : <Videos look={look} />
}

const sizes = ['medium', 'small', 'large'] as const
const scale = ['small', 'medium', 'large'] as const
const pageSize = 60
const pageCounts = new Map<string, number>()
function Videos({ look }: { look: Look }) {
  const c = useCopy()
  const t = useT()
  const composition = useExperienceComposition()
  const library = (section: string) => pageAllowsSection(composition, 'library', section)
  const search = location.search
  const query = selection(search)
  const [view, setView] = usePreference('localreel.desktop.view', ['grid', 'list'] as const)
  const [size, setSize] = usePreference('localreel.desktop.size', sizes)
  const [pages, setPages] = useState(() => pageCounts.get(search) ?? 1)
  const [, setSort] = useQueryParam('sort')
  const [, setArchived] = useQueryParam('archived')
  const progress = useProgressIndex()
  const first = useQuery(`media:desk:list:${search}:0`, () =>
    fetchMedia({ ...query, limit: pageSize, offset: 0 }),
  )
  const zoom = (step: number) => setSize(scale[Math.min(2, Math.max(0, scale.indexOf(size) + step))])
  useEffect(() => {
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || view !== 'grid' || document.querySelector('dialog[open],[aria-modal="true"]'))
        return
      e.preventDefault()
      zoom(-Math.sign(e.deltaY))
    }
    window.addEventListener('wheel', wheel, { passive: false })
    return () => window.removeEventListener('wheel', wheel)
  })
  const title = query.q
    ? c(`“${query.q}” 的搜索结果`, `Results for “${query.q}”`)
    : query.folder !== undefined
      ? query.folder || c('根目录', 'Root folder')
      : query.filter === 'continue'
        ? t('library.filter.continue')
        : query.filter === 'favorites'
          ? c('我的收藏', 'Saved')
          : c('全部视频', 'All videos')
  const labels = [
    'library.sort.recent',
    'library.sort.titleAsc',
    'library.sort.titleDesc',
    'library.sort.durationDesc',
    'library.sort.durationAsc',
  ] as const
  const count = first.data?.total
  return (
    <div className="lr-library" data-size={size} data-view={view}>
      {library('header') && <div className="lr-heading">
        <h1 title={title}>{title}</h1>
        <small>{count?.toLocaleString()}</small>
        {(query.q || query.folder != null) && (
          <button
            className="lr-icon"
            aria-label={c('清除筛选', 'Clear filters')}
            onClick={() => navigate('/library')}
          >
            <X size={16} />
          </button>
        )}
        {count ? (
          <Link
            className="lr-btn lr-primary"
            to={`/reels?from=${encodeURIComponent('/library' + search)}&scope=library`}
          >
            <Compass size={16} />
            {c('沉浸浏览', 'Play as reels')}
          </Link>
        ) : null}
      </div>}
      {library('filters') && <div className="lr-tools">
        <label className="lr-sort">
          <ArrowDownWideNarrow size={16} />
          <select
            aria-label={t('library.sort')}
            value={query.sort ?? ''}
            onChange={(e) => setSort(e.target.value)}
          >
            {sorts.map((sort, i) => (
              <option key={sort} value={sort}>
                {t(labels[i])}
              </option>
            ))}
          </select>
        </label>
        <label className="lr-archive">
          <input
            type="checkbox"
            checked={query.include_archived}
            onChange={(e) => setArchived(e.target.checked ? '1' : null)}
          />
          {t('library.filter.archived')}
        </label>
        <div className="lr-spacer" />
        {view === 'grid' && (
          <>
            <button
              className="lr-icon"
              disabled={size === 'small'}
              onClick={() => zoom(-1)}
              title={t('library.zoom.out')}
              aria-label={t('library.zoom.out')}
            >
              <Minus size={15} />
            </button>
            <input
              type="range"
              min="0"
              max="2"
              aria-label={t('library.zoom')}
              value={scale.indexOf(size)}
              onChange={(e) => setSize(scale[Number(e.target.value)])}
            />
            <button
              className="lr-icon"
              disabled={size === 'large'}
              onClick={() => zoom(1)}
              title={t('library.zoom.in')}
              aria-label={t('library.zoom.in')}
            >
              <Plus size={15} />
            </button>
          </>
        )}
        <div className="lr-switch">
          {(['grid', 'list'] as const).map((mode) => (
            <button
              className="lr-icon"
              key={mode}
              title={t(`library.view.${mode}`)}
              aria-label={t(`library.view.${mode}`)}
              aria-pressed={mode === view}
              onClick={() => setView(mode)}
            >
              {mode === 'grid' ? <Grid2X2 size={16} /> : <List size={17} />}
            </button>
          ))}
        </div>
      </div>}
      {library('results') && <>
      {first.data?.items.length ? (
        <>
          <div
            className="lr-grid"
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
              const links = [...e.currentTarget.querySelectorAll<HTMLElement>('a.lr-tile-link')]
              const index = links.indexOf(e.target as HTMLElement)
              if (index < 0) return
              const cols = getComputedStyle(e.currentTarget).gridTemplateColumns.split(' ').length
              const step =
                e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -cols : cols
              e.preventDefault()
              links[index + step]?.focus()
            }}
          >
            {first.data.items.map((item) => (
              <Tile key={item.id} clip={item} progress={progress.get(item.id)} look={look} />
            ))}
            {Array.from({ length: pages - 1 }, (_, i) => (
              <More key={i} page={i + 1} search={search} look={look} />
            ))}
          </div>
          {pages * pageSize < first.data.total && (
            <button
              className="lr-btn lr-more"
              onClick={() => {
                if (pageCounts.size >= 24) pageCounts.clear()
                pageCounts.set(search, pages + 1)
                setPages(pages + 1)
              }}
            >
              {t('library.loadMore')}
            </button>
          )}
        </>
      ) : (
        <Message
          retry={first.error ? first.reload : undefined}
          empty={first.data ? c('这里还没有符合条件的视频', 'No matching videos') : undefined}
        />
      )}
      </>}
    </div>
  )
}
function More({ page, search, look }: { page: number; search: string; look: Look }) {
  const progress = useProgressIndex()
  const result = useQuery(`media:desk:list:${search}:${page}`, () =>
    fetchMedia({ ...selection(search), limit: pageSize, offset: page * pageSize }),
  )
  if (!result.data) return <Message retry={result.error ? result.reload : undefined} />
  return result.data.items.map((item) => (
    <Tile key={item.id} clip={item} progress={progress.get(item.id)} look={look} />
  ))
}

export function Episodes({ id, look }: { id: string; look: Look }) {
  const t = useT()
  const c = useCopy()
  const composition = useExperienceComposition()
  const showDetails = pageAllowsSection(composition, 'show', 'details')
  const showEpisodes = pageAllowsSection(composition, 'show', 'episodes')
  const progress = useProgressIndex()
  const detail = useQuery(`series:${id}`, () => fetchSeriesDetail(id), { staleTime: 60_000 })
  if (!detail.data) return <Message retry={detail.error ? detail.reload : undefined} />
  const { episodes, series } = detail.data
  const available = episodes.filter((clip) => clip.missing_at == null)
  const next =
    available.find((clip) => {
      const saved = progress.get(clip.id)
      return saved && saved.position > 0 && !saved.finished
    }) ??
    available.find((clip) => !progress.get(clip.id)?.finished) ??
    available[0]
  return (
    <>
      <Link className="lr-series-back" to="/library?series=1">
        <ChevronLeft size={16} />
        {c('系列', 'Series')}
      </Link>
      {showDetails && <section className="lr-feature">
        <div className="lr-landscape">
          <Artwork clip={series.thumbnail_path ? series : (next ?? series)} eager />
        </div>
        <div className="lr-caption">
          <div className="lr-kicker">
            <span />
            {t('show.episodeCount', { count: series.episode_count })}
          </div>
          <h1>{series.title}</h1>
          <p>{t('show.watchedCount', { watched: series.watched_count, total: series.episode_count })}</p>
          {next && (
            <div className="lr-actions">
              <Link className="lr-btn lr-primary" to={watchPath(next.id)}>
                <Play size={16} fill="currentColor" />
                {next.episode != null ? t('show.resume', { number: next.episode }) : t('show.play')}
              </Link>
              <button className="lr-btn lr-glass" onClick={() => look(next)}>
                <Eye size={17} />
                {c('快速预览', 'Quick look')}
              </button>
            </div>
          )}
        </div>
      </section>}
      {showEpisodes && (
        <>
          <div className="lr-heading lr-episodes">
            <h1>{t('show.episodes')}</h1>
          </div>
          {episodes.length ? (
            <div className="lr-grid">
              {episodes.map((clip) => (
                <Tile key={clip.id} clip={clip} look={look} progress={progress.get(clip.id)} />
              ))}
            </div>
          ) : (
            <Message empty={t('show.empty')} />
          )}
        </>
      )}
    </>
  )
}
