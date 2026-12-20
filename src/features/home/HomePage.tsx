import { useCallback, useEffect, useState } from 'react'

import { routeHref } from '../../app/match'
import { Link, navigate } from '../../app/router'
import {
  addSource,
  fetchFeed,
  fetchMedia,
  fetchSeries,
  scanSource,
  thumbnailUrlOf,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { FeedItem } from '../../data/types'
import { useT } from '../../i18n'
import { formatDuration, watchedPercent } from '../../lib/format'
import { episodeHeading } from '../../lib/text'
import { Button } from '../../ui/Button'
import { Empty } from '../../ui/Empty'
import { Icon } from '../../ui/Icons'
import { PageHeader, SectionTitle } from '../../ui/PageHeader'
import { CardBadge, CardMeta, PlayedBar, PosterFrame } from '../../components/cards'
import { CardGrid, CardRail, MediaCard, SeriesCard } from '../library/Cards'
import { useProgressIndex } from '../library/useProgress'
import { pickLocalFile } from '../direct/DirectPlaybackHost'
import { openLocalBrowser } from '../browse/LocalBrowseHost'
import { pageAllowsSection, useExperienceComposition } from '../experience/composition'

/**
 * Landing surface: keep watching, then shows, then what is new.
 *
 * The order answers the three questions a household actually has — "what was I
 * in the middle of", "what shows do I have", "what arrived" — instead of
 * showing one flat catalogue.
 */
export function HomePage() {
  const t = useT()
  const composition = useExperienceComposition()
  const home = (section: string) => pageAllowsSection(composition, 'home', section)
  const [desktopSkipped, setDesktopSkipped] = useState(false)
  const progress = useProgressIndex()
  const feed = useQuery('feed:200', () => fetchFeed(200), { staleTime: 30_000 })
  const series = useQuery('series', fetchSeries, { staleTime: 60_000 })
  const recent = useQuery('media:recent', () => fetchMedia({ limit: 12 }), { staleTime: 30_000 })

  const items = feed.data?.items ?? []
  const continuing = items.filter(item => item.position > 0 && !item.finished).slice(0, 10)
  const shows = series.data?.items.slice(0, 8) ?? []
  const newest = recent.data?.items ?? []
  // "Nothing here yet" is only true when both reads succeeded and came back
  // empty. A failed request must not be presented as an empty library, which
  // looks like the page quietly reset itself.
  const failed = Boolean(feed.error || recent.error)
  const emptyLibrary =
    !failed && !feed.loading && !recent.loading && items.length === 0 && newest.length === 0
  // Nothing was ever loaded and the read failed: say so, with a way out.
  const broken = failed && items.length === 0 && newest.length === 0
  const bridge = desktopBridge()
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)

  const addFolder = useCallback(async () => {
    if (!bridge || adding) return
    setAdding(true)
    setAddError(null)
    try {
      const picked = await bridge.pickFolder()
      if (!picked) return
      const source = await addSource(picked)
      await scanSource(source.id)
      navigate('/library')
      window.location.reload()
    } catch (cause) {
      setAddError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setAdding(false)
    }
  }, [adding, bridge])

  useEffect(() => {
    if (!bridge || emptyLibrary || broken) return
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        void addFolder()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addFolder, bridge, broken, emptyLibrary])

  if (broken) {
    return (
      <>
        <PageHeader title={t('home.title')} />
        <Empty
          title={t('common.error')}
          body={
            (feed.error ?? recent.error) instanceof Error
              ? ((feed.error ?? recent.error) as Error).message
              : String(feed.error ?? recent.error)
          }
          action={
            <Button
              variant="secondary"
              icon="refresh"
              onClick={() => {
                feed.reload()
                recent.reload()
              }}
            >
              {t('common.retry')}
            </Button>
          }
        />
      </>
    )
  }

  if (emptyLibrary) {
    if (bridge && !desktopSkipped) {
      return <DesktopFirstRun bridge={bridge} onSkip={() => setDesktopSkipped(true)} />
    }
    if (bridge) {
      return (
        <>
          <PageHeader title={t('home.title')} note={t('home.empty.body')} />
          <Empty
            title={t('home.empty.title')}
            body={t('home.empty.body')}
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  icon="folder"
                  onClick={() => setDesktopSkipped(false)}
                >
                  {t('desktop.firstRun.choose')}
                </Button>
                <Button variant="secondary" icon="play" onClick={pickLocalFile}>
                  {t('desktop.openLocalFile')}
                </Button>
                <Button variant="secondary" icon="folder" onClick={openLocalBrowser}>
                  {t('desktop.browseLocal')}
                </Button>
              </div>
            }
          />
        </>
      )
    }
    return (
      <>
        <PageHeader title={t('home.title')} note={t('home.empty.body')} />
        <Empty
          title={t('home.empty.title')}
          body={t('home.empty.body')}
          action={
            <Link to="/admin/sources">
              <Button variant="primary" icon="plus">
                {t('home.empty.action')}
              </Button>
            </Link>
          }
        />
      </>
    )
  }

  return (
    <div className="block">
      <PageHeader
        title={t('home.title')}
        note={t('home.subtitle')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {bridge ? (
              <Button variant="secondary" icon="folder" onClick={openLocalBrowser}>
                {t('desktop.browseLocal')}
              </Button>
            ) : null}
            {bridge ? (
              <Button variant="secondary" icon="play" onClick={pickLocalFile}>
                {t('desktop.openLocalFile')}
              </Button>
            ) : null}
            {bridge ? (
              <Button
                variant="secondary"
                icon="folder"
                loading={adding}
                disabled={adding}
                onClick={() => void addFolder()}
              >
                {t('desktop.addFolder')}
              </Button>
            ) : null}
            <Link to="/library">
              <Button variant="secondary" iconAfter="chevron-right">
                {t('library.title')}
              </Button>
            </Link>
          </div>
        }
      />

      {addError ? (
        <p role="alert" className="mb-4 text-sm text-[color:var(--danger)]">
          {addError}
        </p>
      ) : null}

      {home('continue') && continuing.length > 0 ? (
        <section aria-labelledby="continue-heading">
          <SectionTitle title={<span id="continue-heading">{t('home.continue')}</span>} />
          <CardRail>
            {continuing.map(item => (
              <ContinueCard key={item.id} item={item} />
            ))}
          </CardRail>
        </section>
      ) : null}

      {home('shows') && shows.length > 0 ? (
        <section aria-labelledby="shows-heading">
          <SectionTitle
            title={<span id="shows-heading">{t('home.shows')}</span>}
            action={
              <Link to="/library" className="overflow-hidden text-xs leading-[var(--leading-normal)] text-[color:var(--fg-faint)] text-ellipsis whitespace-nowrap">
                {t('home.viewAll')}
              </Link>
            }
          />
          <CardGrid>
            {shows.map(entry => (
              <SeriesCard key={entry.id} series={entry} />
            ))}
          </CardGrid>
        </section>
      ) : null}

      {home('newest') && newest.length > 0 ? (
        <section aria-labelledby="recent-heading">
          <SectionTitle title={<span id="recent-heading">{t('home.recent')}</span>} />
          <CardGrid>
            {newest.map(media => (
              <MediaCard key={media.id} media={media} progress={progress.get(media.id)} />
            ))}
          </CardGrid>
        </section>
      ) : null}

      {home('reels') && <section className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[color:var(--line)] p-6 [background:radial-gradient(120%_140%_at_100%_0%,color-mix(in_oklab,var(--accent)_12%,transparent),transparent_55%),var(--bg-raised)]" aria-label={t('home.reelsCta')}>
        <div className="grid gap-1">
          <p className="font-[family-name:var(--font-display)] text-xl leading-[var(--leading-normal)] font-medium">{t('home.reelsCta')}</p>
          <p className="text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)]">{t('home.reelsHint')}</p>
        </div>
        <Link to="/reels">
          <Button variant="primary" icon="play">
            {t('home.reelsCta')}
          </Button>
        </Link>
      </section>}
    </div>
  )
}

interface DesktopBridge {
  pickFolder: () => Promise<string | null>
  pickFiles: () => Promise<string[]>
}

/** Present only in the trusted local desktop window (see preload.js). */
function desktopBridge(): DesktopBridge | null {
  const bridge = (window as { localreelDesktop?: DesktopBridge }).localreelDesktop
  return bridge && typeof bridge.pickFolder === 'function' ? bridge : null
}

/**
 * O01 on the local desktop: choose a folder, add it as a source, start its
 * first scan and go to the library. Nothing is scanned before the user picks.
 */
function DesktopFirstRun({
  bridge,
  onSkip,
}: {
  bridge: DesktopBridge
  onSkip: () => void
}) {
  const t = useT()
  const [busy, setBusy] = useState<'idle' | 'picking' | 'indexing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [folder, setFolder] = useState<string | null>(null)

  async function chooseFolder() {
    setError(null)
    setBusy('picking')
    try {
      const picked = await bridge.pickFolder()
      if (!picked) {
        setBusy('idle')
        return
      }
      setFolder(picked)
      setBusy('indexing')
      const source = await addSource(picked)
      await scanSource(source.id)
      setBusy('idle')
      navigate('/library')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setBusy('idle')
    }
  }

  return (
    <div className="mx-auto grid max-w-[640px] justify-items-center gap-5 px-6 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-[color:var(--bg-raised)] text-[color:var(--accent)]">
        <Icon name="folder" size={28} />
      </span>
      <h1 className="font-[family-name:var(--font-display)] text-[length:var(--text-2xl)] font-semibold text-[color:var(--fg)]">
        {t('desktop.firstRun.title')}
      </h1>
      <p className="max-w-[46ch] text-base leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
        {t('desktop.firstRun.body')}
      </p>
      {folder ? (
        <p className="max-w-full break-all rounded-[var(--radius-sm)] bg-[color:var(--bg-raised)] px-3 py-2 text-sm text-[color:var(--fg-muted)]">
          {folder}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="max-w-[46ch] text-sm text-[color:var(--danger)]">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button
          variant="primary"
          size="lg"
          icon="folder"
          loading={busy !== 'idle'}
          disabled={busy !== 'idle'}
          onClick={() => void chooseFolder()}
        >
          {busy === 'idle'
            ? t('desktop.firstRun.choose')
            : busy === 'picking'
              ? t('desktop.firstRun.picking')
              : t('desktop.firstRun.indexing')}
        </Button>
        <Button variant="secondary" size="lg" disabled={busy !== 'idle'} onClick={onSkip}>
          {t('desktop.firstRun.later')}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          icon="play"
          disabled={busy !== 'idle'}
          onClick={pickLocalFile}
        >
          {t('desktop.openLocalFile')}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          icon="folder"
          disabled={busy !== 'idle'}
          onClick={openLocalBrowser}
        >
          {t('desktop.browseLocal')}
        </Button>
      </div>
      <p className="max-w-[46ch] text-sm text-[color:var(--fg-faint)]">
        {t('desktop.firstRun.hint')}
      </p>
    </div>
  )
}

function ContinueCard({ item }: { item: FeedItem }) {
  const t = useT()
  const poster = thumbnailUrlOf(item.thumbnail_path)
  const percent = watchedPercent(item.position, item.duration)
  const remaining = Math.max(0, item.duration - item.position)

  return (
    <>
      <PosterFrame
        to={routeHref('watch', { id: item.id })}
        poster={poster}
        // The wide crop: this shelf answers "what was I in the middle of", so a
        // frame of the episode reads better than a library poster.
        shape="wide"
        placeholder={<Icon name="film" size={24} />}
      >
        <CardBadge corner="bottom-right">{formatDuration(remaining)}</CardBadge>
        <PlayedBar ratio={percent / 100} />
      </PosterFrame>
      <CardMeta
        title={item.series_title ?? episodeHeading(item, t)}
        clamp={false}
        sub={
          <>
            {t('library.progress', { percent })}
            {item.episode != null ? ` · ${t('library.episode', { number: item.episode })}` : ''}
          </>
        }
      />
    </>
  )
}
