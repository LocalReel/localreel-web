import { useEffect, useState } from 'react'

import { desktop } from '../../desktop/desktop'
import { fetchAdminHealth, fetchCacheStats, runCacheGc } from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { CacheGcResult } from '../../data/types'
import { useT } from '../../i18n'
import { formatBytes } from '../../lib/format'
import { Button } from '../../ui/Button'
import { Panel } from '../../ui/Panel'
import { LoadingRow } from '../../ui/Spinner'
import { FactList, Notice, useAction } from './shared'
import styles from './Admin.module.css'

/**
 * Cache is safe to empty: thumbnails and transcodes are rebuilt on demand.
 * The page therefore states the numbers plainly and offers one button, instead
 * of hiding the action behind a destructive flow it does not need.
 */
export function CachePage() {
  const t = useT()
  const health = useQuery('admin:health', fetchAdminHealth, { staleTime: 30_000 })
  const [paths, setPaths] = useState<{ programDir: string; dataRoot: string } | null>(null)
  useEffect(() => {
    let active = true
    void desktop?.appPaths?.().then(value => {
      if (active) setPaths(value)
    }).catch(() => {})
    return () => { active = false }
  }, [])
  const stats = useQuery('cache:stats', fetchCacheStats, { staleTime: 15_000 })
  const gc = useAction()
  const [result, setResult] = useState<CacheGcResult | null>(null)

  const clean = () => {
    void gc.run('gc', () => runCacheGc()).then(next => {
      if (!next) return
      setResult(next)
      stats.reload()
    })
  }

  const data = stats.data

  return (
    <div className={styles.stack}>
      <Panel
        title={t('cache.title')}
        note={t('cache.subtitle')}
        tools={
          <Button
            variant="primary"
            icon="trash"
            loading={gc.pending === 'gc'}
            disabled={gc.pending != null}
            onClick={clean}
          >
            {gc.pending === 'gc' ? t('cache.gc.running') : t('cache.action.gc')}
          </Button>
        }
      >
        {stats.error ? <Notice error={stats.error} onDismiss={() => stats.reload()} /> : null}
        {gc.error ? <Notice error={gc.error} onDismiss={gc.reset} /> : null}

        {data ? (
          <div className={styles.stackTight}>
            <div className="lr-storage">
              <strong>{formatBytes(data.total_bytes)}</strong> {t('cache.total')}
              <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true">
                <rect width="100" height="1" fill={data.total_bytes ? 'var(--lr-blue)' : 'var(--line)'} />
                <rect width={data.total_bytes ? 100 * data.transcode_bytes / data.total_bytes : 0} height="1" fill="var(--accent)" />
              </svg>
              <div>
                <span>{t('cache.transcodes')} · {t('cache.count', { count: data.transcode_count, size: formatBytes(data.transcode_bytes) })}</span>
                <span>{t('cache.thumbnails')} · {t('cache.count', { count: data.thumbnail_count, size: formatBytes(data.thumbnail_bytes) })}</span>
              </div>
            </div>
            {result ? (
              <p className={styles.ok}>
                {t('cache.gc.done', {
                  removed: result.removed,
                  freed: formatBytes(result.freed_bytes),
                  kept: result.kept,
                })}
              </p>
            ) : null}
            <p className={styles.hintLine}>{t('cache.gc.note')}</p>
          </div>
        ) : stats.loading ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : null}
      </Panel>
      <Panel title={t('overview.paths')} note={desktop ? t('desktop.storage.hint') : undefined}>
        {health.error != null && <Notice error={health.error} onDismiss={() => health.reload()} />}
        <FactList items={[
          ...(paths ? [{ key: 'app', label: t('desktop.storage.program'), value: paths.programDir, mono: true }] : []),
          { key: 'data', label: t('overview.paths.data'), value: paths?.dataRoot ?? health.data?.data_dir ?? '—', mono: true },
          { key: 'thumb', label: t('overview.paths.thumbnails'), value: health.data?.thumbnail_dir ?? '—', mono: true },
          { key: 'video', label: t('overview.paths.transcodes'), value: health.data?.transcode_dir ?? '—', mono: true },
        ]} />
      </Panel>
    </div>
  )
}
