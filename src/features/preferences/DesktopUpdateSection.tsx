import { useEffect, useState } from 'react'

import { useT } from '../../i18n'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icons'

interface UpdateAsset {
  name: string
  url: string | null
  bytes: number
  sha256: string
}

interface DesktopUpdateState {
  revision: number
  phase: string
  fromVersion: string | null
  toVersion: string | null
  asset: UpdateAsset | null
  received: number
  total: number
  cancelable: boolean
  requiresRestart: boolean
  retryable: boolean
  errorCode: string | null
  errorMessage: string | null
  notes: string
  offline: boolean
  readySetupPath: string | null
  resumeAvailable: boolean
  checkFrequency: 'manual' | 'daily' | 'weekly'
}

interface DesktopUpdateBridge {
  status: () => Promise<DesktopUpdateState | null>
  check: () => Promise<DesktopUpdateState | null>
  download: () => Promise<DesktopUpdateState | null>
  cancelDownload: () => Promise<DesktopUpdateState | null>
  chooseOffline: () => Promise<DesktopUpdateState | null>
  installNow: () => Promise<DesktopUpdateState | null>
  setCheckFrequency: (frequency: 'manual' | 'daily' | 'weekly') => Promise<DesktopUpdateState | null>
  onState: (callback: (state: DesktopUpdateState) => void) => () => void
}

function updateBridge(): DesktopUpdateBridge | null {
  const bridge = (
    window as { localreelDesktop?: { update?: DesktopUpdateBridge } }
  ).localreelDesktop?.update
  return bridge && typeof bridge.status === 'function' ? bridge : null
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`
}

/**
 * Desktop-only update card (W4 UI subset). It only calls the whitelisted IPC
 * operations exposed by the trusted preload bridge; URLs, paths and commands
 * stay in the main process. Sign-in-off local mode still shows updates here.
 */
export function DesktopUpdateSection() {
  const t = useT()
  const bridge = updateBridge()
  const [state, setState] = useState<DesktopUpdateState | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  function accept(next: DesktopUpdateState) {
    setState(current => current && current.revision > next.revision ? current : next)
  }

  useEffect(() => {
    if (!bridge) return
    let alive = true
    const unsubscribe = bridge.onState(next => {
      if (alive) accept(next)
    })
    bridge
      .status()
      .then(next => {
        if (alive && next) accept(next)
      })
      .catch(() => {})
    return () => {
      alive = false
      unsubscribe()
    }
  }, [bridge])

  if (!bridge) return null

  const phase = state?.phase ?? 'idle'
  const percent =
    state && state.total > 0
      ? Math.min(100, Math.round((state.received / state.total) * 100))
      : null

  async function run(action: () => Promise<DesktopUpdateState | null>) {
    setBusy(true)
    setActionError(null)
    try {
      const next = await action()
      if (next) accept(next)
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  let message: string
  switch (phase) {
    case 'checking':
      message = t('desktop.update.checking')
      break
    case 'no_update':
      message = t('desktop.update.noUpdate')
      break
    case 'update_available':
      message = t('desktop.update.available', { version: state?.toVersion ?? '' })
      break
    case 'downloading':
      message = t('desktop.update.downloading', {
        received: formatBytes(state?.received ?? 0),
        total: formatBytes(state?.total ?? 0),
      })
      break
    case 'download_cancelled':
      message = t('desktop.update.cancelled')
      break
    case 'ready':
      message = state?.offline
        ? t('desktop.update.offlineReady', { version: state?.toVersion ?? '' })
        : t('desktop.update.ready', { version: state?.toVersion ?? '' })
      break
    case 'installing':
      message = t('desktop.update.installing')
      break
    case 'failed':
      message = t('desktop.update.failed', {
        message: state?.errorMessage || state?.errorCode || '',
      })
      break
    default:
      message = t('desktop.update.idle')
  }

  const locked = busy || phase === 'checking' || phase === 'downloading' || phase === 'installing'
  const showDownload = phase === 'update_available' || phase === 'download_cancelled'
  const showInstall = phase === 'ready'
  const showCancel = phase === 'downloading'
  const showRetryDownload = phase === 'failed' && Boolean(state?.asset) && state?.errorCode !== 'update.signature_invalid'

  return (
    <section
      aria-labelledby="desktop-update-heading"
      className="overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]"
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-[color:var(--line)] px-4 py-3">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]"
          aria-hidden="true"
        >
          <Icon name="download" size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id="desktop-update-heading"
            className="text-base font-semibold text-[color:var(--fg)]"
          >
            {t('desktop.update.title')}
          </h2>
          <p className="text-sm text-[color:var(--fg-muted)]">
            {t('desktop.update.current', { version: state?.fromVersion ?? '—' })}
          </p>
        </div>
      </header>
      <div className="grid gap-3 p-4">
        <p className="text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg)]" role="status">
          {message}
        </p>
        {state?.notes && phase === 'update_available' ? (
          <p className="max-h-40 overflow-auto rounded-[var(--radius-sm)] bg-[color:var(--bg)] p-3 text-sm whitespace-pre-wrap text-[color:var(--fg-muted)]">
            {state.notes}
          </p>
        ) : null}
        {phase === 'downloading' && percent !== null ? (
          <div
            className="h-2 overflow-hidden rounded-full bg-[color:var(--bg)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={t('desktop.update.title')}
          >
            <div
              className="h-full bg-[color:var(--accent)] transition-[width]"
              style={{ width: `${percent}%` }}
            />
          </div>
        ) : null}
        {actionError ? (
          <p role="alert" className="text-sm text-[color:var(--danger)]">
            {actionError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {showDownload ? (
            <Button
              variant="primary"
              icon="download"
              disabled={locked}
              onClick={() => void run(() => bridge.download())}
            >
              {state?.resumeAvailable ? t('desktop.update.resume') : t('desktop.update.download')}
            </Button>
          ) : null}
          {showRetryDownload ? (
            <Button
              variant="primary"
              icon="refresh"
              disabled={locked}
              onClick={() => void run(() => bridge.download())}
            >
              {state?.resumeAvailable ? t('desktop.update.resume') : t('desktop.update.retryDownload')}
            </Button>
          ) : null}
          {showCancel ? (
            <Button
              variant="secondary"
              icon="close"
              disabled={!state?.cancelable}
              onClick={() => void run(() => bridge.cancelDownload())}
            >
              {t('desktop.update.cancel')}
            </Button>
          ) : null}
          {showInstall ? (
            <Button
              variant="primary"
              icon="upload"
              disabled={locked}
              onClick={() => void run(() => bridge.installNow())}
            >
              {t('desktop.update.install')}
            </Button>
          ) : null}
          <Button
            variant={showInstall || showDownload ? 'secondary' : 'primary'}
            icon="refresh"
            disabled={locked || showInstall}
            onClick={() => void run(() => bridge.check())}
          >
            {phase === 'checking' ? t('desktop.update.checking') : t('desktop.update.check')}
          </Button>
          <Button
            variant="secondary"
            icon="folder"
            disabled={locked}
            onClick={() => void run(() => bridge.chooseOffline())}
          >
            {t('desktop.update.chooseOffline')}
          </Button>
        </div>
        <p className="text-xs leading-[var(--leading-relaxed)] text-[color:var(--fg-faint)]">
          <label htmlFor="desktop-update-frequency" className="mr-2">
            {t('desktop.update.frequency')}
          </label>
          <select
            id="desktop-update-frequency"
            value={state?.checkFrequency ?? 'manual'}
            disabled={phase === 'installing'}
            className="min-h-[2rem] rounded-[var(--radius-xs)] border border-[color:var(--line)] bg-[color:var(--bg)] px-2 text-xs text-[color:var(--fg)]"
            onChange={event =>
              void run(() =>
                bridge.setCheckFrequency(
                  event.target.value as 'manual' | 'daily' | 'weekly',
                ),
              )
            }
          >
            <option value="manual">{t('desktop.update.frequency.manual')}</option>
            <option value="daily">{t('desktop.update.frequency.daily')}</option>
            <option value="weekly">{t('desktop.update.frequency.weekly')}</option>
          </select>
        </p>
        <p className="text-xs leading-[var(--leading-relaxed)] text-[color:var(--fg-faint)]">
          {t('desktop.update.frequencyHint')}
        </p>
        <p className="text-xs leading-[var(--leading-relaxed)] text-[color:var(--fg-faint)]">
          {t('desktop.update.hint')}
        </p>
      </div>
    </section>
  )
}
