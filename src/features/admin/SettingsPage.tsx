import { useEffect, useState } from 'react'

import {
  fetchAuthStatus,
  fetchAutostart,
  setupOwner,
  fetchServerConfig,
  setAutostart,
  setRemoteAccess,
  setRequireSignIn,
  shutdown,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import { desktop } from '../../desktop/desktop'
import { TextField } from '../../ui/Field'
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
  const auth = useQuery(show('server') ? 'admin:owner' : null, fetchAuthStatus)
  const [username, setUsername] = useState('owner')
  const [password, setPassword] = useState('')
  const needsOwner = auth.data?.needs_owner && !config.data?.allow_remote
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
      body: t(current ? 'settings.server.remote.stopBody' : 'settings.server.remote.confirmBody'),
      confirmLabel: current ? t('settings.server.remote.off') : t('settings.server.remote.on'),
      cancelLabel: t('common.cancel'),
      danger: !current,
    })
    if (!ok) return
    await remote.run('remote', async () => {
      if (!current && needsOwner) {
        await setupOwner(username.trim(), password)
        setPassword('')
        auth.reload()
      }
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
                ...(config.data.lan && !config.data.loopback_only && config.data.lan_address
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
            {auth.error ? <Notice error={auth.error} onDismiss={() => auth.reload()} /> : null}
            {needsOwner ? (
              <div className="grid gap-3">
                <p className={styles.muted}>{t('settings.server.owner')}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField label={t('auth.field.username')} autoComplete="username"
                    value={username} onChange={event => setUsername(event.target.value)} />
                  <TextField type="password" label={t('auth.field.password')} autoComplete="new-password"
                    hint={t('auth.hint.password')} value={password} onChange={event => setPassword(event.target.value)} />
                </div>
              </div>
            ) : null}
            {remote.error ? <Notice error={remote.error} onDismiss={remote.reset} /> : null}

            <div className={styles.formFoot}>
              <Button
                variant={config.data.allow_remote ? 'secondary' : 'primary'}
                icon={config.data.allow_remote ? 'close' : 'globe'}
                loading={remote.pending === 'remote'}
                disabled={!!savedNotice || signInSaved || (!config.data.allow_remote &&
                  (!auth.data || !!auth.error || !!needsOwner && (!username.trim() || password.length < 8)))}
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
                disabled={config.data.require_sign_in_forced || !!savedNotice || signInSaved}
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

      {show('autostart') && desktop?.background ? <BackgroundSettings readWrite={desktop.background} /> : null}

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

function BackgroundSettings({ readWrite }: { readWrite: (enabled?: boolean) => Promise<boolean | null> }) {
  const t = useT()
  const [enabled, setEnabled] = useState<boolean | null>()
  const change = useAction()
  useEffect(() => {
    let active = true
    const refresh = () => void readWrite().then(value => {
      if (active) setEnabled(value)
    }).catch(() => { if (active) setEnabled(null) })
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [readWrite])

  return (
    <Panel title={t('settings.background')} note={t('settings.background.body')}>
      {enabled === null || change.error ? <p role="alert">{t('settings.background.error')}</p> : null}
      <div className={styles.formFoot}>
        <Button
          role="switch"
          aria-checked={!!enabled}
          disabled={typeof enabled !== 'boolean'}
          variant={enabled ? 'secondary' : 'primary'}
          loading={change.pending !== null}
          onClick={() => void change.run('background', async () => setEnabled(await readWrite(!enabled)))}
        >
          {t(enabled ? 'settings.background.disable' : 'settings.background.enable')}
        </Button>
      </div>
    </Panel>
  )
}
