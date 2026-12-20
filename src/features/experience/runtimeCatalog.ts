import { parseMediaFlow } from '../../../vendor/experiences/flow.ts'
import type { Bundle, Slot } from '../../../vendor/experiences/selection'
import type {
  RuntimeExperienceCatalog,
  RuntimeExperienceEntry,
  RuntimePreviewEnvironment,
  RuntimePreviewReport,
} from '../../data/client'
import type { ExperiencePageDefinition, ExperiencePages } from './composition'

/** The part of a declarative web component document the host renders. */
export interface RuntimeWebDocument {
  readonly id: string
  readonly routes: readonly string[]
  readonly start?: string
  readonly pages?: ExperiencePages
  readonly mediaFlow?: import('../../../vendor/experiences/flow').MediaFlow
}

/** A compatible experience, resolved from the server catalog at runtime. */
export interface RuntimeBundle extends Bundle {
  readonly id: string
  readonly version: string
  readonly slot: Slot
  readonly digest: string
  readonly preinstall: boolean
  readonly name: { readonly en: string; readonly zh: string }
  readonly web: RuntimeWebDocument
}

export type CatalogSource = 'server' | 'offline'

export interface RuntimeCatalogResult {
  readonly catalog: readonly RuntimeBundle[]
  readonly source: CatalogSource
  readonly revision: number | null
  readonly diagnostics: readonly string[]
}

export interface RuntimeCatalogTransports {
  fetchCatalog(platform: string, hostApi: string): Promise<RuntimeExperienceCatalog>
  preview(id: string, version: string, environment: RuntimePreviewEnvironment): Promise<RuntimePreviewReport>
  fetchDocument(id: string, version: string, component: string): Promise<unknown>
}

const MAIN_ROUTES = new Set(['home', 'library', 'show', 'watch', 'reels', 'settings'])
const EXTENSION_ROUTES = new Set(['plugins', 'plugin'])
const MAIN_PAGES = new Set(['home', 'library', 'reels', 'settings', 'show', 'watch'])
const EXTENSION_PAGES = new Set(['plugins'])
const PAGE_SECTIONS: Record<string, readonly string[]> = {
  home: ['continue', 'shows', 'newest', 'reels'],
  library: ['header', 'filters', 'results'],
  reels: ['feed', 'navigation'],
  settings: ['playback', 'appearance', 'shortcuts', 'account', 'about'],
  show: ['details', 'episodes'],
  watch: ['player', 'meta', 'rail'],
  plugins: ['installed', 'trust', 'experiences', 'collections'],
}
const DESKTOP_HOME_SECTIONS = new Set(['spotlight', 'continue', 'recent'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function label(value: unknown, fallback: string): { en: string; zh: string } {
  if (typeof value === 'string' && value.trim()) return { en: value, zh: value }
  if (isRecord(value)) {
    const en = typeof value.en === 'string' && value.en.trim() ? value.en : fallback
    const zh = typeof value.zh === 'string' && value.zh.trim() ? value.zh : en
    return { en, zh }
  }
  return { en: fallback, zh: fallback }
}

function validSections(value: unknown, allowed: Set<string> | readonly string[]): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const seen = new Set<string>()
  const list = allowed instanceof Set ? allowed : new Set(allowed)
  for (const item of value) {
    if (typeof item !== 'string' || !list.has(item) || seen.has(item)) return null
    seen.add(item)
  }
  return [...value] as string[]
}

function parsePages(
  value: unknown,
  routes: readonly string[],
  extension: boolean,
): ExperiencePages | null | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return null
  const entries = Object.entries(value)
  if (entries.length === 0) return null
  const pages: Record<string, ExperiencePageDefinition> = {}
  const allowedPages = extension ? EXTENSION_PAGES : MAIN_PAGES
  for (const [name, raw] of entries) {
    if (!allowedPages.has(name) || !routes.includes(name) || !isRecord(raw)) return null
    const fields = name === 'home' ? ['sections', 'desktopSections'] : ['sections']
    const keys = Object.keys(raw)
    if (keys.length !== fields.length || !fields.every(field => keys.includes(field))) return null
    const sections = validSections(raw.sections, PAGE_SECTIONS[name])
    if (!sections) return null
    if (name === 'watch' && !sections.includes('player')) return null
    if (name === 'reels' && !sections.includes('feed')) return null
    const page: { sections?: readonly string[]; desktopSections?: readonly string[] } = { sections }
    if (name === 'home') {
      const desktop = validSections(raw.desktopSections, DESKTOP_HOME_SECTIONS)
      if (!desktop) return null
      page.desktopSections = desktop
    }
    pages[name] = page
  }
  return pages
}

/**
 * Parse a declarative product document without trusting the server response
 * shape. Unknown pages or malformed sections are rejected, not interpreted.
 */
export function parseRuntimeWebDocument(
  value: unknown,
  expectedId: string,
): RuntimeWebDocument | null {
  let raw = value
  if (isRecord(raw) && !('routes' in raw) && isRecord(raw.document)) raw = raw.document
  if (!isRecord(raw)) return null
  if ('flow' in raw) {
    const mediaFlow = parseMediaFlow(raw, expectedId)
    if (!mediaFlow) return null
    const routes: string[] = [mediaFlow.start]
    if (mediaFlow.detail) routes.push('show')
    if (mediaFlow.watch) routes.push('watch')
    return { id: expectedId, start: mediaFlow.start, routes, mediaFlow }
  }
  const top = Object.keys(raw)
  if (!top.includes('id') || !top.includes('routes') || top.some(key => !['id', 'routes', 'start', 'pages'].includes(key))) return null
  if (typeof raw.id !== 'string' || raw.id !== expectedId) return null
  if (!Array.isArray(raw.routes) || raw.routes.length === 0) return null
  if (!raw.routes.every(item => typeof item === 'string')) return null
  const routes = raw.routes as string[]
  if (new Set(routes).size !== routes.length) return null
  const extension = routes.every(route => EXTENSION_ROUTES.has(route))
  if (extension) {
    if (raw.start !== undefined) return null
  } else {
    if (!routes.every(route => MAIN_ROUTES.has(route))) return null
    const start = raw.start
    if (typeof start !== 'string' || !['home', 'library', 'reels'].includes(start) || !routes.includes(start)) return null
  }
  const pages = parsePages(raw.pages, routes, extension)
  if (pages === null) return null
  return {
    id: raw.id,
    routes,
    ...(!extension ? { start: raw.start as string } : {}),
    ...(pages !== undefined ? { pages } : {}),
  }
}

/** A package with a start route is a main experience; a plugin-routes document is the optional center. */
export function slotForWebDocument(document: RuntimeWebDocument): Slot | null {
  if (document.start !== undefined) return 'main'
  if (document.routes.includes('plugins')) return 'extensions'
  return null
}

function preinstallFor(id: string): boolean {
  return id === 'localreel.standard' || id === 'localreel.extensions'
}

function previewEnvironment(role: RuntimePreviewEnvironment['role'], platform: string, arch: string): RuntimePreviewEnvironment {
  return { role, platform, arch, host_api: '1.0.0' }
}

/**
 * Resolve every published unified experience through preview and fetch the
 * selected web component document. Individual incompatible packages are
 * omitted with diagnostics; they never fall back to a bundled document.
 */
export async function buildRuntimeCatalog(
  response: RuntimeExperienceCatalog,
  environment: RuntimePreviewEnvironment,
  transports: RuntimeCatalogTransports,
): Promise<RuntimeCatalogResult> {
  if (!Array.isArray(response.unified)) throw new Error('server catalog has no unified list')
  const catalog: RuntimeBundle[] = []
  const diagnostics: string[] = []
  const seen = new Set<string>()
  for (const entry of response.unified) {
    try {
      if (!isUsableEntry(entry)) {
        const bad = entry as Partial<RuntimeExperienceEntry> | null | undefined
        diagnostics.push(`${String(bad?.id ?? '?')}@${String(bad?.version ?? '?')}: invalid catalog entry`)
        continue
      }
      const key = `${entry.id}@${entry.version}`
      if (seen.has(key) || seen.has(`digest:${entry.digest}`)) continue
      let preview: RuntimePreviewReport
      try {
        preview = await transports.preview(entry.id, entry.version, environment)
      } catch (error) {
        diagnostics.push(`${key}: preview failed: ${errorText(error)}`)
        continue
      }
      if (preview.status !== 'applicable') {
        diagnostics.push(`${key}: preview ${preview.status}${preview.blocked_reasons?.length ? ` (${preview.blocked_reasons.join(', ')})` : ''}`)
        continue
      }
      const identity = preview.package
      if (!identity || identity.id !== entry.id || identity.version !== entry.version || identity.digest !== entry.digest) {
        diagnostics.push(`${key}: preview identity/digest does not match catalog`)
        continue
      }
      const webComponents = (preview.selected ?? []).filter(item => item.runtime === 'web' && item.component)
      if (webComponents.length !== 1) {
        diagnostics.push(`${key}: preview selected ${webComponents.length} web components`)
        continue
      }
      const selected = webComponents[0]
      let rawDocument: unknown
      try {
        rawDocument = await transports.fetchDocument(entry.id, entry.version, selected.component)
      } catch (error) {
        diagnostics.push(`${key}: document failed: ${errorText(error)}`)
        continue
      }
      const web = parseRuntimeWebDocument(rawDocument, selected.component)
      if (!web) {
        diagnostics.push(`${key}: invalid web document for ${selected.component}`)
        continue
      }
      const slot = slotForWebDocument(web)
      if (!slot) {
        diagnostics.push(`${key}: web document declares neither a start route nor an extension-center route`)
        continue
      }
      seen.add(key)
      seen.add(`digest:${entry.digest}`)
      catalog.push({
        id: entry.id,
        version: entry.version,
        slot,
        digest: entry.digest,
        preinstall: !web.mediaFlow && preinstallFor(entry.id),
        name: label(entry.name, entry.id),
        web,
      })
    } catch (error) {
      diagnostics.push(`${entry?.id ?? '?'}@${entry?.version ?? '?'}: ${errorText(error)}`)
    }
  }
  return { catalog, source: 'server', revision: response.revision ?? null, diagnostics }
}

function isUsableEntry(entry: RuntimeExperienceEntry | null | undefined): entry is RuntimeExperienceEntry {
  return !!entry && typeof entry.id === 'string' && entry.id.length > 0 &&
    typeof entry.version === 'string' && entry.version.length > 0 &&
    typeof entry.digest === 'string' && /^[0-9a-f]{64}$/.test(entry.digest)
}

/**
 * Offline source kept for recovery when the server cannot be reached. It is
 * never substituted for an online server catalog, even an empty one.
 */
export function offlineRuntimeCatalog(reason: string, bundledCatalog: unknown = []): RuntimeCatalogResult {
  const catalog: RuntimeBundle[] = []
  const entries = Array.isArray(bundledCatalog) ? bundledCatalog as Array<Record<string, unknown>> : []
  for (const raw of entries) {
    const id = typeof raw.id === 'string' ? raw.id : ''
    const web = isRecord(raw.web) ? raw.web : null
    if (!id || !web || typeof raw.version !== 'string' ||
        typeof raw.digest !== 'string' || !/^[0-9a-f]{64}$/.test(raw.digest) ||
        (raw.slot !== 'main' && raw.slot !== 'extensions')) continue
    const parsed = parseRuntimeWebDocument({ ...web, id: web.id ?? `${id}.web` }, typeof web.id === 'string' ? web.id : '')
    if (!parsed) continue
    catalog.push({
      id,
      version: raw.version,
      slot: raw.slot,
      digest: raw.digest,
      preinstall: raw.preinstall === true,
      name: label(raw.name, id),
      web: parsed,
    })
  }
  return { catalog, source: 'offline', revision: null, diagnostics: [reason] }
}

/** Detect the browser/Electron host's platform and architecture for preview. */
export function runtimeEnvironment(desktop: boolean): RuntimePreviewEnvironment {
  const nav = typeof navigator === 'object' ? navigator : undefined
  const hint = `${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`.toLowerCase()
  const platform = hint.includes('win') ? 'windows' : hint.includes('mac') ? 'macos' : 'linux'
  const arch = /arm64|aarch64/.test(hint) ? 'arm64' : 'x64'
  return previewEnvironment(desktop ? 'desktop' : 'web', platform, arch)
}

/**
 * Offline bundled recovery is allowed only when no HTTP response was received
 * (fetch transport failure). HTTP errors, authentication failures and invalid
 * or legacy server responses stay explicit server-source diagnostics.
 */
export function isOfflineTransportError(error: unknown): boolean {
  if (error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number') return false
  if (error instanceof TypeError) return true
  return /failed to fetch|fetch failed|networkerror|load failed|network request failed|offline|err_internet_disconnected|err_network/i.test(errorText(error))
}

/** Load the server's runtime experience catalog with an explicit failure source. */
export async function loadRuntimeCatalog(
  desktop: boolean,
  transports: RuntimeCatalogTransports,
  bundledCatalog: unknown = [],
): Promise<RuntimeCatalogResult> {
  const environment = runtimeEnvironment(desktop)
  let response: RuntimeExperienceCatalog
  try {
    response = await transports.fetchCatalog(environment.platform, environment.host_api)
  } catch (error) {
    if (isOfflineTransportError(error)) return offlineRuntimeCatalog(`server catalog unavailable: ${errorText(error)}`, bundledCatalog)
    return { catalog: [], source: 'server', revision: null, diagnostics: [`server catalog request failed: ${errorText(error)}`] }
  }
  try {
    return await buildRuntimeCatalog(response, environment, transports)
  } catch (error) {
    return { catalog: [], source: 'server', revision: null, diagnostics: [`server catalog rejected: ${errorText(error)}`] }
  }
}
