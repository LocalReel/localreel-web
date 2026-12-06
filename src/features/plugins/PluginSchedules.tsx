import { useSettings } from '../../app/settings'
import { deletePluginSchedule, fetchPluginSchedules } from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { PluginSchedule } from '../../data/types'
import { useT } from '../../i18n'
import { formatDateTime, formatRelative, formatSpan } from '../../lib/format'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { DataTable, type Column } from '../../ui/DataTable'
import { useConfirm } from '../../ui/Feedback'
import { Panel } from '../../ui/Panel'
import { Notice, useAction } from '../admin/shared'
import styles from '../admin/Admin.module.css'

/**
 * Schedules are the host's, not the plugin's.
 *
 * A plugin asks the host for a periodic callback and cannot run its own timer
 * or pick an interval outside the granted scope; the host stores one schedule
 * per plugin version and records every run in the audit trail. This table is
 * therefore the complete list: if it is not here, nothing will run.
 */
export function SchedulesSection({ pluginId }: { pluginId: string }) {
  const t = useT()
  const { settings } = useSettings()
  const lang = settings.lang
  const confirm = useConfirm()
  const schedules = useQuery(
    `plugins:schedules:${pluginId}`,
    () => fetchPluginSchedules(pluginId),
    { staleTime: 10_000 },
  )
  const action = useAction()
  const rows = schedules.data ?? []

  const revoke = async (entry: PluginSchedule) => {
    const ok = await confirm({
      title: t('plugins.schedules.revokePrompt', {
        plugin: entry.plugin_id,
        span: formatSpan(entry.interval_secs),
      }),
      body: t('plugins.schedules.revokeBody'),
      confirmLabel: t('plugins.schedules.revoke'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    await action.run(
      `schedule:${entry.id}`,
      () => deletePluginSchedule(entry.plugin_id, entry.plugin_version),
      () => schedules.reload(),
    )
  }

  const columns: Array<Column<PluginSchedule>> = [
    {
      key: 'interval',
      header: t('plugins.schedules.interval'),
      width: '9rem',
      render: entry => (
        <span className={styles.mono}>{formatSpan(entry.interval_secs)}</span>
      ),
    },
    {
      key: 'next',
      header: t('plugins.schedules.next'),
      width: '13rem',
      render: entry => <span>{formatRelative(entry.next_run_at, lang)}</span>,
    },
    {
      key: 'last',
      header: t('plugins.schedules.last'),
      width: '13rem',
      render: entry =>
        entry.last_run_at ? (
          <span>{formatDateTime(entry.last_run_at, lang)}</span>
        ) : (
          <span className={styles.hintLine}>{t('common.never')}</span>
        ),
    },
    {
      key: 'state',
      header: t('overview.status'),
      width: '9rem',
      render: entry =>
        entry.last_error ? (
          <Badge tone="warning">{t('plugins.schedules.error')}</Badge>
        ) : entry.enabled ? (
          <Badge tone="success">{t('plugins.schedules.enabled')}</Badge>
        ) : (
          <Badge tone="outline">{t('plugins.schedules.paused')}</Badge>
        ),
    },
    {
      key: 'detail',
      header: t('plugins.audit.detail'),
      render: entry =>
        entry.last_error ? (
          <span className={styles.clip} title={entry.last_error}>
            {entry.last_error}
          </span>
        ) : entry.payload && entry.payload !== 'null' ? (
          <span className={styles.clip} title={entry.payload}>
            <code>{entry.payload}</code>
          </span>
        ) : (
          <span className={styles.hintLine}>{t('common.none')}</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      width: '7rem',
      render: entry => (
        <Button
          size="sm"
          variant="ghost"
          loading={action.pending === `schedule:${entry.id}`}
          disabled={action.pending != null}
          onClick={() => void revoke(entry)}
        >
          {t('plugins.schedules.revoke')}
        </Button>
      ),
    },
  ]

  return (
    <Panel
      title={t('plugins.schedules.title')}
      note={t('plugins.schedules.body')}
      flush
      tools={
        <Button
          variant="ghost"
          size="sm"
          icon="refresh"
          aria-label={t('common.refresh')}
          loading={schedules.refreshing}
          onClick={() => schedules.reload()}
        />
      }
    >
      {action.error ? (
        <div className={styles.pad}>
          <Notice error={action.error} onDismiss={action.reset} />
        </div>
      ) : null}
      {schedules.error ? (
        <div className={styles.pad}>
          <Notice error={schedules.error} onDismiss={() => schedules.reload()} />
        </div>
      ) : null}
      {schedules.error && schedules.data === undefined ? null : (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={entry => String(entry.id)}
          loading={schedules.loading}
          empty={t('plugins.schedules.empty')}
          emptyBody={t('plugins.schedules.emptyBody')}
        />
      )}
    </Panel>
  )
}