import { measure, notMeasured } from './playback-start-guard.ts'

const lifetime = 7 * 86400000
const webKey = 'finder:playback-code'
const tvKey = webKey + ':tv'
/** Said in the tab that wrote, which gets no `storage` event. */
export const CODE_CHANGED = webKey + ':changed'
/** The longest a logout waits for a database that may never answer. */
const FORGET_MS = 1000
export type PlaybackCode = { code: string; expires: number }
type Start = {
  profile: string
  generation: string
  expires: number
  at: number
  tab: string
}
type Entry = Start & { code: string | null }
type Picker = Start & { marker: string }
/** `pickers`: the Cast windows open, one for each tab. */
type History = { entries: Entry[]; pickers?: Picker[] }
type CodeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4))).join('.')
let tab: string | undefined

function isPlaybackCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(value)
  )
}

function generation(base: string, storage: CodeStorage = localStorage) {
  return storage.getItem(base + ':generation') ?? ''
}

function start(profile: string, slot: string): Start {
  return {
    profile,
    generation: slot,
    expires: Date.now() + lifetime,
    at: performance.timeOrigin + performance.now() || Date.now(),
    tab: (tab ??= nonce()),
  }
}

const same = (a: readonly Start[] = [], b: readonly Start[] = []) =>
  a.length === b.length && a.every((item, index) => item === b[index])

function compare(a: Start, b: Start) {
  return a.expires - b.expires || a.at - b.at
}

// Enqueue the open at intent time, before any asynchronous work in this tab.
// The same readwrite transaction reserves a picker, replaces a code or prunes
// stale records. No cross-tab read/modify/write goes through localStorage.
function update(
  base: string,
  change: (history: History, active: string, now: number) => void,
  storage: CodeStorage = localStorage,
) {
  return new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open(webKey)
    opening.onupgradeneeded = () => opening.result.createObjectStore('codes')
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
            const saved: History = Array.isArray(request.result)
              ? {
                  entries: (request.result as Entry[]).map((entry) => ({
                    ...entry,
                    at: 0,
                    tab: '',
                  })),
                }
              : (request.result ?? { entries: [] })
            const valid = (item: Start) =>
              active !== '' &&
              item.generation === active &&
              Number.isSafeInteger(item.expires) &&
              item.expires > now &&
              item.expires <= now + lifetime
            const history: History = {
              entries: (saved.entries ?? []).filter(
                (entry) =>
                  valid(entry) &&
                  (entry.code === null || isPlaybackCode(entry.code)),
              ),
            }
            const pickers = saved.pickers?.filter(valid)
            if (pickers?.length) history.pickers = pickers
            change(history, active, now)
            if (
              same(saved.pickers, history.pickers) &&
              same(saved.entries, history.entries)
            )
              return
            if (history.entries.length || history.pickers?.length)
              store.put(history, base)
            else store.delete(base)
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
  })
}

export async function forgetCodes(storage: CodeStorage, base = webKey) {
  if (typeof indexedDB === 'undefined') return
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    storage.removeItem(base + ':generation')
    storage.removeItem(base + ':changed')
    // The code is nobody's without that key. What stays on the disk goes with
    // the next read.
    await Promise.race([
      update(base, () => {}, storage),
      new Promise<void>((_, reject) => {
        timer = setTimeout(
          () => reject(new DOMException('', 'TimeoutError')),
          FORGET_MS,
        )
      }),
    ])
  } catch (error) {
    notMeasured(error)
  } finally {
    clearTimeout(timer)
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
    await update(base, ({ entries }) => {
      found = entries.find((entry) => entry.profile === profile)
    })
    if (
      found?.code &&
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
    condition?: { previous: string } | { marker: string },
  ) {
    if (!slot || !profile || !isPlaybackCode(code)) return code
    measure(() => {
      const intent = start(profile, slot)
      let changed = false
      const write = (kept: boolean) =>
        update(base, (history, active, now) => {
          if (active !== slot || intent.expires <= now) return
          const { entries, pickers = [] } = history
          const index = entries.findIndex((entry) => entry.profile === profile)
          const current = entries[index]
          const picker =
            condition &&
            'marker' in condition &&
            pickers.find(({ marker }) => marker === condition.marker)
          if (
            condition &&
            ('marker' in condition
              ? !picker
              : current?.code !== condition.previous)
          )
            return
          if (
            current?.code === code ||
            (current && compare(current, intent) > 0)
          )
            return
          // A play takes the place of the windows opened before it. The next
          // episode of a Cast is no choice of hers, and takes no place.
          if (!condition || picker)
            history.pickers = pickers.filter(
              (item) =>
                item.profile !== profile || compare(item, picker || intent) > 0,
            )
          // Clocks can be coarsened. Keep the boundary but neither code if
          // two tabs cannot establish which play came first.
          const ambiguous =
            current &&
            compare(current, intent) === 0 &&
            (current.tab !== intent.tab || current.code === null)
          if (index >= 0) entries.splice(index, 1)
          if (kept) entries.push({ ...intent, code: ambiguous ? null : code })
          changed = true
        })
      void write(true)
        .catch((error: unknown) => {
          notMeasured(error)
          // No space for the new code: the older one is not the latest play.
          return write(false)
        })
        .catch((error: unknown) => {
          notMeasured(error)
          // Nothing can be written. Without this key every code is nobody's.
          if (generation(base) === slot)
            localStorage.removeItem(base + ':generation')
        })
        .then(() => {
          if (!changed) return
          const key = base + ':changed'
          localStorage.removeItem(key)
          globalThis.dispatchEvent(new Event(CODE_CHANGED))
          localStorage.setItem(key, nonce())
        })
        .catch(notMeasured)
    })
    return code
  }
  function advanceCode(profile: string, previous: string, code: string) {
    if (isPlaybackCode(previous)) rememberCode(code, profile, { previous })
  }
  function pendingChoice(profile: string) {
    const choice = measure(() => {
      if (!slot || !profile) return
      const intent = { ...start(profile, slot), marker: nonce() }
      void update(base, (history, active, now) => {
        if (active !== slot || intent.expires <= now) return
        if (
          history.entries.some(
            (entry) => entry.profile === profile && compare(entry, intent) > 0,
          )
        )
          return
        history.pickers = [
          ...(history.pickers ?? []).filter((item) => item.tab !== intent.tab),
          intent,
        ]
      }).catch(notMeasured)
      return intent
    })
    let done = false
    return (code?: string) =>
      measure(() => {
        if (!choice || done) return
        done = true
        if (code) rememberCode(code, profile, { marker: choice.marker })
        else
          void update(base, (history) => {
            history.pickers = history.pickers?.filter(
              ({ marker }) => marker !== choice.marker,
            )
          }).catch(notMeasured)
      })
  }
  return { rememberCode, advanceCode, pendingChoice }
}
