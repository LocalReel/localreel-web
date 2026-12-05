import assert from 'node:assert/strict'
import test from 'node:test'

import { QueryCache } from './cache.ts'

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

for (const operation of ['force', 'invalidate', 'clear'] as const) {
  test(`${operation} prevents an old response from replacing new data`, async () => {
    const cache = new QueryCache()
    const old = deferred<string>()
    const pending = cache.load('k', () => old.promise)
    if (operation === 'invalidate') cache.invalidate('k')
    if (operation === 'clear') cache.clear()
    await cache.load('k', async () => 'new', { force: true })
    old.resolve('old')
    await pending
    assert.equal(cache.get('k').data, 'new')
  })
}

test('a superseded failure cannot erase current data', async () => {
  const cache = new QueryCache()
  const old = deferred<string>()
  const pending = cache.load('k', () => old.promise)
  const rejected = assert.rejects(pending)
  await cache.load('k', async () => 'new', { force: true })
  old.reject(new Error('stale error'))
  await rejected
  assert.equal(cache.get('k').data, 'new')
})

test('an old completion cannot clear the newer in-flight request', async () => {
  const cache = new QueryCache()
  const old = deferred<string>()
  const fresh = deferred<string>()
  const first = cache.load('k', () => old.promise)
  const second = cache.load('k', () => fresh.promise, { force: true })
  old.resolve('old')
  await first
  let duplicate = false
  const joined = cache.load('k', async () => { duplicate = true; return 'duplicate' })
  fresh.resolve('new')
  assert.equal(await joined, 'new')
  await second
  assert.equal(duplicate, false)
})

test('a revalidation keeps the value and reports refreshing', async () => {
  const cache = new QueryCache()
  await cache.load('k', async () => 'old', { staleTime: 0 })
  const next = deferred<string>()
  const pending = cache.load('k', () => next.promise, { staleTime: 0 })
  // `loading` with data is what the hook renders as `refreshing`, not `loading`.
  const entry = cache.get<string>('k')
  assert.equal(entry.status, 'loading')
  assert.equal(entry.data, 'old')
  next.resolve('new')
  await pending
  assert.equal(cache.get<string>('k').status, 'success')
  assert.equal(cache.get<string>('k').data, 'new')
})

test('a fresh value is returned without calling the fetcher again', async () => {
  const cache = new QueryCache()
  let calls = 0
  const fetcher = async () => {
    calls += 1
    return 'value'
  }

  assert.equal(await cache.load('k', fetcher, { staleTime: 10_000 }), 'value')
  assert.equal(await cache.load('k', fetcher, { staleTime: 10_000 }), 'value')
  assert.equal(calls, 1)
})

test('concurrent reads of one key share a single request', async () => {
  const cache = new QueryCache()
  let calls = 0
  const fetcher = async () => {
    calls += 1
    await tick()
    return calls
  }

  const [a, b] = await Promise.all([cache.load('k', fetcher), cache.load('k', fetcher)])
  assert.equal(calls, 1)
  assert.equal(a, 1)
  assert.equal(b, 1)
})

test('a stale value is refetched but the old value stays readable meanwhile', async () => {
  const cache = new QueryCache()
  let calls = 0
  const fetcher = async () => {
    calls += 1
    return `v${calls}`
  }

  await cache.load('k', fetcher, { staleTime: 0 })
  const next = cache.load('k', fetcher, { staleTime: 0 })
  // While the second request is in flight the entry still carries the first.
  assert.equal(cache.get<string>('k').data, 'v1')
  assert.equal(await next, 'v2')
  assert.equal(cache.get<string>('k').data, 'v2')
})

test('a forced reload bypasses the cache', async () => {
  const cache = new QueryCache()
  let calls = 0
  const fetcher = async () => {
    calls += 1
    return calls
  }
  await cache.load('k', fetcher)
  await cache.load('k', fetcher, { force: true })
  assert.equal(calls, 2)
})

test('a failed refresh keeps the value that was already on screen', async () => {
  const cache = new QueryCache()
  await cache.load('k', async () => 'good', { staleTime: 0 })
  await assert.rejects(cache.load('k', async () => Promise.reject(new Error('offline')), { staleTime: 0 }))
  const entry = cache.get<string>('k')
  // The error is reported, but the library does not empty itself for it.
  assert.equal(entry.status, 'error')
  assert.ok(entry.error instanceof Error)
  assert.equal(entry.data, 'good')
})

test('an invalidation turns a failed refresh back into a retry', async () => {
  const cache = new QueryCache()
  await cache.load('k', async () => 'good', { staleTime: 0 })
  await assert.rejects(cache.load('k', async () => Promise.reject(new Error('offline')), { staleTime: 0 }))
  cache.invalidate('k')
  const entry = cache.get<string>('k')
  assert.equal(entry.status, 'success')
  assert.equal(entry.data, 'good')
  assert.equal(entry.updatedAt, 0)
})

test('errors are stored and surfaced', async () => {
  const cache = new QueryCache()
  const boom = new Error('nope')
  await assert.rejects(cache.load('k', async () => Promise.reject(boom)))
  const entry = cache.get('k')
  assert.equal(entry.status, 'error')
  assert.equal(entry.error, boom)
})

test('invalidate keeps a family readable, marks it stale and notifies', async () => {
  const cache = new QueryCache()
  await cache.load('media:list:a', async () => 'a')
  await cache.load('media:list:b', async () => 'b')
  await cache.load('series', async () => 's')

  let notified = 0
  cache.subscribe('media:list:a', () => {
    notified += 1
  })

  cache.invalidate('media:')
  assert.equal(notified, 1)
  assert.equal(cache.get<string>('media:list:a').status, 'success')
  assert.equal(cache.get<string>('media:list:a').data, 'a')
  assert.equal(cache.get<string>('media:list:a').updatedAt, 0)
  assert.equal(cache.get<string>('media:list:b').data, 'b')
  assert.ok(cache.get('series').updatedAt > 0)
})

test('invalidate with an exact key only drops that key', async () => {
  const cache = new QueryCache()
  await cache.load('media:list', async () => 1)
  await cache.load('media:list:2', async () => 2)
  cache.invalidate('media:list')
  assert.equal(cache.get<number>('media:list').data, 1)
  assert.equal(cache.get<number>('media:list').updatedAt, 0)
  assert.ok(cache.get('media:list:2').updatedAt > 0)
})

test('a failed or never-loaded entry is dropped by an invalidation', async () => {
  const cache = new QueryCache()
  await assert.rejects(cache.load('broken', async () => Promise.reject(new Error('nope'))))
  cache.invalidate('broken')
  assert.equal(cache.get('broken').status, 'idle')
})

test('an invalidated entry stays readable while the refetch is in flight', async () => {
  const cache = new QueryCache()
  await cache.load('k', async () => 'old', { staleTime: 0 })
  const next = deferred<string>()
  cache.invalidate('k')
  const pending = cache.load('k', () => next.promise)
  // The page still has something to paint: this is the anti-flicker contract.
  assert.equal(cache.get<string>('k').data, 'old')
  next.resolve('new')
  assert.equal(await pending, 'new')
  assert.equal(cache.get<string>('k').data, 'new')
})

test('clear notifies the subscribers of every key it drops', async () => {
  const cache = new QueryCache()
  await cache.load('a', async () => 1)
  await cache.load('b', async () => 2)
  let notified = 0
  cache.subscribe('a', () => {
    notified += 1
  })
  cache.clear()
  assert.ok(notified > 0)
  assert.equal(cache.get('a').status, 'idle')
  assert.equal(cache.get('b').status, 'idle')
})

test('put and patch update without a request', async () => {
  const cache = new QueryCache()
  cache.put('state:1', { liked: false, position: 10 })
  cache.patch<{ liked: boolean; position: number }>('state:1', current => ({
    liked: true,
    position: current?.position ?? 0,
  }))
  assert.deepEqual(cache.get('state:1').data, { liked: true, position: 10 })
})
