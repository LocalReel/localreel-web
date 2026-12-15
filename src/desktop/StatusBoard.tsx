import { ArrowUpRight, Database, ListChecks, LibraryBig, MonitorPlay, Radio, Server } from 'lucide-react'
import { Link } from '../app/router'
import type { AdminHealth } from '../data/types'
import { formatSpan } from '../lib/format'
import { useCopy } from './desktop'

export function StatusBoard({ health, uptime }: { health: AdminHealth; uptime?: number }) {
  const c = useCopy()
  const ready = health.status === 'ok'
  const links = [
    ['/admin/sources', LibraryBig, c('媒体文件', 'Media files'), health.media_count.toLocaleString()],
    ['/admin/scans', Radio, c('监视中的目录', 'Watched folders'), health.watchers.active],
    ['/admin/jobs', ListChecks, c('转码排队', 'Queued transcodes'), health.transcodes.queued],
    [
      '/admin/cache',
      MonitorPlay,
      c('正在转码', 'Active transcodes'),
      `${health.transcodes.running} / ${health.transcodes.limit}`,
    ],
  ] as const
  return (
    <section className="lr-status" data-ready={ready}>
      <header>
        <Server size={24} />
        <div>
          <h2>
            {ready ? c('服务运行正常', 'Server is healthy') : c('服务需要检查', 'Server needs attention')}
          </h2>
          <p>
            LocalReel {health.version}
            {uptime != null && ` · ${c('已运行', 'Uptime')} ${formatSpan(uptime)}`}
          </p>
        </div>
        <Link to="/admin/settings?panel=system">
          <Database size={15} />
          {c('服务信息', 'Server information')}
          <ArrowUpRight size={14} />
        </Link>
      </header>
      <div>
        {links.map(([to, Icon, label, value]) => (
          <Link key={to} to={to}>
            <span>
              <Icon size={16} />
              {label}
            </span>
            <strong>{value}</strong>
          </Link>
        ))}
      </div>
    </section>
  )
}
