import { useCopy } from '../../desktop/desktop'
import { useEffect, useState } from 'react'

import { fetchAdminHealth, fetchCacheStats, runCacheGc } from '../../data/client'
import { useQuery } from '../../data/hooks'
import { useT } from '../../i18n'
import { formatBytes } from '../../lib/format'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icons'
import { useAuth } from '../auth/context'

interface AppPaths {
  installRoot: string
  dataRoot: string
  programDir: string
}

interface PathsBridge {
  appPaths?: () => Promise<AppPaths | null>
}

function pathsBridge(): PathsBridge | null {
  const bridge = (window as { localreelDesktop?: PathsBridge }).localreelDesktop
  return bridge && typeof bridge.appPaths === 'function' ? bridge : null
}

/**
 * W5 storage summary: program and personal data are separate, the cache is
 * regenerable, and clearing it never touches media files. Only the local
 * desktop owner sees the program paths.
 */
export function DesktopStorageSection() {
  const t = useT()
  const c = useCopy()
  const { user, requireSignIn } = useAuth()
  const bridge = pathsBridge()
  const canManage = user.role === 'admin' || !requireSignIn
  const [paths, setPaths] = useState<AppPaths | null>(null)
  const [gcBusy, setGcBusy] = useState(false)
  const [gcError, setGcError] = useState<string | null>(null)
  const [gcFreed, setGcFreed] = useState<number | null>(null)

  const cacheStats = useQuery(
    canManage && bridge ? 'cache:stats' : null,
    fetchCacheStats,
    { staleTime: 15_000 },
  )
  const health = useQuery(
    canManage && bridge ? 'admin:health' : null,
    fetchAdminHealth,
    { staleTime: 30_000 },
  )

  useEffect(() => {
    if (!bridge || !canManage) return
    let alive = true
    bridge
      .appPaths?.()
      .then(next => {
        if (alive && next) setPaths(next)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [bridge, canManage])

  if (!bridge || !canManage) return null

  const stats = cacheStats.data
  const dataPath = paths?.dataRoot || health.data?.data_dir || '—'

  async function clearCache() {
    setGcBusy(true)
    setGcError(null)
    setGcFreed(null)
    try {
      const result = await runCacheGc()
      setGcFreed(result.freed_bytes)
      cacheStats.reload()
      health.reload()
    } catch (cause) {
      setGcError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setGcBusy(false)
    }
  }

  return (
    <section
      aria-labelledby="desktop-storage-heading"
      className="overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]"
    >
      {stats && <div className="lr-storage">
        <strong>{formatBytes(stats.total_bytes)}</strong> {c('缓存占用','of cached data')}
        <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="1" fill={stats.total_bytes ? 'var(--lr-blue)' : 'var(--line)'}/><rect width={stats.total_bytes ? 100*stats.transcode_bytes/stats.total_bytes : 0} height="1" fill="var(--accent)"/></svg>
        <div><span>{c('转码','Transcodes')} · {formatBytes(stats.transcode_bytes)}</span><span>{c('缩略图','Thumbnails')} · {formatBytes(stats.thumbnail_bytes)}</span></div>
      </div>}
      {cacheStats.error ? <button className="lr-btn" onClick={()=>cacheStats.reload()}>{c('读取缓存失败，重试','Could not read cache. Retry')}</button> : null}
      <header className="flex flex-wrap items-center gap-3 border-b border-[color:var(--line)] px-4 py-3">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]"
          aria-hidden="true"
        >
          <Icon name="folder" size={17} />
        </span>
        <h2
          id="desktop-storage-heading"
          className="text-base font-semibold text-[color:var(--fg)]"
        >
          {c('文件位置与清理','File locations and cleanup')}
        </h2>
      </header>
      <div className="divide-y divide-[color:var(--line)]">
        <div className="flex items-baseline justify-between gap-4 px-4 py-3">
          <span className="text-sm text-[color:var(--fg-muted)]">{t('desktop.storage.program')}</span>
          <span className="text-right font-[family-name:var(--font-mono)] text-xs text-[color:var(--fg)] [overflow-wrap:anywhere]">
            {paths?.programDir ?? '—'}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-4 px-4 py-3">
          <span className="text-sm text-[color:var(--fg-muted)]">{t('desktop.storage.data')}</span>
          <span className="text-right font-[family-name:var(--font-mono)] text-xs text-[color:var(--fg)] [overflow-wrap:anywhere]">
            {dataPath}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm text-[color:var(--fg-muted)]">{t('desktop.storage.cache')}</p>
            <p className="mt-0.5 text-xs text-[color:var(--fg-faint)]">
              {stats
                ? t('desktop.storage.cacheDetail', {
                    transcodes: stats.transcode_count,
                    thumbnails: stats.thumbnail_count,
                  })
                : cacheStats.error ? '—' : t('desktop.storage.loading')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-[family-name:var(--font-mono)] text-sm text-[color:var(--fg)]">
              {stats ? formatBytes(stats.total_bytes) : '—'}
            </span>
            <Button
              variant="secondary"
              icon="refresh"
              loading={gcBusy}
              disabled={gcBusy}
              onClick={() => void clearCache()}
            >
              {t('desktop.storage.gc')}
            </Button>
          </div>
        </div>
      </div>
      <div className="grid gap-1 border-t border-[color:var(--line)] px-4 py-3">
        {gcFreed !== null ? (
          <p role="status" className="text-sm text-[color:var(--fg)]">
            {t('desktop.storage.gcDone', { bytes: formatBytes(gcFreed) })}
          </p>
        ) : null}
        {gcError ? (
          <p role="alert" className="text-sm text-[color:var(--danger)]">
            {gcError}
          </p>
        ) : null}
        <p className="text-xs leading-[var(--leading-relaxed)] text-[color:var(--fg-faint)]">
          {t('desktop.storage.hint')}
        </p>
      </div>
    </section>
  )
}
