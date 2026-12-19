import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ApiError,
  describeError,
  fetchExperienceCatalog,
  inspectExperiencePackage,
  publishExperiencePackage,
  removeExperiencePackage,
  withdrawExperiencePackage,
  type ExperienceEntry,
  type ExperienceInspection,
} from '../../data/client.ts'
import { apiErrorText } from '../../i18n/api-error.ts'
import { translate } from '../../i18n/translate.ts'
import {
  REDACTED_PATH,
  REDACTED_SECRET,
  componentCountLabel,
  describeEntry,
  describeInspection,
  distributionLabels,
  entryFormat,
  fileCountLabel,
  inspectionFormat,
  normalizeSignature,
  publishableInspection,
  sanitizeDiagnosticText,
  sanitizeExperienceError,
  signatureTone,
} from './experienceDistribution.ts'

// --- fetch capture ----------------------------------------------------------

interface CapturedRequest {
  url: string
  method: string
  headers: Headers
  body: unknown
  credentials: RequestCredentials | undefined
}

type Responder = (request: CapturedRequest) => Response

/**
 * Replace `fetch` for one test. `request()` in client.ts uses the global, so
 * this captures exactly what the real console would send without a socket.
 */
async function withFetch<T>(
  responder: Responder,
  run: (calls: CapturedRequest[]) => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch
  const calls: CapturedRequest[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const captured: CapturedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      body: init?.body,
      credentials: init?.credentials,
    }
    calls.push(captured)
    return responder(captured)
  }) as typeof fetch
  try {
    return await run(calls)
  } finally {
    globalThis.fetch = original
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

// --- fixtures ---------------------------------------------------------------

const UNIFIED_DIGEST = '620500c1f46ec58d8a55d2a2353b80316ec9cd59796c7e7b90b81ae20d4c7902'
const LEGACY_DIGEST = 'ca9a776104076c168dd3d9563f7dc7276078917a297fdee79c28ddfb8b90bd31'

const UNIFIED_COMPONENTS = [
  {
    id: 'lr.test.unified.exp',
    title: { en: 'Unified Experience', zh: '统一体验' },
    description: { en: 'Pages and tabs for Android', zh: 'Android 页面与标签' },
    group: 'experience',
    required: true,
    roles: ['android'],
    runtime: 'declarative',
    host_api: { min: '1.0.0', max: '2.0.0' },
    platforms: ['android'],
    arch: ['arm64', 'x86_64'],
    entry: { path: 'experience.json' },
    provides: [{ capability: 'playback.experience', version: '1.0.0' }],
    requires: [
      { capability: 'media.read', range: '>=1.0.0' },
      { capability: 'library.browse', range: '*', optional: true },
    ],
    permissions: [{ name: 'history.record' }, { name: 'settings.write' }],
  },
  {
    id: 'lr.test.unified.web',
    title: { en: 'Web Panel', zh: '网页面板' },
    group: 'web',
    required: false,
    roles: ['web', 'desktop'],
    runtime: 'web',
    host_api: { min: '1.0.0', max: '1.9.0' },
    platforms: ['web', 'desktop'],
    entry: { path: 'web.json' },
    provides: [],
    requires: [{ capability: 'catalog.read', range: '*' }],
    permissions: [{ name: 'library.browse' }],
  },
]

const UNIFIED_FILES = [
  { path: 'experience.json', bytes: 532, sha256: 'aa'.repeat(32) },
  { path: 'web.json', bytes: 300, sha256: 'bb'.repeat(32) },
  { path: 'icon.png', bytes: 68, sha256: 'cc'.repeat(32) },
]

/**
 * The admin list / catalog summary uses a flattened component shape: permission
 * names are strings, required capability names appear in `capabilities`, the
 * full ranges stay in `requires`, and relative entry paths are not exposed.
 */
const UNIFIED_SUMMARY_COMPONENTS = [
  {
    id: 'lr.test.unified.exp',
    title: { en: 'Unified Experience', zh: '统一体验' },
    description: { en: 'Pages and tabs for Android', zh: 'Android 页面与标签' },
    group: 'experience',
    required: true,
    roles: ['android'],
    runtime: 'declarative',
    host_api: { min: '1.0.0', max: '2.0.0' },
    platforms: ['android'],
    arch: ['arm64', 'x86_64'],
    permissions: ['history.record', 'settings.write'],
    capabilities: ['library.browse', 'media.read'],
    requires: [
      { capability: 'media.read', range: '>=1.0.0' },
      { capability: 'library.browse', range: '*', optional: true },
    ],
    provides: [{ capability: 'playback.experience', version: '1.0.0' }],
    conflicts: [],
  },
  {
    id: 'lr.test.unified.web',
    title: { en: 'Web Panel', zh: '网页面板' },
    group: 'web',
    required: false,
    roles: ['desktop', 'web'],
    runtime: 'web',
    host_api: { min: '1.0.0', max: '1.9.0' },
    platforms: ['desktop', 'web'],
    permissions: ['library.browse'],
    capabilities: ['catalog.read'],
    requires: [{ capability: 'catalog.read', range: '*' }],
    provides: [],
    conflicts: [],
  },
]

/** Shape emitted by 11a `POST /api/v1/admin/extensions/inspect` for `.lrplug`. */
const unifiedInspect: ExperienceInspection = {
  format: 'localreel.package',
  format_version: 1,
  origin: 'localreel.package/v1',
  id: 'lr.test.unified',
  version: '1.0.0',
  kind: 'experience',
  publisher: 'lr.test',
  license: null,
  digest: UNIFIED_DIGEST,
  bytes: 1001,
  signature: 'unverified',
  manifest: {
    format: 'localreel.package',
    format_version: 1,
    id: 'lr.test.unified',
    version: '1.0.0',
    publisher: 'lr.test',
    name: { en: 'Test unified experience', zh: '统一体验测试' },
    description: { en: 'A unified test package', zh: '统一测试包' },
    files: UNIFIED_FILES,
    components: UNIFIED_COMPONENTS,
  },
  components: UNIFIED_COMPONENTS,
  files: UNIFIED_FILES,
  document: null,
}

/** Shape emitted today for a legacy `.lrexp` inspect (no format/signature). */
const legacyInspect: ExperienceInspection = {
  id: 'lr.immersive',
  version: '0.1.0',
  kind: 'experience',
  digest: LEGACY_DIGEST,
  manifest: {
    name: { en: 'Immersive', zh: '沉浸体验' },
    description: { en: 'A legacy declarative experience' },
    capabilities: ['media.read', 'library.browse'],
    permissions: ['history.record'],
    requires: [{ id: 'lr.other', range: '^1.0.0' }],
    host: { min: '1.0.0', max: '2.0.0' },
  },
  document: { pages: { home: {} }, tabs: [] },
}

const unifiedEntry: ExperienceEntry = {
  id: 'lr.test.unified',
  version: '1.0.0',
  kind: 'experience',
  digest: UNIFIED_DIGEST,
  bytes: 1001,
  name: { en: 'Test unified experience', zh: '统一体验测试' },
  description: { en: 'A unified test package', zh: '统一测试包' },
  publisher: 'lr.test',
  license: null,
  capabilities: ['library.browse', 'media.read'],
  permissions: ['history.record', 'library.browse', 'settings.write'],
  requires: [],
  conflicts: [],
  platforms: ['android'],
  host: null,
  format: 'localreel.package',
  format_version: 1,
  roles: ['android'],
  components: UNIFIED_SUMMARY_COMPONENTS,
  signature: 'unverified',
  status: 'published',
  withdrawn_at: null,
  published_at: 1_770_000_000,
  published_by: 'admin',
  artifact_url: '/api/v1/extensions/lr.test.unified/1.0.0/artifact',
  preview_url: '/api/v1/extensions/preview',
}

const legacyEntry: ExperienceEntry = {
  id: 'lr.immersive',
  version: '0.1.0',
  kind: 'experience',
  digest: LEGACY_DIGEST,
  bytes: 1196,
  name: { en: 'Immersive', zh: '沉浸体验' },
  description: { en: 'A legacy declarative experience' },
  publisher: 'tests',
  license: null,
  capabilities: ['media.read'],
  permissions: ['history.record'],
  requires: [],
  conflicts: [],
  platforms: ['android'],
  host: { min: '1.0.0', max: '2.0.0' },
  status: 'published',
  published_at: 0,
  published_by: 'admin',
  artifact_url: '/api/v1/extensions/lr.immersive/0.1.0/artifact',
  document_url: '/api/v1/extensions/lr.immersive/0.1.0/document',
}

// --- inspect views ----------------------------------------------------------

test('unified_inspection_reports_format_components_permissions_and_signature', () => {
  const view = describeInspection(unifiedInspect, 'en')
  assert.ok(view)
  assert.equal(view.format, 'unified')
  assert.equal(view.formatBadge, 'lrplug')
  // The raw `format` the server sent is what the preflight row shows.
  assert.equal(view.formatDetail, 'localreel.package')
  assert.equal(view.id, 'lr.test.unified')
  assert.equal(view.version, '1.0.0')
  assert.equal(view.kind, 'experience')
  // Name derivation is the same as the legacy preflight (zh first, then en).
  assert.equal(view.name, '统一体验测试')
  assert.equal(view.description, 'A unified test package')
  assert.equal(view.publisher, 'lr.test')
  assert.equal(view.digest, UNIFIED_DIGEST)
  assert.deepEqual(view.signature, { state: 'unverified', tone: 'warning' })
  assert.equal(view.publishable, true)
  assert.equal(view.filesCount, 3)
  assert.equal(view.bytes, 1001)
  assert.equal(view.androidReady, true)
  // Aggregated across components, declaration order, deduplicated.
  assert.deepEqual(view.permissions, ['history.record', 'settings.write', 'library.browse'])
  assert.deepEqual(view.capabilities, ['media.read', 'library.browse', 'catalog.read'])

  assert.equal(view.components.length, 2)
  const experience = view.components.find(component => component.id === 'lr.test.unified.exp')
  assert.ok(experience)
  assert.equal(experience.title, 'Unified Experience')
  assert.equal(experience.description, 'Pages and tabs for Android')
  assert.equal(experience.runtime, 'declarative')
  assert.equal(experience.required, true)
  assert.equal(experience.group, 'experience')
  assert.deepEqual(experience.roles, ['android'])
  assert.deepEqual(experience.platforms, ['android'])
  assert.deepEqual(experience.arch, ['arm64', 'x86_64'])
  assert.deepEqual(experience.host, { min: '1.0.0', max: '2.0.0' })
  assert.deepEqual(experience.permissions, ['history.record', 'settings.write'])
  assert.deepEqual(experience.capabilities, ['media.read', 'library.browse'])
  assert.deepEqual(experience.provides, ['playback.experience'])

  const web = view.components.find(component => component.id === 'lr.test.unified.web')
  assert.ok(web)
  assert.equal(web.runtime, 'web')
  assert.equal(web.required, false)
  assert.deepEqual(web.roles, ['web', 'desktop'])
  assert.deepEqual(web.permissions, ['library.browse'])
  assert.deepEqual(web.capabilities, ['catalog.read'])
})

test('unified_component_text_follows_the_reader_language', () => {
  const view = describeInspection(unifiedInspect, 'zh')
  assert.ok(view)
  const experience = view.components.find(component => component.id === 'lr.test.unified.exp')
  assert.ok(experience)
  assert.equal(experience.title, '统一体验')
  assert.equal(experience.description, 'Android 页面与标签')
  // The package name keeps the legacy zh-first rule for both languages.
  assert.equal(view.name, '统一体验测试')
})

test('legacy_inspection_keeps_its_original_fields', () => {
  const view = describeInspection(legacyInspect, 'en')
  assert.ok(view)
  assert.equal(view.format, 'legacy')
  assert.equal(view.formatBadge, 'lrexp')
  assert.equal(view.formatDetail, 'localreel.experience/v1')
  assert.equal(view.id, 'lr.immersive')
  assert.equal(view.version, '0.1.0')
  assert.equal(view.kind, 'experience')
  // Old derivation: zh ?? en ?? id, description.en, manifest permissions and
  // capabilities, digest. None of it may shift for a legacy package.
  assert.equal(view.name, '沉浸体验')
  assert.equal(view.description, 'A legacy declarative experience')
  assert.deepEqual(view.permissions, ['history.record'])
  assert.deepEqual(view.capabilities, ['media.read', 'library.browse'])
  assert.equal(view.digest, LEGACY_DIGEST)
  // Nothing unified is invented for a legacy package.
  assert.equal(view.publisher, null)
  assert.deepEqual(view.components, [])
  assert.equal(view.filesCount, 0)
  assert.equal(view.bytes, 0)
  assert.equal(view.androidReady, true)
  assert.deepEqual(view.signature, { state: 'not_applicable_legacy', tone: 'neutral' })
  assert.equal(view.publishable, true)
  assert.equal(publishableInspection(view), true)
})

test('format_detection_handles_explicit_tokens_and_component_fallback', () => {
  assert.equal(inspectionFormat(legacyInspect), 'legacy')
  assert.equal(inspectionFormat({ ...legacyInspect, format: 'legacy' }), 'legacy')
  assert.equal(inspectionFormat({ ...legacyInspect, format: 'localreel.experience/v1' }), 'legacy')
  assert.equal(inspectionFormat(unifiedInspect), 'unified')
  assert.equal(inspectionFormat({ ...unifiedInspect, format: 'localreel.package/v1' }), 'unified')
  // No explicit format at all: the unified component shape still identifies it.
  assert.equal(
    inspectionFormat({
      ...unifiedInspect,
      format: undefined,
      manifest: { ...unifiedInspect.manifest, format: undefined },
    }),
    'unified',
  )
  assert.equal(
    inspectionFormat({
      ...legacyInspect,
      format: 'some.future.format',
      manifest: { ...legacyInspect.manifest, components: undefined },
    }),
    'legacy',
  )
  assert.equal(entryFormat(unifiedEntry), 'unified')
  assert.equal(entryFormat(legacyEntry), 'legacy')
  assert.equal(entryFormat({ ...unifiedEntry, format: undefined }), 'unified')
  // A unified entry whose summary omitted the component list still uses format.
  assert.equal(entryFormat({ ...unifiedEntry, components: undefined }), 'unified')
})

test('signature_state_is_normalised_and_gates_publishing', () => {
  assert.deepEqual(normalizeSignature('verified', 'unified'), {
    state: 'verified',
    tone: 'success',
  })
  assert.deepEqual(normalizeSignature('unverified', 'unified'), {
    state: 'unverified',
    tone: 'warning',
  })
  for (const state of ['invalid', 'key_unknown', 'key_revoked', 'key_expired']) {
    const signature = normalizeSignature(state, 'unified')
    assert.equal(signature.state, state)
    assert.equal(signature.tone, 'danger')
    const view = describeInspection({ ...unifiedInspect, signature: state }, 'en')
    assert.ok(view)
    assert.equal(view.signature.state, state)
    assert.equal(view.publishable, false)
    assert.equal(publishableInspection(view), false)
  }
  // A verified or unsigned unified package can be published; legacy always can.
  assert.equal(
    describeInspection({ ...unifiedInspect, signature: 'verified' }, 'en')?.publishable,
    true,
  )
  const unsigned = describeInspection({ ...unifiedInspect, signature: undefined }, 'en')
  assert.equal(unsigned?.signature.state, 'unverified')
  assert.equal(unsigned?.publishable, true)
  // A raw detached signature (64 bytes / 128 hex) means it was verified.
  const raw = 'ab'.repeat(64)
  assert.equal(normalizeSignature(raw, 'unified').state, 'verified')
  assert.equal(normalizeSignature(raw, 'unified').tone, 'success')
  // A 64-hex value is key/digest sized, not a signature: do not call it verified.
  assert.equal(normalizeSignature('ab'.repeat(32), 'unified').state, 'unverified')
  // Report objects are tolerated, e.g. if a relay wraps the state.
  assert.deepEqual(normalizeSignature({ state: 'key_revoked' }, 'unified'), {
    state: 'key_revoked',
    tone: 'danger',
  })
  // Unknown states from a newer server are shown only when they look like a
  // token; anything else (e.g. prose or a path) falls back to unverified.
  assert.equal(normalizeSignature('signed_by_release', 'unified').state, 'signed_by_release')
  assert.equal(signatureTone('signed_by_release'), 'neutral')
  assert.equal(normalizeSignature('/home/alice/secret-key', 'unified').state, 'unverified')
  assert.equal(normalizeSignature('<script>alert(1)</script>', 'unified').state, 'unverified')
  // Legacy packages have no signature scheme.
  assert.deepEqual(normalizeSignature('verified', 'legacy'), {
    state: 'not_applicable_legacy',
    tone: 'neutral',
  })
})

test('unified_package_without_declarative_component_is_not_android_ready', () => {
  const pluginOnly = describeInspection(
    {
      ...unifiedInspect,
      kind: 'plugin',
      components: [
        {
          id: 'lr.test.unified.web',
          runtime: 'web',
          roles: ['web'],
          required: true,
          group: 'web',
          permissions: [],
        },
      ],
      files: [],
    },
    'en',
  )
  assert.ok(pluginOnly)
  assert.equal(pluginOnly.kind, 'plugin')
  assert.equal(pluginOnly.androidReady, false)
  // The server still allows an unsigned unified package to be published; the
  // console only warns that Android hosts will not offer it.
  assert.equal(pluginOnly.publishable, true)
  assert.equal(pluginOnly.components.length, 1)
})

test('sparse_or_missing_inspection_responses_do_not_throw', () => {
  assert.equal(describeInspection(null, 'en'), null)
  assert.equal(describeInspection(undefined, 'en'), null)
  assert.equal(describeEntry(null, 'en'), null)
  assert.equal(describeEntry(undefined, 'en'), null)

  const sparse = {
    format: 'localreel.package',
    id: 'lr.sparse',
    version: '1.0.0',
    kind: 'experience',
    digest: 'd'.repeat(64),
    publisher: null,
    manifest: { name: { en: 'Sparse package' } },
    components: [],
    files: [],
    document: null,
  } as unknown as ExperienceInspection
  const view = describeInspection(sparse, 'en')
  assert.ok(view)
  assert.equal(view.name, 'Sparse package')
  assert.equal(view.description, '')
  assert.deepEqual(view.permissions, [])
  assert.deepEqual(view.capabilities, [])
  assert.deepEqual(view.components, [])
  assert.equal(view.filesCount, 0)
  assert.equal(view.bytes, 0)
  assert.equal(view.androidReady, false)
  assert.equal(view.signature.state, 'unverified')
  assert.equal(view.publishable, true)
  // Unknown future fields are ignored.
  const future = describeInspection(
    { ...unifiedInspect, some_future_field: { nested: true } } as ExperienceInspection,
    'en',
  )
  assert.equal(future?.format, 'unified')
})

// --- published rows ---------------------------------------------------------

test('unified_entry_row_shows_format_signature_and_components', () => {
  const row = describeEntry(unifiedEntry, 'en')
  assert.ok(row)
  assert.equal(row.format, 'unified')
  assert.equal(row.formatBadge, 'lrplug')
  assert.equal(row.formatDetail, 'localreel.package')
  assert.equal(row.name, '统一体验测试')
  assert.equal(row.id, 'lr.test.unified')
  assert.equal(row.version, '1.0.0')
  assert.equal(row.kind, 'experience')
  assert.equal(row.status, 'published')
  assert.equal(row.digest, UNIFIED_DIGEST)
  assert.equal(row.publisher, 'lr.test')
  assert.deepEqual(row.signature, { state: 'unverified', tone: 'warning' })
  assert.equal(row.components.length, 2)
  assert.equal(row.componentsLabel, '2 components')
  assert.deepEqual(row.roles, ['android'])
  // Summary components (string permission/capability lists) are read too.
  const experience = row.components.find(component => component.id === 'lr.test.unified.exp')
  assert.ok(experience)
  assert.deepEqual(experience.permissions, ['history.record', 'settings.write'])
  assert.deepEqual(experience.capabilities, ['media.read', 'library.browse'])
  assert.equal(experience.runtime, 'declarative')
  assert.equal(describeEntry(unifiedEntry, 'zh')?.componentsLabel, '2 个组件')
})

test('legacy_entry_row_keeps_its_original_fields', () => {
  const row = describeEntry(legacyEntry, 'en')
  assert.ok(row)
  assert.equal(row.format, 'legacy')
  assert.equal(row.formatBadge, 'lrexp')
  assert.equal(row.formatDetail, 'localreel.experience/v1')
  assert.equal(row.name, '沉浸体验')
  assert.equal(row.id, 'lr.immersive')
  assert.equal(row.version, '0.1.0')
  assert.equal(row.kind, 'experience')
  assert.equal(row.status, 'published')
  assert.equal(row.digest, LEGACY_DIGEST)
  // Legacy rows gained no signature/components/publisher facts.
  assert.equal(row.publisher, null)
  assert.equal(row.signature, null)
  assert.deepEqual(row.components, [])
  assert.equal(row.componentsLabel, null)
  assert.deepEqual(row.roles, [])
})

test('entry_rows_tolerate_missing_names_and_report_raw_signatures', () => {
  const unnamed = describeEntry({ ...legacyEntry, name: undefined }, 'en')
  assert.equal(unnamed?.name, 'lr.immersive')
  const rawSigned = describeEntry({ ...unifiedEntry, signature: 'ab'.repeat(64) }, 'en')
  assert.ok(rawSigned)
  assert.deepEqual(rawSigned.signature, { state: 'verified', tone: 'success' })
  const rejected = describeEntry({ ...unifiedEntry, signature: 'key_expired' }, 'en')
  assert.ok(rejected)
  assert.deepEqual(rejected.signature, { state: 'key_expired', tone: 'danger' })
  // A unified summary with no component list shows no component count.
  const noComponents = describeEntry({ ...unifiedEntry, components: undefined }, 'en')
  assert.ok(noComponents)
  assert.equal(noComponents.format, 'unified')
  assert.equal(noComponents.componentsLabel, null)
  assert.deepEqual(noComponents.components, [])
  // A withdrawn unified summary (11a adds `withdrawn_at`) still describes; the
  // console filters withdrawn rows out of the published list as before.
  const withdrawn = describeEntry(
    { ...unifiedEntry, status: 'withdrawn', withdrawn_at: 1_770_000_500 },
    'en',
  )
  assert.ok(withdrawn)
  assert.equal(withdrawn.status, 'withdrawn')
  assert.equal(withdrawn.formatBadge, 'lrplug')
  // Legacy summaries do not carry `withdrawn_at`; the client must not require it.
  const legacy = describeEntry(legacyEntry, 'en')
  assert.ok(legacy)
  assert.equal(legacy.status, 'published')
})

test('labels_and_count_helpers_are_bilingual', () => {
  const en = distributionLabels('en')
  const zh = distributionLabels('zh')
  assert.equal(en.choose, 'Choose a .lrexp or .lrplug package')
  assert.match(zh.choose, /\.lrexp/)
  assert.match(zh.choose, /\.lrplug/)
  assert.equal(en.components, 'Components')
  assert.equal(zh.components, '组件')
  // Unknown languages fall back to English.
  assert.deepEqual(distributionLabels('fr'), en)
  assert.equal(componentCountLabel(1, 'en'), '1 component')
  assert.equal(componentCountLabel(2, 'en'), '2 components')
  assert.equal(componentCountLabel(2, 'zh'), '2 个组件')
  assert.equal(fileCountLabel(1, 'en'), '1 file')
  assert.equal(fileCountLabel(3, 'zh'), '3 个文件')
})

// --- admin client compatibility ---------------------------------------------

test('inspect_and_publish_use_the_existing_raw_body_admin_endpoints', async () => {
  const file = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'lr.test.unified.lrplug', {
    type: 'application/zip',
  })
  await withFetch(
    request => {
      if (request.url === '/api/v1/admin/extensions/inspect') return jsonResponse(unifiedInspect)
      if (request.url.startsWith('/api/v1/admin/extensions/publish')) {
        return jsonResponse({ entry: unifiedEntry })
      }
      return jsonResponse({ error: { code: 'not_found', message: 'unexpected' } }, 404)
    },
    async calls => {
      const inspected = await inspectExperiencePackage(file)
      assert.deepEqual(inspected, unifiedInspect)
      const published = await publishExperiencePackage(file)
      assert.deepEqual(published.entry, unifiedEntry)
      // `replace=false` keeps the legacy query string; `replace=true` flips it.
      await publishExperiencePackage(file, true)

      assert.equal(calls.length, 3)
      assert.deepEqual(
        calls.map(call => [call.url, call.method]),
        [
          ['/api/v1/admin/extensions/inspect', 'POST'],
          ['/api/v1/admin/extensions/publish?replace=false', 'POST'],
          ['/api/v1/admin/extensions/publish?replace=true', 'POST'],
        ],
      )
      for (const call of calls) {
        // Raw file body, exactly like the legacy `.lrexp` upload: no multipart
        // wrapper, no JSON, and no Content-Type added by the client.
        assert.equal(call.body, file)
        assert.equal(call.headers.get('content-type'), null)
      }
    },
  )
})

test('withdraw_and_remove_use_the_shared_admin_paths_for_unified_entries', async () => {
  await withFetch(
    request => {
      if (request.url.endsWith('/withdraw')) {
        return jsonResponse({ entry: { ...unifiedEntry, status: 'withdrawn' } })
      }
      return jsonResponse({ removed: { id: 'lr.test.unified', version: '1.0.0' } })
    },
    async calls => {
      const withdrawn = await withdrawExperiencePackage('lr.test.unified', '1.0.0')
      assert.equal(withdrawn.entry.status, 'withdrawn')
      const removed = await removeExperiencePackage('lr.test.unified', '1.0.0')
      assert.deepEqual(removed.removed, { id: 'lr.test.unified', version: '1.0.0' })

      assert.deepEqual(
        calls.map(call => [call.url, call.method]),
        [
          ['/api/v1/admin/extensions/lr.test.unified/1.0.0/withdraw', 'POST'],
          ['/api/v1/admin/extensions/lr.test.unified/1.0.0', 'DELETE'],
        ],
      )
      for (const call of calls) assert.equal(call.body, undefined)
    },
  )
})

test('catalog_reads_unified_entries_without_changing_the_legacy_shape', async () => {
  const mixed = {
    server_id: 'srv-1',
    revision: 4,
    entries: [legacyEntry, unifiedEntry],
  }
  await withFetch(
    () => jsonResponse(mixed),
    async calls => {
      const result = await fetchExperienceCatalog()
      assert.deepEqual(result, mixed)
      assert.equal(calls.length, 1)
      assert.equal(calls[0].url, '/api/v1/admin/extensions')
      assert.equal(calls[0].method, 'GET')
      // The client does not rewrite entries: a legacy entry still has no
      // format/signature/components keys; a unified one keeps its extras.
      assert.equal('format' in result.entries[0], false)
      assert.equal('signature' in result.entries[0], false)
      assert.equal('components' in result.entries[0], false)
      assert.equal(result.entries[1].format, 'localreel.package')
      assert.equal(result.entries[1].signature, 'unverified')
      assert.equal(result.entries[1].components?.length, 2)
      assert.equal(result.entries[1].withdrawn_at, null)
      // Both rows describe cleanly in the list.
      assert.equal(describeEntry(result.entries[0], 'en')?.formatBadge, 'lrexp')
      assert.equal(describeEntry(result.entries[1], 'en')?.formatBadge, 'lrplug')
    },
  )
  // An old server that only knows legacy entries keeps working.
  await withFetch(
    () => jsonResponse({ server_id: 'srv-old', revision: 1, entries: [legacyEntry] }),
    async () => {
      const result = await fetchExperienceCatalog()
      assert.equal(result.entries.length, 1)
      const row = describeEntry(result.entries[0], 'en')
      assert.equal(row?.format, 'legacy')
      assert.equal(row?.name, '沉浸体验')
    },
  )
})

test('parses_the_11a_scaffold_sample_and_its_admin_summary', () => {
  // Values from 11a evidence `samples/unified-experience.inspect.json` and the
  // admin summary shape documented in 11a result §2.6 (adds `withdrawn_at`).
  const digest = '865216349d557803875a98d343f595b6709d410481d7a4be1f64d31ec834320c'
  const sampleComponent = {
    id: 'lr.test.unified.experience',
    title: { en: 'Unified experience' },
    group: 'experience',
    required: true,
    roles: ['android'],
    runtime: 'declarative',
    host_api: { min: '1.0.0', max: '2.0.0' },
    platforms: ['android'],
    entry: { path: 'experience.json' },
    requires: [
      { capability: 'library.browse', range: '^1.0.0', source: 'local' },
      { capability: 'media.read', range: '^1.0.0', source: 'local' },
    ],
  }
  const sampleName = { en: 'Unified experience' }
  const sampleDescription = { en: 'Unified experience scaffolded by localreel-plugin-cli' }
  const sampleInspect = {
    format: 'localreel.package',
    format_version: 1,
    origin: 'localreel.package/v1',
    id: 'lr.test.unified',
    version: '0.1.0',
    kind: 'experience',
    publisher: 'lr.test',
    license: null,
    digest,
    bytes: 923,
    signature: 'unverified',
    manifest: {
      format: 'localreel.package',
      format_version: 1,
      id: 'lr.test.unified',
      version: '0.1.0',
      publisher: 'lr.test',
      name: sampleName,
      description: sampleDescription,
      files: [
        {
          path: 'experience.json',
          bytes: 645,
          sha256: '4c3f3e6c54d28dee6a2dbdf59834c8b94686d881baeb27284b7224d32fc0fcf0',
        },
      ],
      components: [sampleComponent],
    },
    components: [sampleComponent],
    files: [
      {
        path: 'experience.json',
        bytes: 645,
        sha256: '4c3f3e6c54d28dee6a2dbdf59834c8b94686d881baeb27284b7224d32fc0fcf0',
      },
    ],
    document: null,
  } as unknown as ExperienceInspection
  const view = describeInspection(sampleInspect, 'en')
  assert.ok(view)
  assert.equal(view.format, 'unified')
  assert.equal(view.formatDetail, 'localreel.package')
  assert.equal(view.version, '0.1.0')
  assert.equal(view.name, 'Unified experience')
  assert.equal(view.description, 'Unified experience scaffolded by localreel-plugin-cli')
  assert.equal(view.publisher, 'lr.test')
  assert.equal(view.digest, digest)
  assert.equal(view.bytes, 923)
  assert.equal(view.filesCount, 1)
  assert.equal(view.signature.state, 'unverified')
  assert.equal(view.publishable, true)
  assert.equal(view.androidReady, true)
  assert.deepEqual(view.permissions, [])
  assert.deepEqual(view.capabilities, ['library.browse', 'media.read'])
  assert.equal(view.components.length, 1)
  assert.equal(view.components[0].id, 'lr.test.unified.experience')
  assert.equal(view.components[0].runtime, 'declarative')
  assert.deepEqual(view.components[0].capabilities, ['library.browse', 'media.read'])

  // Admin summary shape from 11a result §2.6: old-shaped fields + unified
  // fields + `signature` + `withdrawn_at`, and no `document_url`/`manifest`.
  const sampleSummary = {
    id: 'lr.test.unified',
    version: '0.1.0',
    kind: 'experience',
    digest,
    bytes: 923,
    name: sampleName,
    description: sampleDescription,
    publisher: 'lr.test',
    license: null,
    capabilities: ['library.browse', 'media.read'],
    permissions: [],
    requires: [],
    conflicts: [],
    platforms: ['android'],
    host: null,
    icon: null,
    has_icon: false,
    members: [],
    format: 'localreel.package',
    format_version: 1,
    roles: ['android'],
    components: [
      {
        ...sampleComponent,
        permissions: [],
        capabilities: ['library.browse', 'media.read'],
        provides: [],
        conflicts: [],
      },
    ],
    signature: 'unverified',
    published_at: 1_770_000_000,
    published_by: 'admin',
    status: 'published',
    withdrawn_at: null,
    artifact_url: '/api/v1/extensions/lr.test.unified/0.1.0/artifact',
    preview_url: '/api/v1/extensions/preview',
  } as unknown as ExperienceEntry
  const row = describeEntry(sampleSummary, 'en')
  assert.ok(row)
  assert.equal(row.format, 'unified')
  assert.equal(row.formatBadge, 'lrplug')
  assert.equal(row.name, 'Unified experience')
  assert.equal(row.signature?.state, 'unverified')
  assert.equal(row.componentsLabel, '1 component')
  assert.deepEqual(row.roles, ['android'])
  assert.equal(sampleSummary.withdrawn_at, null)
  assert.equal('document_url' in sampleSummary, false)
})

test('server_rejection_is_sanitized_end_to_end', async () => {
  const file = new File([new Uint8Array([1, 2, 3])], 'bad.lrplug')
  const serverMessage = 'signature_invalid: key not trusted for F:\\keys\\release-key.pem'
  const serverDetail =
    'verification failed for C:\\Users\\alice\\AppData\\Local\\LocalReel\\packages\\lr.test.unified\\1.0.0.lrplug; Authorization: Bearer sk_live_abcdef123456'
  await withFetch(
    () =>
      jsonResponse(
        {
          error: {
            code: 'extension_invalid',
            message: serverMessage,
            detail: serverDetail,
          },
        },
        400,
      ),
    async () => {
      let caught: unknown
      try {
        await publishExperiencePackage(file, false)
      } catch (cause) {
        caught = cause
      }
      assert.ok(caught instanceof ApiError)
      // The raw error still carried the server diagnostics; the console never
      // sees them unsanitized.
      assert.ok(caught.message.includes('F:\\keys'))
      assert.ok(caught.detail?.includes('C:\\Users'))

      const safe = sanitizeExperienceError(caught)
      assert.ok(safe instanceof ApiError)
      assert.equal(safe.status, 400)
      assert.equal(safe.code, 'extension_invalid')
      assert.ok(safe.message.includes(REDACTED_PATH))
      assert.ok(!safe.message.includes('F:\\keys'))
      assert.ok(!safe.message.includes('release-key.pem'))
      assert.ok(safe.detail?.includes(REDACTED_PATH))
      assert.ok(safe.detail?.includes(REDACTED_SECRET))
      assert.ok(!safe.detail?.includes('C:\\Users'))
      assert.ok(!safe.detail?.includes('alice'))
      assert.ok(!safe.detail?.includes('sk_live_abcdef123456'))
      assert.ok(!safe.detail?.includes('Bearer'))

      const shown = describeError(safe)
      assert.ok(!shown.message.includes('F:\\keys'))
      assert.ok(!shown.detail?.includes('C:\\Users'))
    },
  )
})

// --- safe diagnostics -------------------------------------------------------

test('diagnostics_do_not_leak_paths_or_secrets', () => {
  const cases: Array<[string, string[]]> = [
    ['cannot read /home/alice/.local/share/localreel/packages/x.lrplug', ['/home/alice']],
    ['cannot open C:\\Users\\alice\\AppData\\Local\\LocalReel\\x.lrplug', ['C:\\Users\\alice']],
    ['bad path "C:\\Program Files\\LocalReel\\server.exe" here', ['C:\\Program Files']],
    ["bad path '/home/alice/My Files/x' here", ['/home/alice']],
    ['network share \\\\fileserver\\share\\localreel\\x', ['\\\\fileserver']],
    ['failed reading file:///home/alice/x', ['/home/alice']],
    ['authorization: Bearer abcdef1234567890', ['abcdef1234567890']],
    ['Authorization: Basic dXNlcjpwYXNz', ['dXNlcjpwYXNz']],
    ['{"password":"hunter2","token":"abc123"}', ['hunter2', 'abc123']],
    ['url https://alice:hunter2@example.com/pkg', ['hunter2']],
    [
      '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEI\n-----END PRIVATE KEY-----',
      ['MC4CAQAw'],
    ],
    ['token=abc123&x=1', ['abc123']],
    ['cookie: session=deadbeef', ['deadbeef']],
    ['key at ~/secret/key.pem', ['~/secret']],
    ['local file in /var/lib/localreel/state.json: missing', ['/var/lib/localreel']],
  ]
  for (const [input, secrets] of cases) {
    const output = sanitizeDiagnosticText(input)
    for (const secret of secrets) {
      assert.ok(!output.includes(secret), `expected ${secret} to be redacted from ${output}`)
    }
    assert.ok(
      output.includes(REDACTED_PATH) || output.includes(REDACTED_SECRET),
      `expected a redaction marker in ${output}`,
    )
    // A sanitized string is a fixed point: it is safe to display twice.
    assert.equal(sanitizeDiagnosticText(output), output)
  }

  // Ordinary validation prose, reason codes and API routes stay readable.
  const untouched = [
    'extension_invalid: unknown field `grant`',
    'files_mismatch: experience.json sha256 differs',
    'signature_invalid: signature does not match the package',
    'GET /api/v1/extensions/preview failed',
    'the package is already published with a different digest; replace it explicitly',
  ]
  for (const text of untouched) {
    assert.equal(sanitizeDiagnosticText(text), text)
  }
})

test('sanitize_experience_error_preserves_api_error_fields_and_sanitizes_params', () => {
  const cause = new ApiError(
    400,
    'bad_request',
    'bad input at /home/alice/pkg.lrplug',
    'detail: C:\\Users\\alice\\x',
    'api.error.bad_request',
    { path: '/home/alice/pkg.lrplug', count: 2 },
  )
  const safe = sanitizeExperienceError(cause)
  assert.ok(safe instanceof ApiError)
  assert.equal(safe.status, 400)
  assert.equal(safe.code, 'bad_request')
  assert.equal(safe.messageKey, 'api.error.bad_request')
  assert.equal(safe.message, 'bad input at [path]')
  assert.equal(safe.detail, 'detail: [path]')
  assert.deepEqual(safe.params, { path: '[path]', count: 2 })

  // An error without a detail keeps having none.
  const bare = sanitizeExperienceError(new ApiError(403, 'forbidden', 'admin only'))
  assert.ok(bare instanceof ApiError)
  assert.equal(bare.detail, undefined)

  // Server error translation still works: known codes/message keys survive.
  const forbidden = sanitizeExperienceError(
    new ApiError(403, 'forbidden', 'admin required', undefined, 'api.error.forbidden'),
  )
  assert.equal(
    apiErrorText(forbidden, (key, vars) => translate('en', key, vars)),
    translate('en', 'api.error.forbidden'),
  )

  // A non-API error is reduced to a sanitized message (no detail disclosure).
  const generic = sanitizeExperienceError(new Error('cannot read C:\\Users\\alice\\x.lrplug'))
  assert.ok(generic instanceof Error)
  assert.ok(!(generic instanceof ApiError))
  assert.ok(!generic.message.includes('C:\\Users'))
  assert.ok(generic.message.includes(REDACTED_PATH))
  assert.equal(describeError(generic).detail, undefined)
})
