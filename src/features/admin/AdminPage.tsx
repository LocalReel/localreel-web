import { useT, type TranslationKey } from '../../i18n'
import { Empty } from '../../ui/Empty'
import { PageHeader } from '../../ui/PageHeader'
import { Panel } from '../../ui/Panel'
import { useAuth } from '../auth/context'
import { JobsPage } from './JobsPage'
import { OverviewPage } from './OverviewPage'
import { SettingsHub } from './SettingsHub'
import { SourcesPage } from './SourcesPage'

/**
 * The console's pages.
 *
 * Each section is its own destination with its own heading; the rail's console
 * panel is what switches between them. There is no tab strip any more, which is
 * what made the four sections feel like one long page.
 */

const HEADER: Record<string, { title: TranslationKey; note: TranslationKey }> = {
  'admin.overview': { title: 'admin.overview.title', note: 'admin.overview.note' },
  'admin.sources': { title: 'admin.sources.title', note: 'admin.sources.note' },
  'admin.jobs': { title: 'admin.jobs.title', note: 'admin.jobs.note' },
  'admin.settings': { title: 'admin.settings.title', note: 'admin.settings.note' },
  'admin.accounts': { title: 'admin.accounts.title', note: 'admin.accounts.note' },
  'admin.scans': { title: 'admin.scans.title', note: 'admin.scans.note' },
  'admin.cache': { title: 'admin.cache.title', note: 'admin.cache.note' },
  'admin.backup': { title: 'admin.backup.title', note: 'admin.backup.note' },
  'admin.audit': { title: 'admin.audit.title', note: 'admin.audit.note' },
}

export function AdminPage({ section }: { section: string }) {
  const t = useT()
  const { user } = useAuth()

  // The server refuses these endpoints to viewers; the UI must not show
  // controls that would only ever return 403.
  if (user.role !== 'admin') {
    return (
      <Panel title={t('admin.adminOnly')}>
        <Empty title={t('admin.viewerNotice')} />
      </Panel>
    )
  }

  const header = HEADER[section] ?? HEADER['admin.overview']
  return (
    <>
      <PageHeader
        kicker={t('nav.admin')}
        title={t(header.title)}
        note={t(header.note)}
      />
      {sectionView(section)}
    </>
  )
}

function sectionView(section: string) {
  switch (section) {
    case 'admin.sources':
      return <SourcesPage />
    case 'admin.jobs':
      return <JobsPage />
    // Configuration, all of it behind one rail. The old sections keep their
    // URLs and open on the matching pane.
    case 'admin.accounts':
      return <SettingsHub group="accounts" />
    case 'admin.scans':
      return <SettingsHub group="scans" />
    case 'admin.cache':
      return <SettingsHub group="cache" />
    case 'admin.backup':
      return <SettingsHub group="backup" />
    case 'admin.audit':
      return <SettingsHub group="audit" />
    case 'admin.settings':
      return <SettingsHub group="general" />
    default:
      return <OverviewPage />
  }
}
