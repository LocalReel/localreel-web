import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useT } from '../../i18n'
import { formatBytes } from '../../lib/format'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icons'
import { openLocalFileObject } from '../direct/DirectPlaybackHost'
import {
  breadcrumbs,
  buildDirectoryIndex,
  entriesAt,
  filterEntries,
  isVideoName,
  parentFolder,
  type DirectoryIndex,
} from './directory'

export const OPEN_LOCAL_BROWSER_EVENT = 'localreel:open-local-browser'

export function openLocalBrowser(): void {
  window.dispatchEvent(new Event(OPEN_LOCAL_BROWSER_EVENT))
}

/**
 * D01 local folder browsing, kept entirely on this device.
 *
 * A directory input is the only source of paths: the browser provides File
 * objects plus relative `webkitRelativePath` names. We build a transient tree,
 * allow breadcrumbs/back/forward/tree navigation and hand a selected video File
 * to the direct-playback host. Nothing is scanned, indexed, uploaded or kept
 * after the overlay closes.
 */
export function LocalBrowseHost() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState<DirectoryIndex | null>(null)
  const [path, setPath] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [cursor, setCursor] = useState(0)
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.setAttribute('webkitdirectory', '')
    input.setAttribute('directory', '')
  }, [])

  useEffect(() => {
    const onOpen = () => {
      // In the installed app this action opens the system picker directly.
      // Cancelling leaves the workspace where it was.
      if (document.documentElement.hasAttribute('data-cinema')) inputRef.current?.click()
      else setOpen(true)
    }
    window.addEventListener(OPEN_LOCAL_BROWSER_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_LOCAL_BROWSER_EVENT, onOpen)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setIndex(null)
    setPath('')
    setHistory([])
    setCursor(0)
    setQuery('')
  }, [])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const playerOpen = [...document.querySelectorAll('[role="dialog"]')].some(dialog =>
        dialog.querySelector('video'),
      )
      if (playerOpen) return
      event.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [close, open])

  const loadFiles = (files: File[]) => {
    if (files.length === 0) return
    setOpen(true)
    const built = buildDirectoryIndex(files)
    setIndex(built)
    setPath(built.rootPath)
    setHistory([built.rootPath])
    setCursor(0)
    setQuery('')
  }

  const navigateTo = (next: string, push = true) => {
    if (!index) return
    if (next === path) {
      setQuery('')
      return
    }
    setPath(next)
    setQuery('')
    if (!push) return
    setHistory(current => [...current.slice(0, cursor + 1), next])
    setCursor(current => current + 1)
  }

  const entries = useMemo(
    () => (index ? filterEntries(entriesAt(index, path), query) : []),
    [index, path, query],
  )
  const crumbs = useMemo(
    () => (index ? breadcrumbs(path, index.rootPath) : []),
    [index, path],
  )

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={event => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          loadFiles(files)
        }}
      />
      {open ? (
        <div
          data-window="folders"
          role="dialog"
          aria-modal="true"
          aria-label={t('desktop.browse.title')}
          className="fixed inset-0 z-[90] flex flex-col bg-[color:var(--bg)] text-[color:var(--fg)]"
        >
          <header className="flex flex-wrap items-center gap-3 border-b border-[color:var(--line)] px-4 py-3">
            <span
              className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]"
              aria-hidden="true"
            >
              <Icon name="folder" size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold">{t('desktop.browse.title')}</h2>
              <p className="text-xs text-[color:var(--fg-muted)]">
                {index
                  ? t('desktop.browse.summary', {
                      folders: index.allFolders.length - 1,
                      videos: index.videoCount,
                    })
                  : t('desktop.browse.hint')}
              </p>
            </div>
            <Button
              variant="secondary"
              icon="folder"
              onClick={() => inputRef.current?.click()}
            >
              {index ? t('desktop.browse.chooseAgain') : t('desktop.browse.choose')}
            </Button>
            <button
              type="button"
              aria-label={t('common.close')}
              className="grid size-9 place-items-center rounded-[var(--radius-sm)] text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)]"
              onClick={close}
            >
              <Icon name="close" size={18} />
            </button>
          </header>

          {!index ? (
            <div className="grid flex-1 place-items-center p-8 text-center">
              <div className="grid max-w-[38rem] justify-items-center gap-4">
                <span className="grid size-16 place-items-center rounded-full bg-[color:var(--bg-raised)] text-[color:var(--accent)]">
                  <Icon name="folder" size={28} />
                </span>
                <h3 className="font-[family-name:var(--font-display)] text-xl font-semibold">
                  {t('desktop.browse.emptyTitle')}
                </h3>
                <p className="text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
                  {t('desktop.browse.emptyBody')}
                </p>
                <Button
                  variant="primary"
                  icon="folder"
                  onClick={() => inputRef.current?.click()}
                >
                  {t('desktop.browse.choose')}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 border-b border-[color:var(--line)] px-4 py-2">
                <button
                  type="button"
                  aria-label={t('desktop.browse.back')}
                  title={t('desktop.browse.back')}
                  disabled={cursor <= 0}
                  className="grid size-8 place-items-center rounded-[var(--radius-xs)] text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] disabled:opacity-40"
                  onClick={() => {
                    if (cursor <= 0) return
                    setCursor(cursor - 1)
                    setPath(history[cursor - 1])
                    setQuery('')
                  }}
                >
                  <Icon name="chevron-left" size={16} />
                </button>
                <button
                  type="button"
                  aria-label={t('desktop.browse.forward')}
                  title={t('desktop.browse.forward')}
                  disabled={cursor >= history.length - 1}
                  className="grid size-8 place-items-center rounded-[var(--radius-xs)] text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] disabled:opacity-40"
                  onClick={() => {
                    if (cursor >= history.length - 1) return
                    setCursor(cursor + 1)
                    setPath(history[cursor + 1])
                    setQuery('')
                  }}
                >
                  <Icon name="chevron-right" size={16} />
                </button>
                <button
                  type="button"
                  aria-label={t('desktop.browse.up')}
                  title={t('desktop.browse.up')}
                  disabled={path === index.rootPath}
                  className="grid size-8 place-items-center rounded-[var(--radius-xs)] text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] disabled:opacity-40"
                  onClick={() => navigateTo(parentFolder(path, index.rootPath))}
                >
                  <Icon name="chevron-up" size={16} />
                </button>
                <nav
                  aria-label={t('desktop.browse.breadcrumb')}
                  className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-sm"
                >
                  {crumbs.map((crumb, position) => (
                    <span key={crumb.path} className="flex items-center gap-1 whitespace-nowrap">
                      {position > 0 ? <span className="text-[color:var(--fg-faint)]">/</span> : null}
                      <button
                        type="button"
                        className={`rounded-[var(--radius-xs)] px-1.5 py-0.5 ${
                          crumb.path === path
                            ? 'text-[color:var(--fg)]'
                            : 'text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)]'
                        }`}
                        onClick={() => navigateTo(crumb.path)}
                      >
                        {crumb.name}
                      </button>
                    </span>
                  ))}
                </nav>
                <div className="flex min-h-[2.125rem] items-center gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] bg-[color:var(--bg-raised)] px-2 text-[color:var(--fg-faint)]">
                  <Icon name="search" size={14} />
                  <input
                    type="search"
                    value={query}
                    aria-label={t('desktop.browse.search')}
                    placeholder={t('desktop.browse.search')}
                    className="w-40 min-w-0 border-0 bg-transparent text-sm text-[color:var(--fg)] outline-none placeholder:text-[color:var(--fg-faint)]"
                    onChange={event => setQuery(event.target.value)}
                  />
                </div>
              </div>

              <div className="flex min-h-0 flex-1">
                <aside className="hidden w-60 shrink-0 overflow-auto border-r border-[color:var(--line)] p-2 md:block">
                  <p className="px-2 py-1 text-xs font-medium tracking-[var(--tracking-kicker)] text-[color:var(--fg-faint)] uppercase">
                    {t('desktop.browse.folders')}
                  </p>
                  {index.allFolders.map(folder => (
                    <button
                      key={folder.path}
                      title={folder.path}
                      aria-current={folder.path === path ? 'location' : undefined}
                      type="button"
                      className={`block w-full truncate rounded-[var(--radius-xs)] py-1.5 pr-2 text-left text-sm ${
                        folder.path === path
                          ? 'bg-[color:var(--accent-soft)] text-[color:var(--accent)]'
                          : 'text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)]'
                      }`}
                      style={{ paddingLeft: `${folder.depth * 12 + 8}px` }}
                      onClick={() => navigateTo(folder.path)}
                    >
                      {folder.name}
                    </button>
                  ))}
                </aside>
                <div className="min-w-0 flex-1 overflow-auto p-4">
                  {entries.length === 0 ? (
                    <div className="grid h-full place-items-center text-sm text-[color:var(--fg-muted)]">
                      {query ? t('desktop.browse.noMatch') : t('desktop.browse.noFiles')}
                    </div>
                  ) : (
                    <ul className="grid gap-1">
                      {entries.map(entry => {
                        const isFolder = entry.kind === 'directory'
                        const playable = !isFolder && isVideoName(entry.name)
                        return (
                          <li key={entry.path}>
                            {isFolder ? (
                              <button
                                type="button"
                                className="flex w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm hover:bg-[color:var(--bg-hover)]"
                                onClick={() => navigateTo(entry.path)}
                              >
                                <Icon name="folder" size={17} />
                                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!playable}
                                className="flex w-full items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm enabled:hover:bg-[color:var(--bg-hover)] disabled:cursor-default disabled:opacity-50"
                                title={playable ? undefined : t('desktop.browse.unsupported')}
                                onClick={() => {
                                  if (playable && entry.file) openLocalFileObject(entry.file)
                                }}
                              >
                                <Icon name={playable ? 'film' : 'list'} size={17} />
                                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                                <span className="shrink-0 font-[family-name:var(--font-mono)] text-xs text-[color:var(--fg-faint)]">
                                  {formatBytes(entry.size)}
                                </span>
                              </button>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      ) : null}
    </>
  )
}
