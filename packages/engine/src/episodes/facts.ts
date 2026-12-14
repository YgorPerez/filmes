import { Effect } from 'effect'
import { isIsoDate, factId } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'

// The episode history [episode history] of a Pessoa (#513): her file `episodes/<slug>.md` on the DataStore, one
// line per watched Episódio under `## Episódios vistos`, in Portuguese like the Pessoa's body:
//
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E1 Chegada (tt9050711) · nota 8
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data
//
// that is: the day she watched it (or, with `sem data`, the day it was marked), the Fonte, the Série de TV and the
// episode with their tconsts, and her episode rating from 1 to 10 when she gave one. An episode is one Fato however
// many times it is marked: one line per episode.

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
const historySlugs: Effect.Effect<readonly string[], EngineError, DataStore> =
  Effect.map(
    Effect.flatMap(DataStore, (store) => store.list(EPISODES_FOLDER)),
    (paths) =>
      paths
        .map((p) => p.slice(EPISODES_FOLDER.length + 1))
        .filter((name) => name.endsWith('.md') && !name.includes('/'))
        .map((name) => name.slice(0, -3)),
  )

// The Fatos of the episode history in the database (#513). Each watched episode is a row of `episodios_vistos`;
// each Série de TV with one is a Já visto of hers (the `ja_vistos` view has a row per show, so the Já visto signal
// and `unseen` read it as any film's); and a show she did not rate gets a derived Nota from 3 or more rated
// episodes (`notas`): the median of her episode ratings, dated at the latest of them, with that one's Fonte. The
// derived Nota is refreshed whenever her rows change, so a Nota of the show itself, from any source, replaces it.

/** Rated episodes a show needs for a derived Nota. */
const DERIVED_RATING_MIN = 3

const watchedId = (slug: string, episode: string): string =>
  factId('episodios_vistos', slug, episode)

const showSeenId = (slug: string, show: string): string =>
  factId('series_vistas', slug, show)

const derivedId = (slug: string, show: string): string =>
  factId('notas_de_episodios', slug, show)

const median = (sorted: readonly number[]): number => {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** The latest of the episodes, by date then by line. */
const latest = (episodes: readonly WatchedEpisode[]): WatchedEpisode =>
  episodes.reduce((a, b) => (b.date >= a.date ? b : a))

const insertWatched = (
  db: Connection,
  slug: string,
  history: readonly WatchedEpisode[],
) =>
  Effect.forEach(
    history,
    (e) =>
      db.run(
        `INSERT OR IGNORE INTO episodios_vistos
         (fato_id, pessoa, serie_id, serie_fato_id, episodio_id, data, sem_data, fonte, nota)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        watchedId(slug, e.episode),
        slug,
        e.show,
        showSeenId(slug, e.show),
        e.episode,
        e.date,
        e.undated ? 1 : 0,
        e.source,
        e.rating,
      ),
    { discard: true },
  )

/** The derived Notas of her shows with no Nota of their own. */
const refreshDerived = (
  db: Connection,
  slug: string,
  history: readonly WatchedEpisode[],
) =>
  Effect.gen(function* () {
    yield* db.run(
      "DELETE FROM notas WHERE pessoa = ? AND fato_id LIKE 'notas_de_episodios:%'",
      slug,
    )
    const rated = history.filter((e) => e.rating !== null)
    for (const [show, episodes] of Map.groupBy(rated, (e) => e.show)) {
      if (episodes.length < DERIVED_RATING_MIN) continue
      const own = yield* db.get(
        'SELECT 1 AS found FROM notas WHERE pessoa = ? AND filme_id = ?',
        slug,
        show,
      )
      if (own !== undefined) continue
      const last = latest(episodes)
      const ratings = episodes.map((e) => e.rating!).sort((a, b) => a - b)
      yield* db.run(
        "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, ?, ?, ?, ?, 'nota')",
        derivedId(slug, show),
        slug,
        show,
        median(ratings) / 2,
        last.date,
        last.source,
      )
    }
  })

/** Replaces her episode rows with her file's, and her derived Notas. */
export const syncEpisodes = (
  db: Connection,
  slug: string,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const history = yield* readHistory(slug)
    yield* db.run('DELETE FROM episodios_vistos WHERE pessoa = ?', slug)
    yield* insertWatched(db, slug, history)
    yield* refreshDerived(db, slug, history)
  })

/** Every history file, as a rebuild or the start-up reload loads them;
 * after the Notas of the imports and the Sessions, which a derived Nota
 * yields to. */
export const loadEpisodes = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.flatMap(historySlugs, (slugs) =>
    Effect.forEach(slugs, (slug) => syncEpisodes(db, slug), { discard: true }),
  )

/** The start-up reload's step: every history, in its own write. */
export const reloadEpisodes: Effect.Effect<
  void,
  EngineError | SqliteError,
  Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadEpisodes))

// Episodes an import brings into a Pessoa's episode history (#514): the Trakt export and the TV Time backups
// (#517). Each resolved episode becomes a line of her `episodes/<slug>.md` with the import's Fonte, so an episode
// seen in two imports, or marked by hand, stays one Fato. A line she already has keeps its date and Fonte; the
// import's rating replaces the line's only when the line has none or came from the same Fonte, so a rating given by
// hand is never overwritten.

/** A resolved episode of an import. */
export interface ImportedEpisode {
  /** The Série de TV (tt...) and its title. */
  readonly show: string
  readonly showLabel: string
  /** The episode (tt...) and its label ("T1E2 A Maré Volta"). */
  readonly episode: string
  readonly episodeLabel: string
  /** YYYY-MM-DD; the day of the import when `undated`. */
  readonly date: string
  /** The import has no day she watched it (a TV Time Liberator episode
   * with no `watched_at`, #517): the line says `sem data`. */
  readonly undated?: boolean
  /** Her episode rating, 1 to 10. */
  readonly rating: number | null
}

interface EpisodesMerged {
  /** Episodes that came into her history. */
  readonly added: number
  /** Episode ratings the import set or changed, new episodes included. */
  readonly rated: number
}

const lineOf = (e: ImportedEpisode, source: string): WatchedEpisode => ({
  ...e,
  undated: e.undated ?? false,
  source,
})

/** Merges the episodes into her history and syncs her episode rows (and
 * her derived Notas, which a show Nota of the import may now replace). */
export const mergeImportedEpisodes = (
  db: Connection,
  slug: string,
  source: string,
  episodes: readonly ImportedEpisode[],
): Effect.Effect<EpisodesMerged, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const lines = [...(yield* readHistory(slug))]
    const at = new Map(lines.map((line, i) => [line.episode, i]))
    let added = 0
    let rated = 0
    for (const e of episodes) {
      const i = at.get(e.episode)
      if (i === undefined) {
        at.set(e.episode, lines.push(lineOf(e, source)) - 1)
        added += 1
        if (e.rating !== null) rated += 1
        continue
      }
      const line = lines[i]!
      const mayRate = line.rating === null || line.source === source
      if (e.rating === null || line.rating === e.rating || !mayRate) continue
      lines[i] = { ...line, rating: e.rating }
      rated += 1
    }
    if (added > 0 || rated > 0) yield* writeHistory(slug, lines)
    yield* syncEpisodes(db, slug)
    return { added, rated }
  })
