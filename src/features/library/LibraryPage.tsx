import { useEffect, useMemo, useRef, useState } from 'react'

import { fetchLibraryFolders, fetchMedia } from '../../data/client'
import { useDebounced, useQuery } from '../../data/hooks'
import type { Media, MediaFilter } from '../../data/types'
import { useT } from '../../i18n'
import { Link, useQueryParam } from '../../app/router'
import { Button } from '../../ui/Button'
import { Empty } from '../../ui/Empty'
import { Icon } from '../../ui/Icons'
import { PageHeader } from '../../ui/PageHeader'
import { Spinner } from '../../ui/Spinner'
import { Tabs } from '../../ui/Tabs'
import { CardGrid, MediaCard } from './Cards'
import { useProgressIndex } from './useProgress'

const PAGE_SIZE = 60

// Chip ids carry a prefix so a folder really named "all" or "root" cannot be
// mistaken for the two built-in choices.
const ALL = 'all:'
const ROOT = 'root:'
const FOLDER = 'folder:'

// `?folder=` on its own cannot be written: the query helper reads an empty
// value as "remove the parameter", and the files sitting directly in a source
// root are a real folder. A directory can never be called ".", so it is safe.
const ROOT_PARAM = '.'

/**
 * The full catalogue, one file per card.
 *
 * Home answers "what next"; this page answers "everything, findable". It is the
 * only surface that still lists files rather than shows, which is what a viewer
 * needs when the scanner could not group something.
 *
 * The chips are the folders the person made. `series_key` was our guess at how
 * a library is organised, and it powered a "short drama" tab that was wrong
 * whenever the guess was; folders are the structure that actually exists.
 */
export function LibraryPage() {
  const t = useT()
  const [query, setQuery] = useQueryParam('q')
  const [filterParam, setFilterParam] = useQueryParam('filter')
  const [archivedParam, setArchivedParam] = useQueryParam('archived')
  const [folderParam, setFolderParam] = useQueryParam('folder')

  // The library counted in one unit — clips and their running time — from the
  // same endpoint that lists the folders, so the number and the chips cannot
  // disagree.
  const folders = useQuery('library:folders', fetchLibraryFolders, {
    staleTime: 60_000,
  })

  // What goes to the server: null is the whole library, '' is the root folder.
  const folder = folderParam === ROOT_PARAM ? '' : folderParam
  const selected =
    folderParam === null
      ? ALL
      : folderParam === ROOT_PARAM
        ? ROOT
        : `${FOLDER}${folderParam}`

  const chooseFolder = (id: string) => {
    if (id === ALL) {
      setFolderParam(null)
    } else if (id === ROOT) {
      setFolderParam(ROOT_PARAM)
    } else {
      setFolderParam(id.slice(FOLDER.length))
    }
  }

  const folderItems = useMemo(
    () => [
      { id: ALL, label: t('library.filter.all'), count: folders.data?.total.clips },
      ...(folders.data?.folders ?? []).map(item =>
        item.path === ''
          ? { id: ROOT, label: t('library.folderRoot'), count: item.count }
          : { id: `${FOLDER}${item.path}`, label: item.path, count: item.count },
      ),
    ],
    [folders.data, t],
  )

  const [draft, setDraft] = useState(query ?? '')
  const debounced = useDebounced(draft, 250)
  // A hand-edited `?filter=` must not reach the API: an unknown value comes back
  // as a 400 and the page shows an error where "all" was meant.
  const filter: MediaFilter =
    filterParam === 'favorites' || filterParam === 'continue' ? filterParam : 'all'
  const includeArchived = archivedParam === '1'
  const progress = useProgressIndex()

  // What this page last wrote into the URL. The box must follow the URL when the
  // user navigates (back button, a link), but not when the page itself pushed
  // the trimmed value: doing that ate the space someone had just typed.
  const pushedQuery = useRef<string | null>(null)

  // Keep the box in sync when the URL changes underneath (back button, link).
  useEffect(() => {
    if (pushedQuery.current != null && pushedQuery.current === (query ?? '')) return
    setDraft(query ?? '')
  }, [query])

  useEffect(() => {
    const next = debounced.trim()
    if ((query ?? '') === next) return
    pushedQuery.current = next
    setQuery(next || null)
  }, [debounced, query, setQuery])

  const key = `media:list:${query ?? ''}:${filter}:${includeArchived ? '1' : '0'}:${JSON.stringify(folder)}`
  const first = useQuery<{ items: Media[]; total: number; next_cursor: number | null }>(
    key,
    () =>
      fetchMedia({
        q: query ?? undefined,
        filter,
        limit: PAGE_SIZE,
        offset: 0,
        include_archived: includeArchived,
        folder: folder ?? undefined,
      }),
    { staleTime: 20_000 },
  )

  const [extra, setExtra] = useState<Media[]>([])
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  // Where the *server* is in the list. It is deliberately not `items.length`:
  // de-duplication below can drop rows, and asking for `offset = merged length`
  // then re-fetches rows that are already on screen — which never advances, so
  // the button would spin forever.
  const [fetched, setFetched] = useState(0)
  const [exhausted, setExhausted] = useState(false)
  const generation = useRef(0)

  // A new query/filter/folder starts a new list; appended pages belong to the
  // old one.
  useEffect(() => {
    generation.current += 1
    setLoadingMore(false)
    setExtra([])
    setMoreError(null)
    setFetched(0)
    setExhausted(false)
  }, [key])

  // A refresh of the first page can shift every row (an item was added while the
  // scan was running), so the appended tail is merged by id instead of being
  // concatenated: the same file must not appear twice in one grid.
  const items = useMemo(() => {
    const seen = new Set<number>()
    const merged: Media[] = []
    for (const media of [...(first.data?.items ?? []), ...extra]) {
      if (seen.has(media.id)) continue
      seen.add(media.id)
      merged.push(media)
    }
    return merged
  }, [first.data?.items, extra])
  const total = first.data?.total ?? 0
  // A page shorter than the limit is the last one, whatever `total` says: it may
  // have been counted before the scan deleted something.
  const hasMore = !exhausted && items.length < total

  const loadMore = async () => {
    const ticket = generation.current
    setLoadingMore(true)
    setMoreError(null)
    try {
      const next = await fetchMedia({
        q: query ?? undefined,
        filter,
        limit: PAGE_SIZE,
        offset: fetched,
        include_archived: includeArchived,
        folder: folder ?? undefined,
      })
      if (generation.current !== ticket) return
      setFetched(current => current + next.items.length)
      if (next.items.length < PAGE_SIZE) setExhausted(true)
      setExtra(current => [...current, ...next.items])
    } catch (error) {
      if (generation.current === ticket) {
        setMoreError(error instanceof Error ? error.message : String(error))
      }
    } finally {
      if (generation.current === ticket) setLoadingMore(false)
    }
  }

  const searching = (query ?? '').trim().length > 0
  const filtered = filter !== 'all' || includeArchived || folder != null
  const hasFolders = (folders.data?.folders ?? []).length > 0

  return (
    <>
      <PageHeader
        kicker={t('nav.library')}
        title={t('library.title')}
        note={t('library.subtitle', {
          count: folders.data?.total.clips ?? total,
          hours: Math.round((folders.data?.total.duration ?? 0) / 3600),
        })}
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex h-[2.375rem] flex-1 basis-72 items-center gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] px-3 text-[color:var(--fg-faint)] focus-within:border-[color:var(--accent-quiet)]">
          <Icon name="search" size={16} />
          <input
            id="library-search"
            name="q"
            type="search"
            value={draft}
            placeholder={t('library.search')}
            aria-label={t('library.search')}
            className="min-w-0 flex-1 border-0 bg-transparent text-sm leading-[var(--leading-normal)] text-[color:var(--fg)] outline-none placeholder:text-[color:var(--fg-faint)]"
            onChange={event => setDraft(event.target.value)}
          />
          {draft ? (
            <button
              type="button"
              className="grid size-6 place-items-center rounded-[var(--radius-xs)] text-[color:var(--fg-faint)] hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)]"
              aria-label={t('common.close')}
              onClick={() => setDraft('')}
            >
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </div>

        <Tabs
          label={t('library.title')}
          value={filter}
          onChange={next => setFilterParam(next === 'all' ? null : next)}
          items={[
            { id: 'all', label: t('library.filter.all') },
            { id: 'continue', label: t('library.filter.continue') },
            { id: 'favorites', label: t('library.filter.favorites') },
          ]}
        />

        <button
          type="button"
          className="inline-flex min-h-[2.375rem] items-center gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] px-3 text-sm leading-[var(--leading-normal)] text-[color:var(--fg-muted)] aria-pressed:border-[color:var(--accent-quiet)] aria-pressed:text-[color:var(--accent)]"
          aria-pressed={includeArchived}
          onClick={() => setArchivedParam(includeArchived ? null : '1')}
        >
          <Icon name="folder" size={15} />
          {t('library.filter.archived')}
        </button>
      </div>

      {hasFolders ? (
        <div className="mb-5">
          <Tabs
            wrap
            label={t('library.folders')}
            value={selected}
            onChange={chooseFolder}
            items={folderItems}
          />
        </div>
      ) : null}

      {first.error && !first.data ? (
        <Empty
          title={t('common.error')}
          body={first.error instanceof Error ? first.error.message : String(first.error)}
          action={
            <Button variant="secondary" icon="refresh" onClick={() => first.reload()}>
              {t('common.retry')}
            </Button>
          }
        />
      ) : null}

      {first.error && first.data ? (
        <div className="mt-8 flex justify-center">
          <Button variant="secondary" icon="refresh" onClick={() => first.reload()}>
            {t('library.refreshFailed')}
          </Button>
        </div>
      ) : null}

      {first.loading && !first.data ? (
        <div className="grid place-items-center gap-2 py-16 text-center text-[color:var(--fg-muted)]">
          <Spinner large />
          <p>{t('common.loading')}</p>
        </div>
      ) : null}

      {!first.loading && items.length === 0 ? (
        <Empty
          title={searching ? t('library.empty.noResults', { query: query ?? '' }) : t('library.empty.title')}
          body={searching ? t('library.empty.noResultsBody') : t('library.empty.body')}
          action={
            searching || filtered ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setDraft('')
                  setQuery(null)
                  setFilterParam(null)
                  setArchivedParam(null)
                  setFolderParam(null)
                }}
              >
                {t('library.empty.clear')}
              </Button>
            ) : (
              <Link to="/admin/sources">
                <Button variant="primary" icon="folder">
                  {t('home.empty.action')}
                </Button>
              </Link>
            )
          }
        />
      ) : null}

      {items.length > 0 ? (
        <CardGrid>
          {items.map(media => (
            <MediaCard key={media.id} media={media} progress={progress.get(media.id)} />
          ))}
        </CardGrid>
      ) : null}

      {hasMore && items.length > 0 ? (
        <div className="mt-8 flex justify-center">
          <Button variant="secondary" loading={loadingMore} onClick={() => void loadMore()}>
            {loadingMore ? t('library.loadingMore') : t('library.loadMore')}
          </Button>
        </div>
      ) : null}

      {moreError ? <Empty title={t('common.error')} body={moreError} /> : null}
    </>
  )
}
