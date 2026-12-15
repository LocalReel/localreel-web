/**
 * Client-side directory index for local browsing.
 *
 * The browser gives us File objects selected with a directory input. Their
 * `webkitRelativePath` is the only path information we use; absolute host paths
 * never reach the UI or the server. The tree is rebuilt from that list and is
 * kept only for the lifetime of the browsing session.
 */

export interface BrowseEntry {
  name: string
  path: string
  kind: 'directory' | 'file'
  size: number
  modifiedAt: number
  file?: File
}

export interface FolderLink {
  path: string
  name: string
  depth: number
}

export interface DirectoryIndex {
  rootPath: string
  rootName: string
  folders: Map<string, BrowseEntry[]>
  allFolders: FolderLink[]
  fileCount: number
  videoCount: number
}

const VIDEO_NAME = /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts)$/i

export function isVideoName(name: string): boolean {
  return VIDEO_NAME.test(name)
}

function normalize(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
}

function compareEntries(left: BrowseEntry, right: BrowseEntry): number {
  if (left.kind !== right.kind) return left.kind === 'directory' ? -1 : 1
  return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' })
}

export function buildDirectoryIndex(files: File[]): DirectoryIndex {
  const normalized: Array<{ file: File; segments: string[] }> = []
  const rawSegments: string[][] = []
  for (const file of files) {
    const raw = normalize(file.webkitRelativePath || '')
    if (!raw) continue
    const segments = raw.split('/').filter(Boolean)
    if (segments.length >= 2) rawSegments.push(segments)
  }

  const roots = new Set(rawSegments.map(segments => segments[0]))
  let rootPath = '所选文件夹'
  if (roots.size === 1) {
    rootPath = [...roots][0]
  } else if (roots.size > 1) {
    rootPath = '所选文件夹'
  }

  for (const file of files) {
    const raw = normalize(file.webkitRelativePath || '')
    const segments = raw ? raw.split('/').filter(Boolean) : []
    if (segments.length >= 2) {
      const pathSegments = roots.size === 1 ? segments : [rootPath, ...segments]
      normalized.push({ file, segments: pathSegments })
    } else {
      normalized.push({ file, segments: [rootPath, file.name] })
    }
  }

  const directories = new Set<string>()
  const filesByFolder = new Map<string, BrowseEntry[]>()
  for (const { file, segments } of normalized) {
    directories.add(rootPath)
    for (let index = 1; index < segments.length - 1; index += 1) {
      directories.add(segments.slice(0, index + 1).join('/'))
    }
    const parent = segments.slice(0, -1).join('/')
    const entry: BrowseEntry = {
      name: segments[segments.length - 1],
      path: segments.join('/'),
      kind: 'file',
      size: file.size,
      modifiedAt: file.lastModified,
      file,
    }
    const list = filesByFolder.get(parent) ?? []
    list.push(entry)
    filesByFolder.set(parent, list)
  }
  if (normalized.length === 0) directories.add(rootPath)

  const folders = new Map<string, BrowseEntry[]>()
  for (const directory of directories) folders.set(directory, [])
  const allFolders: FolderLink[] = []
  const sortedDirectories = [...directories].sort((left, right) => left.localeCompare(right))
  for (const directory of sortedDirectories) {
    const segments = directory.split('/')
    allFolders.push({
      path: directory,
      name: segments[segments.length - 1],
      depth: segments.length - 1,
    })
    if (directory !== rootPath) {
      const slash = directory.lastIndexOf('/')
      const parent = slash >= 0 ? directory.slice(0, slash) : rootPath
      const parentList = folders.get(parent)
      if (parentList) {
        parentList.push({
          name: directory.slice(slash + 1),
          path: directory,
          kind: 'directory',
          size: 0,
          modifiedAt: 0,
        })
      }
    }
  }
  for (const [folder, entries] of filesByFolder) {
    const list = folders.get(folder)
    if (list) list.push(...entries)
  }
  for (const entries of folders.values()) entries.sort(compareEntries)

  const allFiles = normalized.map(item => item.file)
  return {
    rootPath,
    rootName: rootPath,
    folders,
    allFolders,
    fileCount: allFiles.length,
    videoCount: allFiles.filter(file => isVideoName(file.name)).length,
  }
}

export function entriesAt(index: DirectoryIndex, path: string): BrowseEntry[] {
  return index.folders.get(path) ?? []
}

export function parentFolder(path: string, rootPath: string): string {
  if (path === rootPath) return rootPath
  const slash = path.lastIndexOf('/')
  return slash < 0 ? rootPath : path.slice(0, slash)
}

export function breadcrumbs(path: string, rootPath: string): Array<{ name: string; path: string }> {
  const segments = path.split('/')
  const rootDepth = rootPath.split('/').length
  const result: Array<{ name: string; path: string }> = [{ name: rootPath, path: rootPath }]
  for (let count = rootDepth + 1; count <= segments.length; count += 1) {
    const current = segments.slice(0, count).join('/')
    result.push({ name: segments[count - 1], path: current })
  }
  return result
}

export function filterEntries(entries: BrowseEntry[], query: string): BrowseEntry[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return entries
  return entries.filter(entry => entry.name.toLocaleLowerCase().includes(needle))
}
