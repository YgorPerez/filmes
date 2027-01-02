// The files whose tracks, read in this browser, lack a language a play asked
// for (#4891), as `SetAsideFiles.kt` keeps them in the app (#4865): the next
// plays that ask for it leave them for last. The browser keeps only the file's
// id and the language, and signing out deletes them. Of such a file it also keeps
// which other languages of hers it has, with a plus sign (#6165).

import { dialogueOf, type AudioRole } from './audio-role.ts'
import { SET_ASIDE_KEY as KEY } from './forget-links.ts'
import { languageBase, namesLanguage } from './language-lists.ts'
import type { SourceDetail } from './source-details.ts'

type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>

const KEPT = 300
const TITLES = 8

/** What was read of a file: every audio track, and how long it is, in
 * seconds. */
export type FileTracks = {
  tracks: readonly {
    language?: string
    label?: string
    role?: AudioRole
    codec?: string
  }[]
  duration?: number
}

function entries(storage: BrowserStorage | undefined) {
  try {
    return storage?.getItem(KEY)?.split('\n') ?? []
  } catch {
    // A browser that keeps nothing leaves no file out.
    return []
  }
}

export function setAside(
  storage: BrowserStorage | undefined,
  file: string,
  languages: readonly string[],
  has: readonly string[] = [],
) {
  if (!/^[a-f0-9]{64}$/.test(file) || !languages.length) return
  const found = [
    ...languages.map((code) => file + ' ' + languageBase(code)),
    ...has.map((code) => file + ' +' + languageBase(code)),
  ]
  const others = entries(storage).filter((entry) => !found.includes(entry))
  try {
    // The newest last: the oldest leave first.
    const kept = [...others, ...new Set(found)].slice(-KEPT)
    storage?.setItem(KEY, kept.join('\n'))
  } catch {
    /* The next play opens the file, as before. */
  }
}

const filesEnding = (storage: BrowserStorage | undefined, ending: string) =>
  entries(storage).flatMap((entry) =>
    entry.endsWith(ending) ? [entry.slice(0, -ending.length)] : [],
  )

/** The files known to lack `language`. */
export const setAsideFor = (
  storage: BrowserStorage | undefined,
  language: string,
): ReadonlySet<string> =>
  new Set(filesEnding(storage, ' ' + languageBase(language)))

/** The files set aside for one language that have another of `languages`. */
export const setAsideWith = (
  storage: BrowserStorage | undefined,
  languages: readonly string[],
): ReadonlySet<string> =>
  new Set(
    languages.flatMap((code) =>
      filesEnding(storage, ' +' + languageBase(code)),
    ),
  )

/** The files known to lack every one of `languages`. */
export function setAsideForAll(
  storage: BrowserStorage | undefined,
  languages: readonly string[],
): ReadonlySet<string> {
  const [first, ...others] = languages.map((code) => setAsideFor(storage, code))
  return new Set(
    [...(first ?? [])].filter((file) => others.every((lack) => lack.has(file))),
  )
}

/** Whether every track says its language, and none is `code`. */
export const lacksAudio = (
  tracks: FileTracks['tracks'],
  code: string,
): boolean =>
  tracks.length > 0 &&
  dialogueOf(tracks).every(
    ({ language = '' }) =>
      namesLanguage(language) &&
      languageBase(language) !== 'mis' &&
      languageBase(language) !== languageBase(code),
  )

/** Whether a video of `seconds` is too short or too long to be the film of
 * `label` ("1h46"), as the app says (#3607): its languages say nothing of the
 * film's. */
export function otherLength(label?: string | null, seconds = 0) {
  const [, hours, more, alone] =
    /^(\d+)h(\d{2})$|^(\d+)min$/.exec(label ?? '') ?? []
  const film = 60 * (alone ? Number(alone) : 60 * Number(hours) + Number(more))
  return film > 0 && seconds > 0 && (seconds < film * 0.6 || seconds > film * 2)
}

/** The files each title has, by what the server said since the page loaded. A
 * play names only its own title's: with any other the server would take it for
 * one that already failed. */
const titles = new Map<string, Map<string, ListedFile>>()
type ListedFile = Partial<SourceDetail> & { fileId: string }

/** The titles whose addons have not all answered. */
const waited = new Set<string>()

/** `more`: whether some addon has still to answer; undefined when the answer does
 * not say. */
export function listFiles(
  title: string,
  files: readonly Partial<SourceDetail>[] = [],
  more?: boolean,
) {
  if (more) waited.add(title)
  else if (more === false) waited.delete(title)
  const known = titles.get(title) ?? new Map<string, ListedFile>()
  for (const file of files) {
    const { fileId } = file
    if (fileId) known.set(fileId, { ...known.get(fileId), ...file, fileId })
  }
  titles.delete(title)
  titles.set(title, known)
  for (const oldest of titles.keys()) {
    if (titles.size <= TITLES) break
    titles.delete(oldest)
    waited.delete(oldest)
  }
}

/** Whether another file of the title may show up yet. */
export const mayHaveMore = (title: string) => waited.has(title)

export const filesOf = (title: string): readonly ListedFile[] => [
  ...(titles.get(title)?.values() ?? []),
]
