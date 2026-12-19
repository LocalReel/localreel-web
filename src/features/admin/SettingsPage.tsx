import { useState } from 'react'

import {
  fetchAutostart,
  fetchServerConfig,
  setAutostart,
  setRemoteAccess,
  setRequireSignIn,
  shutdown,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import { useT } from '../../i18n'
import { Button } from '../../ui/Button'
import { useConfirm } from '../../ui/Feedback'
import { Panel } from '../../ui/Panel'
import { LoadingRow } from '../../ui/Spinner'
import { FactList, Notice, useAction } from './shared'
import styles from './Admin.module.css'

type SettingsPart = 'server' | 'access' | 'autostart' | 'danger'

export function SettingsPage({ parts }: { parts: SettingsPart[] }) {
  const t = useT()
  const show = (part: SettingsPart) => parts.includes(part)
  const config = useQuery(show('server') || show('access') ? 'admin:config' : null, fetchServerConfig, { staleTime: 60_000 })
  const startup = useQuery(show('autostart') ? 'admin:autostart' : null, fetchAutostart, { staleTime: 15_000 })
  const confirm = useConfirm()
  const stop = useAction()
  const remote = useAction()
  const signIn = useAction()
  const autostart = useAction()
  const [stopped, setStopped] = useState(false)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)
  const [signInSaved, setSignInSaved] = useState(false)

  const toggleSignIn = async (current: boolean) => {
    const ok = await confirm({
      title: t(current ? 'settings.access.offConfirm' : 'settings.access.onConfirm'),
      body: t(current ? 'settings.access.offBody' : 'settings.access.onBody'),
      confirmLabel: t(current ? 'settings.access.disable' : 'settings.access.enable'),
      cancelLabel: t('common.cancel'),
      danger: current,
    })
    if (!ok) return
    await signIn.run('signin', async () => {
      await setRequireSignIn(!current)
      setSignInSaved(true)
      await config.reload()
    })
  }

  const toggleAutostart = async (next: boolean) => {
    await autostart.run('autostart', async () => {
      await setAutostart(next)
      await startup.reload()
    })
  }

  const toggleRemote = async (current: boolean) => {
    const ok = await confirm({
      title: current ? t('settings.server.remote.offConfirm') : t('settings.server.remote.onConfirm'),
      body: t('settings.server.remote.confirmBody'),
      confirmLabel: current ? t('settings.server.remote.off') : t('settings.server.remote.on'),
      cancelLabel: t('common.cancel'),
      danger: !current,
    })
    if (!ok) return
    await remote.run('remote', async () => {
      await setRemoteAccess(!current)
      setSavedNotice(t('settings.server.remote.saved'))
      await config.reload()
    })
  }

  const shutdownServer = async () => {
    const ok = await confirm({
      title: t('overview.shutdown.confirm'),
      body: t('overview.shutdown.body'),
      confirmLabel: t('overview.shutdown.action'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    await stop.run('shutdown', async () => {
      await shutdown()
      setStopped(true)
    })
  }

  return (
    <div className={styles.stack}>
      {show('server') ? (
      <Panel title={t('settings.server')} note={t('settings.server.body')}>
        {config.error ? <Notice error={config.error} onDismiss={() => config.reload()} /> : null}
        {config.data ? (
          <>
            <FactList
              items={[
                {
                  key: 'listen',
                  label: t('settings.server.listen'),
                  value: `${config.data.host}:${config.data.port}`,
                  mono: true,
                },
                {
                  key: 'mode',
                  label: t('overview.mode'),
                  value: config.data.mode,
                  mono: true,
                },
                {
                  key: 'lan',
                  label: t('settings.server.lan'),
                  value: config.data.lan
                    ? t('settings.server.lan.on')
                    : t('settings.server.lan.off'),
                },
                ...(config.data.lan_address
                  ? [
                      {
                        key: 'lanAddress',
                        label: t('settings.server.address'),
                        value: `http://${config.data.lan_address}`,
                        mono: true,
                      },
                    ]
                  : []),
              ]}
            />
            <p className={styles.muted}>{t('settings.server.hint')}</p>

            <div className={styles.formFoot}>
              <Button
                variant={config.data.allow_remote ? 'secondary' : 'primary'}
                icon={config.data.allow_remote ? 'close' : 'globe'}
                loading={remote.pending === 'remote'}
                onClick={() => void toggleRemote(config.data!.allow_remote)}
              >
                {config.data.allow_remote
                  ? t('settings.server.remote.off')
                  : t('settings.server.remote.on')}
              </Button>
            </div>
            {savedNotice ? <p className={styles.ok}>{savedNotice}</p> : null}
          </>
        ) : config.loading ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : null}
      </Panel>
      ) : null}

      {show('access') ? (
      <Panel title={t('settings.access')} note={t('settings.access.body')}>
        {signIn.error ? <Notice error={signIn.error} onDismiss={signIn.reset} /> : null}
        {config.data ? (
          <>
            <p className={styles.muted}>
              {config.data.require_sign_in
                ? t('settings.access.on')
                : t('settings.access.off')}
            </p>
            <div className={styles.formFoot}>
              <Button
                variant={config.data.require_sign_in ? 'secondary' : 'primary'}
                icon={config.data.require_sign_in ? 'close' : 'user'}
                loading={signIn.pending === 'signin'}
                disabled={config.data.require_sign_in_forced}
                onClick={() => void toggleSignIn(config.data!.require_sign_in)}
              >
                {config.data.require_sign_in
                  ? t('settings.access.disable')
                  : t('settings.access.enable')}
              </Button>
            </div>
            {config.data.require_sign_in_forced ? (
              <p className={styles.hintLine}>{t('settings.access.forced')}</p>
            ) : null}
            {signInSaved ? <p className={styles.ok}>{t('settings.access.saved')}</p> : null}
          </>
        ) : config.loading ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : null}
      </Panel>
      ) : null}

      {show('autostart') ? (
      <Panel title={t('settings.autostart')} note={t('settings.autostart.body')}>
        {autostart.error ? (
          <Notice error={autostart.error} onDismiss={autostart.reset} />
        ) : null}
        {startup.data ? (
          <>
            <p className={styles.muted}>
              {startup.data.enabled
                ? t('settings.autostart.on')
                : t('settings.autostart.off')}
            </p>
            <div className={styles.formFoot}>
              <Button
                variant={startup.data.enabled ? 'secondary' : 'primary'}
                icon={startup.data.enabled ? 'close' : 'play'}
                loading={autostart.pending === 'autostart'}
                onClick={() => void toggleAutostart(!startup.data!.enabled)}
              >
                {startup.data.enabled
                  ? t('settings.autostart.disable')
                  : t('settings.autostart.enable')}
              </Button>
            </div>
          </>
        ) : startup.loading ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : null}
      </Panel>
      ) : null}

      {show('danger') ? (
      <Panel title={t('settings.danger')} note={t('settings.danger.body')}>
        {stop.error ? <Notice error={stop.error} onDismiss={stop.reset} /> : null}
        {stopped ? (
          <p className={styles.ok}>{t('overview.shutdown.done')}</p>
        ) : (
          <div className={styles.formFoot}>
            <Button
              variant="danger"
              icon="alert"
              loading={stop.pending === 'shutdown'}
              onClick={() => void shutdownServer()}
            >
              {t('overview.shutdown.action')}
            </Button>
          </div>
        )}
      </Panel>
      ) : null}
    </div>
  )
}
