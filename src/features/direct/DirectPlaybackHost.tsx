import { useCallback, useEffect, useRef, useState } from 'react'

import type { MediaFlow } from '../../../vendor/experiences/flow'
import { useT } from '../../i18n'
import { Icon } from '../../ui/Icons'
import { isVideoName } from '../browse/directory'
import {
  clearDirectProgress,
  loadDirectProgress,
  saveDirectProgress,
} from './directProgress'

export const PICK_LOCAL_FILE_EVENT = 'localreel:pick-local-file'
export const OPEN_FILE_OBJECT_EVENT = 'localreel:open-file-object'

/** Ask the mounted direct-playback host to open a file picker. */
export function pickLocalFile(): void {
  window.dispatchEvent(new Event(PICK_LOCAL_FILE_EVENT))
}

/** Open an already-selected File (for example from the local folder browser). */
export function openLocalFileObject(file: File): void {
  window.dispatchEvent(new CustomEvent(OPEN_FILE_OBJECT_EVENT, { detail: file }))
}

interface ActiveFile {
  url: string
  file: File
}

function isVideoFile(file: File): boolean {
  return (
    file.type.startsWith('video/') ||
    isVideoName(file.name)
  )
}

/**
 * Direct playback for a dropped or picked file.
 *
 * The file stays a browser File/object URL: no absolute local path is sent to
 * the server, nothing is indexed and nothing is scanned. A small local record
 * keyed by name+size+lastModified restores the position next time the same
 * file is opened this way. Closing the overlay releases the object URL.
 */
export function DirectPlaybackHost({ player }: { player?: MediaFlow['watch'] }) {
  const [paused, setPaused] = useState(true)
  const t = useT()
  const [active, setActive] = useState<ActiveFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [resumed, setResumed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const activeRef = useRef<ActiveFile | null>(null)
  const lastSavedAt = useRef(0)
  const [queue, setQueue] = useState<File[]>([])

  const releaseFile = useCallback(() => {
    const previous = activeRef.current
    if (!previous) return
    const video = videoRef.current
    if (video && video.readyState > 0 && !video.ended) {
      saveDirectProgress(previous.file, video.currentTime, video.duration, window.localStorage)
    }
    URL.revokeObjectURL(previous.url)
    activeRef.current = null
  }, [])

  const openFile = useCallback((file: File) => {
    releaseFile()
    const next = { url: URL.createObjectURL(file), file }
    activeRef.current = next
    setActive(next)
    setError(null)
    setResumed(false)
    lastSavedAt.current = 0
  }, [releaseFile])

  const openSelection = useCallback((files: File[]) => {
    const videos = files.filter(isVideoFile)
    if (!files.length) return
    setQueue(videos)
    openFile(videos[0] ?? files[0])
    if (!videos.length) setError(t('directPlayback.error'))
  }, [openFile, t])

  const close = useCallback(() => {
    releaseFile()
    setQueue([])
    setActive(null)
    setError(null)
    setResumed(false)
  }, [releaseFile])

  useEffect(() => () => releaseFile(), [releaseFile])

  useEffect(() => {
    const onPick = () => inputRef.current?.click()
    const onOpenObject = (event: Event) => {
      const file = (event as CustomEvent<unknown>).detail
      if (file instanceof File) openSelection([file])
    }
    const onDragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types?.includes('Files')) event.preventDefault()
    }
    const onDrop = (event: DragEvent) => {
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!files.length) return
      event.preventDefault()
      openSelection(files)
    }
    window.addEventListener(PICK_LOCAL_FILE_EVENT, onPick)
    window.addEventListener(OPEN_FILE_OBJECT_EVENT, onOpenObject)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener(PICK_LOCAL_FILE_EVENT, onPick)
      window.removeEventListener(OPEN_FILE_OBJECT_EVENT, onOpenObject)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [openSelection])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.fullscreenElement) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [active, close])

  const position = active ? queue.indexOf(active.file) : -1
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="video/*,.mkv,.webm,.mov,.m4v,.avi,.ts,.m2ts"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={event => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          openSelection(files)
        }}
      />
      {active ? (
        <div
          data-window="player"
          data-presentation={player?.presentation}
          style={player?.presentation === 'inline' ? {
            inset: '6vh 5vw', borderRadius: 'var(--radius-lg)', overflow: 'hidden',
            boxShadow: '0 0 0 100vmax rgb(0 0 0 / 65%)',
          } : undefined}
          role="dialog"
          aria-modal="true"
          aria-label={active.file.name}
          className="fixed inset-0 z-[100] flex flex-col bg-black text-white"
        >
          <header className="flex min-h-[3.25rem] items-center gap-3 px-4 py-2">
            <p className="min-w-0 flex-1 truncate text-sm font-medium">{active.file.name}</p>
            {queue.length > 1 && (
              <>
                <button type="button" disabled={position <= 0} className="p-2 disabled:opacity-40"
                  onClick={() => openFile(queue[position - 1])}>{t('directPlayback.previous')}</button>
                <span className="text-xs tabular-nums">{position + 1} / {queue.length}</span>
                <button type="button" disabled={position >= queue.length - 1} className="p-2 disabled:opacity-40"
                  onClick={() => openFile(queue[position + 1])}>{t('directPlayback.next')}</button>
              </>
            )}
            {resumed ? (
              <span className="text-xs text-[color:var(--fg-muted)]">
                {t('directPlayback.resume')}
              </span>
            ) : null}
            <button
              type="button"
              aria-label={t('directPlayback.close')}
              className="grid size-9 shrink-0 place-items-center rounded-[var(--radius-sm)] text-white hover:bg-white/10"
              onClick={close}
            >
              <Icon name="close" size={20} />
            </button>
          </header>
          {error ? (
            <div className="grid flex-1 place-items-center p-6 text-center text-sm text-[color:var(--fg-muted)]">
              {error}
            </div>
          ) : (
            <video
              key={active.url}
              ref={videoRef}
              src={active.url}
              controls
              autoPlay
              playsInline
              className="min-h-0 w-full flex-1 bg-black object-contain"
              onLoadedMetadata={() => {
                const video = videoRef.current
                if (!video) return
                const saved = loadDirectProgress(active.file, window.localStorage)
                if (saved > 0 && Number.isFinite(video.duration) && saved < video.duration - 2) {
                  video.currentTime = saved
                  setResumed(true)
                }
              }}
              onTimeUpdate={() => {
                const video = videoRef.current
                if (!video) return
                const now = Date.now()
                if (now - lastSavedAt.current < 1000) return
                lastSavedAt.current = now
                saveDirectProgress(active.file, video.currentTime, video.duration, window.localStorage)
              }}
              onPlay={() => setPaused(false)}
              onPause={() => {
                setPaused(true)
                const video = videoRef.current
                if (video) {
                  saveDirectProgress(active.file, video.currentTime, video.duration, window.localStorage)
                }
              }}
              onEnded={() => {
                clearDirectProgress(active.file, window.localStorage)
                if (queue[position + 1]) openFile(queue[position + 1])
                else if (player) close()
              }}
              onError={() => setError(t('directPlayback.error'))}
            />
          )}
          {player && !error && (
            <div className="flex justify-center gap-4 py-2" data-flow-controls>
              {player.controls.map(control => (
                <button key={control} type="button" className="rounded-md px-4 py-2 hover:bg-white/10"
                  onClick={() => {
                    const video = videoRef.current
                    if (!video) return
                    if (control === 'toggle') {
                      if (video.paused) void video.play().catch(() => setError(t('directPlayback.error')))
                      else video.pause()
                    } else if (Number.isFinite(video.duration)) {
                      const delta = control === 'rewind' ? -10 : 10
                      video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta))
                    }
                  }}>
                  {control === 'toggle' ? t(paused ? 'player.play' : 'player.pause') : control === 'rewind' ? '−10' : '+10'}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </>
  )
}
