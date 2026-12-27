import { Effect } from 'effect'
import { Run } from '../runtime/Run.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import { RefreshSeasons, type EpisodeDetails } from '../sources/Tmdb.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { DataStore } from '../data/DataStore.ts'
import { episodeId, nameOf } from '../episodes/added.ts'
import { originalOf, seasonDetails } from './same-work.ts'

// The name every screen says of an episode (#3790): TMDB's in Portuguese, else its English one, else none, and the
// code stands alone. The Catálogo has the IMDb's, which may be in any language: it only stands in for the one TMDB
// lacks, in a show made in Portuguese or, once TMDB was read, in English. What was read stays in
// `nomes_de_episodios`, where '' is an episode TMDB gives no name.

const madeIn = (episode: string, language: 'pt' | 'en') =>
  `EXISTS (SELECT 1 FROM idiomas_originais i
           WHERE i.filme_id = ${episode}.serie_id AND i.codigo = '${language}')`

/** The name of the row `episode` of `episodios`; '' without one. */
export const episodeNameSql = (episode: string) =>
  `COALESCE((
     SELECT CASE WHEN n.titulo <> '' THEN n.titulo
                 WHEN ${episode}.titulo LIKE 'Episode #%' THEN ''
                 WHEN ${madeIn(episode, 'pt')} OR ${madeIn(episode, 'en')} THEN ${episode}.titulo
                 ELSE '' END
     FROM nomes_de_episodios n WHERE n.episodio_id = ${episode}.id
   ), CASE WHEN ${episode}.titulo NOT LIKE 'Episode #%' AND ${madeIn(episode, 'pt')}
           THEN ${episode}.titulo ELSE '' END)`

/** "T1E2 O Farol", as the histories write an episode; the code alone without a name. */
export const labelOfEpisode = (e: {
  readonly episode: string
  readonly code: string | null
  readonly title: string
}) => [e.code, e.title].filter(Boolean).join(' ') || e.episode

const realName = (details: EpisodeDetails | undefined) => nameOf(details?.title)

interface CatalogEpisode {
  readonly episode: string
  readonly season: number
  readonly number: number
  /** The IMDb's. */
  readonly title: string
  /** The stored name; null while TMDB was not read. */
  readonly name: string | null
}

const episodesOf = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      `SELECT e.id, e.temporada, e.numero, e.titulo, n.titulo AS nome
       FROM episodios e LEFT JOIN nomes_de_episodios n ON n.episodio_id = e.id
       WHERE e.serie_id = ? AND e.temporada > 0 AND e.numero > 0
       ORDER BY e.temporada, e.numero, e.id`,
      show,
    ),
    (rows) =>
      rows.map((row): CatalogEpisode => ({
        episode: text(row, 'id'),
        season: numOrNull(row, 'temporada')!,
        number: numOrNull(row, 'numero')!,
        title: text(row, 'titulo'),
        name: row['nome'] == null ? null : text(row, 'nome'),
      })),
  )

const store = (names: ReadonlyArray<readonly [string, string]>) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    // No cached read holds an episode's name.
    sqlite.writeScoped(
      () => [],
      (db) =>
        db.run(
          `INSERT INTO nomes_de_episodios (episodio_id, titulo)
           SELECT value ->> 0, value ->> 1 FROM json_each(?)
           WHERE value ->> 0 IN (SELECT id FROM episodios)
           ON CONFLICT (episodio_id) DO UPDATE SET titulo = excluded.titulo`,
          JSON.stringify(names),
        ),
    ),
  )

// Store dates only after the catalog has matched TMDB's numbering. Visitors
// and the first render can then use them without asking any source.
const calendarKey = (show: string, season: number) =>
  `calendar-${show}-${season}`

export const episodeDates = Effect.fnUntraced(function* (
  show: string,
  seasons: readonly number[],
) {
  const { today } = yield* Run
  const dates = new Map<string, string>()
  for (const e of yield* (yield* DataStore).addedEpisodes(show))
    if (e.date && !e.gone) dates.set(episodeId(e), e.date)
  const calendars = yield* (yield* SourceCache).readMany(
    'tmdb',
    seasons.map((n) => calendarKey(show, n)),
    today,
  )
  for (const { body } of calendars.values())
    for (const [id, date] of Object.entries(body as Record<string, string>))
      dates.set(id, date)
  return dates
})

/** Reads the names of a season from TMDB and keeps them; answers with the rest TMDB says of its episodes, by number,
 * and with what failed, if anything did: then nothing is kept, and another read tries again. */
const readSeason = Effect.fnUntraced(function* (
  show: string,
  season: number,
  episodes: ReadonlyArray<CatalogEpisode>,
) {
  const read = (language: 'pt-BR' | 'en-US') =>
    seasonDetails(show, season, episodes, language)
  const { details, names, broke } = yield* Effect.gen(function* () {
    const pt = yield* read('pt-BR')
    const unnamed = episodes.some(({ number }) => !realName(pt.get(number)))
    // The other release of a work (#3377) is not in TMDB: its names are the IMDb's, in English.
    const original = unnamed ? yield* originalOf(show) : undefined
    const en =
      unnamed && original === undefined ? yield* read('en-US') : undefined
    return {
      details: pt,
      names: episodes.map(
        ({ episode, number, title }) =>
          [
            episode,
            realName(pt.get(number)) ||
              realName(en?.get(number)) ||
              (original === undefined ? '' : title),
          ] as const,
      ),
      broke: undefined,
    }
  }).pipe(
    Effect.catch((error) =>
      Effect.succeed({
        details: undefined,
        names: [],
        broke: 'code' in error ? error.code : error._tag,
      }),
    ),
  )
  // A source that did not answer breaks nothing here: the request says it.
  const failure = (yield* (yield* Run).failure) ?? broke
  // The kind alone.
  if (failure) yield* Effect.logWarning(`season details: ${failure}`)
  else {
    const kept = new Map(episodes.map((e) => [e.episode, e.name]))
    const changed = names.filter(([id, name]) => kept.get(id) !== name)
    if (changed.length > 0) yield* store(changed)
    const dates = Object.fromEntries(
      episodes.flatMap(({ episode, number }) => {
        const date = details?.get(number)?.airDate
        return date ? [[episode, date]] : []
      }),
    )
    const { today } = yield* Run
    const cache = yield* SourceCache
    const key = calendarKey(show, season)
    const held = yield* cache.peek('tmdb', key, today)
    if (details?.size && JSON.stringify(held?.body) !== JSON.stringify(dates))
      yield* cache.write('tmdb', key, dates, today, 182)
  }
  return { details, failure }
})

export const seasonWithNames = Effect.fnUntraced(function* (
  show: string,
  season: number,
) {
  const all = yield* (yield* Sqlite).read((db) => episodesOf(db, show))
  return yield* readSeason(
    show,
    season,
    all.filter((e) => e.season === season),
  )
})

/** Keeps the names of the seasons of `show` that TMDB was not read for, `first` before the others; `again` also checks
 * previously named seasons for pending air dates. */
export const nameEpisodes = Effect.fnUntraced(function* (
  show: string,
  { first, again = false }: { first?: number; again?: boolean } = {},
) {
  const all = yield* (yield* Sqlite).read((db) => episodesOf(db, show))
  const seasons = [...Map.groupBy(all, (e) => e.season)]
    .filter(
      ([, episodes]) => again || episodes.some(({ name }) => name === null),
    )
    .toSorted(([a], [b]) => Number(b === first) - Number(a === first))
  for (const [season, episodes] of seasons) {
    const { failure } = yield* readSeason(show, season, episodes)
    if (failure) return
  }
})

/** Reads ahead the names of the shows someone watches, so Continuar assistindo and the player have them after a
 * rebuild too. Answers with how many shows. */
export const nameWatchedShows = Effect.gen(function* () {
  const shows = yield* (yield* Sqlite).read((db) =>
    db.all(
      `SELECT DISTINCT e.serie_id FROM episodios e
       WHERE e.serie_id IN (SELECT serie_id FROM episodios_vistos)
       ORDER BY e.serie_id`,
    ),
  )
  yield* Effect.forEach(
    shows.map((row) => text(row, 'serie_id')),
    (show) =>
      nameEpisodes(show, { again: true }).pipe(
        // A run of its own: a source that fails is off until its end.
        Effect.provideService(RefreshSeasons, true),
        Effect.provide(Run.layer),
        Effect.catchCause((cause) =>
          Effect.logWarning('episode names: a show was not read', cause),
        ),
      ),
    { discard: true },
  )
  return shows.length
})
