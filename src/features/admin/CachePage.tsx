import { useEffect, useState } from 'react'

import { desktop, useCopy, type DesktopPaths, type StorageKey } from '../../desktop/desktop'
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
  const c = useCopy()
  const [paths, setPaths] = useState<DesktopPaths | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    const refresh = () => void desktop?.appPaths?.().then(value => {
      if (active) setPaths(value)
    }).catch(() => {})
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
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
  const editable = paths?.pending != null && desktop?.changeStorage != null
  async function changeLocation(key: StorageKey, cancel: boolean) {
    setChoosing(true)
    setFailed(false)
    try {
      const next = await desktop?.changeStorage?.(key, cancel)
      if (next) setPaths(next)
      else setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setChoosing(false)
    }
  }

  function locationRow(key: StorageKey, label: string, value?: string) {
    const target = paths?.pending?.[key]
    return {
      key, label,
      value: (
        <div className="lr-location">
          <div>
            <code>{value ?? '—'}</code>
            {target && <p role="status">{c('下次启动', 'Next launch')} → <code>{target}</code></p>}
          </div>
          {editable && value && (
            <Button size="sm" disabled={choosing}
              aria-label={target ? c('撤销更改', 'Undo change') + ' · ' + label : c('更改位置', 'Change location') + ' · ' + label}
              onClick={() => void changeLocation(key, !!target)}>
              {target ? c('撤销更改', 'Undo change') : c('更改位置', 'Change location')}
            </Button>
          )}
        </div>
      ),
    }
  }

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
      <Panel title={t('overview.paths')} note={editable ? c(
        '下次启动时会将文件复制到新位置，原文件保留。未单独设置的缓存随数据目录一起迁移。',
        'Files are copied on next launch. Originals are kept. Caches follow the data folder unless set separately.',
      ) : desktop ? t('desktop.storage.hint') : undefined}>
        {health.error != null && <Notice error={health.error} onDismiss={() => health.reload()} />}
        {failed && <p role="alert" className="text-[color:var(--danger)]">{c(
          '无法更改位置。请在程序和数据目录之外选择可写的文件夹，确保目标子目录尚不存在。',
          'Choose a writable folder outside the app and data folders. The destination subfolder must not already exist.',
        )}</p>}
        <FactList items={[
          ...(paths ? [{ key: 'app', label: t('desktop.storage.program'), value: paths.programDir, mono: true }] : []),
          locationRow('data', t('overview.paths.data'), health.data?.data_dir ?? paths?.dataRoot),
          locationRow('thumbnails', t('overview.paths.thumbnails'), health.data?.thumbnail_dir),
          locationRow('transcodes', t('overview.paths.transcodes'), health.data?.transcode_dir),
        ]} />
      </Panel>
    </div>
  )
}
