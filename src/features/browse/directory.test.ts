import assert from 'node:assert/strict'
import test from 'node:test'

import {
  breadcrumbs,
  buildDirectoryIndex,
  entriesAt,
  filterEntries,
  isVideoName,
  parentFolder,
} from './directory.ts'

interface FakeFile {
  name: string
  size: number
  lastModified: number
  webkitRelativePath: string
}

function files(items: FakeFile[]): File[] {
  return items as unknown as File[]
}

test('a selected directory builds folders, files and breadcrumbs', () => {
  const index = buildDirectoryIndex(
    files([
      { name: 'a.mp4', size: 10, lastModified: 1, webkitRelativePath: 'root/Trip/a.mp4' },
      { name: 'notes.txt', size: 5, lastModified: 2, webkitRelativePath: 'root/Trip/notes.txt' },
      { name: 'b.mkv', size: 20, lastModified: 3, webkitRelativePath: 'root/Other/deep/b.mkv' },
      { name: 'top.mp4', size: 30, lastModified: 4, webkitRelativePath: 'root/top.mp4' },
    ]),
  )
  assert.equal(index.rootPath, 'root')
  assert.equal(index.rootName, 'root')
  assert.equal(index.fileCount, 4)
  assert.equal(index.videoCount, 3)
  assert.deepEqual(
    index.allFolders.map(folder => [folder.path, folder.depth]),
    [
      ['root', 0],
      ['root/Other', 1],
      ['root/Other/deep', 2],
      ['root/Trip', 1],
    ],
  )
  assert.deepEqual(
    entriesAt(index, 'root').map(entry => `${entry.kind}:${entry.name}`),
    ['directory:Other', 'directory:Trip', 'file:top.mp4'],
  )
  assert.deepEqual(
    entriesAt(index, 'root/Trip').map(entry => entry.name),
    ['a.mp4', 'notes.txt'],
  )
  assert.equal(parentFolder('root/Other/deep', index.rootPath), 'root/Other')
  assert.equal(parentFolder('root', index.rootPath), 'root')
  assert.deepEqual(
    breadcrumbs('root/Other/deep', index.rootPath).map(crumb => crumb.path),
    ['root', 'root/Other', 'root/Other/deep'],
  )
})

test('files without relative paths land in a root folder and are searchable', () => {
  const index = buildDirectoryIndex(
    files([
      { name: 'holiday.mp4', size: 10, lastModified: 1, webkitRelativePath: '' },
      { name: 'notes.txt', size: 2, lastModified: 2, webkitRelativePath: '' },
    ]),
  )
  assert.equal(index.rootPath, '所选文件夹')
  assert.equal(entriesAt(index, index.rootPath).length, 2)
  assert.deepEqual(
    filterEntries(entriesAt(index, index.rootPath), 'HOLI').map(entry => entry.name),
    ['holiday.mp4'],
  )
  assert.equal(filterEntries(entriesAt(index, index.rootPath), 'zzz').length, 0)
})

test('video detection covers supported containers case-insensitively', () => {
  assert.equal(isVideoName('CLIP.MKV'), true)
  assert.equal(isVideoName('clip.mp4'), true)
  assert.equal(isVideoName('notes.txt'), false)
})
