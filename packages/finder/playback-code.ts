import { measure, notMeasured } from './playback-start-guard.ts'

const lifetime = 7 * 86400000
const webKey = 'finder:playback-code'
const tvKey = webKey + ':tv'
const picker = 'finder:playback-picker'
export type PlaybackCode = { code: string; expires: number }
type Entry = PlaybackCode & {
  profile: string
  generation: string
  order: number
}
type CodeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4))).join('.')

function isPlaybackCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(value)
  )
}

function generation(base: string, storage: CodeStorage = localStorage) {
  return storage.getItem(base + ':generation') ?? ''
}

// Order calls in this tab even while opening the database. Across tabs the
// readwrite transaction serializes pruning, replacement and sign-out.
let tail = Promise.resolve()
function update(
  base: string,
  change: (entries: Entry[], active: string, now: number) => void,
  storage: CodeStorage = localStorage,
) {
  const done = tail.then(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open(webKey)
        opening.onupgradeneeded = () =>
          opening.result.createObjectStore('codes')
        opening.onerror = () => reject(opening.error)
        opening.onsuccess = () => {
          const db = opening.result
          try {
            const tx = db.transaction('codes', 'readwrite')
            tx.oncomplete = () => resolve()
            tx.onabort = () => reject(tx.error)
            const store = tx.objectStore('codes')
            const request = store.get(base)
            request.onsuccess = () => {
              try {
                const active = generation(base, storage)
                const now = Date.now()
                const saved: Entry[] = request.result ?? []
                const entries = saved.filter(
                  (entry) =>
                    active !== '' &&
                    entry.generation === active &&
                    isPlaybackCode(entry.code) &&
                    Number.isSafeInteger(entry.expires) &&
                    entry.expires > now &&
                    entry.expires <= now + lifetime,
                )
                change(entries, active, now)
                if (
                  saved.length === entries.length &&
                  entries.every((entry, index) => entry === saved[index])
                )
                  return
                if (entries.length) store.put(entries, base)
                else if (saved.length) store.delete(base)
              } catch (error) {
                notMeasured(error)
                tx.abort()
              }
            }
          } catch (error) {
            reject(error)
          } finally {
            db.close()
          }
        }
      }),
  )
  tail = done.catch(notMeasured)
  return done
}

export async function forgetCodes(storage: CodeStorage, base = webKey) {
  if (typeof indexedDB === 'undefined') return
  try {
    storage.removeItem(base + ':changed')
    storage.removeItem(base + ':generation')
    storage.removeItem(base + ':order')
    if (base === webKey) measure(() => storage.removeItem(picker))
    await update(base, () => {}, storage)
  } catch (error) {
    notMeasured(error)
  }
}

export const forgetTvCodes = () =>
  measure(() => forgetCodes(localStorage, tvKey))

export async function latestCode(
  profile: string,
): Promise<PlaybackCode | undefined> {
  const base = profile.startsWith('tv:') ? tvKey : webKey
  if (typeof indexedDB === 'undefined') return
  try {
    const slot = generation(base)
    let found: Entry | undefined
    await update(base, (entries) => {
      found = entries.find((entry) => entry.profile === profile)
    })
    if (
      found &&
      found.generation === slot &&
      generation(base) === slot &&
      found.expires > Date.now()
    )
      return { code: found.code, expires: found.expires }
  } catch (error) {
    notMeasured(error)
  }
}

/** Bind once when the player opens. An old tab cannot adopt a new login. */
export function playbackCodes(tv = false) {
  const base = tv ? tvKey : webKey
  const slot = measure(() => {
    if (typeof indexedDB === 'undefined') return
    const current = generation(base)
    if (current) return current
    // Allocate on opening so logout only removes a key, even at quota.
    const fresh = nonce()
    localStorage.setItem(base + ':generation', fresh)
    return fresh
  })
  function rememberCode(
    code: string,
    profile: string,
    condition?: { previous: string | undefined },
  ) {
    if (
      slot === undefined ||
      !profile ||
      !isPlaybackCode(code) ||
      typeof indexedDB === 'undefined'
    )
      return code
    measure(() => {
      if (generation(base) !== slot) return
      const started = Date.now()
      const expires = started + lifetime
      // Reserve before joining this tab's queue. A shared counter breaks
      // ties between independent starts in the same millisecond.
      const order =
        measure(() => {
          const key = base + ':order'
          const last = Number(localStorage.getItem(key))
          const value = Number.isSafeInteger(last) ? last + 1 : 1
          localStorage.setItem(key, String(value))
          return value
        }) ?? 0
      let changed = false
      void update(base, (entries, active, now) => {
        if (active !== slot || expires <= now) return
        const index = entries.findIndex((entry) => entry.profile === profile)
        const current = entries[index]
        if (
          current &&
          (current.expires > expires ||
            (current.expires === expires && current.order > order))
        )
          return
        const prior = current?.code
        if (prior === code || (condition && condition.previous !== prior))
          return
        if (index >= 0) entries.splice(index, 1)
        entries.push({ profile, code, expires, generation: slot, order })
        changed = true
      }).then(() => {
        if (changed)
          measure(() => localStorage.setItem(base + ':changed', nonce()))
      }, notMeasured)
    })
    return code
  }
  function advanceCode(profile: string, previous: string, code: string) {
    if (isPlaybackCode(previous)) rememberCode(code, profile, { previous })
  }
  function pendingChoice(profile: string) {
    const marker = measure(() => {
      if (slot !== generation(base) || typeof indexedDB === 'undefined') return
      const value = nonce()
      localStorage.setItem(picker, value)
      return value
    })
    const condition: { previous: string | undefined } = { previous: undefined }
    if (marker)
      void update(base, (entries) => {
        condition.previous = entries.find(
          (entry) => entry.profile === profile,
        )?.code
      }).catch(notMeasured)
    return (code?: string) =>
      measure(() => {
        if (!marker || localStorage.getItem(picker) !== marker) return
        localStorage.removeItem(picker)
        if (code) rememberCode(code, profile, condition)
      })
  }
  return { rememberCode, advanceCode, pendingChoice }
}
