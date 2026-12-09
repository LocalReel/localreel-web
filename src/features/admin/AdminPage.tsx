import { useRoute } from '../../app/router'
import { AdminTabs } from '../../app/Shell'
import { useT } from '../../i18n'
import { Empty } from '../../ui/Empty'
import { PageHeader } from '../../ui/PageHeader'
import { Panel } from '../../ui/Panel'
import { useAuth } from '../auth/context'
import { JobsPage } from './JobsPage'
import { OverviewPage } from './OverviewPage'
import { SettingsHub } from './SettingsHub'
import { SourcesPage } from './SourcesPage'

/**
 * The console router.
 *
 * `section` is the route name the shell matched; the shell keeps rendering the
 * same page component while the console switches tabs, so each page is one
 * block of state rather than a long-lived app of its own.
 */
export function AdminPage({ section }: { section: string }) {
  const t = useT()
  const route = useRoute()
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

  return (
    <>
      <PageHeader
        kicker={t('nav.admin')}
        title={t('admin.title')}
        note={t('admin.subtitle')}
      />
      <AdminTabs match={route} />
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
