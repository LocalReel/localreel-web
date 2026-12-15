import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clearDirectProgress,
  directProgressKey,
  loadDirectProgress,
  saveDirectProgress,
  type ProgressStorage,
} from './directProgress.ts'

function memoryStorage(): ProgressStorage & { raw: () => string } {
  const values = new Map<string, string>()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    raw: () => values.get('localreel.direct-progress') ?? '',
  }
}

const file = { name: 'holiday.mp4', size: 1234, lastModified: 5678 }

test('direct progress is keyed by name, size and modified time', () => {
  assert.equal(directProgressKey(file), 'holiday.mp4|1234|5678')
  assert.notEqual(directProgressKey(file), directProgressKey({ ...file, size: 1235 }))
})

test('direct progress restores a position but ignores a finished file', () => {
  const storage = memoryStorage()
  saveDirectProgress(file, 42, 100, storage)
  assert.equal(loadDirectProgress(file, storage), 42)
  saveDirectProgress(file, 99, 100, storage)
  assert.equal(loadDirectProgress(file, storage), 0)
})

test('direct progress keeps at most 40 recent entries', () => {
  const storage = memoryStorage()
  for (let index = 0; index < 45; index += 1) {
    const entry = { name: `clip-${index}.mp4`, size: index, lastModified: index }
    saveDirectProgress(entry, 10, 100, storage, 1000 + index)
  }
  const parsed = JSON.parse(storage.raw()) as Record<string, unknown>
  assert.equal(Object.keys(parsed).length, 40)
  assert.equal(parsed['clip-0.mp4|0|0'], undefined)
  assert.ok(parsed['clip-44.mp4|44|44'])
})

test('clearing a direct file removes only that entry', () => {
  const storage = memoryStorage()
  const other = { name: 'other.mp4', size: 10, lastModified: 20 }
  saveDirectProgress(file, 20, 100, storage)
  saveDirectProgress(other, 30, 100, storage)
  clearDirectProgress(file, storage)
  assert.equal(loadDirectProgress(file, storage), 0)
  assert.equal(loadDirectProgress(other, storage), 30)
})
