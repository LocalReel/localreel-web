import { useState, type ReactNode } from 'react'

import { useT } from '../../i18n'
import type { TranslationKey } from '../../i18n'
import { AccountsPage } from './AccountsPage'
import { AuditPage } from './AuditPage'
import { BackupPage } from './BackupPage'
import { CachePage } from './CachePage'
import { ScansPage } from './ScansPage'
import { SettingsPage } from './SettingsPage'

/**
 * The console's settings, as one place instead of six tabs.
 *
 * Accounts, scans, the cache, backups and the audit log are all configuration,
 * and they used to sit in the top bar next to "Overview" as equals. Nine flat
 * tabs made every one of them findable and none of them obvious.
 *
 * The groups follow what a person is trying to do, not which subsystem answers:
 * "server" holds the listener, the access switch and autostart because they are
 * one question ("who may reach this machine"), and the backup pane carries the
 * version card because both are about keeping this install recoverable.
 *
 * The rail is local state rather than routes: these are views of one page. A
 * bookmarked `/admin/accounts` still works — the console router maps the old
 * sections onto their group.
 */
type Group = 'appearance' | 'server' | 'library' | 'accounts' | 'backup' | 'audit' | 'advanced'

const GROUPS: Array<{ id: Group; labelKey: TranslationKey }> = [
  { id: 'appearance', labelKey: 'settings.appearance' },
  { id: 'server', labelKey: 'settings.server' },
  { id: 'library', labelKey: 'admin.tab.scans' },
  { id: 'accounts', labelKey: 'admin.tab.accounts' },
  { id: 'backup', labelKey: 'admin.tab.backup' },
  { id: 'audit', labelKey: 'admin.tab.audit' },
  { id: 'advanced', labelKey: 'settings.danger' },
]

const PANES: Record<Group, () => ReactNode> = {
  appearance: () => <SettingsPage parts={['appearance']} />,
  server: () => <SettingsPage parts={['server', 'access', 'autostart']} />,
  library: () => (
    <>
      <ScansPage />
      <CachePage />
    </>
  ),
  accounts: () => <AccountsPage />,
  backup: () => (
    <>
      <BackupPage />
      <SettingsPage parts={['about']} />
    </>
  ),
  audit: () => <AuditPage />,
  advanced: () => <SettingsPage parts={['danger']} />,
}

/** Old section names, so a bookmark lands on the right pane. */
const FROM_SECTION: Record<string, Group> = {
  accounts: 'accounts',
  scans: 'library',
  cache: 'library',
  backup: 'backup',
  audit: 'audit',
  settings: 'appearance',
}

export function SettingsHub({ group }: { group?: string }) {
  const t = useT()
  const initial = (group && FROM_SECTION[group]) || (group as Group | undefined) || 'appearance'
  const [active, setActive] = useState<Group>(initial)
  const Pane = PANES[active] ?? PANES.appearance

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav
        aria-label={t('nav.section')}
        className="flex gap-1 overflow-x-auto lg:sticky lg:top-20 lg:self-start lg:flex-col lg:overflow-visible"
      >
        {GROUPS.map(item => {
          const current = item.id === active
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActive(item.id)}
              aria-current={current ? 'page' : undefined}
              className={`whitespace-nowrap rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm transition-colors ${
                current
                  ? 'bg-[color:var(--accent-soft)] text-[color:var(--accent)]'
                  : 'text-[color:var(--fg-muted)] hover:bg-[color:var(--bg-hover)] hover:text-[color:var(--fg)]'
              }`}
            >
              {t(item.labelKey)}
            </button>
          )
        })}
      </nav>
      <div className="grid min-w-0 content-start gap-4">
        <Pane />
      </div>
    </div>
  )
}
