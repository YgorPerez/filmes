import { CODE_KEY, PICKER_KEY } from './forget-links.ts'
import { measure } from './playback-start-guard.ts'

const lifetime = 7 * 86400000
export type PlaybackCode = { code: string; expires: number }
type Entry = PlaybackCode & { profile: string }

export function isPlaybackCode(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(value)
  )
}

const tvKey = CODE_KEY + ':tv'

export const forgetTvCodes = () =>
  measure(() => globalThis.localStorage?.removeItem(tvKey))

function update(profile?: string, code?: string) {
  const key = profile?.startsWith('tv:') ? tvKey : CODE_KEY
  return measure(() => {
    const storage = globalThis.localStorage
    if (!storage) return
    const now = Date.now()
    const value = storage.getItem(key)
    const saved: unknown = value && measure(() => JSON.parse(value) as unknown)
    const entries: Entry[] = []
    if (Array.isArray(saved)) {
      for (const item of saved) {
        const entry = item as Partial<Entry> | null
        if (
          entry &&
          typeof entry.profile === 'string' &&
          isPlaybackCode(entry.code) &&
          typeof entry.expires === 'number' &&
          entry.expires > now &&
          entry.expires <= now + lifetime &&
          !(code && profile === entry.profile)
        ) {
          entries.push({
            profile: entry.profile,
            code: entry.code,
            expires: entry.expires,
          })
        }
      }
    }
    if (profile && isPlaybackCode(code))
      entries.push({ profile, code, expires: now + lifetime })
    if (entries.length) {
      const next = JSON.stringify(entries)
      if (next !== value) storage.setItem(key, next)
    } else if (value) storage.removeItem(key)
    const found = entries.find((entry) => entry.profile === profile)
    return found && { code: found.code, expires: found.expires }
  })
}

export function rememberCode(code: string, profile: string) {
  update(profile, code)
  return code
}

export function latestCode(profile: string) {
  return update(profile)
}

// A picker can outlive its page. Sign-out removes its marker even in another
// tab, including when there was no previous code to compare against.
export function pendingChoice(profile: string) {
  const previous = latestCode(profile)?.code
  const marker = measure(() => {
    const value = Array.from(crypto.getRandomValues(new Uint32Array(4))).join(
      '.',
    )
    localStorage.setItem(PICKER_KEY, value)
    return value
  })
  return () =>
    measure(() => {
      if (!marker || localStorage.getItem(PICKER_KEY) !== marker) return false
      localStorage.removeItem(PICKER_KEY)
      return latestCode(profile)?.code === previous
    })
}
