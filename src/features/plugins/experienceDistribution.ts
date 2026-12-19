/**
 * T11 Web console: view models for the two experience package formats.
 *
 * The console publishes both the legacy `.lrexp` experience and the unified
 * `.lrplug` package (T11). The admin endpoints did not grow new routes: the
 * server detects the format of the raw body sent to `inspect` / `publish`, and
 * the catalog / inspect responses report the extra unified facts (format,
 * components, signature state). This module turns those responses into the
 * values the section renders, decides whether a signature state allows
 * publishing, and makes server diagnostics safe to put on screen.
 *
 * It is pure (no React, no DOM, no network at call time) so the rules are
 * exercised directly under `node --test`.
 *
 * Labels: the T11/11c write scope is limited to the section, this module and
 * `data/client.ts`, so the handful of new unified-only labels live here as a
 * small English/Chinese table instead of being added to `src/i18n/dict.*`.
 * Existing labels still go through `useT()` in the section.
 */

import {
  ApiError,
  describeError,
  type ExperienceEntry,
  type ExperienceInspection,
  type ExperienceSignatureValue,
  type UnifiedExperienceComponent,
  type UnifiedExperienceFile,
} from '../../data/client.ts'

export type DistributionFormat = 'legacy' | 'unified'
export type SignatureTone = 'neutral' | 'success' | 'warning' | 'danger'

/** Labels for the unified-only parts of the console (see module comment). */
export interface DistributionLabels {
  choose: string
  formatNote: string
  format: string
  publisher: string
  signature: string
  components: string
  component: string
  componentsPlural: string
  roles: string
  group: string
  platforms: string
  hostApi: string
  files: string
  file: string
  filesPlural: string
  legacyFormat: string
  unifiedFormat: string
  legacyFormatDetail: string
  unifiedFormatDetail: string
  pluginOnlyNote: string
  signatureBlocked: string
}

const LABELS: Record<'en' | 'zh', DistributionLabels> = {
  en: {
    choose: 'Choose a .lrexp or .lrplug package',
    formatNote:
      'Legacy .lrexp experiences and unified .lrplug packages are both accepted here. A unified package may declare several components, but Android hosts only offer declarative components; process and web components are validated and published, not activated there. The server checks the package when you choose it; publishing only puts it on the server, and each phone still decides whether to install it.',
    format: 'Format',
    publisher: 'Publisher',
    signature: 'Signature',
    components: 'Components',
    component: 'component',
    componentsPlural: 'components',
    roles: 'Roles',
    group: 'Group',
    platforms: 'Platforms',
    hostApi: 'Host API',
    files: 'Files',
    file: 'file',
    filesPlural: 'files',
    legacyFormat: 'lrexp',
    unifiedFormat: 'lrplug',
    legacyFormatDetail: 'localreel.experience/v1',
    unifiedFormatDetail: 'localreel.package/v1',
    pluginOnlyNote:
      'No declarative component: Android hosts will not offer this package in their extension centre.',
    signatureBlocked:
      'Publishing is blocked while the signature state is not verified or unverified.',
  },
  zh: {
    choose: '选择 .lrexp 或 .lrplug 包',
    formatNote:
      '这里同时接受旧版 .lrexp 体验包与统一 .lrplug 包。统一包可以声明多个组件，但 Android 宿主只提供声明式组件；process 与 web 组件会被校验并上架，但不会在 Android 上激活。选择文件后由服务器校验；上架只把包放到服务器上，是否安装仍由各手机自行决定。',
    format: '格式',
    publisher: '发布者',
    signature: '签名',
    components: '组件',
    component: '个组件',
    componentsPlural: '个组件',
    roles: '角色',
    group: '分组',
    platforms: '平台',
    hostApi: '宿主 API',
    files: '文件',
    file: '个文件',
    filesPlural: '个文件',
    legacyFormat: 'lrexp',
    unifiedFormat: 'lrplug',
    legacyFormatDetail: 'localreel.experience/v1',
    unifiedFormatDetail: 'localreel.package/v1',
    pluginOnlyNote: '没有声明式组件：Android 宿主不会在扩展中心提供这个包。',
    signatureBlocked: '签名状态不是 verified 或 unverified，暂时不能上架。',
  },
}

/** Labels for the reader's language; unknown languages fall back to English. */
export function distributionLabels(lang: string): DistributionLabels {
  return lang === 'zh' ? LABELS.zh : LABELS.en
}

export function componentCountLabel(count: number, lang: string): string {
  const labels = distributionLabels(lang)
  return `${count} ${count === 1 ? labels.component : labels.componentsPlural}`
}

export function fileCountLabel(count: number, lang: string): string {
  const labels = distributionLabels(lang)
  return `${count} ${count === 1 ? labels.file : labels.filesPlural}`
}

// --- small structural readers -------------------------------------------------

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.map(text).filter(Boolean)
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

/**
 * Package display name: Chinese first, then English, then the id. This is the
 * exact rule the legacy preflight has always used.
 */
function displayName(value: unknown, fallback: string): string {
  const name = record(value)
  if (typeof name.zh === 'string') return name.zh
  if (typeof name.en === 'string') return name.en
  return fallback
}

/** Localized text for a component title/description, by the reader's language. */
function localizedText(value: unknown, lang: string): string {
  const localized = record(value)
  if (lang === 'zh') return text(localized.zh) || text(localized.en)
  return text(localized.en) || text(localized.zh)
}

function hostRange(value: unknown): { min: string; max: string } | null {
  const host = record(value)
  const min = text(host.min)
  const max = text(host.max)
  return min && max ? { min, max } : null
}

function permissionNames(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map(item => (typeof item === 'string' ? item : text(record(item).name)))
    .map(item => item.trim())
    .filter(Boolean)
}

function capabilityNames(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map(item => (typeof item === 'string' ? item : text(record(item).capability)))
    .map(item => item.trim())
    .filter(Boolean)
}

function componentArray(value: unknown): UnifiedExperienceComponent[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is UnifiedExperienceComponent =>
      item !== null && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string',
  )
}

function fileArray(value: unknown): UnifiedExperienceFile[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (item): item is UnifiedExperienceFile =>
      item !== null &&
      typeof item === 'object' &&
      typeof (item as { path?: unknown }).path === 'string',
  )
}

// --- format detection ---------------------------------------------------------

const UNIFIED_FORMAT_PREFIX = 'localreel.package'

function formatFromToken(raw: string): DistributionFormat | null {
  if (!raw) return null
  if (raw === 'unified' || raw.startsWith(UNIFIED_FORMAT_PREFIX)) return 'unified'
  if (
    raw === 'legacy' ||
    raw === 'lrexp' ||
    raw === 'lrexp/v1' ||
    raw.startsWith('localreel.experience') ||
    raw.startsWith('legacy.')
  ) {
    return 'legacy'
  }
  return null
}

/**
 * Which package format an admin inspect response (or catalog entry) describes.
 *
 * The server names the format explicitly (`localreel.package` for unified; legacy
 * responses have no `format` field). A response that only carries the unified
 * component shape is still recognised, and anything unknown falls back to the
 * legacy rendering so an old server keeps working.
 */
export function inspectionFormat(inspection: ExperienceInspection | null | undefined): DistributionFormat {
  if (!inspection || typeof inspection !== 'object') return 'legacy'
  const manifest = record(inspection.manifest)
  const explicit =
    formatFromToken(text(inspection.format).toLowerCase()) ??
    formatFromToken(text(manifest.format).toLowerCase())
  if (explicit) return explicit
  if (componentArray(inspection.components).length > 0) return 'unified'
  if (componentArray(manifest.components).length > 0) return 'unified'
  return 'legacy'
}

export function entryFormat(entry: ExperienceEntry | null | undefined): DistributionFormat {
  if (!entry || typeof entry !== 'object') return 'legacy'
  const explicit = formatFromToken(text(entry.format).toLowerCase())
  if (explicit) return explicit
  if (componentArray(entry.components).length > 0) return 'unified'
  return 'legacy'
}

function formatBadgeFor(format: DistributionFormat): string {
  return format === 'unified' ? 'lrplug' : 'lrexp'
}

function formatDetailFor(format: DistributionFormat, rawFormat: string, origin: string): string {
  if (format === 'unified') return rawFormat || origin || 'localreel.package/v1'
  return rawFormat && rawFormat !== 'legacy' && rawFormat !== 'lrexp'
    ? rawFormat
    : 'localreel.experience/v1'
}

// --- signature state ----------------------------------------------------------

export interface SignatureView {
  state: string
  tone: SignatureTone
}

const KNOWN_SIGNATURE_STATES = new Set([
  'verified',
  'unverified',
  'invalid',
  'key_unknown',
  'key_revoked',
  'key_expired',
  'not_applicable_legacy',
])

/** A raw detached signature (64-byte Ed25519 signature, lowercase hex). */
const DETACHED_SIGNATURE_HEX = /^[0-9a-f]{128}$/i

/** Unknown states from a newer server are shown only when they look like tokens. */
const SAFE_STATE_TOKEN = /^[a-z][a-z0-9_]{1,39}$/

function signatureStateToken(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const token = value.trim().toLowerCase()
  if (!token) return null
  if (KNOWN_SIGNATURE_STATES.has(token)) return token
  // Only verified detached signatures are stored / published, so a raw
  // 128-hex signature in the report means the package is signed.
  if (DETACHED_SIGNATURE_HEX.test(token)) return 'verified'
  return SAFE_STATE_TOKEN.test(token) ? token : null
}

export function signatureTone(state: string): SignatureTone {
  switch (state) {
    case 'verified':
      return 'success'
    case 'unverified':
      return 'warning'
    case 'invalid':
    case 'key_unknown':
    case 'key_revoked':
    case 'key_expired':
      return 'danger'
    case 'not_applicable_legacy':
    default:
      return 'neutral'
  }
}

/**
 * Normalise the signature report to a state string.
 *
 * The T11 server reports a snake_case state string (same as T15
 * `SignatureStatus`). A raw detached signature, a report object, or a missing
 * field are accepted too; the console publishes unsigned packages, so a unified
 * package with no reported state is shown as `unverified`. Legacy `.lrexp`
 * packages have no signature scheme and always report `not_applicable_legacy`.
 */
export function normalizeSignature(
  raw: ExperienceSignatureValue,
  format: DistributionFormat,
): SignatureView {
  if (format === 'legacy') return { state: 'not_applicable_legacy', tone: 'neutral' }
  let state: string | null = null
  if (typeof raw === 'string') {
    state = signatureStateToken(raw)
  } else if (raw && typeof raw === 'object') {
    const report = raw as Record<string, unknown>
    for (const key of ['state', 'status', 'signature_state', 'signature']) {
      state = signatureStateToken(report[key])
      if (state) break
    }
  }
  if (!state) state = 'unverified'
  return { state, tone: signatureTone(state) }
}

// --- component / inspection / entry views -------------------------------------

export interface ComponentView {
  id: string
  title: string
  description: string
  group: string | null
  required: boolean
  roles: string[]
  runtime: string
  platforms: string[]
  arch: string[]
  host: { min: string; max: string } | null
  /** Declared permission names (`permissions[].name`). */
  permissions: string[]
  /** Required capability names (`requires[].capability`). */
  capabilities: string[]
  /** Provided capability names (`provides[].capability`). */
  provides: string[]
}

export interface InspectionView {
  format: DistributionFormat
  formatBadge: string
  formatDetail: string
  id: string
  version: string
  kind: string
  name: string
  description: string
  publisher: string | null
  digest: string
  permissions: string[]
  capabilities: string[]
  signature: SignatureView
  components: ComponentView[]
  filesCount: number
  bytes: number
  /** False when a unified package declares no declarative component. */
  androidReady: boolean
  /** Whether the signature state permits publishing (legacy always does). */
  publishable: boolean
}

export interface EntryView {
  format: DistributionFormat
  formatBadge: string
  formatDetail: string
  id: string
  version: string
  name: string
  kind: string
  status: string
  digest: string
  publisher: string | null
  signature: SignatureView | null
  components: ComponentView[]
  /** `null` when the server did not report a component list. */
  componentsLabel: string | null
  roles: string[]
}

export function describeComponent(
  component: UnifiedExperienceComponent,
  lang: string = 'en',
): ComponentView {
  const required = capabilityNames(component.requires)
  return {
    id: text(component.id),
    title: localizedText(component.title, lang),
    description: localizedText(component.description, lang),
    group: text(component.group) || null,
    required: component.required === true,
    roles: stringList(component.roles),
    runtime: text(component.runtime),
    platforms: stringList(component.platforms),
    arch: stringList(component.arch),
    host: hostRange(component.host_api),
    permissions: unique(permissionNames(component.permissions)),
    // `requires` carries the full ranges; the flattened summary also repeats
    // the names in `capabilities`, used as a fallback.
    capabilities: unique(required.length > 0 ? required : stringList(component.capabilities)),
    provides: unique(capabilityNames(component.provides)),
  }
}

function inspectionComponents(inspection: ExperienceInspection): UnifiedExperienceComponent[] {
  const top = componentArray(inspection.components)
  if (top.length > 0) return top
  return componentArray(record(inspection.manifest).components)
}

function inspectionFiles(
  inspection: ExperienceInspection,
  manifest: Record<string, unknown>,
): UnifiedExperienceFile[] {
  const direct = fileArray(inspection.files)
  if (direct.length > 0) return direct
  return fileArray(manifest.files)
}

function signatureAllowsPublish(format: DistributionFormat, state: string): boolean {
  // T11 policy: an unsigned unified package may be published and is reported as
  // `unverified`; a supplied signature that is invalid/unknown/revoked/expired
  // is refused by the server, so the console blocks publishing before the call.
  return format === 'legacy' || state === 'verified' || state === 'unverified'
}

/** Whether the console should offer the publish button for this inspection. */
export function publishableInspection(view: InspectionView): boolean {
  return signatureAllowsPublish(view.format, view.signature.state)
}

/**
 * Build the preflight view for an inspect response of either format.
 *
 * Legacy `.lrexp` fields keep their original meaning and derivation
 * (`name.zh ?? name.en ?? id`, `description.en`, manifest permissions /
 * capabilities, digest); the format and signature badges are additive.
 */
export function describeInspection(
  inspection: ExperienceInspection | null | undefined,
  lang: string = 'en',
): InspectionView | null {
  if (!inspection || typeof inspection !== 'object') return null
  const format = inspectionFormat(inspection)
  const manifest = record(inspection.manifest)
  const rawFormat = text(inspection.format) || text(manifest.format)
  const origin = text(inspection.origin)
  const components =
    format === 'unified' ? inspectionComponents(inspection).map(c => describeComponent(c, lang)) : []
  const permissions =
    format === 'unified'
      ? unique([
          ...components.flatMap(component => component.permissions),
          ...stringList(record(inspection).permissions),
          ...stringList(manifest.permissions),
        ])
      : stringList(manifest.permissions)
  const capabilities =
    format === 'unified'
      ? unique([
          ...components.flatMap(component => component.capabilities),
          ...stringList(record(inspection).capabilities),
          ...stringList(manifest.capabilities),
        ])
      : stringList(manifest.capabilities)
  const files = format === 'unified' ? inspectionFiles(inspection, manifest) : []
  const signature = normalizeSignature(inspection.signature, format)
  const declaredBytes =
    typeof inspection.bytes === 'number' && Number.isFinite(inspection.bytes)
      ? inspection.bytes
      : files.reduce((sum, file) => sum + (typeof file.bytes === 'number' ? file.bytes : 0), 0)
  return {
    format,
    formatBadge: formatBadgeFor(format),
    formatDetail: formatDetailFor(format, rawFormat, origin),
    id: text(inspection.id),
    version: text(inspection.version),
    kind: text(inspection.kind) || 'experience',
    name: displayName(manifest.name, text(inspection.id)),
    description: text(record(manifest.description).en),
    publisher:
      format === 'unified' ? text(inspection.publisher) || text(manifest.publisher) || null : null,
    digest: text(inspection.digest),
    permissions,
    capabilities,
    signature,
    components,
    filesCount: files.length,
    bytes: declaredBytes,
    androidReady: format === 'unified' ? components.some(c => c.runtime === 'declarative') : true,
    publishable: signatureAllowsPublish(format, signature.state),
  }
}

/**
 * Build one published-list row for either format.
 *
 * Legacy rows keep the old values (name, id, version, status, digest). Unified
 * rows add the format badge, the signature state and the component count when
 * the server reported components.
 */
export function describeEntry(
  entry: ExperienceEntry | null | undefined,
  lang: string = 'en',
): EntryView | null {
  if (!entry || typeof entry !== 'object') return null
  const format = entryFormat(entry)
  const rawFormat = text(entry.format)
  const components =
    format === 'unified'
      ? componentArray(entry.components).map(component => describeComponent(component, lang))
      : []
  const componentsReported = format === 'unified' && Array.isArray(entry.components)
  const signature = format === 'unified' ? normalizeSignature(entry.signature, 'unified') : null
  return {
    format,
    formatBadge: formatBadgeFor(format),
    formatDetail: formatDetailFor(format, rawFormat, text(entry.origin)),
    id: text(entry.id),
    version: text(entry.version),
    name: displayName(entry.name, text(entry.id)),
    kind: text(entry.kind) || 'experience',
    status: text(entry.status),
    digest: text(entry.digest),
    publisher: format === 'unified' ? text(entry.publisher) || null : null,
    signature,
    components,
    componentsLabel: componentsReported ? componentCountLabel(components.length, lang) : null,
    roles: stringList(entry.roles),
  }
}

// --- safe diagnostics ---------------------------------------------------------

export const REDACTED_PATH = '[path]'
export const REDACTED_SECRET = '[redacted]'

const QUOTED_ABSOLUTE_PATH =
  /(["'])((?:[A-Za-z]:[\\/]|\\\\|\/(?:home|users|root|tmp|var|etc|opt|srv|data|mnt|media|run|usr|private|Volumes|Library|Applications)\/|~[\\/])[^"'\r\n]*)\1/g
const PEM_BLOCK = /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g
const FILE_URI = /\bfile:\/\/[^\s"'<>]*/gi
const AUTH_HEADER =
  /\b(authorization|proxy-authorization)\s*[:=]\s*(?:(?:Bearer|Basic|Token)\s+)?(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi
const COOKIE_HEADER = /\b(cookie|set-cookie)\s*[:=]\s*[^\r\n]+/gi
const BEARER_TOKEN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi
const SECRET_ASSIGNMENT =
  /(["']?)\b(access[_-]?token|refresh[_-]?token|private[_-]?key|signing[_-]?key|api[_-]?key|password|passwd|pwd|secret|token|csrf|session[_-]?id|session)\1\s*([:=])\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,;}[\]]+)/gi
const URL_USERINFO = /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi
const WINDOWS_PATH = /\b[A-Za-z]:[\\/][^"'<>|?*\r\n);:\]}]*/g
const UNC_PATH = /\\\\[A-Za-z0-9._$-]+\\[^"'<>|?*\r\n);:\]}]*/g
const POSIX_PATH =
  /(?<![\w.-])\/(?:home|users|root|tmp|var|etc|opt|srv|data|mnt|media|run|usr|private|Volumes|Library|Applications)\/[^\s"'<>);:\]}]*/gi
const HOME_PATH = /(?<![\w.-])~[\\/][^\s"'<>);:\]}]*/g

/**
 * Remove filesystem paths and secret material from server diagnostics before
 * they reach the console. Over-redaction is preferred to a leak: the server
 * already avoids paths, and this is defence in depth for error prose/detail.
 */
export function sanitizeDiagnosticText(input: string): string {
  if (typeof input !== 'string' || input === '') return ''
  let text = input
  text = text.replace(PEM_BLOCK, REDACTED_SECRET)
  text = text.replace(QUOTED_ABSOLUTE_PATH, (_match, quote: string) => `${quote}${REDACTED_PATH}${quote}`)
  text = text.replace(FILE_URI, REDACTED_PATH)
  text = text.replace(AUTH_HEADER, (_match, header: string) => `${header}: ${REDACTED_SECRET}`)
  text = text.replace(COOKIE_HEADER, (_match, header: string) => `${header}: ${REDACTED_SECRET}`)
  text = text.replace(BEARER_TOKEN, (_match, scheme: string) => `${scheme} ${REDACTED_SECRET}`)
  text = text.replace(
    SECRET_ASSIGNMENT,
    (_match, quote: string, key: string, separator: string) =>
      `${quote}${key}${quote}${separator}${REDACTED_SECRET}`,
  )
  text = text.replace(URL_USERINFO, (_match, scheme: string) => `${scheme}${REDACTED_SECRET}@`)
  text = text.replace(WINDOWS_PATH, REDACTED_PATH)
  text = text.replace(UNC_PATH, REDACTED_PATH)
  text = text.replace(POSIX_PATH, REDACTED_PATH)
  text = text.replace(HOME_PATH, REDACTED_PATH)
  return text
}

function sanitizeParams(
  params: Record<string, string | number>,
): Record<string, string | number> {
  const clean: Record<string, string | number> = {}
  for (const [key, value] of Object.entries(params)) {
    clean[key] = typeof value === 'string' ? sanitizeDiagnosticText(value) : value
  }
  return clean
}

/**
 * Make an error safe to hand to the shared `<Notice>`.
 *
 * The shared notice renders `ApiError.message` and admin `detail`, so both are
 * sanitised here, along with `message_key` params. Status, code and message key
 * are kept so existing error translation still applies. Non-API errors keep
 * their message (sanitised), without a detail disclosure.
 */
export function sanitizeExperienceError(cause: unknown): ApiError | Error {
  if (cause instanceof ApiError) {
    return new ApiError(
      cause.status,
      cause.code,
      sanitizeDiagnosticText(cause.message),
      cause.detail === undefined ? undefined : sanitizeDiagnosticText(cause.detail),
      cause.messageKey,
      cause.params ? sanitizeParams(cause.params) : undefined,
    )
  }
  const described = describeError(cause)
  return new Error(sanitizeDiagnosticText(described.message))
}
