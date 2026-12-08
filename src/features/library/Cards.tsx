import { thumbnailUrl, thumbnailUrlOf } from '../../data/client'
import type { Media, SeriesSummary } from '../../data/types'
import { useT } from '../../i18n'
import { routeHref } from '../../app/match'
import { formatDuration } from '../../lib/format'
import { episodeOf, extensionOf, mediaHeading, mediaSubheading } from '../../lib/text'
import { playedRatio, type ProgressInfo } from './useProgress'
import { CardBadge, CardMeta, PlayedBar, PosterFrame } from '../../components/cards'

export { CardGrid, CardRail } from '../../components/cards'

export function MediaCard({ media, progress }: { media: Media; progress?: ProgressInfo }) {
  const t = useT()
  const poster = thumbnailUrl(media)
  const ratio = playedRatio(progress)
  const episode = episodeOf(media)
  const heading = mediaHeading(media, t)
  // Only repeat the show name when it is not already the card's heading.
  const showLine =
    media.series_title && media.series_title.trim() !== heading ? media.series_title : null
  // The first line identifies the thing; the second says which episode it is
  // and, when the title was already specific, which show it belongs to.
  const subline =
    episode != null
      ? [t('library.episode', { number: episode }), showLine].filter(Boolean).join(' · ')
      : mediaSubheading(media, t)

  return (
    <>
      <PosterFrame
        to={routeHref('watch', { id: media.id })}
        poster={poster}
        placeholder={extensionOf(media.filename)}
      >
        {media.missing_at ? (
          <CardBadge corner="top-right" tone="danger">
            {t('library.missing')}
          </CardBadge>
        ) : null}
        {media.duration ? (
          <CardBadge corner="bottom-right">{formatDuration(media.duration)}</CardBadge>
        ) : null}
        {ratio != null ? <PlayedBar ratio={ratio} /> : null}
      </PosterFrame>
      <CardMeta title={heading} sub={subline} />
    </>
  )
}

export function SeriesCard({ series }: { series: SeriesSummary }) {
  const t = useT()
  const poster = thumbnailUrlOf(series.thumbnail_path)
  const ratio = series.episode_count > 0 ? series.watched_count / series.episode_count : 0

  return (
    <>
      <PosterFrame
        to={routeHref('show', { id: series.id })}
        poster={poster}
        placeholder={series.title.slice(0, 2)}
      >
        <CardBadge corner="top-left">
          {t('show.episodeCount', { count: series.episode_count })}
        </CardBadge>
        {series.watched_count > 0 ? <PlayedBar ratio={ratio} /> : null}
      </PosterFrame>
      <CardMeta
        title={series.title}
        sub={t('show.watchedCount', { watched: series.watched_count, total: series.episode_count })}
      />
    </>
  )
}