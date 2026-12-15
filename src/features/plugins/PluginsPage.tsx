import { useCopy } from '../../desktop/desktop'
import { useState } from 'react'

import { routeHref } from '../../app/match'
import { Link } from '../../app/router'
import { useSettings } from '../../app/settings'
import {
  fetchAudit,
  fetchPluginSchedules,
  fetchPlugins,
  fetchSandboxStatus,
  fetchVerifications,
  fetchVerificationAnchor,
  restartPlugin,
  setPluginEnabled,
  setCollectionEnabled,
  deleteCollection,
  fetchAdminCollections,
  verifyVerificationChain,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { PluginDescriptor } from '../../data/types'
import { useT } from '../../i18n'
import { formatDateTime, formatSpan } from '../../lib/format'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Empty } from '../../ui/Empty'
import { Icon } from '../../ui/Icons'
import { PageHeader, SectionTitle } from '../../ui/PageHeader'
import { Panel } from '../../ui/Panel'
import { LoadingRow } from '../../ui/Spinner'
import { Notice, buttonClass, pluginStateLabel, pluginStateTone, useAction } from '../admin/shared'
import styles from '../admin/Admin.module.css'
import { ExperienceSection } from './ExperienceSection'
import { InstallPluginDialog } from './InstallPluginDialog'

/**
 * One card per sidecar process, and one button for getting another one.
 *
 * This page answers "what is installed and is it running". Installing used to
 * live in a panel further down, behind a publisher and a signature field, and
 * the package pipeline (staged packages, verification log, package activity)
 * filled the rest of the scroll; all of it is now behind the header button or
 * folded into the trust panel, which is collapsed unless something is wrong.
 *
 * Capabilities, secrets, logs and the audit trail belong to the plugin's own
 * page, so the card links there rather than growing a second surface.
 */
type PluginView = 'all' | 'installed' | 'trust' | 'collections' | 'experiences'
export function PluginsPage({view = 'all'}: {view?: PluginView}) {
  const c = useCopy()
  const installed = view === 'all' || view === 'installed'
  const trust = view === 'all' || view === 'trust'
  const [filter, setFilter] = useState('')
  const t = useT()
  const { settings } = useSettings()
  const lang = settings.lang
  const plugins = useQuery(installed ? 'plugins' : null, fetchPlugins, { staleTime: 15_000 })
  const sandbox = useQuery(installed ? 'plugins:sandbox' : null, fetchSandboxStatus, { staleTime: 60_000 })
  const verifications = useQuery((installed || trust) ? 'plugins:verifications' : null, () => fetchVerifications(10), {
    staleTime: 15_000,
  })
  const chain = useQuery((installed || trust) ? 'plugins:chain' : null, verifyVerificationChain, { staleTime: 15_000 })
  const anchor = useQuery(trust ? 'plugins:anchor' : null, fetchVerificationAnchor, { staleTime: 30_000 })
  const audit = useQuery(trust ? 'plugins:package-audit' : null, () => fetchAudit(undefined, 50), {
    staleTime: 15_000,
  })
  const schedules = useQuery(installed ? 'plugins:schedules' : null, () => fetchPluginSchedules(), {
    staleTime: 15_000,
  })
  const [installOpen, setInstallOpen] = useState(false)
  const [trustOpen, setTrustOpen] = useState(view === 'trust')
  const [persistNote, setPersistNote] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const action = useAction()

  const copyAnchor = async () => {
    const value = anchor.data
    if (!value) return
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          { chain_hash: value.chain_hash, signature: value.signature, public_key: value.public_key, at: value.at },
          null,
          2,
        ),
      )
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // A browser that refuses the clipboard still shows the hash on screen.
    }
  }

  const toggle = async (plugin: PluginDescriptor) => {
    const result = await action.run(
      `toggle:${plugin.id}`,
      () => setPluginEnabled(plugin.id, !plugin.enabled, true),
      () => plugins.reload(),
    )
    if (result?.persisted === true) {
      setPersistNote(
        t(plugin.enabled ? 'plugins.action.persistedOff' : 'plugins.action.persistedOn'),
      )
    } else if (result?.persisted === false) {
      setPersistNote(t('plugins.action.persistedUnavailable'))
    }
  }

  const restart = (plugin: PluginDescriptor) => {
    void action.run(
      `restart:${plugin.id}`,
      () => restartPlugin(plugin.id),
      () => plugins.reload(),
    )
  }

  const rows = (plugins.data ?? []).filter(p => (p.name + ' ' + p.id).toLowerCase().includes(filter.trim().toLowerCase()))
  const packageAuditRows = (audit.data ?? [])
    .filter(entry => entry.action.startsWith('package.'))
    .slice(0, 10)
  const sandboxReady =
    sandbox.data?.app_container === true &&
    (sandbox.data.platform === 'linux'
      ? sandbox.data.unshare_present
      : sandbox.data.platform === 'windows'
        ? sandbox.data.wrapper_present
        : false)

  // Anything the operator has to act on is visible while the panel is closed.
  const trustNeedsAttention =
    chain.data?.valid === false ||
    chain.data?.anchor_valid === false ||
    (verifications.data ?? []).some(entry => !entry.signature_verified)

  return (
    <>
      {view === 'installed' && <div className="lr-plugin-tools">
        <input type="search" value={filter} onChange={event=>setFilter(event.target.value)} placeholder={c('筛选扩展','Filter extensions')} aria-label={c('筛选扩展','Filter extensions')}/>
        <Button variant="primary" icon="plus" onClick={()=>setInstallOpen(true)}>{t('plugins.install')}</Button>
      </div>}
      {view === 'installed' && (trustNeedsAttention || chain.error || verifications.error) ? <Link className="lr-warning" to="/plugins?panel=trust">{c('扩展验证需要检查，查看详情','Review extension verification issues')} →</Link> : null}
      {view === 'all' && <PageHeader
        kicker={t('nav.plugins')}
        title={t('plugins.title')}
        note={t('plugins.subtitle')}
        actions={
          <Button variant="primary" icon="plus" onClick={() => setInstallOpen(true)}>
            {t('plugins.install')}
          </Button>
        }
      />}
      <div className={styles.stack}>
        {action.error ? <Notice error={action.error} onDismiss={action.reset} /> : null}
        {persistNote ? (
          <p className={styles.hintLine} role="status">
            {persistNote}
          </p>
        ) : null}

        {installed && <Panel
          title={t('plugins.installed')}
          tools={
            <Button
              variant="ghost"
              size="sm"
              icon="refresh"
              aria-label={t('common.refresh')}
              loading={plugins.refreshing}
              onClick={() => plugins.reload()}
            />
          }
        >
          {sandbox.data ? (
            <div className={styles.cardMeta}>
              <Badge tone="outline">
                {t('plugins.sandbox.platform', { platform: sandbox.data.platform })}
              </Badge>
              <Badge tone={sandboxReady ? 'success' : 'warning'}>
                {sandboxReady ? t('plugins.sandbox.ready') : t('plugins.sandbox.unavailable')}
              </Badge>
              {sandbox.data.app_container &&
              sandbox.data.platform === 'windows' &&
              !sandbox.data.wrapper_present ? (
                <Badge tone="warning">{t('plugins.sandbox.wrapperMissing')}</Badge>
              ) : null}
              {sandbox.data.app_container &&
              !sandbox.data.unshare_present &&
              sandbox.data.platform === 'linux' ? (
                <Badge tone="warning">{t('plugins.sandbox.unshareMissing')}</Badge>
              ) : null}
            </div>
          ) : null}

          {plugins.error ? <Notice error={plugins.error} onDismiss={() => plugins.reload()} /> : null}

          {plugins.loading && plugins.data === undefined ? (
            <LoadingRow>{t('common.loading')}</LoadingRow>
          ) : plugins.error && plugins.data === undefined ? null : rows.length === 0 ? (
            filter.trim() ? <Empty title={c('没有匹配的扩展','No matching extensions')} /> : <Empty title={t('plugins.empty')} body={t('plugins.emptyBody')} />
          ) : (
            <div className={styles.cards}>
              {rows.map(plugin => (
                <article key={plugin.id} className={styles.card}>
                  <div className={styles.cardHead}>
                    <PluginMark id={plugin.id} name={plugin.name || plugin.id} />
                    <div className={styles.cardTitles}>
                      <h3 className={styles.cardTitle}>{plugin.name}</h3>
                      <span className={styles.cardVer}>
                        {t('plugins.version', { version: plugin.version })}
                      </span>
                    </div>
                    <Badge tone={pluginStateTone(plugin.state)}>
                      {pluginStateLabel(plugin.state, t)}
                    </Badge>
                  </div>

                  {/* The daily facts: how it talks, whether it is isolated, what
                      it may touch. Package path and restart count are debugging
                      detail and live on the plugin's own page. */}
                  <div className={styles.cardMeta}>
                    {plugin.transport ? (
                      <Badge tone="outline">
                        {t('plugins.transport', { transport: plugin.transport })}
                      </Badge>
                    ) : null}
                    <Badge tone={plugin.sandbox === 'appcontainer' ? 'success' : 'outline'}>
                      {plugin.sandbox === 'appcontainer'
                        ? t('plugins.sandbox.appcontainer')
                        : t('plugins.sandbox.none')}
                    </Badge>
                    {plugin.network ? <Badge tone="outline">{t('plugins.network')}</Badge> : null}
                    {(schedules.data ?? [])
                      .filter(entry => entry.plugin_id === plugin.id)
                      .map(entry => (
                        <Badge key={entry.id} tone={entry.last_error ? 'warning' : 'outline'}>
                          {t('plugins.schedules.every', {
                            span: formatSpan(entry.interval_secs),
                          })}
                        </Badge>
                      ))}
                    {plugin.permissions.map(permission => (
                      <span key={permission} className={styles.chip}>
                        {permission}
                      </span>
                    ))}
                  </div>

                  {plugin.error ? (
                    <p className={styles.badCount}>
                      {t('plugins.error.last')}: {plugin.error}
                    </p>
                  ) : null}

                  <div className={styles.cardFoot}>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="refresh"
                      loading={action.pending === `restart:${plugin.id}`}
                      disabled={!plugin.enabled || action.pending != null}
                      onClick={() => restart(plugin)}
                    >
                      {t('plugins.action.restart')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={action.pending === `toggle:${plugin.id}`}
                      disabled={action.pending != null}
                      onClick={() => toggle(plugin)}
                    >
                      {plugin.enabled
                        ? t('plugins.action.disable')
                        : t('plugins.action.enable')}
                    </Button>
                    <Link
                      to={routeHref('plugin', { id: plugin.id })}
                      className={buttonClass('secondary', 'sm')}
                    >
                      {t('plugins.action.open')}
                      <Icon name="chevron-right" size={15} />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Panel>}

        {/* Verification and package activity answer "can I trust this?", which
            nobody asks on a Tuesday: one line while it is healthy, everything
            when it is not. */}
        {trust && <Panel
          title={t('plugins.trust.title')}
          note={t('plugins.trust.note')}
          tools={
            <Button
              size="sm"
              variant="ghost"
              icon={trustOpen ? 'chevron-up' : 'chevron-down'}
              onClick={() => setTrustOpen(value => !value)}
            >
              {trustOpen ? t('plugins.trust.hide') : t('plugins.trust.show')}
            </Button>
          }
        >
          {chain.error ? (
            <Notice error={chain.error} onDismiss={() => chain.reload()} />
          ) : null}
          {verifications.error ? (
            <Notice error={verifications.error} onDismiss={() => verifications.reload()} />
          ) : null}
          {chain.data ? (
            <div className={styles.cardMeta}>
              <Badge tone={chain.data.valid ? 'success' : 'danger'}>
                {chain.data.valid
                  ? t('plugins.verifications.valid')
                  : t('plugins.verifications.broken', { id: chain.data.broken_at ?? '' })}
              </Badge>
              <Badge
                tone={
                  chain.data.anchor_valid === true
                    ? 'success'
                    : chain.data.anchored
                      ? 'warning'
                      : 'outline'
                }
              >
                {!chain.data.anchored
                  ? t('plugins.verifications.notAnchored')
                  : chain.data.anchor_valid
                    ? t('plugins.verifications.anchored')
                    : t('plugins.verifications.anchorInvalid')}
              </Badge>
              <span>{t('plugins.verifications.checked', { count: chain.data.checked })}</span>
              {chain.data.valid && !trustNeedsAttention ? (
                <span className={styles.muted}>{t('plugins.trust.allGood')}</span>
              ) : null}
            </div>
          ) : null}

          {trustOpen ? (
            <div className={styles.trustBody}>
              <SectionTitle title={t('plugins.verifications.anchorTitle')} />
              {anchor.error ? (
                <Notice error={anchor.error} onDismiss={() => anchor.reload()} />
              ) : null}
              {anchor.data ? (
                <div className={styles.cardMeta}>
                  <span>
                    {t('plugins.verifications.anchorLine', {
                      when: formatDateTime(anchor.data.at, lang),
                    })}
                  </span>
                  <code title={anchor.data.chain_hash}>
                    {anchor.data.chain_hash.slice(0, 16)}…
                  </code>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="copy"
                    aria-label={t('common.copy')}
                    onClick={() => void copyAnchor()}
                  >
                    {copied ? t('common.copied') : t('common.copy')}
                  </Button>
                </div>
              ) : anchor.loading && anchor.data === undefined ? (
                <LoadingRow>{t('common.loading')}</LoadingRow>
              ) : anchor.error && anchor.data === undefined ? null : (
                <p className={styles.muted}>{t('plugins.verifications.anchorNone')}</p>
              )}

              <SectionTitle title={t('plugins.verifications.title')} />
              {verifications.loading && verifications.data === undefined ? (
                <LoadingRow>{t('common.loading')}</LoadingRow>
              ) : verifications.error && verifications.data === undefined ? null : (
                (verifications.data ?? []).length === 0 ? (
                  <Empty
                    title={t('plugins.verifications.empty')}
                    body={t('plugins.verifications.emptyBody')}
                  />
                ) : (
                  <div className={styles.stack}>
                    {(verifications.data ?? []).map(entry => (
                      <div key={entry.id} className={styles.cardMeta}>
                        <span>
                          {entry.plugin_id}{' '}
                          {t('plugins.version', { version: entry.plugin_version })}
                        </span>
                        <code title={entry.package_sha256}>
                          {entry.package_sha256.slice(0, 12)}…
                        </code>
                        <Badge tone={entry.signature_verified ? 'success' : 'warning'}>
                          {entry.signature_verified
                            ? t('plugins.verifications.signatureOk')
                            : t('plugins.verifications.signatureBad')}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )
              )}

              <SectionTitle title={t('plugins.packageAudit.title')} />
              {audit.error ? (
                <Notice error={audit.error} onDismiss={() => audit.reload()} />
              ) : null}
              {audit.loading && audit.data === undefined ? (
                <LoadingRow>{t('common.loading')}</LoadingRow>
              ) : audit.error && audit.data === undefined ? null : packageAuditRows.length === 0 ? (
                <Empty
                  title={t('plugins.packageAudit.empty')}
                  body={t('plugins.packageAudit.emptyBody')}
                />
              ) : (
                <div className={styles.stack}>
                  {packageAuditRows.map(entry => (
                    <div key={entry.id} className={styles.cardMeta}>
                      <span>
                        <strong>{entry.action}</strong> {entry.plugin_id}
                      </span>
                      <Badge tone={entry.result === 'rejected' ? 'warning' : 'success'}>
                        {entry.result ?? t('common.none')}
                      </Badge>
                      {entry.detail ? (
                        <span className={styles.muted}>{entry.detail}</span>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </Panel>}
        {(view === 'all' || view === 'collections') && <CollectionsPanel />}
        {(view === 'all' || view === 'experiences') && <ExperienceSection />}
      </div>

      <InstallPluginDialog
        open={installOpen}
        onClose={() => setInstallOpen(false)}
        onInstalled={() => void plugins.reload()}
      />
    </>
  )
}

/**
 * Category shelves proposed by plugins. A plugin can only name series it can
 * already see; disabling or deleting here is the host's review step.
 */
function CollectionsPanel() {
  const t = useT()
  const collections = useQuery('admin:collections', fetchAdminCollections, { staleTime: 15_000 })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const rows = collections.data?.collections ?? []

  const run = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)
    setError(null)
    try {
      await work()
      collections.reload()
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Panel title={t('collections.title')} note={t('collections.subtitle')}>
      {error ? <Notice error={error} onDismiss={() => setError(null)} /> : null}
      {collections.loading && collections.data === undefined ? (
        <LoadingRow>{t('common.loading')}</LoadingRow>
      ) : rows.length === 0 ? (
        <Empty title={t('collections.empty')} body={t('collections.emptyBody')} />
      ) : (
        <div className={styles.stack}>
          {rows.map(item => (
            <div key={item.id} className={styles.rowBetween}>
              <div>
                <strong>{item.title}</strong>
                <div className={styles.muted}>
                  {item.plugin_id} · {t('collections.count', { count: item.count })}
                </div>
              </div>
              <div className={styles.cardMeta}>
                <Badge tone={item.enabled ? 'success' : 'warning'}>
                  {t(item.enabled ? 'collections.enabled' : 'collections.disabled')}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === item.id}
                  onClick={() =>
                    void run(item.id, () => setCollectionEnabled(item.id, !item.enabled))
                  }
                >
                  {t(item.enabled ? 'collections.disable' : 'collections.enable')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busy === item.id}
                  onClick={() => void run(item.id, () => deleteCollection(item.id))}
                >
                  {t('common.delete')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

/**
 * The package icon, or a monogram when there is none.
 *
 * A plugin may declare an icon in its manifest; the server reads it out of the
 * package it installed and serves it here. Anything that fails to load — no
 * icon, a broken file, a plugin that was removed — falls back to the monogram,
 * so the list never shows a broken image frame.
 */
export function PluginMark({ id, name }: { id: string; name: string }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span className={styles.pluginMark} aria-hidden="true">
        {monogram(name)}
      </span>
    )
  }
  return (
    <img
      className={styles.pluginMark}
      src={`/api/v1/plugins/${encodeURIComponent(id)}/icon`}
      alt=""
      aria-hidden="true"
      onError={() => setFailed(true)}
    />
  )
}

/**
 * Two characters that stand in for a package icon when the package has none.
 *
 * Identically shaped rows are hard to scan, so the first letters of a name (the
 * first character, for a CJK name) at least make a plugin recognisable before
 * you read it.
 */
export function monogram(name: string): string {
  const words = name.trim().split(/[\s_\-.]+/).filter(Boolean)
  if (words.length === 0) return '?'
  const initials = words
    .slice(0, 2)
    .map(word => Array.from(word)[0] ?? '')
    .join('')
  return initials.toUpperCase().slice(0, 2)
}
