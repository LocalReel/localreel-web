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
import { useT } from '../../i18n'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Empty } from '../../ui/Empty'
import { Panel } from '../../ui/Panel'
import { SectionTitle } from '../../ui/PageHeader'
import { LoadingRow } from '../../ui/Spinner'
import { Notice } from '../admin/shared'

/**
 * Publishing Android experience packages from the console.
 *
 * Two separate things live here, and every label says which is which: a package
 * is put **on the server** here; whether a phone installs it is decided on the
 * phone. Uploading never installs anything anywhere.
 */
export function ExperienceSection() {
  const t = useT()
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
      setError(cause)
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
      setError(cause)
    } finally {
      setBusy(false)
    }
  }

  const entries = catalog.data?.entries ?? []
  const published = entries.filter(entry => entry.status === 'published')

  return (
    <section>
      <SectionTitle title={t('console.experiences.title')} />
      <Panel title={t('console.experiences.uploadTitle')} note={t('console.experiences.uploadNote')}>
        <div className="grid gap-4 px-5 py-4">
          <p className="max-w-[70ch] text-sm leading-[var(--leading-relaxed)] text-[color:var(--fg-muted)]">
            {t('console.experiences.explain')}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={fileInput}
              type="file"
              accept=".lrexp,application/zip"
              aria-label={t('console.experiences.choose')}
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

          {inspection ? (
            <div className="grid gap-3 rounded-[var(--radius-sm)] border border-[color:var(--line)] p-4">
              <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
                {inspection.manifest.name?.zh ?? inspection.manifest.name?.en ?? inspection.id}
                <Badge tone="neutral">{inspection.version}</Badge>
                <Badge tone="neutral">{inspection.kind}</Badge>
              </h3>
              <p className="text-sm text-[color:var(--fg-muted)]">
                {inspection.manifest.description?.en}
              </p>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                <dt className="text-[color:var(--fg-faint)]">
                  {t('console.experiences.permissions')}
                </dt>
                <dd>{inspection.manifest.permissions?.join(', ') || '—'}</dd>
                <dt className="text-[color:var(--fg-faint)]">
                  {t('console.experiences.capabilities')}
                </dt>
                <dd>{inspection.manifest.capabilities?.join(', ') || '—'}</dd>
                <dt className="text-[color:var(--fg-faint)]">{t('console.experiences.digest')}</dt>
                <dd>
                  <code className="text-xs break-all">{inspection.digest}</code>
                </dd>
              </dl>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={replace}
                  onChange={event => setReplace(event.target.checked)}
                />
                {t('console.experiences.replace')}
              </label>
              <div>
                <Button onClick={() => void publish()} disabled={busy}>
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
                onChanged={() => catalog.reload(true)}
              />
            ))}
          </ul>
        )}
      </Panel>
    </section>
  )
}

function ExperienceRow({ entry, onChanged }: { entry: ExperienceEntry; onChanged: () => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
      onChanged()
    } catch (cause) {
      setError(cause)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li className="grid gap-2 px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <strong>{entry.name.zh ?? entry.name.en}</strong>
          <span className="text-[color:var(--fg-faint)]">{entry.id}</span>
          <Badge tone="neutral">{entry.version}</Badge>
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
