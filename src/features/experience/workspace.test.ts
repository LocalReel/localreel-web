import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { choose, deviceSelection, selected } from '../../../vendor/experiences/selection.ts'
import {
  applyWorkspaceSelection,
  exportSelectionWorkspace,
  parseWorkspace,
  planWorkspaceImport,
  serializeWorkspace,
} from './workspace.ts'

const catalog = JSON.parse(
  readFileSync(new URL('../../../vendor/experiences/catalog.json', import.meta.url), 'utf8'),
) as Array<{
  id: string
  version: string
  slot: string
  digest: string
  preinstall: boolean
}>

test('web layout snapshot previews, switches main layout and restores the previous layout', () => {
  const initial = deviceSelection(null, catalog)
  const exported = exportSelectionWorkspace(initial, catalog, { platform: 'windows', arch: 'x64' })
  assert.equal(exported.experiences.length, 4)
  const parsed = parseWorkspace(serializeWorkspace(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) throw new Error('unreachable')
  assert.equal(parsed.value.experiences.find(ref => ref.main)?.id, 'localreel.standard')
  const preview = planWorkspaceImport(parsed.value, catalog)
  assert.deepEqual(preview.missing, [])
  assert.deepEqual(preview.digestMismatch, [])
  assert.equal(preview.mainMissing, false)
  assert.equal(preview.resolved.length, 4)
  assert.equal(preview.mainId, 'localreel.standard')

  const library = deviceSelection(
    JSON.stringify(choose(initial, 'main', selected(catalog, initial, 'main')?.digest === catalog.find(item => item.id === 'localreel.library')?.digest ? null : catalog.find(item => item.id === 'localreel.library')!.digest)),
    catalog,
  )
  assert.equal(selected(catalog, library, 'main')?.id, 'localreel.library')
  const applied = applyWorkspaceSelection(parsed.value, preview, library, catalog)
  assert.equal(applied.ok, true)
  if (!applied.ok) throw new Error('unreachable')
  assert.equal(selected(catalog, applied.selection, 'main')?.id, 'localreel.standard')
  assert.equal(selected(catalog, applied.selection, 'extensions')?.id, 'localreel.extensions')
})

test('a workspace containing a forbidden field or malformed digest is refused', () => {
  const initial = deviceSelection(null, catalog)
  const exported = exportSelectionWorkspace(initial, catalog)
  const withToken = { ...exported, token: 'secret' }
  assert.deepEqual(parseWorkspace(withToken), { ok: false, error: 'forbidden field "token"' })
  const badDigest = parseWorkspace({
    schema: 'localreel.workspace/v1',
    host: { role: 'web', host_api: '1.0.0' },
    experiences: [{ id: 'localreel.library', version: '0.1.0', digest: 'abc', main: true }],
  })
  assert.deepEqual(badDigest, { ok: false, error: 'invalid experience digest' })
})

test('missing or different-digest package refs stay preview-only and are not applied', () => {
  const parsed = parseWorkspace({
    schema: 'localreel.workspace/v1',
    host: { role: 'web', host_api: '1.0.0' },
    experiences: [
      { id: 'localreel.library', version: '0.1.0', digest: '0'.repeat(64), main: true },
      { id: 'localreel.missing', version: '0.1.0', digest: '1'.repeat(64), main: false },
    ],
  })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) throw new Error('unreachable')
  const preview = planWorkspaceImport(parsed.value, catalog)
  assert.deepEqual(preview.digestMismatch, ['localreel.library'])
  assert.deepEqual(preview.missing, ['localreel.missing'])
  assert.equal(preview.mainMissing, true)
  const result = applyWorkspaceSelection(parsed.value, preview, deviceSelection(null, catalog), catalog)
  assert.equal(result.ok, false)
})
