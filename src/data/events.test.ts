import assert from 'node:assert/strict'
import test from 'node:test'

import { invalidatedBy } from './events.ts'

test('a finished scan invalidates the library folder aggregation', () => {
  const prefixes = invalidatedBy({
    type: 'job_finished',
    job_id: 'job-1',
    kind: 'scan_source',
  })
  assert.ok(prefixes.includes('media'))
  assert.ok(prefixes.includes('library'))
})

test('restoring a backup invalidates library folders and admin views', () => {
  const prefixes = invalidatedBy({
    type: 'job_finished',
    job_id: 'job-2',
    kind: 'restore_backup',
  })
  assert.ok(prefixes.includes('library'))
  assert.ok(prefixes.includes('admin'))
})

test('per-item probe jobs only invalidate media and jobs', () => {
  assert.deepEqual(
    invalidatedBy({ type: 'job_finished', job_id: 'job-3', kind: 'probe' }),
    ['media', 'jobs'],
  )
})
