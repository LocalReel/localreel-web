import { choose, selected, type Bundle, type Selection } from '../../../vendor/experiences/selection.ts'

export const WORKSPACE_SCHEMA = 'localreel.workspace/v1'
export const WORKSPACE_KEY = 'localreel.workspace.web'

/** Fields that would turn a portable layout snapshot into a secret or path carrier. */
const FORBIDDEN = new Set([
  'access_token', 'account', 'account_id', 'accountid', 'authorization', 'cookie', 'cookies',
  'credential', 'credentials', 'cwd', 'device', 'device_id', 'deviceid', 'dir', 'directory',
  'file', 'filename', 'files', 'grant', 'grants', 'href', 'path', 'paths', 'password', 'passwords',
  'permission', 'permissions', 'private_key', 'public_key', 'refresh_token', 'scope', 'scopes',
  'secret', 'secrets', 'server', 'server_id', 'serverid', 'signature', 'source', 'sources', 'token',
  'tokens', 'uri', 'url', 'urls', 'user_id', 'userid', 'username',
])

export interface WorkspaceExperience {
  id: string
  version: string
  digest: string
  main: boolean
}

export interface Workspace {
  schema: typeof WORKSPACE_SCHEMA
  host: { role: string; host_api: string; platform?: string; arch?: string }
  experiences: WorkspaceExperience[]
}

export type WorkspaceResult = { ok: true; value: Workspace } | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function forbidden(value: unknown, depth = 0): string | null {
  if (depth > 16) return 'workspace nesting too deep'
  if (Array.isArray(value)) {
    for (const child of value) {
      const error = forbidden(child, depth + 1)
      if (error) return error
    }
  } else if (isRecord(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN.has(key.toLowerCase())) return `forbidden field "${key}"`
      const error = forbidden(child, depth + 1)
      if (error) return error
    }
  }
  return null
}

export type WebCatalog = readonly (Bundle & { id: string; version: string; slot: string })[]

export function exportSelectionWorkspace(
  selection: Selection | null,
  catalog: WebCatalog,
  options: { platform?: string; arch?: string } = {},
): Workspace {
  const main = selected(catalog, selection, 'main')
  return {
    schema: WORKSPACE_SCHEMA,
    host: {
      role: 'web',
      host_api: '1.0.0',
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.arch ? { arch: options.arch } : {}),
    },
    experiences: catalog.map(item => ({
      id: item.id,
      version: item.version,
      digest: item.digest,
      main: main?.id === item.id,
    })),
  }
}

export function serializeWorkspace(workspace: Workspace): string {
  return JSON.stringify(workspace, null, 2)
}

export function parseWorkspace(input: string | unknown): WorkspaceResult {
  let value: unknown = input
  if (typeof input === 'string') {
    if (input.length > 256 * 1024) return { ok: false, error: 'workspace is too large' }
    try {
      value = JSON.parse(input)
    } catch {
      return { ok: false, error: 'workspace is not valid JSON' }
    }
  }
  const bad = forbidden(value)
  if (bad) return { ok: false, error: bad }
  if (!isRecord(value)) return { ok: false, error: 'workspace must be an object' }
  if (value.schema !== WORKSPACE_SCHEMA) return { ok: false, error: 'unsupported workspace schema' }
  if (!isRecord(value.host)) return { ok: false, error: 'host is required' }
  for (const key of Object.keys(value.host)) {
    if (!['role', 'host_api', 'platform', 'arch'].includes(key)) return { ok: false, error: `unknown host field "${key}"` }
  }
  if (typeof value.host.role !== 'string' || typeof value.host.host_api !== 'string') {
    return { ok: false, error: 'host role and host_api are required' }
  }
  if (!Array.isArray(value.experiences)) return { ok: false, error: 'experiences must be an array' }
  if (value.experiences.length > 128) return { ok: false, error: 'too many experiences' }
  const experiences: WorkspaceExperience[] = []
  const seen = new Set<string>()
  for (const entry of value.experiences) {
    if (!isRecord(entry)) return { ok: false, error: 'experience must be an object' }
    for (const key of Object.keys(entry)) {
      if (!['id', 'version', 'digest', 'main'].includes(key)) return { ok: false, error: `unknown experience field "${key}"` }
    }
    if (typeof entry.id !== 'string' || !entry.id) return { ok: false, error: 'invalid experience id' }
    if (typeof entry.version !== 'string' || !entry.version) return { ok: false, error: 'invalid experience version' }
    if (typeof entry.digest !== 'string' || !/^[0-9a-f]{64}$/.test(entry.digest)) return { ok: false, error: 'invalid experience digest' }
    if (entry.main !== undefined && typeof entry.main !== 'boolean') return { ok: false, error: 'main must be a boolean' }
    if (seen.has(entry.id)) return { ok: false, error: `duplicate experience "${entry.id}"` }
    seen.add(entry.id)
    experiences.push({ id: entry.id, version: entry.version, digest: entry.digest, main: entry.main === true })
  }
  return {
    ok: true,
    value: {
      schema: WORKSPACE_SCHEMA,
      host: value.host as Workspace['host'],
      experiences,
    },
  }
}

export interface WorkspacePreview {
  resolved: string[]
  missing: string[]
  digestMismatch: string[]
  mainMissing: boolean
  mainId: string | null
}

export function planWorkspaceImport(workspace: Workspace, catalog: WebCatalog): WorkspacePreview {
  const resolved: string[] = []
  const missing: string[] = []
  const digestMismatch: string[] = []
  for (const ref of workspace.experiences) {
    const match = catalog.find(item => item.id === ref.id && item.version === ref.version && item.digest === ref.digest)
    if (match) resolved.push(ref.id)
    else if (catalog.some(item => item.id === ref.id && item.version === ref.version)) digestMismatch.push(ref.id)
    else missing.push(ref.id)
  }
  const mainRef = workspace.experiences.find(ref => ref.main)
  return {
    resolved,
    missing,
    digestMismatch,
    mainMissing: !!mainRef && !resolved.includes(mainRef.id),
    mainId: mainRef?.id ?? null,
  }
}

export function applyWorkspaceSelection(
  workspace: Workspace,
  preview: WorkspacePreview,
  selection: Selection | null,
  catalog: WebCatalog,
): { ok: true; selection: Selection } | { ok: false; error: string } {
  if (preview.missing.length || preview.digestMismatch.length || preview.mainMissing) {
    return { ok: false, error: 'workspace contains packages that do not resolve on this device' }
  }
  const mainRef = workspace.experiences.find(ref => ref.main)
  const mainEntry = mainRef
    ? catalog.find(item => item.id === mainRef.id && item.version === mainRef.version && item.digest === mainRef.digest)
    : undefined
  if (!mainEntry) return { ok: false, error: 'workspace does not name a compatible main package' }
  const extensionRef = workspace.experiences.find(ref => ref.id === 'localreel.extensions')
  const extensionEntry = extensionRef
    ? catalog.find(item => item.id === extensionRef.id && item.version === extensionRef.version && item.digest === extensionRef.digest)
    : undefined
  let next = choose(selection, 'main', mainEntry.digest)
  next = choose(next, 'extensions', extensionEntry?.digest ?? null)
  return { ok: true, selection: next }
}
