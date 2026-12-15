import type { JobRecord } from '../../data/types'

/** The scan jobs worth showing in the global "indexing" strip. */
export function activeScanJobs(jobs: JobRecord[] | undefined): JobRecord[] {
  return (jobs ?? []).filter(
    job =>
      job.kind === 'scan_source' &&
      (job.status === 'queued' || job.status === 'running'),
  )
}
