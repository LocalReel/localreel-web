import assert from 'node:assert/strict'
import test from 'node:test'

import type { JobRecord } from '../../data/types.ts'
import { activeScanJobs } from './scanJobs.ts'

function job(overrides: Partial<JobRecord>): JobRecord {
  return {
    id: 'job-1',
    kind: 'scan_source',
    status: 'running',
    progress: 0.25,
    message: null,
    result: null,
    error: null,
    attempts: 0,
    max_attempts: 1,
    created_at: 1,
    started_at: 1,
    finished_at: null,
    cancel_requested: false,
    ...overrides,
  }
}

test('only queued and running scan_source jobs appear in the strip', () => {
  const jobs = [
    job({ id: 'queued', status: 'queued' }),
    job({ id: 'running', status: 'running' }),
    job({ id: 'done', status: 'succeeded' }),
    job({ id: 'failed', status: 'failed' }),
    job({ id: 'probe', kind: 'probe', status: 'running' }),
  ]
  assert.deepEqual(
    activeScanJobs(jobs).map(entry => entry.id),
    ['queued', 'running'],
  )
  assert.deepEqual(activeScanJobs(undefined), [])
})
