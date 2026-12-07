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
import styles from './WatchRail.module.css'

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
    <div className={embedded ? `${styles.rail} ${styles.embedded}` : styles.rail}>
      <header className={styles.head}>
        <div className={styles.tabs} role="tablist" aria-label={t('rail.title')}>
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
              className={tab === id ? `${styles.tab} ${styles.tabActive}` : styles.tab}
              onClick={() => onTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.close}
          aria-label={t('rail.close')}
          title={t('rail.close')}
          onClick={onClose}
          hidden={embedded}
        >
          <Icon name="chevron-right" size={16} />
        </button>
      </header>

      <div className={styles.body}>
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
    return <p className={styles.note}>{t('rail.noEpisodes')}</p>
  }
  return (
    <ol className={styles.episodeList}>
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
              className={current ? `${styles.episodeRow} ${styles.episodeCurrent}` : styles.episodeRow}
              aria-current={current ? 'true' : undefined}
              onClick={() => onSelect(episode.id)}
            >
              <span className={styles.thumb}>
                {poster ? <img src={poster} alt="" loading="lazy" /> : <span>{number}</span>}
                {episode.duration ? (
                  <span className={styles.duration}>{formatDuration(episode.duration)}</span>
                ) : null}
              </span>
              <span className={styles.epText}>
                <span className={styles.epTitle}>
                  {t('library.episode', { number })}
                  {current ? <span className={styles.now}>{t('rail.nowPlaying')}</span> : null}
                  {episode.missing_at ? (
                    <span className={styles.missing}>{t('library.missing')}</span>
                  ) : null}
                </span>
                <span className={styles.epSub}>
                  {state?.finished
                    ? t('rail.watched')
                    : ratio > 0
                      ? t('rail.progress', { percent: Math.round(ratio * 100) })
                      : episode.filename}
                </span>
                {ratio > 0 ? (
                  <span className={styles.progress} aria-hidden="true">
                    <span style={{ width: `${Math.round(ratio * 100)}%` }} />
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
    return <p className={styles.note}>{t('rail.noSeries')}</p>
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
    <div className={styles.details}>
      <h2 className={styles.detailsTitle}>{series.title}</h2>
      <p className={styles.facts}>{facts.join(' · ')}</p>
      {meta?.overview ? <p className={styles.overview}>{meta.overview}</p> : null}
      {detail?.filename ? <p className={styles.filename}>{detail.filename}</p> : null}
      <Link
        to={routeHref('show', { id: series.id })}
        className={styles.showLink}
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
    <div className={styles.categories}>
      <div className={styles.chips} role="group" aria-label={t('rail.categories')}>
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
              category === id && !collection ? `${styles.chip} ${styles.chipActive}` : styles.chip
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
            className={collection === item.id ? `${styles.chip} ${styles.chipActive}` : styles.chip}
            onClick={() => {
              onCollection(collection === item.id ? null : item.id)
              onCategory('all')
            }}
          >
            {item.title}
            <span className={styles.chipCount}>{item.count}</span>
          </button>
        ))}
      </div>

      {series.loading && !series.data ? <p className={styles.note}>{t('common.loading')}</p> : null}
      {!series.loading && rows.length === 0 ? (
        <p className={styles.note}>{t('rail.noOthers')}</p>
      ) : null}
      {rows.length > 0 ? (
        <div className={styles.showGrid}>
          {rows.map(item => {
            const poster = thumbnailUrlOf(item.thumbnail_path)
            return (
              <Link key={item.id} to={routeHref('show', { id: item.id })} className={styles.showCard}>
                <span className={styles.showPoster}>
                  {poster ? <img src={poster} alt="" loading="lazy" /> : <span>{item.title.slice(0, 1)}</span>}
                </span>
                <span className={styles.showTitle} title={item.title}>
                  {item.title}
                </span>
                <span className={styles.showMeta}>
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