import {
  CODE_KEY,
  PICKER_KEY,
  codeKeys,
  codeSlot,
  forgetCodes,
} from './forget-links.ts'
import { measure } from './playback-start-guard.ts'

const lifetime = 7 * 86400000
export type PlaybackCode = { code: string; expires: number }
type Entry = PlaybackCode & { profile: string; order: number; revision: number }

function isPlaybackCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(value)
  )
}

const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4))).join('.')

const tvKey = CODE_KEY + ':tv'
export const forgetTvCodes = () =>
  measure(() => forgetCodes(localStorage, tvKey))

function read(value: string | null, now: number) {
  if (!value) return
  const entry = measure(() => JSON.parse(value) as Entry | null)
  if (
    entry &&
    typeof entry.profile === 'string' &&
    isPlaybackCode(entry.code) &&
    Number.isSafeInteger(entry.order) &&
    Number.isSafeInteger(entry.revision) &&
    typeof entry.expires === 'number' &&
    entry.expires > now &&
    entry.expires <= now + lifetime
  )
    return entry
}

// Each play owns an immutable key. Pruning can only remove the exact record
// observed, never a newer play that arrived while this tab was suspended.
function current(slot: string, profile: string) {
  const now = Date.now()
  const entries: (Entry & { key: string })[] = []
  for (const key of codeKeys(localStorage, slot)) {
    const entry = read(localStorage.getItem(key), now)
    if (!entry) localStorage.removeItem(key)
    else if (entry.profile === profile) entries.push({ ...entry, key })
  }
  entries.sort(
    (a, b) =>
      b.order - a.order || b.revision - a.revision || (a.key < b.key ? 1 : -1),
  )
  for (const stale of entries.slice(1)) localStorage.removeItem(stale.key)
  return entries[0]
}

export function latestCode(profile: string): PlaybackCode | undefined {
  return measure(() => {
    const base = profile.startsWith('tv:') ? tvKey : CODE_KEY
    const slot = codeSlot(localStorage, base)
    const found = current(slot, profile)
    if (found && codeSlot(localStorage, base) === slot)
      return { code: found.code, expires: found.expires }
  })
}

/** Bind once when the player opens. An old tab cannot adopt a new login. */
export function playbackCodes(tv = false) {
  const base = tv ? tvKey : CODE_KEY
  const slot = measure(() => codeSlot(localStorage, base))
  const active = () => slot && codeSlot(localStorage, base) === slot
  function rememberCode(
    code: string,
    profile: string,
    condition?: { previous: string | undefined; at: number },
  ) {
    measure(() => {
      if (!slot || !active() || !profile || !isPlaybackCode(code)) return
      const prior = current(slot, profile)
      if (condition && condition.previous !== prior?.code) return
      if (prior?.code === code) return
      const now = Date.now()
      // A Cast continuation stays behind a concurrent independent play,
      // even when both finish at the same millisecond.
      const order = condition
        ? (prior?.order ?? condition.at - 1)
        : Math.max(now, (prior?.order ?? 0) + 1)
      const revision = condition ? (prior?.revision ?? 0) + 1 : 0
      const key = slot + '/' + nonce()
      localStorage.setItem(
        key,
        JSON.stringify({
          profile,
          code,
          order,
          revision,
          expires: now + lifetime,
        }),
      )
      if (!active()) localStorage.removeItem(key)
      else current(slot, profile)
    })
    return code
  }
  function advanceCode(profile: string, previous: string, code: string) {
    if (isPlaybackCode(previous))
      rememberCode(code, profile, { previous, at: Date.now() })
  }
  function pendingChoice(profile: string) {
    const at = Date.now()
    const previous = latestCode(profile)?.code
    const marker = measure(() => {
      if (!active()) return
      const value = nonce()
      localStorage.setItem(PICKER_KEY, value)
      return value
    })
    return (code?: string) =>
      measure(() => {
        if (!marker || localStorage.getItem(PICKER_KEY) !== marker) return
        localStorage.removeItem(PICKER_KEY)
        if (code) rememberCode(code, profile, { previous, at })
      })
  }
  return { rememberCode, advanceCode, pendingChoice }
}
