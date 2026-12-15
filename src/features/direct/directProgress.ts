/** Local progress for files opened directly, without adding them to the library. */

export interface DirectProgressRecord {
  currentTime: number
  duration: number
  updatedAt: number
}

export interface ProgressStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

const STORAGE_KEY = 'localreel.direct-progress'
const MAX_ENTRIES = 40

export function directProgressKey(file: {
  name: string
  size: number
  lastModified: number
}): string {
  return `${file.name}|${file.size}|${file.lastModified}`
}

function readAll(storage: ProgressStorage): Record<string, DirectProgressRecord> {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, DirectProgressRecord> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const record = value as Partial<DirectProgressRecord>
      if (
        typeof record.currentTime === 'number' &&
        Number.isFinite(record.currentTime) &&
        record.currentTime >= 0 &&
        typeof record.duration === 'number' &&
        Number.isFinite(record.duration) &&
        record.duration > 0
      ) {
        result[key] = {
          currentTime: record.currentTime,
          duration: record.duration,
          updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
        }
      }
    }
    return result
  } catch {
    return {}
  }
}

export function loadDirectProgress(
  file: { name: string; size: number; lastModified: number },
  storage: ProgressStorage,
): number {
  const record = readAll(storage)[directProgressKey(file)]
  if (!record) return 0
  // Finished or nearly finished files start over; a stale record is ignored.
  if (record.currentTime >= record.duration - 2) return 0
  return Math.min(record.currentTime, record.duration)
}

export function saveDirectProgress(
  file: { name: string; size: number; lastModified: number },
  currentTime: number,
  duration: number,
  storage: ProgressStorage,
  now = Date.now(),
): void {
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) return
  if (currentTime <= 0) return
  if (currentTime >= duration - 2) {
    clearDirectProgress(file, storage)
    return
  }
  const all = readAll(storage)
  all[directProgressKey(file)] = { currentTime, duration, updatedAt: now }
  const kept = Object.entries(all)
    .sort((left, right) => right[1].updatedAt - left[1].updatedAt)
    .slice(0, MAX_ENTRIES)
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Storage can be full or denied; direct playback must still work.
  }
}

export function clearDirectProgress(
  file: { name: string; size: number; lastModified: number },
  storage: ProgressStorage,
): void {
  const all = readAll(storage)
  delete all[directProgressKey(file)]
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Nothing else to do.
  }
}
