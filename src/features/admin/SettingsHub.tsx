import { useState, type ReactNode } from 'react'

import { useT } from '../../i18n'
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
 * tabs made every one of them findable and none of them obvious. They live here
 * now, behind one rail, and the URLs they already had still land on the right
 * pane.
 *
 * The rail is local state rather than routes on purpose: the sections are views
 * of the same page, and a bookmarked `/admin/accounts` has to keep working — it
 * does, because the console router maps each old section onto its group.
 */
type Group = 'general' | 'accounts' | 'scans' | 'cache' | 'backup' | 'audit'

const GROUPS: Array<{ id: Group; labelKey: 'admin.tab.settings' | 'admin.tab.accounts' | 'admin.tab.scans' | 'admin.tab.cache' | 'admin.tab.backup' | 'admin.tab.audit' }> = [
  { id: 'general', labelKey: 'admin.tab.settings' },
  { id: 'accounts', labelKey: 'admin.tab.accounts' },
  { id: 'scans', labelKey: 'admin.tab.scans' },
  { id: 'cache', labelKey: 'admin.tab.cache' },
  { id: 'backup', labelKey: 'admin.tab.backup' },
  { id: 'audit', labelKey: 'admin.tab.audit' },
]

const PANES: Record<Group, () => ReactNode> = {
  general: () => <SettingsPage />,
  accounts: () => <AccountsPage />,
  scans: () => <ScansPage />,
  cache: () => <CachePage />,
  backup: () => <BackupPage />,
  audit: () => <AuditPage />,
}

export function SettingsHub({ group }: { group?: string }) {
  const t = useT()
  const initial = (GROUPS.find(item => item.id === group)?.id ?? 'general') as Group
  const [active, setActive] = useState<Group>(initial)
  const Pane = PANES[active]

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
      <div className="min-w-0">
        <Pane />
      </div>
    </div>
  )
}
