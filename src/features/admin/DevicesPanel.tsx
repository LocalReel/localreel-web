import { useSettings } from '../../app/settings'
import { fetchDevices, revokeDevice } from '../../data/client'
import { useQuery } from '../../data/hooks'
import { useT } from '../../i18n'
import { formatRelative } from '../../lib/format'
import { Empty } from '../../ui/Empty'
import { Icon } from '../../ui/Icons'
import { Panel } from '../../ui/Panel'
import { LoadingRow } from '../../ui/Spinner'
import { Notice, useAction } from './shared'
import styles from './Admin.module.css'

/**
 * Phones and tablets paired with a device token.
 *
 * These are separate from browser sessions: a native app keeps a bearer token
 * in the platform keystore and sends it on every media request, including Range
 * requests from the player. Ending one here makes that app sign in again; the
 * account's password is untouched.
 */
export function DevicesPanel() {
  const t = useT()
  const { settings } = useSettings()
  const devices = useQuery('admin:devices', fetchDevices, { staleTime: 10_000 })
  const action = useAction()

  const revoke = (id: string) =>
    action.run(`revoke:${id}`, async () => {
      await revokeDevice(id)
      await devices.reload()
    })

  return (
    <Panel
      title={t('accounts.devices.title')}
      note={t('accounts.devices.body')}
      tools={
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('common.refresh')}
          onClick={() => devices.reload()}
        >
          <Icon name="refresh" size={15} />
        </button>
      }
    >
      {action.error ? <Notice error={action.error} onDismiss={action.reset} /> : null}
      {devices.error ? <Notice error={devices.error} onDismiss={() => devices.reload()} /> : null}

      {devices.loading && devices.data === undefined ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : devices.error && devices.data === undefined ? null : (devices.data ?? []).length === 0 ? (
        <Empty title={t('accounts.devices.empty')} />
      ) : (
        <ul className={styles.sessionList}>
          {(devices.data ?? []).map(device => (
            <li key={device.id} className={styles.sessionItem}>
              <div className={styles.sessionWho}>
                <span className={styles.sessionUser}>{device.name}</span>
                <span className={styles.sessionAgent}>
                  {device.username}
                  {device.user_agent ? ` · ${device.user_agent}` : ''}
                </span>
              </div>
              <span className={styles.sessionWhen}>
                {t('accounts.devices.lastUsed', {
                  when: formatRelative(device.last_used_at, settings.lang),
                })}
              </span>
              <button
                type="button"
                className={styles.sessionRevoke}
                disabled={action.pending != null}
                onClick={() => void revoke(device.id)}
              >
                {action.pending === `revoke:${device.id}`
                  ? t('common.loading')
                  : t('accounts.devices.revoke')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
