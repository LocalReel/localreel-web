import { readFileSync } from 'node:fs'
import { deviceCatalog, deviceSelection, selected } from '../../../vendor/experiences/selection.ts'
import { parseMediaFlow } from '../../../vendor/experiences/flow.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildRuntimeCatalog,
  loadRuntimeCatalog,
  offlineRuntimeCatalog,
  parseRuntimeWebDocument,
  slotForWebDocument,
  type RuntimeCatalogTransports,
} from './runtimeCatalog.ts'

const digest = (digit: string) => digit.repeat(64)
const env = { role: 'web' as const, platform: 'linux', arch: 'x64', host_api: '1.0.0' }

test('runtime web documents are parsed strictly and classified by their own routes', () => {
  const main = parseRuntimeWebDocument({
    id: 'acme.main.web',
    routes: ['reels', 'watch', 'settings'],
    start: 'reels',
    pages: { reels: { sections: ['feed'] }, watch: { sections: ['player', 'meta'] } },
  }, 'acme.main.web')
  assert.ok(main)
  assert.equal(slotForWebDocument(main), 'main')
  const center = parseRuntimeWebDocument({
    id: 'acme.center.web', routes: ['plugins', 'plugin'], pages: { plugins: { sections: ['installed'] } },
  }, 'acme.center.web')
  assert.ok(center)
  assert.equal(slotForWebDocument(center), 'extensions')
  assert.equal(parseRuntimeWebDocument({ id: 'other.web', routes: ['home'], start: 'home' }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['home'], start: 'library' }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['home'], pages: { surprise: {} } }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['home'], pages: { home: { sections: [''] } } }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['reels', 'watch'], start: 'reels', pages: { watch: { sections: ['meta'] } } }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['reels', 'watch'], start: 'reels', pages: { reels: { sections: ['navigation'] } } }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['home'], start: 'home', script: 'alert(1)' }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['home'], start: 'home', pages: {} }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.main.web', routes: ['home'], start: 'home', pages: { home: { sections: ['continue'] } } }, 'acme.main.web'), null)
  assert.equal(parseRuntimeWebDocument({ id: 'acme.center.web', routes: ['plugins'], pages: { plugins: { sections: ['installed'] }, watch: { sections: ['player'] } } }, 'acme.center.web'), null)
  assert.equal(slotForWebDocument({ id: 'x', routes: ['home'] }), null)
})

test('runtime catalog previews and fetches selected documents instead of using bundled ones', async () => {
  const calls: string[] = []
  const documents: Record<string, unknown> = {
    'acme.main.web': { id: 'acme.main.web', routes: ['reels', 'watch', 'settings'], start: 'reels', pages: { watch: { sections: ['player', 'meta'] } } },
    'acme.center.web': { id: 'acme.center.web', routes: ['plugins', 'plugin'], pages: { plugins: { sections: ['installed'] } } },
  }
  const transports: RuntimeCatalogTransports = {
    async fetchCatalog() { throw new Error('not used') },
    async preview(id, version, environment) {
      calls.push(`preview:${id}@${version}:${environment.role}:${environment.platform}`)
      if (id === 'acme.blocked') return { status: 'blocked', blocked_reasons: ['host_api_incompatible'] }
      if (id === 'acme.baddigest') return { status: 'applicable', package: { id, version, digest: digest('0') }, selected: [{ component: 'acme.baddigest.web', runtime: 'web' }] }
      return { status: 'applicable', package: { id, version, digest: id === 'acme.main' ? digest('a') : id === 'acme.center' ? digest('b') : digest('c') }, selected: [{ component: `${id}.web`, runtime: 'web' }] }
    },
    async fetchDocument(id, version, component) {
      calls.push(`document:${id}@${version}:${component}`)
      if (id === 'acme.bad_document') return { id: 'wrong.web', routes: ['home'] }
      return documents[component]
    },
  }
  const result = await buildRuntimeCatalog({
    revision: 9,
    unified: [
      { id: 'acme.main', version: '2.0.0', digest: digest('a'), name: { en: 'Acme layout', zh: 'Acme 布局' } },
      { id: 'acme.center', version: '1.2.0', digest: digest('b'), name: 'Center' },
      { id: 'acme.blocked', version: '1.0.0', digest: digest('d') },
      { id: 'acme.baddigest', version: '1.0.0', digest: digest('c') },
      { id: 'acme.bad_document', version: '1.0.0', digest: digest('c') },
    ],
  }, env, transports)
  assert.equal(result.source, 'server')
  assert.equal(result.revision, 9)
  assert.deepEqual(result.catalog.map(item => [item.id, item.slot, item.digest, item.preinstall]), [
    ['acme.main', 'main', digest('a'), false],
    ['acme.center', 'extensions', digest('b'), false],
  ])
  assert.equal(result.catalog[0].web.start, 'reels')
  assert.deepEqual(result.catalog[0].web.pages?.watch?.sections, ['player', 'meta'])
  assert.equal(result.catalog[1].name.en, 'Center')
  assert.ok(calls.includes('preview:acme.main@2.0.0:web:linux'))
  assert.ok(calls.includes('document:acme.main@2.0.0:acme.main.web'))
  assert.ok(result.diagnostics.some(item => item.includes('acme.blocked')))
  assert.ok(result.diagnostics.some(item => item.includes('preview identity/digest does not match')))
  assert.ok(result.diagnostics.some(item => item.includes('invalid web document')))
})

test('server failure selects the bundled offline source; an empty server catalog stays empty', async () => {
  const bundled = [{ id: 'localreel.standard', slot: 'main', digest: digest('f'), version: '0.1.0', preinstall: true, name: { en: 'Standard', zh: '标准' }, web: { id: 'localreel.standard.web', routes: ['home'], start: 'home' } }]
  const offline = await loadRuntimeCatalog(false, {
    async fetchCatalog() { throw new Error('offline') },
    async preview() { throw new Error('not called') },
    async fetchDocument() { throw new Error('not called') },
  }, bundled)
  assert.equal(offline.source, 'offline')
  assert.equal(offline.catalog.length, 1)
  assert.equal(offline.catalog[0].id, 'localreel.standard')
  assert.match(offline.diagnostics[0], /server catalog unavailable/)

  const online = await loadRuntimeCatalog(false, {
    async fetchCatalog() { return { revision: 3, unified: [] } },
    async preview() { throw new Error('not called') },
    async fetchDocument() { throw new Error('not called') },
  }, bundled)
  assert.equal(online.source, 'server')
  assert.equal(online.revision, 3)
  assert.equal(online.catalog.length, 0)

  const unauthorized = await loadRuntimeCatalog(false, {
    async fetchCatalog() { throw Object.assign(new Error('HTTP 401'), { status: 401 }) },
    async preview() { throw new Error('not called') },
    async fetchDocument() { throw new Error('not called') },
  }, bundled)
  assert.equal(unauthorized.source, 'server')
  assert.equal(unauthorized.catalog.length, 0)
  assert.match(unauthorized.diagnostics[0], /request failed/)

  const malformed = await loadRuntimeCatalog(false, {
    async fetchCatalog() { return { revision: 1 } as never },
    async preview() { throw new Error('not called') },
    async fetchDocument() { throw new Error('not called') },
  }, bundled)
  assert.equal(malformed.source, 'server')
  assert.equal(malformed.catalog.length, 0)
  assert.match(malformed.diagnostics[0], /rejected/)

  const bare = offlineRuntimeCatalog('down')
  assert.equal(bare.source, 'offline')
  assert.equal(bare.catalog.length, 0)
})

test('flow v1 accepts ordered media bindings and rejects malformed or unreachable actions', () => {
  const valid = {
    id: 'test.main', flow: 1, start: 'library',
    browse: [{ bind: 'series', layout: 'grid', select: 'detail' }],
    detail: ['episodes', 'title'],
    watch: { presentation: 'inline', controls: ['forward', 'toggle'], back: 'detail', ended: 'start' },
  }
  const parse = (input: unknown) => parseMediaFlow(input, valid.id)
  assert.deepEqual(parse(valid), valid)
  const { watch, ...browseOnly } = valid
  assert.ok(parse(browseOnly))
  for (const patch of [
    { flow: 2 }, { id: 'other' }, { script: '' }, { detail: null }, { detail: ['title'] },
    { browse: [...valid.browse, ...valid.browse] }, { watch: null },
    { watch: { ...watch, controls: ['toggle', 'toggle'] } },
    { watch: { ...watch, controls: ['toggle', 'authorize'] } },
    { watch: { ...watch, ended: 'https://example.com' } },
    { browse: [{ bind: 'recent', layout: 'list', select: 'play' }] },
  ]) assert.equal(parse({ ...valid, ...patch }), null)
})

test('a read-only flow declares no watch or detail deep link and never merges legacy pages', () => {
  const flow = { id: 'studio.browse.web', flow: 1, start: 'library', browse: [
    { bind: 'series', layout: 'list', select: 'none' },
  ] }
  const doc = parseRuntimeWebDocument(flow, flow.id)
  assert.ok(doc)
  assert.equal(slotForWebDocument(doc), 'main')
  assert.deepEqual(doc.routes, ['library'])
  assert.equal(parseRuntimeWebDocument({ ...flow, routes: ['watch'] }, flow.id), null)
  assert.equal(parseRuntimeWebDocument({ ...flow, pages: {} }, flow.id), null)
})

test('a fresh or upgraded device can open a local layout on an empty server', () => {
  const entries = (file: string) => offlineRuntimeCatalog('', JSON.parse(readFileSync(
    new URL('../../../vendor/experiences/' + file, import.meta.url), 'utf8',
  ))).catalog
  const local = entries('catalog.json')
  const old = entries('previous.json')
  const fresh = deviceCatalog(local, old, [])
  assert.equal(selected(fresh, deviceSelection(null, fresh), 'main')?.id, 'localreel.standard')
  assert.equal(old.length, 4)
  for (const item of old) {
    const saved = { ...deviceSelection(null, old)!, [item.slot]: item.digest }
    assert.equal(selected(deviceCatalog(local, old, [], saved), saved, item.slot), item)
  }
})
