import { useEffect, useRef, useState } from 'react'

import { Link } from '../../app/router'
import { createPairing, fetchDevices, fetchServerConfig, revokeDevice, type DeviceInfo, type PairingCode } from '../../data/client'
import { useInterval, useQuery } from '../../data/hooks'
import { useT } from '../../i18n'
import { Button } from '../../ui/Button'
import { useConfirm } from '../../ui/Feedback'
import { Panel } from '../../ui/Panel'
import { LoadingRow } from '../../ui/Spinner'
import { Notice, useAction } from './shared'

/**
 * Devices, and the code that pairs one.
 *
 * The pairing code replaces typing an address and a password onto a phone: the
 * console shows a QR (and the same code in text, for a phone with no camera),
 * and the phone trades it for the device token a password sign-in would have
 * produced. The code lives for two minutes and works once.
 *
 * The pairing happens in another device, so this page is the one place that has
 * to notice it without being reloaded: while a code is on screen the device list
 * is re-read every two seconds, and the first new device ends the wait.
 */
export function DevicesPage() {
  const t = useT()
  const devices = useQuery('admin:devices', fetchDevices, { staleTime: 15_000 })
  const config = useQuery('admin:config', fetchServerConfig)
  const lan = config.data?.lan && !config.data.loopback_only
  const ready = lan && config.data?.lan_address && !config.error
  const confirm = useConfirm()
  const action = useAction()
  const [pairing, setPairing] = useState<PairingCode | null>(null)
  const [remaining, setRemaining] = useState(0)
  // The devices that existed when the code was minted: anything else in a later
  // read is the phone that just paired.
  const known = useRef<Set<string> | null>(null)
  const [pairedAs, setPairedAs] = useState<string | null>(null)

  // The code carries its own deadline; the countdown is the only honest way to
  // show that it is not a permanent credential.
  useEffect(() => {
    if (!pairing) return
    const tick = () => {
      const left = Math.max(0, pairing.expires_at - Math.floor(Date.now() / 1000))
      setRemaining(left)
      if (left === 0) setPairing(null)
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [pairing])

  // A phone pairs out of band; without this the list only changes when the page
  // is remounted, which is what forced a person to leave and come back.
  useInterval(
    () => devices.reload(),
    pairing && !pairedAs ? 2000 : null,
  )

  useEffect(() => {
    if (!pairing || pairedAs || !devices.data) return
    // The first read after minting is the baseline, not a pairing: without this,
    // opening the page and pressing "Show a code" before the list had arrived
    // would report the devices that were already there as newly paired.
    if (!known.current) {
      known.current = new Set(devices.data.map(device => device.id))
      return
    }
    const fresh = devices.data.find(device => !known.current?.has(device.id))
    if (fresh) setPairedAs(fresh.name)
  }, [devices.data, pairing, pairedAs])

  const startPairing = async () => {
    if (!ready) return
    const minted = await action.run('pairing', () => createPairing())
    if (!minted) return
    known.current = devices.data ? new Set(devices.data.map(device => device.id)) : null
    setPairedAs(null)
    setPairing(minted)
  }

  const remove = async (device: DeviceInfo) => {
    const ok = await confirm({
      title: t('devices.revoke.title', { name: device.name }),
      body: t('devices.revoke.body'),
      confirmLabel: t('devices.revoke.confirm'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    await action.run(`revoke:${device.id}`, async () => {
      await revokeDevice(device.id)
      await devices.reload()
    })
  }

  return (
    <div className="grid gap-4">
      <Panel
        title={t('devices.pair.title')}
        note={t('devices.pair.body')}
        tools={
          <Button variant="secondary" disabled={!ready} onClick={() => void startPairing()} loading={action.pending === 'pairing'}>
            {pairing ? t('devices.pair.again') : t('devices.pair.action')}
          </Button>
        }
      >
        {action.error ? <Notice error={action.error} onDismiss={action.reset} /> : null}
        {config.error ? (
          <Notice error={config.error} onDismiss={() => config.reload()} />
        ) : config.loading ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : !ready ? (
          <div className="grid justify-items-start gap-3 text-sm">
            <p>{t(lan ? 'devices.pair.noAddress' : 'devices.pair.localOnly')}</p>
            <Link className="font-medium underline" to="/admin/settings">{t('devices.pair.network')}</Link>
          </div>
        ) : pairedAs ? (
          <div className="grid gap-2">
            <p className="text-sm text-[color:var(--fg)]">
              {t('devices.pair.paired', { name: pairedAs })}
            </p>
            <p className="text-sm text-[color:var(--fg-muted)]">
              {t('devices.pair.pairedNote')}
            </p>
          </div>
        ) : pairing ? (
          <div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)] sm:items-start">
            <div
              className="overflow-hidden rounded-[var(--radius-sm)] bg-white p-2"
              // The SVG is drawn by this install's own server from the payload
              // it just minted; there is no third-party markup in it.
              dangerouslySetInnerHTML={{ __html: pairing.qr_svg }}
            />
            <div className="grid gap-2">
              <p className="text-sm text-[color:var(--fg-muted)]">{t('devices.pair.scan')}</p>
              <p className="font-[family-name:var(--font-mono)] text-2xl tracking-[0.2em]">
                {pairing.code}
              </p>
              <p className="text-xs text-[color:var(--fg-faint)]">
                {t('devices.pair.manual', { address: pairing.address })}
              </p>
              <p className="text-xs text-[color:var(--warning,var(--accent))]">
                {t('devices.pair.expires', { seconds: remaining })}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[color:var(--fg-muted)]">{t('devices.pair.idle')}</p>
        )}
      </Panel>

      <Panel title={t('devices.list.title')} note={t('devices.list.body')} flush>
        {devices.loading && !devices.data ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : devices.data && devices.data.length > 0 ? (
          <ul className="divide-y divide-[color:var(--line)]">
            {devices.data.map(device => (
              <li key={device.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm">{device.name}</p>
                  <p className="truncate text-xs text-[color:var(--fg-faint)]">
                    {device.username} · {new Date(device.created_at * 1000).toLocaleDateString()}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => void remove(device)}
                  loading={action.pending === `revoke:${device.id}`}
                >
                  {t('devices.revoke.confirm')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-sm text-[color:var(--fg-muted)]">{t('devices.list.empty')}</p>
        )}
      </Panel>
    </div>
  )
}
