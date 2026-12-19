import { Link } from '../../app/router'
import { useEffect, useState } from 'react'

import { cancelJob, fetchJobs } from '../../data/client'
import { useQuery } from '../../data/hooks'
import { useT } from '../../i18n'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icons'
import { Progress } from '../../ui/Progress'
import { useAuth } from '../auth/context'
import { activeScanJobs } from './scanJobs'

/**
 * A compact indexing strip above the page chrome. The first scan can take a
 * while and used to be invisible after onboarding; here the owner sees real
 * server job progress and can request cancellation without opening the console.
 */
export function ScanActivityBanner() {
  const t = useT()
  const { user, requireSignIn } = useAuth()
  const canManage = user.role === 'admin' || !requireSignIn
  const jobs = useQuery(canManage ? 'jobs:scans' : null, () => fetchJobs(50), {
    staleTime: 1_500,
  })
  const [cancelling, setCancelling] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const { reload } = jobs

  useEffect(() => {
    if (!canManage) return
    const timer = window.setInterval(() => reload(), 2_000)
    return () => window.clearInterval(timer)
  }, [canManage, reload])

  const active = activeScanJobs(jobs.data)
  if (active.length === 0) return null

  async function cancel(id: string) {
    setCancelling(current => ({ ...current, [id]: true }))
    setError(null)
    try {
      await cancelJob(id)
      reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCancelling(current => {
        const next = { ...current }
        delete next[id]
        return next
      })
    }
  }

  return (
    <section
      aria-label={t('scan.banner.title')}
      className="mb-4 overflow-hidden rounded-[var(--radius-md)] border border-[color:var(--line)] bg-[color:var(--bg-raised)]"
    >
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <span
          className="grid size-9 shrink-0 place-items-center rounded-full bg-[color:var(--accent-soft)] text-[color:var(--accent)]"
          aria-hidden="true"
        >
          <Icon name="refresh" size={17} />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-sm font-medium text-[color:var(--fg)]">{user.role === 'admin' ? <Link to="/admin/jobs" className="hover:underline">{t('scan.banner.title')} →</Link> : t('scan.banner.title')}</p>
          {active.map(job => {
            const percent = Math.round(
              Math.max(0, Math.min(1, Number.isFinite(job.progress) ? job.progress : 0)) * 100,
            )
            const busy = Boolean(cancelling[job.id])
            return (
              <div key={job.id} className="mt-2 grid gap-1.5">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <Progress value={job.progress} label={t('scan.banner.progress', { percent })} />
                  </div>
                  <span className="shrink-0 font-[family-name:var(--font-mono)] text-xs text-[color:var(--fg-muted)]">
                    {percent}%
                  </span>
                  <Button
                    variant="secondary"
                    loading={busy}
                    disabled={job.cancel_requested || busy}
                    onClick={() => void cancel(job.id)}
                  >
                    {job.cancel_requested
                      ? t('scan.banner.cancelling')
                      : t('scan.banner.cancel')}
                  </Button>
                </div>
                {job.message ? (
                  <p className="truncate text-xs text-[color:var(--fg-faint)]">{job.message}</p>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
      {error ? (
        <p role="alert" className="border-t border-[color:var(--line)] px-4 py-2 text-sm text-[color:var(--danger)]">
          {error}
        </p>
      ) : null}
    </section>
  )
}
