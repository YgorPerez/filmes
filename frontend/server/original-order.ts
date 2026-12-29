// Which of a title's original languages comes first (#5244). Any of them serves
// (#2702), but a client looks for one at a time: the first that a listed file
// claims. One wrong label was enough to look for a language that almost no file
// has, so the one that most files have goes ahead.
import { languageBase, namesLanguage } from '@filmes/finder/source-details'
import type { Media, Stream } from './addons/stremio'
import { linkAudio } from './direct-tracks'
import { knownAudio } from './heard-audio'
import { discoverUntil } from './sources'

type File = Partial<
  Pick<
    Stream,
    'hash' | 'index' | 'place' | 'kind' | 'direct' | 'audio' | 'camera'
  >
> & { assumedAudio?: true }

const MOST_PLAYS = 500
/** As long as the play waits for the addons itself. */
const SEARCH_MS = 15_000
/** The order each play was told, the oldest first: a late addon does not
 * change the language it looks for. */
const told = new Map<string, readonly string[]>()

function tell(play: string, order: readonly string[]) {
  told.set(play, order)
  if (told.size > MOST_PLAYS) told.delete(told.keys().next().value!)
}

const isListed = (file: File): file is File & { hash: string } =>
  file.hash !== undefined

/** How many of `files` have each of `originals`: by their tracks, once they were
 * read, else by their listing. A guess says nothing, nor does a recording of a
 * screen, which no play starts by itself. */
function filesIn(originals: readonly string[], files: readonly File[]) {
  const listed = files.filter(isListed).filter(({ camera }) => !camera)
  const heard = knownAudio(listed)
  const spoken = listed.map((file) => {
    const named = file.assumedAudio ? [] : file.audio
    const audio = linkAudio(file) ?? heard.get(file) ?? named ?? []
    return new Set(audio.filter(namesLanguage).map(languageBase))
  })
  return new Map(
    originals.map((code) => [
      code,
      spoken.filter((bases) => bases.has(languageBase(code))).length,
    ]),
  )
}

/** `originals`, the ones that most of `files` have first; as they came where
 * nothing tells them apart. A `play` keeps the first order that a file of it
 * told. */
export function originalOrder(
  originals: readonly string[],
  files: readonly File[],
  play?: string,
): readonly string[] {
  if (originals.length < 2) return originals
  const kept = play === undefined ? undefined : told.get(play)
  if (kept) return kept
  const count = filesIn(originals, files)
  const of = (code: string) => count.get(code) ?? 0
  const order = originals.toSorted((a, b) => of(b) - of(a))
  if (play !== undefined && of(order[0]!) > 0) tell(play, order)
  return order
}

/** The same before the play has a list, for "Só estes", which looks for one
 * language after the other. The play finds what the addons answered here. */
export async function originalOrderOf(
  media: Media,
  originals: readonly string[],
  play?: string,
): Promise<readonly string[]> {
  if (originals.length < 2) return originals
  if (play !== undefined && told.has(play)) return told.get(play)!
  try {
    const { streams } = await discoverUntil(
      media,
      AbortSignal.timeout(SEARCH_MS),
      undefined,
      false,
      (_, late) => late,
    )
    return originalOrder(originals, streams, play)
  } catch (error) {
    // The play asks the same addons, and its answer says what failed.
    console.warn(
      'Finder original order: no list',
      error instanceof Error ? error.name : 'unknown',
    )
    return originals
  }
}
