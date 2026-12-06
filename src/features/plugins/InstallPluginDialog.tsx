import { useRef, useState } from 'react'

import {
  deleteStagedPackage,
  fetchStagedPackages,
  installStagedPackage,
  uploadPluginPackage,
} from '../../data/client'
import { useQuery } from '../../data/hooks'
import type { StagedPackage } from '../../data/types'
import { useT } from '../../i18n'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { useConfirm } from '../../ui/Feedback'
import { Dialog } from '../../ui/Dialog'
import { TextField } from '../../ui/Field'
import { LoadingRow } from '../../ui/Spinner'
import styles from '../admin/Admin.module.css'
import { Notice, buttonClass, useAction } from '../admin/shared'

/**
 * Installing a plugin, as one question: which package?
 *
 * The page used to answer it with a form that asked for a publisher and a
 * 128-hex signature before it would let you pick a file, which are facts about
 * the package rather than decisions for the operator. The package is chosen
 * first; the server reads its manifest, and only an unsigned package asks for
 * the two fields, under "advanced".
 */
export function InstallPluginDialog({
  open,
  onClose,
  onInstalled,
}: {
  open: boolean
  onClose: () => void
  onInstalled: () => void
}) {
  const t = useT()
  const staged = useQuery('plugins:staged', fetchStagedPackages, { staleTime: 15_000 })
  const action = useAction()
  const confirm = useConfirm()
  const [picked, setPicked] = useState<{
    id: string
    version: string
    signed: boolean
    /** Names the manifest asks for; the host withholds them until granted. */
    requests: string[]
  } | null>(null)
  const [publisher, setPublisher] = useState('')
  const [signature, setSignature] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const entries = staged.data ?? []
  // The upload answer carries the verdict, so the dialog does not wait for the
  // staged list to refresh before it can say whether the package is signed.
  const others = picked
    ? entries.filter(entry => !(entry.id === picked.id && entry.version === picked.version))
    : entries

  const reset = () => {
    setPicked(null)
    setPublisher('')
    setSignature('')
    setNotice(null)
    if (fileInput.current) fileInput.current.value = ''
    action.reset()
  }

  const close = () => {
    reset()
    onClose()
  }

  const upload = (file: File) => {
    setNotice(null)
    void action
      .run(
        'upload',
        async () => {
          const result = await uploadPluginPackage(
            file,
            publisher.trim() || undefined,
            signature.trim() || undefined,
          )
          setPicked({
            ...result.manifest,
            signed: result.signature_verified === true,
            // A package that requests nothing still lists the legacy
            // permissions it declares, so the operator sees both.
            requests: [
              ...(result.manifest.capabilities ?? []).map(request => request.name),
              ...(result.manifest.permissions ?? []).filter(
                permission =>
                  !(result.manifest.capabilities ?? []).some(
                    request => request.name === permission,
                  ),
              ),
            ],
          })
          setNotice(
            t('plugins.staged.uploaded', {
              id: result.manifest.id,
              version: result.manifest.version,
            }),
          )
          setSignature('')
        },
        () => staged.reload(),
      )
      .finally(() => {
        if (fileInput.current) fileInput.current.value = ''
      })
  }

  const install = (entry: { id: string; version: string }) => {
    void action.run(
      `install:${entry.id}:${entry.version}`,
      async () => {
        const result = await installStagedPackage(entry.id, entry.version)
        setNotice(
          result.restarted
            ? t('plugins.staged.installedNow', { id: entry.id, version: entry.version })
            : t('plugins.staged.restartRequired', { id: entry.id, version: entry.version }),
        )
        setPicked(null)
        onInstalled()
      },
      () => staged.reload(),
    )
  }

  const remove = async (entry: StagedPackage) => {
    const ok = await confirm({
      title: t('plugins.staged.deletePrompt', { id: entry.id, version: entry.version }),
      confirmLabel: t('plugins.staged.delete'),
      cancelLabel: t('common.cancel'),
      danger: true,
    })
    if (!ok) return
    void action.run(
      `unstage:${entry.id}:${entry.version}`,
      () => deleteStagedPackage(entry.id, entry.version),
      () => staged.reload(),
    )
  }

  return (
    <Dialog
      open={open}
      title={t('plugins.install.title')}
      description={t('plugins.install.body')}
      onClose={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('common.close')}
          </Button>
          {/* Only a package picked in this dialog needs this action; a package
              already in the list carries its own Install, and two buttons with
              the same label is one too many. */}
          {picked ? (
            <Button
              variant="primary"
              icon="download"
              disabled={!picked.signed || action.pending != null}
              loading={action.pending?.startsWith('install:') ?? false}
              onClick={() => install(picked)}
            >
              {t('plugins.staged.install')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className={styles.stack}>
        {action.error ? <Notice error={action.error} onDismiss={action.reset} /> : null}
        {notice ? <p className={styles.ok}>{notice}</p> : null}

        <div className={styles.installPick}>
          <label className={buttonClass('secondary')}>
            <input
              ref={fileInput}
              type="file"
              accept=".lrplug,application/zip"
              hidden
              onChange={event => {
                const file = event.target.files?.[0]
                if (file) upload(file)
              }}
            />
            {action.pending === 'upload' ? t('plugins.install.reading') : t('plugins.install.choose')}
          </label>
          <p className={styles.hintLine}>{t('plugins.install.chooseHint')}</p>
        </div>

        {picked ? (
          <div className={styles.installSummary}>
            <div>
              <strong>{picked.id}</strong>{' '}
              <span className={styles.muted}>{t('plugins.version', { version: picked.version })}</span>
            </div>
            <Badge tone={picked.signed ? 'success' : 'warning'}>
              {picked.signed ? t('plugins.staged.signed') : t('plugins.staged.unsigned')}
            </Badge>
            <p className={styles.hintLine}>
              {picked.signed
                ? t('plugins.install.signedHint')
                : t('plugins.install.unsignedHint')}
            </p>
            <div className={styles.cardMeta}>
              <span className={styles.hintLine}>{t('plugins.install.requests')}</span>
              {picked.requests.length === 0 ? (
                <span className={styles.hintLine}>{t('plugins.install.requestsNone')}</span>
              ) : (
                picked.requests.map(request => (
                  <span key={request} className={styles.chip}>
                    {request}
                  </span>
                ))
              )}
            </div>
            <p className={styles.hintLine}>{t('plugins.install.requestsHint')}</p>
          </div>
        ) : null}

        {/* Only a package without a signature needs these, and the API takes
            them as headers rather than as part of the file. */}
        <details className={styles.advanced}>
          <summary>{t('plugins.install.advanced')}</summary>
          <div className={styles.uploadForm}>
            <TextField
              label={t('plugins.staged.publisher')}
              value={publisher}
              onChange={event => setPublisher(event.target.value)}
              placeholder="acme"
            />
            <TextField
              label={t('plugins.staged.signature')}
              value={signature}
              onChange={event => setSignature(event.target.value)}
              placeholder="128 hex"
            />
          </div>
          <p className={styles.hintLine}>{t('plugins.install.advancedHint')}</p>
        </details>

        {others.length > 0 ? (
          <div className={styles.stack}>
            <p className={styles.hintLine}>{t('plugins.install.stagedTitle')}</p>
            {others.map(entry => (
              <div key={`${entry.id}:${entry.version}`} className={styles.cardMeta}>
                <span>
                  <strong>{entry.id}</strong>{' '}
                  {t('plugins.version', { version: entry.version })}
                </span>
                <Badge tone={entry.metadata?.signature_verified ? 'success' : 'warning'}>
                  {entry.metadata?.signature_verified
                    ? t('plugins.staged.signed')
                    : t('plugins.staged.unsigned')}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!entry.metadata?.signature_verified || action.pending != null}
                  onClick={() => install(entry)}
                >
                  {t('plugins.staged.install')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={action.pending != null}
                  onClick={() => void remove(entry)}
                >
                  {t('plugins.staged.delete')}
                </Button>
              </div>
            ))}
          </div>
        ) : null}

        {staged.loading && staged.data === undefined ? (
          <LoadingRow>{t('common.loading')}</LoadingRow>
        ) : null}
      </div>
    </Dialog>
  )
}
