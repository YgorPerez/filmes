// The subtitles she put back in the time they came with (#5828), as
// `UndoneSubtitles.kt` keeps them in the app: opened again within 7 days, that
// subtitle of that file stays in it, until she asks for it to be put in time.
// The device keeps only the file's id, the subtitle's and when, and signing out
// deletes them.

import { UNDONE_KEY as KEY } from './forget-links.ts'

type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>

const KEPT = 300
const KEPT_MS = 7 * 24 * 3_600_000

/** One the server found, wherever its time puts it; one of the file by the id
 * of its track. */
export const undoneKey = (
  subtitle: { raw?: string; url: string } | undefined,
  track = '',
) =>
  subtitle
    ? (subtitle.raw ?? subtitle.url).replace(/^.*\/|\.vtt$/g, '')
    : 'track:' + encodeURIComponent(track)

function entries(storage: BrowserStorage | undefined, now: number) {
  try {
    const lines = storage?.getItem(KEY)?.split('\n') ?? []
    return lines.filter((line) => now - Number(line.split(' ')[2]) < KEPT_MS)
  } catch {
    // A browser that keeps nothing begins every play anew, as before.
    return []
  }
}

/** The ones undone in `file`, by their keys. */
export const undoneIn = (
  storage: BrowserStorage | undefined,
  file: string | undefined,
  now = Date.now(),
): ReadonlySet<string> =>
  new Set(
    entries(storage, now)
      .map((line) => line.split(' '))
      .filter(([of]) => of === file)
      .map(([, key]) => key!),
  )

export function keepUndone(
  storage: BrowserStorage | undefined,
  file: string | undefined,
  key: string,
  undone: boolean,
  now = Date.now(),
) {
  if (!file || !/^[a-f0-9]{64}$/.test(file)) return
  const mine = `${file} ${key} `
  const kept = entries(storage, now).filter((line) => !line.startsWith(mine))
  if (undone) kept.push(mine + String(now))
  try {
    // The newest last: the oldest leave first.
    storage?.setItem(KEY, kept.slice(-KEPT).join('\n'))
  } catch {
    /* It counts for this play alone. */
  }
}
