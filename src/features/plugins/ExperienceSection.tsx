import { useRef, useState } from 'react'

import {
  fetchExperienceCatalog,
  inspectExperiencePackage,
  publishExperiencePackage,
  removeExperiencePackage,
  withdrawExperiencePackage,
  type ExperienceEntry,
  type ExperienceInspection,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import { useLang, useT } from '../../i18n'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Empty } from '../../ui/Empty'
import { Panel } from '../../ui/Panel'
import { SectionTitle } from '../../ui/PageHeader'
import { LoadingRow } from '../../ui/Spinner'
import { Notice } from '../admin/shared'
import {
  describeEntry,
  describeInspection,
  distributionLabels,
  fileCountLabel,
  sanitizeExperienceError,
  type ComponentView,
  type DistributionLabels,
} from './experienceDistribution'

/**
 * Publishing experience packages from the console.
 *
 * Two package formats are accepted by the same admin endpoints: the legacy
 * `.lrexp` experience and the unified `.lrplug` package (T11). The server
 * detects the format of the uploaded bytes; the console only chooses what to
 * show. Legacy responses keep their old fields; a unified inspection adds the
 * format, the component list and the signature state. The server verifies the
 * package on inspect and publish; publishing never installs anything anywhere.
 */
export function ExperienceSection() {
  const t = useT()
  const { lang } = useLang()
  const labels = distributionLabels(lang)
  const catalog = useQuery('experiences', fetchExperienceCatalog, { staleTime: 10_000 })
  const [inspection, setInspection] = useState<ExperienceInspection | null>(null)
  const [pending, setPending] = useState<File | null>(null)
  const [replace, setReplace] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const choose = async (file: File | null) => {
    setError(null)
    setNote(null)
    setInspection(null)
    setPending(file)
    if (!file) return
    setBusy(true)
    try {
      setInspection(await inspectExperiencePackage(file))
    } catch (cause) {
      // Server diagnostics can contain local paths or key material; the shared
      // notice would render them, so sanitize before storing/displaying.
      setError(sanitizeExperienceError(cause))
      setPending(null)
    } finally {
      setBusy(false)
    }
  }

  const publish = async () => {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const result = await publishExperiencePackage(pending, replace)
      setNote(`${result.entry.id} ${result.entry.version} — ${result.entry.digest.slice(0, 12)}…`)
      setInspection(null)
      setPending(null)
      setReplace(false)
      if (fileInput.current) fileInput.current.value = ''
      catalog.reload(true)
    } catch (cause) {
      setError(sanitizeExperienceError(cause))
    } finally {
      setBusy(false)
    }
  }

  const entries = catalog.data?.entries ?? []
  const published = entries.filter(entry => entry.status === 'published')
  const view = describeInspection(inspection, lang)

  return (
    <section>
      <SectionTitle title={t('console.experiences.title')} />
      <a className="mb-4 inline-block text-[color:var(--accent)] underline" href="/?recover-ui=1">
        {lang === 'zh' ? '管理本机界面与恢复选项' : 'Manage this device’s interface and recovery'}
      </a>
      <Panel title={t('console.experiences.uploadTitle')} note={t('console.experiences.uploadNote')}>
        <div className="grid gap-4 px-5 py-4">
          <p className="max-w-[70ch] text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
            {t('console.experiences.explain')}
          </p>
          <p className="max-w-[70ch] text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
            {labels.formatNote}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInput}
              type="file"
              accept=".lrexp,.lrplug,application/zip"
              aria-label={labels.choose}
              onChange={event => void choose(event.target.files?.[0] ?? null)}
              className="text-sm"
            />
            {busy ? <LoadingRow>{t('console.experiences.checking')}</LoadingRow> : null}
          </div>

          {error ? <Notice error={error} onDismiss={() => setError(null)} /> : null}
          {note ? (
            <p className="text-sm text-[color:var(--success)]">
              {t('console.experiences.published')}: <code>{note}</code>
            </p>
          ) : null}

          {inspection && view ? (
            <div className="grid gap-3 rounded-[var(--radius-sm)] border border-[color:var(--line)] p-4">
              <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
                {view.name}
                <Badge tone="neutral">{view.version}</Badge>
                <Badge tone="neutral">{view.kind}</Badge>
                <Badge tone="outline" title={view.formatDetail}>
                  {view.formatBadge}
                </Badge>
                <Badge tone={view.signature.tone} title={labels.signature}>
                  {view.signature.state}
                </Badge>
              </h3>
              <p className="text-sm text-[color:var(--fg-muted)]">{view.description}</p>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                {view.format === 'unified' ? (
                  <>
                    <dt className="text-[color:var(--fg-faint)]">{labels.format}</dt>
                    <dd>
                      <code className="text-xs">{view.formatDetail}</code>
                    </dd>
                    <dt className="text-[color:var(--fg-faint)]">{labels.publisher}</dt>
                    <dd>{view.publisher ?? '—'}</dd>
                  </>
                ) : null}
                <dt className="text-[color:var(--fg-faint)]">
                  {t('console.experiences.permissions')}
                </dt>
                <dd>{view.permissions.join(', ') || '—'}</dd>
                <dt className="text-[color:var(--fg-faint)]">
                  {t('console.experiences.capabilities')}
                </dt>
                <dd>{view.capabilities.join(', ') || '—'}</dd>
                {view.format === 'unified' ? (
                  <>
                    <dt className="text-[color:var(--fg-faint)]">{labels.files}</dt>
                    <dd>{view.filesCount > 0 ? fileCountLabel(view.filesCount, lang) : '—'}</dd>
                  </>
                ) : null}
                <dt className="text-[color:var(--fg-faint)]">{t('console.experiences.digest')}</dt>
                <dd>
                  <code className="text-xs break-all">{view.digest}</code>
                </dd>
              </dl>
              {view.format === 'unified' ? (
                <div className="grid gap-2">
                  <h4 className="text-sm font-semibold">{labels.components}</h4>
                  {view.components.length === 0 ? (
                    <p className="text-sm text-[color:var(--fg-faint)]">—</p>
                  ) : (
                    <ul className="grid gap-2">
                      {view.components.map(component => (
                        <ComponentCard
                          key={component.id}
                          component={component}
                          labels={labels}
                        />
                      ))}
                    </ul>
                  )}
                  {!view.androidReady ? (
                    <p className="text-sm text-[color:var(--warning)]">{labels.pluginOnlyNote}</p>
                  ) : null}
                </div>
              ) : null}
              {!view.publishable ? (
                <p className="text-sm text-[color:var(--danger)]" role="alert">
                  {labels.signatureBlocked}
                </p>
              ) : null}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={replace}
                  onChange={event => setReplace(event.target.checked)}
                />
                {t('console.experiences.replace')}
              </label>
              <div>
                <Button onClick={() => void publish()} disabled={busy || !view.publishable}>
                  {t('console.experiences.publish')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </Panel>

      <SectionTitle
        title={t('console.experiences.publishedList')}
        action={
          catalog.data ? (
            <span className="text-sm text-[color:var(--fg-faint)]">
              {t('console.experiences.revision', { revision: catalog.data.revision })}
            </span>
          ) : null
        }
      />
      <Panel title={t('console.experiences.publishedList')}>
        {catalog.loading && published.length === 0 ? (
          <LoadingRow>{t('console.experiences.loading')}</LoadingRow>
        ) : published.length === 0 ? (
          <Empty
            title={t('console.experiences.emptyTitle')}
            body={t('console.experiences.emptyBody')}
          />
        ) : (
          <ul className="divide-y divide-[color:var(--line)]">
            {published.map(entry => (
              <ExperienceRow
                key={`${entry.id}@${entry.version}`}
                entry={entry}
                lang={lang}
                onChanged={() => catalog.reload(true)}
              />
            ))}
          </ul>
        )}
      </Panel>
    </section>
  )
}

/** One component of a unified `.lrplug` package, as the preflight reports it. */
function ComponentCard({
  component,
  labels,
}: {
  component: ComponentView
  labels: DistributionLabels
}) {
  const t = useT()
  const roles = component.roles.length > 0 ? component.roles.join(', ') : '—'
  return (
    <li className="grid gap-2 rounded-[var(--radius-sm)] border border-[color:var(--line)] p-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <strong>{component.title || component.id}</strong>
        {component.title && component.title !== component.id ? (
          <code className="text-xs text-[color:var(--fg-faint)]">{component.id}</code>
        ) : null}
        {component.runtime ? <Badge tone="neutral">{component.runtime}</Badge> : null}
        <Badge tone={component.required ? 'accent' : 'outline'}>
          {component.required ? t('common.required') : t('common.optional')}
        </Badge>
      </div>
      {component.description ? (
        <p className="text-sm text-[color:var(--fg-muted)]">{component.description}</p>
      ) : null}
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-[color:var(--fg-faint)]">{labels.roles}</dt>
        <dd>{roles}</dd>
        {component.group ? (
          <>
            <dt className="text-[color:var(--fg-faint)]">{labels.group}</dt>
            <dd>{component.group}</dd>
          </>
        ) : null}
        {component.platforms.length > 0 ? (
          <>
            <dt className="text-[color:var(--fg-faint)]">{labels.platforms}</dt>
            <dd>{component.platforms.join(', ')}</dd>
          </>
        ) : null}
        {component.host ? (
          <>
            <dt className="text-[color:var(--fg-faint)]">{labels.hostApi}</dt>
            <dd>
              {component.host.min} – {component.host.max}
            </dd>
          </>
        ) : null}
        <dt className="text-[color:var(--fg-faint)]">{t('console.experiences.permissions')}</dt>
        <dd>{component.permissions.join(', ') || '—'}</dd>
        <dt className="text-[color:var(--fg-faint)]">{t('console.experiences.capabilities')}</dt>
        <dd>{component.capabilities.join(', ') || '—'}</dd>
      </dl>
    </li>
  )
}

function ExperienceRow({
  entry,
  lang,
  onChanged,
}: {
  entry: ExperienceEntry
  lang: string
  onChanged: () => void
}) {
  const t = useT()
  const labels = distributionLabels(lang)
  const row = describeEntry(entry, lang)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
      onChanged()
    } catch (cause) {
      setError(sanitizeExperienceError(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="grid gap-2 px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <strong>{row?.name ?? entry.id}</strong>
          <span className="text-[color:var(--fg-faint)]">{entry.id}</span>
          <Badge tone="neutral">{entry.version}</Badge>
          {row ? (
            <Badge tone="outline" title={row.formatDetail}>
              {row.formatBadge}
            </Badge>
          ) : null}
          {row?.signature ? (
            <Badge tone={row.signature.tone} title={labels.signature}>
              {row.signature.state}
            </Badge>
          ) : null}
          {row?.componentsLabel ? <Badge tone="neutral">{row.componentsLabel}</Badge> : null}
          <Badge tone={entry.status === 'published' ? 'success' : 'warning'}>
            {entry.status === 'published'
              ? t('console.experiences.statusPublished')
              : t('console.experiences.statusWithdrawn')}
          </Badge>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || entry.status !== 'published'}
            onClick={() => void run(() => withdrawExperiencePackage(entry.id, entry.version))}
          >
            {t('console.experiences.withdraw')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void run(() => removeExperiencePackage(entry.id, entry.version))}
          >
            {t('console.experiences.remove')}
          </Button>
        </div>
      </div>
      {error ? <Notice error={error} onDismiss={() => setError(null)} /> : null}
    </li>
  )
}
