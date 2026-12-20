/**
 * HTTP client.
 *
 * One place that knows about the session, the CSRF header, the error envelope
 * and the four server quirks the UI has to absorb:
 *
 *  - `POST /media/:id/playback` answers 404 with a *success-shaped* body when
 *    the file is missing, so its caller needs that body, not an exception;
 *  - `503 busy` is a normal "try again" answer under memory pressure;
 *  - `/events` is a plain `data:` stream with no `event:` names;
 *  - asset paths are returned by the server and must not be re-derived.
 */

import type {
  AdminHealth,
  AuditEntry,
  AuthStatus,
  BackupReport,
  CacheGcResult,
  CacheStats,
  CapabilityReport,
  CapabilityGrant,
  CollectionSummary,
  DeleteSourceReport,
  FeedPage,
  Health,
  JobRecord,
  Media,
  MediaDetail,
  MediaFilter,
  MediaPage,
  MediaState,
  MetadataStatus,
  Playback,
  PlaybackNegotiationBody,
  PluginDescriptor,
  PluginSchedule,
  PluginStorage,
  PackageVerification,
  SandboxStatus,
  StagedPackage,
  VerificationAnchor,
  VerificationChain,
  RemapReport,
  Role,
  ScanIssue,
  ScanRun,
  SecretHandle,
  SeriesDetail,
  SeriesList,
  Source,
  Track,
  UpdateDownload,
  UpdateStatus,
  User,
} from './types'

export interface MediaPageQuery {
  q?: string
  filter?: MediaFilter
  limit?: number
  offset?: number
  source_id?: number
  include_archived?: boolean
  /** Backend sort key, for example `title:asc` or `duration:desc`. */
  sort?: string
  /** The folder below a source root; `''` is the files in the root itself. */
  folder?: string
}

/** An HTTP failure that keeps the status and the server's error code. */
export class ApiError extends Error {
  status: number
  code: string
  /** Server diagnostics: only an admin on loopback (or debug logging) sees it. */
  detail?: string
  /**
   * The server's name for this sentence (`api.error.bad_credentials`).
   *
   * `message` is English prose, written for logs and for curl. When the server
   * knows which sentence it is sending it also names it, and the console shows
   * its own dictionary entry instead.
   */
  messageKey?: string
  params?: Record<string, string | number>

  constructor(
    status: number,
    code: string,
    message: string,
    detail?: string,
    messageKey?: string,
    params?: Record<string, string | number>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.detail = detail
    this.messageKey = messageKey
    this.params = params
  }
}

export function describeError(cause: unknown): { message: string; detail?: string } {
  if (cause instanceof ApiError) return { message: cause.message, detail: cause.detail }
  if (cause instanceof Error) return { message: cause.message }
  return { message: String(cause) }
}

let csrfToken: string | null = null

export function setCsrfToken(token: string | null): void {
  csrfToken = token
}

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

interface RequestOptions {
  /** Status codes that carry a usable body and must not throw. */
  accept?: number[]
  /** Keep the request alive when the page is being unloaded. */
  keepalive?: boolean
}

async function request<T>(
  url: string,
  init: RequestInit = {},
  options: RequestOptions = {},
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = new Headers(init.headers)
  if (csrfToken && MUTATING.has(method)) headers.set('x-localreel-csrf', csrfToken)

  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    method,
    headers,
    keepalive: options.keepalive,
  })

  if (response.status === 401) unauthorizedHandler?.()
  if (options.accept?.includes(response.status)) {
    return (await response.json()) as T
  }

  if (!response.ok) {
    let message = `HTTP ${response.status}`
    let code = 'http_error'
    let detail: string | undefined
    let messageKey: string | undefined
    let params: Record<string, string | number> | undefined
    try {
      const body = (await response.json()) as {
        error?: {
          code?: string
          message?: string
          detail?: string
          message_key?: string
          params?: Record<string, string | number>
        }
      }
      if (body.error?.message) message = body.error.message
      if (body.error?.code) code = body.error.code
      if (body.error?.detail) detail = body.error.detail
      if (body.error?.message_key) messageKey = body.error.message_key
      if (body.error?.params) params = body.error.params
    } catch {
      // A plain-text rejection from the guard or ServeDir: keep the status.
    }
    throw new ApiError(response.status, code, message, detail, messageKey, params)
  }

  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

function json(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '' || value === false) continue
    search.set(key, String(value))
  }
  const suffix = search.toString()
  return suffix ? `?${suffix}` : ''
}

/** Join an asset directory and a relative path, escaping each segment. */
export function assetUrl(prefix: string, path: string | null | undefined): string | null {
  if (!path) return null
  const escaped = path.split('/').map(encodeURIComponent).join('/')
  return `${prefix}/${escaped}`
}

export function thumbnailUrl(media: Pick<Media, 'thumbnail_path'>): string | null {
  return assetUrl('/thumbnails', media.thumbnail_path)
}

export function thumbnailUrlOf(path: string | null | undefined): string | null {
  return assetUrl('/thumbnails', path)
}

export function streamUrl(id: number): string {
  return `/api/v1/media/${id}/stream`
}

// --- auth -------------------------------------------------------------------

export function fetchAuthStatus(): Promise<AuthStatus> {
  return request<AuthStatus>('/api/v1/auth/status')
}

async function startSession(url: string, username: string, password: string): Promise<User> {
  const session = await request<{ user: User; csrf: string }>(
    url,
    json({ username, password }),
  )
  setCsrfToken(session.csrf)
  return session.user
}

export function login(username: string, password: string): Promise<User> {
  return startSession('/api/v1/auth/login', username, password)
}

export function setupOwner(username: string, password: string): Promise<User> {
  return startSession('/api/v1/auth/setup', username, password)
}

export async function logout(): Promise<void> {
  try {
    await request<void>('/api/v1/auth/logout', { method: 'POST' })
  } finally {
    setCsrfToken(null)
  }
}

// --- accounts ---------------------------------------------------------------

export function fetchUsers(): Promise<User[]> {
  return request<User[]>('/api/v1/users')
}

export function createUser(username: string, password: string, role: Role): Promise<User> {
  return request<User>('/api/v1/users', json({ username, password, role }))
}

export function updateUser(
  id: number,
  patch: { role?: Role; enabled?: boolean; password?: string },
): Promise<User> {
  return request<User>(`/api/v1/users/${id}`, {
    ...json(patch),
    method: 'PATCH',
  })
}

export function deleteUser(id: number): Promise<void> {
  return request<void>(`/api/v1/users/${id}`, { method: 'DELETE' })
}

// --- media ------------------------------------------------------------------

export function fetchMedia(params: MediaPageQuery = {}): Promise<MediaPage> {
  const search = query({
    q: params.q,
    filter: params.filter && params.filter !== 'all' ? params.filter : undefined,
    limit: params.limit,
    offset: params.offset,
    source_id: params.source_id,
    include_archived: params.include_archived,
    sort: params.sort,
  })
  // An empty folder is meaningful — the files sitting directly in a source
  // root — and the query helper drops empty values, so it is appended by hand.
  const folder =
    params.folder === undefined ? '' : `folder=${encodeURIComponent(params.folder)}`
  const separator = search ? '&' : '?'
  return request<MediaPage>(
    `/api/v1/media${search}${folder ? `${separator}${folder}` : ''}`,
  )
}

export function fetchFeed(limit = 100): Promise<FeedPage> {
  return request<FeedPage>(`/api/v1/feed?limit=${limit}`)
}

export function fetchSeries(collection?: string): Promise<SeriesList> {
  const suffix = collection ? `?collection=${encodeURIComponent(collection)}` : ''
  return request<SeriesList>(`/api/v1/series${suffix}`)
}

export function fetchCollections(): Promise<{ collections: CollectionSummary[] }> {
  return request('/api/v1/collections')
}

export function fetchAdminCollections(): Promise<{ collections: CollectionSummary[] }> {
  return request('/api/v1/admin/collections')
}

export function setCollectionEnabled(id: string, enabled: boolean): Promise<{ ok: boolean }> {
  return request(`/api/v1/admin/collections/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  })
}

export function deleteCollection(id: string): Promise<{ ok: boolean }> {
  return request(`/api/v1/admin/collections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function fetchSeriesDetail(id: string): Promise<SeriesDetail> {
  return request<SeriesDetail>(`/api/v1/series/${encodeURIComponent(id)}`)
}

export function fetchMediaDetail(id: number): Promise<MediaDetail> {
  return request<MediaDetail>(`/api/v1/media/${id}`)
}

// --- playback ---------------------------------------------------------------

export interface PreparePlaybackOptions {
  format?: 'hls'
  audio?: number | null
  retry?: boolean
  /**
   * Optional T05 negotiation body (version 1). Omitted/`null` sends the legacy
   * POST with no body and no `Content-Type`; provided, the same URL and query
   * are sent with a JSON body. The server decides whether to attach a
   * `decision`; old servers simply ignore the body and answer as before.
   */
  negotiate?: PlaybackNegotiationBody | null
}

export function preparePlayback(
  id: number,
  options: PreparePlaybackOptions = {},
): Promise<Playback> {
  const negotiation = options.negotiate ?? null
  return request<Playback>(
    `/api/v1/media/${id}/playback${query({
      format: options.format,
      audio: options.audio ?? undefined,
      retry: options.retry,
    })}`,
    negotiation
      ? {
          ...json(negotiation),
          headers: {
            'Content-Type': 'application/json',
            ...(options.format === 'hls' ? {} : { 'x-localreel-processing-trial': '1' }),
          },
        }
      : { method: 'POST' },
    { accept: [200, 202, 404] },
  )
}

export function fetchTracks(id: number): Promise<Track[]> {
  return request<Track[]>(`/api/v1/media/${id}/tracks`)
}

/** Preview cues as raw WebVTT text, or null when the file has no sprite. */
export async function fetchPreviewVtt(id: number): Promise<string | null> {
  const response = await fetch(`/api/v1/media/${id}/preview.vtt`, {
    credentials: 'same-origin',
  })
  if (!response.ok) return null
  return response.text()
}

export function fetchState(id: number): Promise<MediaState> {
  return request<MediaState>(`/api/v1/media/${id}/state`)
}

export type StatePatch = {
  position?: number
  duration?: number
  liked?: boolean
  favorite?: boolean
}

export function saveState(id: number, patch: StatePatch): Promise<MediaState> {
  return request<MediaState>(`/api/v1/media/${id}/state`, { ...json(patch), method: 'PUT' })
}

/**
 * The same write, but allowed to outlive the page.
 *
 * `keepalive` requests still need the CSRF header; without it the server
 * rejects the write with 403 and the last few seconds of progress are lost on
 * a tab close.
 */
export function saveStateKeepalive(id: number, patch: StatePatch): void {
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (csrfToken) headers.set('x-localreel-csrf', csrfToken)
  void fetch(`/api/v1/media/${id}/state`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify(patch),
    keepalive: true,
  }).catch(() => {
    // Best effort by definition.
  })
}

// --- sources ----------------------------------------------------------------

export function fetchSources(includeArchived = false): Promise<Source[]> {
  return request<Source[]>(
    `/api/v1/sources${includeArchived ? '?include_archived=true' : ''}`,
  )
}

export function addSource(uri: string, kind?: string): Promise<Source> {
  return request<Source>('/api/v1/sources', json(kind ? { uri, kind } : { uri }))
}

export function patchSource(
  id: number,
  patch: { enabled?: boolean; archived?: boolean },
): Promise<Source> {
  return request<Source>(`/api/v1/sources/${id}`, { ...json(patch), method: 'PATCH' })
}

export function deleteSource(
  id: number,
  options: { deleteMedia?: boolean; dryRun?: boolean } = {},
): Promise<DeleteSourceReport> {
  return request<DeleteSourceReport>(
    `/api/v1/sources/${id}${query({
      delete_media: options.deleteMedia,
      dry_run: options.dryRun,
    })}`,
    { method: 'DELETE' },
  )
}

export function scanSource(id: number): Promise<{ job_id: string }> {
  return request<{ job_id: string }>(`/api/v1/sources/${id}/scan`, { method: 'POST' })
}

export function remapSource(
  id: number,
  uri: string,
  dryRun = false,
): Promise<RemapReport> {
  return request<RemapReport>(
    `/api/v1/sources/${id}/remap`,
    json({ uri, dry_run: dryRun }),
  )
}

// --- scans and jobs ---------------------------------------------------------

export function fetchScanRuns(limit = 50): Promise<ScanRun[]> {
  return request<ScanRun[]>(`/api/v1/scan-runs?limit=${limit}`)
}

export function fetchScanIssues(limit = 50): Promise<ScanIssue[]> {
  return request<ScanIssue[]>(`/api/v1/scan-issues?limit=${limit}`)
}

export function fetchJobs(limit = 50): Promise<JobRecord[]> {
  return request<JobRecord[]>(`/api/v1/jobs?limit=${limit}`)
}

export function cancelJob(id: string): Promise<void> {
  return request<void>(`/api/v1/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
}

// --- cache, health, metadata ------------------------------------------------

export function fetchCacheStats(): Promise<CacheStats> {
  return request<CacheStats>('/api/v1/admin/cache')
}

export function runCacheGc(): Promise<CacheGcResult> {
  return request<CacheGcResult>('/api/v1/admin/cache/gc', json({}))
}

export function fetchAdminHealth(): Promise<AdminHealth> {
  return request<AdminHealth>('/api/v1/admin/health')
}

export function fetchHealth(): Promise<Health> {
  return request<Health>('/api/v1/health')
}

export function fetchUpdateStatus(refresh = false): Promise<UpdateStatus> {
  return request<UpdateStatus>(`/api/v1/admin/update${refresh ? '?refresh=true' : ''}`)
}

/** Start the background download; the result is the new download state. */
export function startUpdateDownload(): Promise<UpdateDownload> {
  return request<UpdateDownload>('/api/v1/admin/update/download', { method: 'POST' })
}

/** Hand the verified installer over; the server exits shortly afterwards. */
export function applyUpdate(): Promise<UpdateDownload> {
  return request<UpdateDownload>('/api/v1/admin/update/apply', { method: 'POST' })
}

export function shutdown(): Promise<{ status: string }> {
  return request<{ status: string }>('/api/v1/admin/shutdown', { method: 'POST' })
}

export function fetchMetadataStatus(): Promise<MetadataStatus> {
  return request<MetadataStatus>('/api/v1/metadata')
}

export function matchMetadata(sourceId?: number): Promise<{ queued: number; fresh: number }> {
  return request<{ queued: number; fresh: number }>(
    '/api/v1/metadata/match',
    json(sourceId ? { source_id: sourceId } : {}),
  )
}

// --- backup -----------------------------------------------------------------

export function backupUrl(): string {
  return '/api/v1/backup'
}

export function importBackup(text: string, dryRun: boolean): Promise<BackupReport> {
  return request<BackupReport>(
    `/api/v1/backup${query({ dry_run: dryRun })}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: text,
    },
  )
}

export async function restoreBackupUpload(file: File): Promise<{ job_id: string }> {
  const response = await fetch('/api/v1/backup/restore/upload', {
    method: 'POST',
    credentials: 'same-origin',
    headers: csrfToken ? { 'x-localreel-csrf': csrfToken } : {},
    body: file,
  })
  if (response.status === 401) unauthorizedHandler?.()
  if (!response.ok) {
    let message = `HTTP ${response.status}`
    let code = 'http_error'
    let detail: string | undefined
    let messageKey: string | undefined
    let params: Record<string, string | number> | undefined
    try {
      const body = (await response.json()) as {
        error?: {
          code?: string
          message?: string
          detail?: string
          message_key?: string
          params?: Record<string, string | number>
        }
      }
      if (body.error?.message) message = body.error.message
      if (body.error?.code) code = body.error.code
      if (body.error?.detail) detail = body.error.detail
      if (body.error?.message_key) messageKey = body.error.message_key
      if (body.error?.params) params = body.error.params
    } catch {
      // keep
    }
    throw new ApiError(response.status, code, message, detail, messageKey, params)
  }
  return (await response.json()) as { job_id: string }
}

// --- plugins ----------------------------------------------------------------

export async function fetchPlugins(): Promise<PluginDescriptor[]> {
  const body = await request<{ plugins: PluginDescriptor[] }>('/api/v1/plugins')
  return body.plugins
}

export function fetchSandboxStatus(): Promise<SandboxStatus> {
  return request<SandboxStatus>('/api/v1/plugins/sandbox-status')
}

export async function fetchStagedPackages(): Promise<StagedPackage[]> {
  const body = await request<{ packages: StagedPackage[] }>('/api/v1/plugins/packages')
  return body.packages
}

export function installStagedPackage(
  id: string,
  version: string,
): Promise<{ restart_required: boolean; restarted?: boolean }> {
  return request<{ restart_required: boolean; restarted?: boolean }>(
    '/api/v1/plugins/packages/install',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, version }),
    },
  )
}

export function deleteStagedPackage(id: string, version: string): Promise<void> {
  return request<void>(
    `/api/v1/plugins/packages/${encodeURIComponent(id)}/${encodeURIComponent(version)}`,
    { method: 'DELETE' },
  )
}

/** What a package declares about itself, as far as the console needs it. */
export interface PluginManifestInfo {
  id: string
  version: string
  name?: string
  /** Legacy permission names; still honoured, mapped to capabilities. */
  permissions?: string[]
  /** Capabilities the manifest asks the host for, withheld until granted. */
  capabilities?: Array<{ name: string; scope?: unknown }>
}

export function uploadPluginPackage(
  file: File,
  publisher?: string,
  signature?: string,
): Promise<{ manifest: PluginManifestInfo; signature_verified?: boolean }> {
  const headers: Record<string, string> = {}
  if (publisher) headers['x-localreel-publisher'] = publisher
  if (signature) headers['x-localreel-signature'] = signature
  return request<{
    manifest: PluginManifestInfo
    signature_verified?: boolean
  }>('/api/v1/plugins/packages/upload', { method: 'POST', headers, body: file })
}

export async function fetchVerifications(limit = 20): Promise<PackageVerification[]> {
  const body = await request<{ entries: PackageVerification[] }>(
    `/api/v1/plugins/verifications?limit=${limit}`,
  )
  return body.entries
}

export function verifyVerificationChain(): Promise<VerificationChain> {
  return request<VerificationChain>('/api/v1/plugins/verifications/verify')
}

export function fetchCapabilities(id: string): Promise<CapabilityReport> {
  return request<CapabilityReport>(`/api/v1/plugins/${encodeURIComponent(id)}/capabilities`)
}

export function grantCapability(
  id: string,
  capability: string,
  scope?: unknown,
  expiresAt?: number,
): Promise<CapabilityGrant> {
  return request<CapabilityGrant>(
    `/api/v1/plugins/${encodeURIComponent(id)}/capabilities`,
    json({ capability, scope, expires_at: expiresAt }),
  )
}

export function revokeCapability(id: string, capability: string): Promise<void> {
  return request<void>(
    `/api/v1/plugins/${encodeURIComponent(id)}/capabilities/${encodeURIComponent(capability)}`,
    { method: 'DELETE' },
  )
}

export async function fetchSecrets(id: string): Promise<SecretHandle[]> {
  const body = await request<{ handles: SecretHandle[] }>(
    `/api/v1/plugins/${encodeURIComponent(id)}/secrets`,
  )
  return body.handles
}

export function setSecret(id: string, handle: string, value: string): Promise<void> {
  return request<void>(
    `/api/v1/plugins/${encodeURIComponent(id)}/secrets/${encodeURIComponent(handle)}`,
    { ...json({ value }), method: 'PUT' },
  )
}

export function deleteSecret(id: string, handle: string): Promise<void> {
  return request<void>(
    `/api/v1/plugins/${encodeURIComponent(id)}/secrets/${encodeURIComponent(handle)}`,
    { method: 'DELETE' },
  )
}

export function restartPlugin(id: string): Promise<void> {
  return request<void>(`/api/v1/plugins/${encodeURIComponent(id)}/restart`, {
    method: 'POST',
  })
}

/**
 * Turn a plugin on or off.
 *
 * `persist` also writes the switch to `localreel.toml`, so the plugin stays off
 * after a restart; without a config file the server reports `persisted: false`
 * and the switch is runtime-only. The answer says which one happened.
 */
export async function setPluginEnabled(
  id: string,
  enabled: boolean,
  persist = false,
): Promise<{ persisted: boolean | null }> {
  return request<{ persisted: boolean | null }>(
    `/api/v1/plugins/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}${query({ persist })}`,
    { method: 'POST' },
  )
}

/** Every host-owned schedule, optionally for one plugin. */
export async function fetchPluginSchedules(plugin?: string): Promise<PluginSchedule[]> {
  const body = await request<{ schedules: PluginSchedule[] }>(
    `/api/v1/plugin-schedules${query({ plugin })}`,
  )
  // The endpoint lists every schedule; filtering here keeps the browser to one
  // request when the list page wants all of them anyway.
  return plugin ? body.schedules.filter(entry => entry.plugin_id === plugin) : body.schedules
}

export function deletePluginSchedule(plugin: string, version: string): Promise<void> {
  return request<void>(
    `/api/v1/plugin-schedules/${encodeURIComponent(plugin)}/${encodeURIComponent(version)}`,
    { method: 'DELETE' },
  )
}

export function fetchPluginStorage(id: string): Promise<PluginStorage> {
  return request<PluginStorage>(`/api/v1/plugins/${encodeURIComponent(id)}/blobs`)
}

export async function fetchVerificationAnchor(): Promise<VerificationAnchor | null> {
  const body = await request<{ anchor: VerificationAnchor | null }>(
    '/api/v1/plugins/verifications/anchor',
  )
  return body.anchor
}

/**
 * Uninstall a plugin.
 *
 * The server stops it, removes its `[[plugins]]` entry and deletes the package
 * it installed. `config_removed` is false when the plugin was started from
 * environment variables only; `package_removed` is false when the package lives
 * outside the install root, where the console must not delete an operator's file.
 */
export function uninstallPlugin(
  id: string,
): Promise<{ config_removed: boolean; package_removed: boolean }> {
  return request<{ config_removed: boolean; package_removed: boolean }>(
    `/api/v1/plugins/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  )
}

export async function fetchPluginLogs(id: string): Promise<string> {
  const body = await request<{ id: string; log: string }>(
    `/api/v1/plugins/${encodeURIComponent(id)}/logs`,
  )
  return body.log
}

export async function fetchAudit(plugin?: string, limit = 50): Promise<AuditEntry[]> {
  const body = await request<{ entries: AuditEntry[] }>(
    `/api/v1/plugins/audit${query({ plugin, limit })}`,
  )
  return body.entries
}

/** A link that lets someone without an account read one item. */
export interface MediaShare {
  token: string
  media_id: number
  url: string
  api: string
  created_at: number
  expires_at: number | null
  revoked_at: number | null
  allow_download: boolean
}

export async function createShare(
  mediaId: number,
  body: { ttl_hours?: number; allow_download?: boolean },
): Promise<MediaShare> {
  return request<MediaShare>(`/api/v1/media/${mediaId}/share`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export async function fetchShares(mediaId: number): Promise<MediaShare[]> {
  const body = await request<{ items: MediaShare[] }>(`/api/v1/media/${mediaId}/share`)
  return body.items
}

export async function revokeShare(token: string): Promise<void> {
  await request<{ revoked: boolean }>(`/api/v1/shares/${encodeURIComponent(token)}`, {
    method: 'DELETE',
  })
}

/** One signed-in browser. `id` is a hash, not the session cookie. */
export interface SessionInfo {
  id: string
  user_id: number
  username: string
  role: string
  created_at: number
  expires_at: number
  last_seen_at: number
  user_agent?: string
}

export async function fetchSessions(): Promise<SessionInfo[]> {
  const body = await request<{ items: SessionInfo[] }>('/api/v1/admin/sessions')
  return body.items
}

export async function revokeSession(id: string): Promise<void> {
  await request<{ revoked: boolean }>(
    `/api/v1/admin/sessions/${encodeURIComponent(id)}/revoke`,
    { method: 'POST' },
  )
}

/** One paired native client. `id` is a hash, not the bearer token. */
export interface DeviceInfo {
  id: string
  user_id: number
  username: string
  role: string
  name: string
  created_at: number
  expires_at: number
  last_used_at: number
  user_agent?: string
}

export async function fetchDevices(): Promise<DeviceInfo[]> {
  const body = await request<{ items: DeviceInfo[] }>('/api/v1/admin/devices')
  return body.items
}

export async function revokeDevice(id: string): Promise<void> {
  await request<{ revoked: boolean }>(
    `/api/v1/admin/devices/${encodeURIComponent(id)}/revoke`,
    { method: 'POST' },
  )
}

/** A minted pairing code: what the phone scans, and what a person can type. */
export interface PairingCode {
  code: string
  expires_at: number
  url: string
  address: string
  user: { id: number; username: string }
  qr_svg: string
}

/** Mint a code for `userId` (the caller by default). Administrators only. */
export async function createPairing(userId?: number): Promise<PairingCode> {
  return request<PairingCode>('/api/v1/pairing', {
    ...json(userId === undefined ? {} : { user_id: userId }),
    method: 'POST',
  })
}

/** Trade a printed pairing code for a device token. No session required. */
export async function pairDevice(
  code: string,
  name: string,
): Promise<{ token: string; device_id: string; expires_at: number }> {
  return request<{ token: string; device_id: string; expires_at: number }>('/api/v1/auth/pair', {
    ...json({ code, name }),
    method: 'POST',
  })
}

/** One folder of the library, with what it holds. */
export interface LibraryFolder {
  path: string
  count: number
  duration: number
}

export interface LibraryFolders {
  folders: LibraryFolder[]
  total: { clips: number; duration: number }
}

/** The library grouped by the folder each file sits in. */
export async function fetchLibraryFolders(): Promise<LibraryFolders> {
  return request<LibraryFolders>('/api/v1/library/folders')
}

/** One recorded administrator action. Append-only on the server. */
export interface AdminAuditEntry {
  id: number
  at: number
  user_id?: number
  username?: string
  action: string
  target?: string
  detail?: string
}

export async function fetchAdminAudit(limit = 100): Promise<AdminAuditEntry[]> {
  const body = await request<{ items: AdminAuditEntry[] }>(
    `/api/v1/admin/audit?limit=${limit}`,
  )
  return body.items
}

/** The configuration the server is actually running with. Read-only. */
export interface ServerConfig {
  host: string
  port: number
  mode: string
  allow_remote: boolean
  lan: boolean
  loopback_only: boolean
  dirs: {
    data: string
    database: string
    logs: string
    web: string | null
    thumbnails: string
    transcodes: string
  }
  scan_watch: boolean
  update_check: boolean
  /** Whether this server asks for a session before anything is readable. */
  require_sign_in: boolean
  /** True when the switch cannot be turned off: LAN access needs sign-in. */
  require_sign_in_forced: boolean
  /** The address a phone on the same network would use, when there is one. */
  lan_address: string | null
  config_file: string | null
}

export async function fetchServerConfig(): Promise<ServerConfig> {
  return request<ServerConfig>('/api/v1/admin/config')
}

/** Write `allow_remote` into the configuration file. Needs a restart.
 *
 * Turning it on also moves the listener off loopback and turns sign-in on, in
 * the same file edit; the answer reports what was actually written.
 */
export async function setRemoteAccess(allow: boolean): Promise<{
  allow_remote: boolean
  require_sign_in: boolean
  restart_required: boolean
  config_file: string
}> {
  return request('/api/v1/admin/config', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ allow_remote: allow }),
  })
}

/** Write `require_sign_in` into the configuration file. Needs a restart. */
export async function setRequireSignIn(require: boolean): Promise<{
  require_sign_in: boolean
  restart_required: boolean
  config_file: string
}> {
  return request('/api/v1/admin/config', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ require_sign_in: require }),
  })
}

/** Whether the platform entry that starts LocalReel with the session exists. */
export interface AutostartState {
  enabled: boolean
  /** Where the entry lives, e.g. `enabled (HKCU\...\Run value 'LocalReel')`. */
  mechanism: string
}

export async function fetchAutostart(): Promise<AutostartState> {
  return request<AutostartState>('/api/v1/admin/autostart')
}

export async function setAutostart(enabled: boolean): Promise<AutostartState> {
  return request<AutostartState>('/api/v1/admin/autostart', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
}

// --- experience distribution (T11) -----------------------------------------
//
// The console publishes both the legacy `.lrexp` experience and the unified
// `.lrplug` package (T11). The admin endpoints are unchanged: `inspect` and
// `publish` take the raw file body and detect the format on the server. These
// types only add the extra fields a unified inspection/entry reports; every
// unified field is optional so an old server response stays assignable and the
// legacy `.lrexp` flow keeps its exact request/response shape.

/** Localized text as the server sends it; `zh` is optional. */
export interface ExperienceText {
  en: string
  zh?: string
}

/** One file listed by a unified `.lrplug` manifest. */
export interface UnifiedExperienceFile {
  path: string
  bytes: number
  sha256: string
}

/** One permission a unified component declares. */
export interface UnifiedExperiencePermission {
  name: string
  scope?: unknown
}

/** One capability a unified component requires. */
export interface UnifiedExperienceRequirement {
  capability: string
  range?: string
  optional?: boolean
  source?: string
}

/** One capability a unified component provides. */
export interface UnifiedExperienceProvided {
  capability: string
  version?: string
}

/** The document/executable entry of a unified component. */
export interface UnifiedExperienceEntry {
  path?: string
  program?: string
  args?: string[]
  interpreter?: string
  transport?: string
}

/**
 * One component of a unified `.lrplug` package (the T15 manifest schema, as
 * validated and published by the server).
 */
export interface UnifiedExperienceComponent {
  id: string
  title?: ExperienceText | null
  description?: ExperienceText | null
  group?: string
  required?: boolean
  roles?: string[]
  runtime?: string
  host_api?: { min: string; max: string } | null
  platforms?: string[] | null
  arch?: string[] | null
  entry?: UnifiedExperienceEntry | null
  provides?: UnifiedExperienceProvided[]
  requires?: UnifiedExperienceRequirement[]
  /**
   * Declared permissions. The inspect response carries full objects
   * (`{name, scope}`); the catalog/admin summary flattens them to names.
   */
  permissions?: Array<UnifiedExperiencePermission | string>
  /** Required capability names in the flattened summary shape. */
  capabilities?: string[]
  conflicts?: Array<{ id: string; range: string }>
  icon?: string | null
}

/**
 * Signature state reported by the T11 protocol: the T15 `SignatureStatus`
 * tokens (`verified`, `unverified`, `invalid`, `key_unknown`, `key_revoked`,
 * `key_expired`, `not_applicable_legacy`), a raw detached signature (hex), a
 * report object, or absent on an old server.
 */
export type ExperienceSignatureState =
  | 'verified'
  | 'unverified'
  | 'invalid'
  | 'key_unknown'
  | 'key_revoked'
  | 'key_expired'
  | 'not_applicable_legacy'
  | (string & {})

export interface ExperienceSignatureReport {
  state?: string
  status?: string
  signature?: string | null
  [key: string]: unknown
}

export type ExperienceSignatureValue =
  | ExperienceSignatureState
  | ExperienceSignatureReport
  | null
  | undefined

/**
 * Manifest of an experience package.
 *
 * A legacy `.lrexp` manifest carries only the first block. A unified
 * `.lrplug` manifest (`format: "localreel.package"`) adds the lower fields;
 * they are optional so old server responses stay assignable.
 */
export interface ExperienceManifest {
  name?: ExperienceText
  description?: ExperienceText
  capabilities?: string[]
  permissions?: string[]
  requires?: Array<{ id: string; range: string }>
  host?: { min: string; max: string } | null
  // Unified additions (T11/T15).
  format?: string
  format_version?: number
  id?: string
  version?: string
  publisher?: string | null
  license?: string | null
  files?: UnifiedExperienceFile[]
  components?: UnifiedExperienceComponent[]
  conflicts?: Array<{ id: string; range: string }>
}

/**
 * One published experience package, as the console sees it.
 *
 * Legacy entries carry the old fields unchanged. Unified `.lrplug` entries add
 * `format`, `roles`, `components` and the signature state; fields only the old
 * shape needs are optional because a unified summary may carry fewer of them.
 */
export interface ExperienceEntry {
  id: string
  version: string
  /** Legacy entries are `experience`/`bundle`; a unified package may be `plugin`. */
  kind: 'experience' | 'bundle' | 'plugin'
  digest: string
  bytes?: number
  name?: ExperienceText | null
  description?: ExperienceText | null
  publisher?: string | null
  license?: string | null
  capabilities?: string[]
  permissions?: string[]
  requires?: Array<{ id: string; range: string }>
  conflicts?: Array<string | { id: string; range: string }>
  platforms?: string[]
  host?: { min: string; max: string } | null
  // Unified additions (T11).
  format?: string
  format_version?: number
  origin?: string
  signature?: ExperienceSignatureValue
  roles?: string[]
  components?: UnifiedExperienceComponent[]
  artifact_url?: string
  document_url?: string | null
  preview_url?: string
  status: 'published' | 'withdrawn'
  /**
   * Unified entries only (T11/11a): when the package was withdrawn; `null`
   * while published and absent on legacy summaries.
   */
  withdrawn_at?: number | null
  published_at: number
  published_by?: string
}

/**
 * Result of `POST /api/v1/admin/extensions/inspect`.
 *
 * A legacy `.lrexp` inspection has no `format`/`components`/`signature` and
 * keeps its `manifest` and `document`. A unified `.lrplug` inspection reports
 * `format` (e.g. `localreel.package`), `publisher`, the component list and the
 * signature state; `document` is null because the console never renders it.
 */
export interface ExperienceInspection {
  format?: string
  format_version?: number
  origin?: string
  id: string
  version: string
  /** Legacy `.lrexp` is `experience`/`bundle`; a unified package may be `plugin`. */
  kind: 'experience' | 'bundle' | 'plugin'
  digest: string
  bytes?: number
  publisher?: string | null
  license?: string | null
  signature?: ExperienceSignatureValue
  manifest: ExperienceManifest
  /** One entry per unified component; absent on legacy `.lrexp` inspections. */
  components?: UnifiedExperienceComponent[]
  /** Files declared by a unified manifest; absent on legacy inspections. */
  files?: UnifiedExperienceFile[]
  /** Legacy entry document; `null`/absent for unified packages. */
  document?: { pages?: Record<string, unknown>; tabs?: unknown[]; profile?: unknown[] } | null
}

export function fetchExperienceCatalog(): Promise<{
  server_id: string
  revision: number
  entries: ExperienceEntry[]
}> {
  return request('/api/v1/admin/extensions')
}

export function inspectExperiencePackage(file: File): Promise<ExperienceInspection> {
  return request('/api/v1/admin/extensions/inspect', { method: 'POST', body: file })
}

export function publishExperiencePackage(
  file: File,
  replace = false,
): Promise<{ entry: ExperienceEntry }> {
  return request(`/api/v1/admin/extensions/publish?replace=${replace}`, {
    method: 'POST',
    body: file,
  })
}

export function withdrawExperiencePackage(
  id: string,
  version: string,
): Promise<{ entry: ExperienceEntry }> {
  return request(
    `/api/v1/admin/extensions/${encodeURIComponent(id)}/${encodeURIComponent(version)}/withdraw`,
    { method: 'POST' },
  )
}

export function removeExperiencePackage(
  id: string,
  version: string,
): Promise<{ removed: { id: string; version: string } }> {
  return request(
    `/api/v1/admin/extensions/${encodeURIComponent(id)}/${encodeURIComponent(version)}`,
    { method: 'DELETE' },
  )
}

// --- runtime viewer experience catalog ---------------------------

/**
 * One published unified experience returned by the viewer catalog. This is the
 * public summary only: entry documents are fetched per selected component.
 */
export interface RuntimeExperienceEntry {
  id: string
  version: string
  format?: string
  format_version?: number
  kind?: string
  digest: string
  bytes?: number
  name?: ExperienceText | string | null
  description?: ExperienceText | string | null
  publisher?: string | null
  status?: string
  published_at?: number
  roles?: string[]
  components?: UnifiedExperienceComponent[]
  artifact_url?: string
  preview_url?: string
}

export interface RuntimeExperienceCatalog {
  server_id?: string
  revision?: number
  unified?: RuntimeExperienceEntry[]
  unified_withdrawn?: Array<{ id: string; version: string; at?: number | null }>
}

export interface RuntimePreviewReport {
  status: string
  blocked_reasons?: string[]
  package?: { id?: string; version?: string; digest?: string }
  selected?: Array<{ component: string; runtime?: string; group?: string }>
  skipped?: Array<{ component: string; reason: string }>
  rejected?: unknown[]
}

export interface RuntimePreviewEnvironment {
  role: 'web' | 'desktop'
  platform: string
  arch: string
  host_api: string
}

/** Viewer catalog opt-in to unified packages; the device names its role/platform. */
export function fetchRuntimeExperienceCatalog(
  platform: string,
  hostApi = '1.0.0',
): Promise<RuntimeExperienceCatalog> {
  return request(
    `/api/v1/extensions/catalog?include=unified&platform=${encodeURIComponent(platform)}&host_api=${encodeURIComponent(hostApi)}`,
  )
}

/** Pure preview of a published unified package for this device; writes nothing. */
export function previewRuntimeExperience(
  id: string,
  version: string,
  environment: RuntimePreviewEnvironment,
): Promise<RuntimePreviewReport> {
  return request('/api/v1/extensions/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, version, environment }),
  })
}

/** Declarative Web document of the component the caller is about to render. */
export function fetchRuntimeComponentDocument(
  id: string,
  version: string,
  component: string,
): Promise<unknown> {
  return request(
    `/api/v1/extensions/${encodeURIComponent(id)}/${encodeURIComponent(version)}/components/${encodeURIComponent(component)}/document`,
  )
}
