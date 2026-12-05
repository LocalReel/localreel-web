/**
 * A very small keyed cache for async reads.
 *
 * Why not a query library: the app needs exactly three behaviours — dedupe
 * concurrent reads of the same key, keep showing the previous value while a
 * refresh is in flight, and drop a family of keys when an SSE event says the
 * server changed something. Everything else would be unused weight in a
 * bundle the server embeds into its binary.
 *
 * Keys are strings with a `/`-separated shape (`media/page?filter=all`), so a
 * prefix invalidation can drop a family.
 */

export type QueryStatus = 'idle' | 'loading' | 'success' | 'error'

export interface QueryEntry<T = unknown> {
  status: QueryStatus
  data?: T
  error?: unknown
  /** When the current data was fetched (epoch ms). */
  updatedAt: number
}

type Listener = () => void

const IDLE: QueryEntry = { status: 'idle', updatedAt: 0 }

export class QueryCache {
  private entries = new Map<string, QueryEntry>()
  private inflight = new Map<string, Promise<unknown>>()
  private listeners = new Map<string, Set<Listener>>()
  private globalListeners = new Set<Listener>()

  get<T>(key: string): QueryEntry<T> {
    return (this.entries.get(key) as QueryEntry<T> | undefined) ?? (IDLE as QueryEntry<T>)
  }

  /** Subscribe to one key. Returns the unsubscribe function. */
  subscribe(key: string, listener: Listener): () => void {
    let set = this.listeners.get(key)
    if (!set) {
      set = new Set()
      this.listeners.set(key, set)
    }
    set.add(listener)
    return () => {
      set?.delete(listener)
      if (set?.size === 0) this.listeners.delete(key)
    }
  }

  /** Subscribe to every key change, for cheap "is anything loading" counters. */
  subscribeAll(listener: Listener): () => void {
    this.globalListeners.add(listener)
    return () => this.globalListeners.delete(listener)
  }

  private notify(key: string): void {
    this.listeners.get(key)?.forEach(listener => listener())
    this.globalListeners.forEach(listener => listener())
  }

  private write(key: string, entry: QueryEntry): void {
    this.entries.set(key, entry)
    this.notify(key)
  }

  /**
   * Read through the cache.
   *
   * Resolves with cached data when it is still fresh, otherwise starts (or
   * joins) one request. A refresh keeps the old value visible until the new one
   * lands, so a page never flashes empty while polling.
   */
  async load<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: { staleTime?: number; force?: boolean } = {},
  ): Promise<T> {
    const staleTime = options.staleTime ?? 15_000
    const entry = this.get<T>(key)
    const fresh = entry.status === 'success' && Date.now() - entry.updatedAt < staleTime
    if (fresh && !options.force) return entry.data as T

    const existing = this.inflight.get(key)
    if (existing && !options.force) return existing as Promise<T>

    // Always announce the request. A revalidation keeps the previous value, so
    // the page can show "refreshing" instead of "loading" and never blinks to an
    // empty state while the answer is on its way.
    this.write(key, {
      status: 'loading',
      data: entry.data as T,
      updatedAt: entry.updatedAt,
    })

    const promise = fetcher()
      .then(data => {
        if (this.inflight.get(key) === promise) {
          this.inflight.delete(key)
          this.write(key, { status: 'success', data, updatedAt: Date.now() })
        }
        return data
      })
      .catch(error => {
        if (this.inflight.get(key) === promise) {
          this.inflight.delete(key)
          // Keep whatever was already on screen. A dropped refresh is not a
          // reason to empty the library and show an error page for something
          // the reader can still scroll.
          this.write(key, {
            status: 'error',
            error,
            data: entry.data as T,
            updatedAt: entry.updatedAt,
          })
        }
        throw error
      })

    this.inflight.set(key, promise)
    return promise
  }

  /**
   * Mark one key or every key starting with `prefix` as stale.
   *
   * A loaded entry keeps its value: an invalidation is "this may have changed",
   * not "there is nothing to show". Dropping the entry used to blank the page
   * for every scan job, which is exactly the flicker this method now avoids.
   * Entries that never loaded (idle) or failed are dropped so their next read
   * starts over instead of showing an error forever.
   */
  invalidate(prefixOrKey: string): void {
    const exact = this.entries.has(prefixOrKey)
    const keys = exact
      ? [prefixOrKey]
      : [...this.entries.keys()].filter(key => key.startsWith(prefixOrKey))
    for (const key of keys) {
      const entry = this.entries.get(key)
      // The in-flight request, if any, must not win the race after this point.
      this.inflight.delete(key)
      if (entry?.data !== undefined) {
        this.write(key, { status: 'success', data: entry.data, updatedAt: 0 })
      } else {
        this.entries.delete(key)
        this.notify(key)
      }
    }
  }

  /** Write a value the client already knows (optimistic update). */
  put<T>(key: string, data: T): void {
    this.write(key, { status: 'success', data, updatedAt: Date.now() })
  }

  /** Patch a value in place without refetching. */
  patch<T>(key: string, update: (current: T | undefined) => T): void {
    const entry = this.get<T>(key)
    if (entry.data === undefined) return
    this.put(key, update(entry.data))
  }

  clear(): void {
    // Notify every subscriber, not just the global counter: a component holding
    // a key keeps rendering the snapshot it last read until something tells it
    // the store changed. Signing out used to leave those reads on screen.
    const keys = [...new Set([...this.entries.keys(), ...this.listeners.keys()])]
    this.entries.clear()
    this.inflight.clear()
    for (const key of keys) this.notify(key)
    this.globalListeners.forEach(listener => listener())
  }

  /** Number of keys currently loading; used by the global progress hint. */
  get loadingCount(): number {
    let count = 0
    this.entries.forEach(entry => {
      if (entry.status === 'loading') count += 1
    })
    return count
  }
}

export const cache = new QueryCache()
