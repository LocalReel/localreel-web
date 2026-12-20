import { fetchSeriesDetail, thumbnailUrlOf } from '../../data/client'
import { useQuery } from '../../data/hooks'
import { Link } from '../../app/router'
import { routeHref } from '../../app/match'
import { navigate } from '../../app/router'
import { useT } from '../../i18n'
import { episodeHeading } from '../../lib/text'
import { Button } from '../../ui/Button'
import { Empty } from '../../ui/Empty'
import { Icon } from '../../ui/Icons'
import { Spinner } from '../../ui/Spinner'
import { playedRatio, useProgressIndex } from '../library/useProgress'
import { pageAllowsSection, useExperienceComposition } from '../experience/composition'

/**
 * One show: every episode the scanner grouped under the same folder, plus a
 * single obvious "continue" action so the viewer never has to work out which
 * episode they were on.
 */
/** An episode tile: a number on a wall, not a row with a title. */
const TILE =
  'relative grid aspect-square place-items-center overflow-hidden rounded-[var(--radius-sm)] border transition-[border-color,background-color,color] duration-[var(--dur-fast)] ease-[var(--ease)] hover:border-[color:var(--line-strong)] hover:text-[color:var(--fg)] [font-variant-numeric:tabular-nums]'

const TILE_STATE = {
  default: 'border-[color:var(--line)] bg-[color:var(--bg-sunken)] text-[color:var(--fg-muted)]',
  // Watched stays quiet: it is what you skip.
  watched: 'border-transparent bg-[color:var(--bg-active)] text-[color:var(--fg-faint)]',
  // The episode you are on is the one thing on this wall that stands out.
  current: 'border-[color:var(--accent)] bg-[color:var(--accent-soft)] text-[color:var(--accent)]',
  missing: 'border-[color:var(--line)] bg-[color:var(--bg-sunken)] text-[color:var(--danger)]',
} as const
export function ShowPage({ id }: { id: string }) {
  const t = useT()
  const composition = useExperienceComposition()
  const showDetails = pageAllowsSection(composition, 'show', 'details')
  const showEpisodes = pageAllowsSection(composition, 'show', 'episodes')
  const detail = useQuery(`series:${id}`, () => fetchSeriesDetail(id), { staleTime: 60_000 })
  const progress = useProgressIndex()

  if (detail.loading && !detail.data) {
    return (
      <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] items-start gap-6 mb-8 max-[40rem]:grid-cols-1">
        <Spinner large />
      </div>
    )
  }

  if (detail.error || !detail.data) {
    return (
      <Empty
        title={t('common.error')}
        body={detail.error instanceof Error ? detail.error.message : undefined}
        action={
          <Link to="/library">
            <Button variant="secondary" icon="chevron-left">
              {t('notfound.action')}
            </Button>
          </Link>
        }
      />
    )
  }

  const { series, episodes } = detail.data
  const poster = thumbnailUrlOf(series.thumbnail_path)
  const watchedRatio = series.episode_count > 0 ? series.watched_count / series.episode_count : 0
  const nextEpisode =
    episodes.find(entry => {
      const state = progress.get(entry.id)
      if (!state) return false
      return state.position > 0 && !state.finished
    }) ?? episodes.find(entry => !progress.get(entry.id)?.finished) ?? episodes[0]

  const resumeState = nextEpisode ? progress.get(nextEpisode.id) : undefined
  const resumeLabel =
    resumeState && resumeState.position > 0
      ? t('show.resume', { number: nextEpisode?.episode ?? 1 })
      : t('show.play')

  return (
    <>
      <Link to="/library" className="mb-5 inline-flex items-center gap-2 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)] hover:text-[color:var(--fg)]">
        <Icon name="chevron-left" size={16} />
        {t('show.back')}
      </Link>

      {showDetails && <header className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] items-start gap-6 mb-8 max-[40rem]:grid-cols-1">
        <div className="relative aspect-[3/4] overflow-hidden rounded-[var(--radius-md)] bg-[color:var(--bg-sunken)] shadow-[inset_0_0_0_1px_var(--line)] max-[40rem]:max-w-64">
          {poster ? (
            <img src={poster} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="grid h-full place-items-center font-[family-name:var(--font-display)] text-2xl leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">{series.title.slice(0, 2)}</div>
          )}
        </div>
        <div className="grid content-start gap-3">
          <h1 className="font-[family-name:var(--font-display)] text-[length:var(--text-display)] leading-[var(--leading-tight)] font-medium tracking-[-0.02em] [text-wrap:balance]">{series.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">
            <span>{t('show.episodeCount', { count: series.episode_count })}</span>
            <span aria-hidden="true">·</span>
            <span>{t('show.watchedCount', { watched: series.watched_count, total: series.episode_count })}</span>
          </div>
          {series.watched_count > 0 ? (
            <div className="flex max-w-[22rem] items-center gap-3 text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">
              <div className="h-[3px] flex-1 overflow-hidden rounded-[var(--radius-pill)] bg-[color:var(--line-strong)]" aria-hidden="true">
                <span className="block h-full bg-[color:var(--accent)]" style={{ width: `${Math.round(watchedRatio * 100)}%` }} />
              </div>
              <span>{Math.round(watchedRatio * 100)}%</span>
            </div>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            {nextEpisode ? (
              <Button
                variant="primary"
                size="lg"
                icon="play"
                onClick={() => navigate(routeHref('watch', { id: nextEpisode.id }))}
              >
                {resumeLabel}
              </Button>
            ) : null}
            <Button variant="secondary" size="lg" icon="reels" onClick={() => navigate('/reels')}>
              {t('home.reelsCta')}
            </Button>
          </div>
        </div>
      </header>}

      {showEpisodes && <section aria-label={t('show.episodes')}>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="font-[family-name:var(--font-display)] text-xl leading-[var(--leading-tight)] font-medium">{t('show.episodes')}</h2>
          <span className="text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)]">
            {t('show.watchedCount', {
              watched: series.watched_count,
              total: series.episode_count,
            })}
          </span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-2">
          {episodes.map(episode => {
            const state = progress.get(episode.id)
            const ratio = playedRatio(state)
            const number =
              episode.episode ?? episodes.findIndex(entry => entry.id === episode.id) + 1
            const heading = episodeHeading(episode, t)
            // The module stacked four rules of equal specificity and let
            // declaration order decide, so a watched episode that is also the
            // next one took the current look. One state at a time says the same
            // thing without depending on which utility Tailwind emits last —
            // and the combinations it drops (watched *and* current, missing
            // *and* current) cannot both be true of a real episode.
            const tileState = episode.missing_at
              ? 'missing'
              : nextEpisode?.id === episode.id
                ? 'current'
                : state?.finished
                  ? 'watched'
                  : 'default'
            const classes = `${TILE} ${TILE_STATE[tileState]}`
            return (
              <Link
                key={episode.id}
                to={routeHref('watch', { id: episode.id })}
                className={classes}
                aria-label={heading}
                title={heading}
              >
                <span className="text-base leading-[var(--leading-normal)] font-semibold">{number}</span>
                {ratio != null && ratio > 0 && !state?.finished ? (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[color:var(--media-line)]" aria-hidden="true">
                    <span
                      className="block h-full bg-[color:var(--accent)]"
                      style={{ width: `${Math.round(ratio * 100)}%` }}
                    />
                  </span>
                ) : null}
              </Link>
            )
          })}
        </div>
      </section>}
    </>
  )
}
