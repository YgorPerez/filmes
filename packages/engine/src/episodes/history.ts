// The episode history [episode history] of a Pessoa (#513): her file
// `episodes/<slug>.md` on the DataStore, one line per watched Episódio
// under `## Episódios vistos`, in Portuguese like the Pessoa's body:
//
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E1 Chegada (tt9050711) · nota 8
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data
//
// that is: the day she watched it (or, with `sem data`, the day it was
// marked), the Fonte, the Série de TV and the episode with their tconsts,
// and her episode rating from 1 to 10 when she gave one. An episode is one
// Fato however many times it is marked: one line per episode.

import { Effect } from 'effect'
import { isIsoDate } from '../compat/parse.ts'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const EPISODES_FOLDER = 'episodes'

export const episodesFile = (slug: string): string =>
  `${EPISODES_FOLDER}/${slug}.md`

const TITLE = '## Episódios vistos'

/** A watched Episódio, a line of the file. */
export interface WatchedEpisode {
  /** When she watched it; the day it was marked when `undated`. */
  readonly date: string
  readonly undated: boolean
  readonly source: string
  /** The Série de TV (tt...). */
  readonly show: string
  readonly showLabel: string
  /** The episode (tt...). */
  readonly episode: string
  readonly episodeLabel: string
  /** Her episode rating, 1 to 10. */
  readonly rating: number | null
}

const LINE = new RegExp(
  '^- (?<date>[0-9]{4}-[0-9]{2}-[0-9]{2}) · (?<source>.+?) · (?<showLabel>.+?) \\((?<show>tt[0-9]+)\\)' +
    ' · (?<episodeLabel>.+?) \\((?<episode>tt[0-9]+)\\)' +
    '(?<undated> · sem data)?(?: · nota (?<rating>[0-9]+(?:,[0-9]+)?))?$',
  'u',
)

/** A label as a line keeps it: no separator inside. */
const clean = (label: string) => label.replaceAll(' · ', ' - ')

const episodeLine = (e: WatchedEpisode): string => {
  const fields = [
    e.date,
    e.source,
    `${clean(e.showLabel)} (${e.show})`,
    `${clean(e.episodeLabel)} (${e.episode})`,
  ]
  if (e.undated) fields.push('sem data')
  if (e.rating !== null)
    fields.push(`nota ${String(e.rating).replace('.', ',')}`)
  return `- ${fields.join(' · ')}`
}

const parseLine = (
  file: string,
  index: number,
  text: string,
): Effect.Effect<WatchedEpisode, EngineError> => {
  const g = LINE.exec(text.trimEnd())?.groups
  if (g === undefined || !isIsoDate(g.date ?? ''))
    return Effect.fail(
      engineError(
        'invalid_data',
        `${file}, linha ${index + 1}: episódio fora do formato: ${text}`,
      ),
    )
  return Effect.succeed({
    date: g.date!,
    undated: g.undated !== undefined,
    source: g.source!,
    show: g.show!,
    showLabel: g.showLabel!,
    episode: g.episode!,
    episodeLabel: g.episodeLabel!,
    rating: g.rating === undefined ? null : Number(g.rating.replace(',', '.')),
  })
}

/** Her watched episodes, in the file's order; none without a file. */
export const readHistory = (
  slug: string,
): Effect.Effect<readonly WatchedEpisode[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = episodesFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    return yield* parseHistory(yield* store.locate(path), text)
  })

/** The watched episodes of a history file's text; `file` names it in an
 * error. */
export const parseHistory = (
  file: string,
  text: string,
): Effect.Effect<readonly WatchedEpisode[], EngineError> => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  return Effect.forEach(
    lines.flatMap((line, i) => (line.startsWith('- ') ? [[i, line]] : [])),
    ([i, line]) => parseLine(file, i as number, line as string),
  )
}

/** Writes her history whole; an empty one removes the file. */
export const writeHistory = (
  slug: string,
  episodes: readonly WatchedEpisode[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    episodes.length === 0
      ? store.remove(episodesFile(slug))
      : store.write(
          episodesFile(slug),
          `${TITLE}\n\n${episodes.map(episodeLine).join('\n')}\n`,
        ),
  )

/** The slugs that have a history file. */
export const historySlugs: Effect.Effect<
  readonly string[],
  EngineError,
  DataStore
> = Effect.map(
  Effect.flatMap(DataStore, (store) => store.list(EPISODES_FOLDER)),
  (paths) =>
    paths
      .map((p) => p.slice(EPISODES_FOLDER.length + 1))
      .filter((name) => name.endsWith('.md') && !name.includes('/'))
      .map((name) => name.slice(0, -3)),
)
