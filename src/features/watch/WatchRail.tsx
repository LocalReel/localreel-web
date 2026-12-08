import { useMemo, useState } from 'react'

import {
  fetchCollections,
  fetchSeries,
  thumbnailUrl,
  thumbnailUrlOf,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { Media, MediaDetail, SeriesSummary } from '../../data/types'
import { useT } from '../../i18n'
import { Link } from '../../app/router'
import { routeHref } from '../../app/match'
import { formatDuration } from '../../lib/format'
import { playedRatio, type ProgressInfo } from '../library/useProgress'
import { Icon } from '../../ui/Icons'

export type RailTab = 'episodes' | 'details' | 'categories'

type Category = 'all' | 'watching' | 'finished'

interface WatchRailProps {
  series: SeriesSummary | null
  episodes: Media[]
  currentId: number
  detail: MediaDetail | null
  progress: Map<number, ProgressInfo>
  tab: RailTab
  onTab: (tab: RailTab) => void
  onClose: () => void
  onSelectEpisode: (id: number) => void
  /** Inside a bottom sheet the dialog supplies the close button and height. */
  embedded?: boolean
}

/**
 * The watch page's series panel, modelled on Douyin's short-drama modal:
 * the episode list with thumbnails, the show's details, and the category shelf.
 *
 * The built-in categories are computed from the series summary; plugin
 * collections are fetched from `/api/v1/collections` and appended to the same
 * chip row.
 */
const CHIP =
  'rounded-[var(--radius-pill)] border border-[color:var(--line)] px-3 py-1 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)] hover:text-[color:var(--fg)]'

const CHIP_ACTIVE =
  'rounded-[var(--radius-pill)] border border-[color:var(--accent)] bg-[color:var(--accent-soft)] px-3 py-1 text-xs leading-[var(--leading-normal)] text-[color:var(--accent)]'

export function WatchRail({
  series,
  episodes,
  currentId,
  detail,
  progress,
  tab,
  onTab,
  onClose,
  onSelectEpisode,
  embedded = false,
}: WatchRailProps) {
  const t = useT()
  const [category, setCategory] = useState<Category>('all')
  const [collection, setCollection] = useState<string | null>(null)

  return (
    <div className={`flex h-full min-h-0 flex-col bg-[color:var(--media-stage-raised)] text-[color:var(--fg)] ${embedded ? 'h-auto max-h-[62dvh]' : ''}`}>
      <header className={`flex items-center justify-between gap-2 border-b border-[color:rgb(from_var(--media-pure)_r_g_b_/_0.08)] bg-[color:var(--media-stage-raised)] px-3 ${embedded ? 'pt-0' : 'pt-[calc(var(--space-3)+env(safe-area-inset-top))]'}`}>
        <div className="flex min-w-0 gap-1" role="tablist" aria-label={t('rail.title')}>
          {(
            [
              ['episodes', t('rail.episodes')],
              ['details', t('rail.details')],
              ['categories', t('rail.categories')],
            ] as [RailTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`whitespace-nowrap border-b-2 px-2 py-3 text-sm leading-[var(--leading-normal)] font-medium text-[color:var(--fg-muted)] hover:text-[color:var(--fg)] ${tab === id ? 'border-b-[color:var(--accent)] text-[color:var(--fg)]' : 'border-transparent'}`}
              onClick={() => onTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-pill)] text-[color:var(--fg-muted)] hover:bg-[color:rgb(from_var(--media-pure)_r_g_b_/_0.08)] hover:text-[color:var(--fg)]"
          aria-label={t('rail.close')}
          title={t('rail.close')}
          onClick={onClose}
          hidden={embedded}
        >
          <Icon name="chevron-right" size={16} />
        </button>
      </header>

      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 [scrollbar-width:thin] ${embedded ? 'pt-2' : ''}`}>
        {tab === 'episodes' ? (
          <EpisodeList
            episodes={episodes}
            currentId={currentId}
            progress={progress}
            onSelect={onSelectEpisode}
          />
        ) : null}
        {tab === 'details' ? <Details series={series} detail={detail} /> : null}
        {tab === 'categories' ? (
          <Categories
            currentSeriesId={series?.id ?? null}
            category={category}
            onCategory={setCategory}
            collection={collection}
            onCollection={setCollection}
          />
        ) : null}
      </div>
    </div>
  )
}

function EpisodeList({
  episodes,
  currentId,
  progress,
  onSelect,
}: {
  episodes: Media[]
  currentId: number
  progress: Map<number, ProgressInfo>
  onSelect: (id: number) => void
}) {
  const t = useT()
  if (episodes.length === 0) {
    return <p className="py-4 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('rail.noEpisodes')}</p>
  }
  return (
    <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
      {episodes.map((episode, index) => {
        const number = episode.episode ?? index + 1
        const state = progress.get(episode.id)
        const ratio = playedRatio(state) ?? 0
        const current = episode.id === currentId
        const poster = thumbnailUrl(episode)
        return (
          <li key={episode.id}>
            <button
              type="button"
              className={`flex w-full items-center gap-3 rounded-[var(--radius-sm)] p-2 text-left hover:bg-[color:rgb(from_var(--media-pure)_r_g_b_/_0.06)] ${current ? 'bg-[color:var(--accent-soft)] hover:bg-[color:var(--accent-soft)]' : ''}`}
              aria-current={current ? 'true' : undefined}
              onClick={() => onSelect(episode.id)}
            >
              <span className="relative grid aspect-video w-[6.5rem] shrink-0 basis-[6.5rem] place-items-center overflow-hidden rounded-[var(--radius-sm)] bg-[color:var(--media-stage-raised-high)] text-sm leading-[var(--leading-normal)] text-[color:var(--fg-faint)] [font-variant-numeric:tabular-nums]">
                {poster ? <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span>{number}</span>}
                {episode.duration ? (
                  <span className="absolute right-[3px] bottom-[3px] rounded-[3px] bg-[color:rgb(from_var(--media-void)_r_g_b_/_0.72)] px-1 text-[0.65rem] leading-[var(--leading-normal)] text-[color:var(--media-fg)] [font-variant-numeric:tabular-nums]">{formatDuration(episode.duration)}</span>
                ) : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                <span className="overflow-hidden text-ellipsis whitespace-nowrap text-sm leading-[var(--leading-normal)] font-medium text-[color:var(--fg)]">
                  {t('library.episode', { number })}
                  {current ? (
                    <span className="ml-2 rounded-[3px] bg-[color:var(--accent)] px-[5px] text-[0.65rem] leading-[var(--leading-normal)] font-semibold text-[color:var(--media-stage-raised)]">
                      {t('rail.nowPlaying')}
                    </span>
                  ) : null}
                  {episode.missing_at ? (
                    <span className="ml-2 text-2xs leading-[var(--leading-normal)] text-[color:var(--warning,var(--accent))]">{t('library.missing')}</span>
                  ) : null}
                </span>
                <span className="overflow-hidden text-ellipsis whitespace-nowrap text-2xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
                  {state?.finished
                    ? t('rail.watched')
                    : ratio > 0
                      ? t('rail.progress', { percent: Math.round(ratio * 100) })
                      : episode.filename}
                </span>
                {ratio > 0 ? (
                  <span className="block h-0.5 overflow-hidden rounded-[2px] bg-[color:rgb(from_var(--media-pure)_r_g_b_/_0.16)]" aria-hidden="true">
                    <span className="block h-full bg-[color:var(--accent)]" style={{ width: `${Math.round(ratio * 100)}%` }} />
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function Details({ series, detail }: { series: SeriesSummary | null; detail: MediaDetail | null }) {
  const t = useT()
  if (!series) {
    return <p className="py-4 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('rail.noSeries')}</p>
  }
  const meta = detail?.metadata
  const facts = [
    t('show.episodeCount', { count: series.episode_count }),
    t('show.watchedCount', { watched: series.watched_count, total: series.episode_count }),
    meta?.release_date ? meta.release_date.slice(0, 4) : null,
    meta?.vote_average != null ? `${meta.vote_average.toFixed(1)} / 10` : null,
    detail?.width && detail?.height ? `${detail.width}×${detail.height}` : null,
  ].filter(Boolean)
  return (
    <div className="flex flex-col gap-3">
      <h2 className="m-0 font-[family-name:var(--font-display)] text-xl leading-[var(--leading-tight)]">{series.title}</h2>
      <p className="text-xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)] [font-variant-numeric:tabular-nums]">{facts.join(' · ')}</p>
      {meta?.overview ? <p className="text-sm leading-[1.65] text-[color:rgb(from_var(--media-fg)_r_g_b_/_0.86)]">{meta.overview}</p> : null}
      {detail?.filename ? <p className="font-[family-name:var(--font-mono)] text-2xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)] [overflow-wrap:anywhere]">{detail.filename}</p> : null}
      <Link
        to={routeHref('show', { id: series.id })}
        className="inline-flex items-center gap-1 self-start rounded-[var(--radius-pill)] border border-[color:var(--line)] px-3 py-2 text-sm leading-[var(--leading-normal)] text-[color:var(--fg)] hover:border-[color:var(--color-line-strong)]"
        aria-label={t('rail.openShow')}
      >
        {t('rail.openShow')}
        <Icon name="chevron-right" size={14} />
      </Link>
    </div>
  )
}

function Categories({
  currentSeriesId,
  category,
  onCategory,
  collection,
  onCollection,
}: {
  currentSeriesId: string | null
  category: Category
  onCategory: (category: Category) => void
  collection: string | null
  onCollection: (collection: string | null) => void
}) {
  const t = useT()
  const collections = useQuery('collections', () => fetchCollections(), { staleTime: 60_000 })
  const series = useQuery(
    collection ? `series:collection:${collection}` : 'series:all',
    () => fetchSeries(collection ?? undefined),
    { staleTime: 30_000 },
  )

  const rows = useMemo(() => {
    const items = series.data?.items ?? []
    return items.filter(item => {
      if (item.id === currentSeriesId) return false
      if (collection) return true
      if (category === 'watching') {
        return (
          item.watched_count < item.episode_count &&
          (item.watched_count > 0 || item.last_position > 0)
        )
      }
      if (category === 'finished') {
        return item.episode_count > 0 && item.watched_count >= item.episode_count
      }
      return true
    })
  }, [category, collection, currentSeriesId, series.data])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('rail.categories')}>
        {(
          [
            ['all', t('rail.categoryAll')],
            ['watching', t('rail.categoryWatching')],
            ['finished', t('rail.categoryFinished')],
          ] as [Category, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={category === id && !collection}
            className={
              category === id && !collection ? CHIP_ACTIVE : CHIP
            }
            onClick={() => {
              onCollection(null)
              onCategory(id)
            }}
          >
            {label}
          </button>
        ))}
        {(collections.data?.collections ?? []).map(item => (
          <button
            key={item.id}
            type="button"
            aria-pressed={collection === item.id}
            className={collection === item.id ? CHIP_ACTIVE : CHIP}
            onClick={() => {
              onCollection(collection === item.id ? null : item.id)
              onCategory('all')
            }}
          >
            {item.title}
            <span className="ml-[5px] text-[color:var(--fg-faint)] [font-variant-numeric:tabular-nums]">{item.count}</span>
          </button>
        ))}
      </div>

      {series.loading && !series.data ? <p className="py-4 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('common.loading')}</p> : null}
      {!series.loading && rows.length === 0 ? (
        <p className="py-4 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('rail.noOthers')}</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-3">
          {rows.map(item => {
            const poster = thumbnailUrlOf(item.thumbnail_path)
            return (
              <Link key={item.id} to={routeHref('show', { id: item.id })} className="group flex min-w-0 flex-col gap-1">
                <span className="grid aspect-[2/3] place-items-center overflow-hidden rounded-[var(--radius-sm)] bg-[color:var(--media-stage-raised-high)] font-[family-name:var(--font-display)] text-lg leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">
                  {poster ? <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span>{item.title.slice(0, 1)}</span>}
                </span>
                <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs leading-[var(--leading-normal)] text-[color:var(--fg)] group-hover:underline" title={item.title}>
                  {item.title}
                </span>
                <span className="text-2xs leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
                  {t('show.episodeCount', { count: item.episode_count })}
                </span>
              </Link>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}