import { Effect } from 'effect'
import { Run } from '../runtime/Run.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import {
  PageSeason,
  RefreshSeasons,
  type EpisodeDetails,
  type SeasonRead,
} from '../sources/tmdb-season.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { DataStore } from '../data/DataStore.ts'
import { episodeId, nameOf } from '../episodes/added.ts'
import { KeptAnswersOnly } from '../sources/Source.ts'
import { originalOf, seasonDetails } from './same-work.ts'
import { refreshListedSeasons } from './season-places.ts'

// The name every screen says of an episode (#3790): TMDB in Portuguese, then the IMDb original, then English, and the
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
  readonly originalTitle: string | null
  /** The stored name; null while TMDB was not read. */
  readonly name: string | null
}

const episodesOf = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      `SELECT e.id, e.temporada, e.numero, e.titulo, i.titulo_original, n.titulo AS nome
       FROM episodios e LEFT JOIN nomes_de_episodios n ON n.episodio_id = e.id
       LEFT JOIN episodios_imdb i ON i.episodio_id = e.id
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
        originalTitle:
          row['titulo_original'] == null ? null : text(row, 'titulo_original'),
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

/** The day an Episódio first aired and, where its season's calendar was
 * read, Hoje, which a screen compares it with. */
export interface EpisodeAirDate {
  readonly airDate?: string
  readonly today?: string
}

/** The dates of a season, one entry each; Lançamentos indexes them all. */
export const EPISODE_DATES = 'episode-dates'

export interface EpisodeDate {
  readonly show: string
  readonly season: number
  readonly episode: string
  readonly number: number
  readonly date: string
}

const datesKey = (show: string, season: number) => `${show}:${season}`

/** The dates of `seasons` that were kept, by season. */
const keptDates = Effect.fnUntraced(function* (
  show: string,
  seasons: readonly number[],
) {
  const { today } = yield* Run
  const kept = yield* (yield* SourceCache).readMany(
    EPISODE_DATES,
    seasons.map((season) => datesKey(show, season)),
    today,
  )
  return new Map(
    seasons.flatMap((season) => {
      const held = kept.get(datesKey(show, season))
      return held ? [[season, held.body as readonly EpisodeDate[]]] : []
    }),
  )
})

/** The dates kept before they had a place of their own, `calendar-` among
 * TMDB's answers, until its season is read again. */
const formerDates = Effect.fnUntraced(function* (
  show: string,
  seasons: readonly number[],
) {
  const { today } = yield* Run
  const key = (season: number) => `calendar-${show}-${season}`
  const kept = yield* (yield* SourceCache).readMany(
    'tmdb',
    seasons.map(key),
    today,
  )
  return new Map(
    seasons.flatMap((season) => {
      const held = kept.get(key(season))
      return held ? [[season, held.body as Record<string, string>]] : []
    }),
  )
})

/** What gives an Episódio of `seasons` its air date. `today` comes with it,
 * and alone where the calendar was read and has no day for it: an Episódio
 * with neither is of a season never read. */
export const episodeAirDates = Effect.fnUntraced(function* (
  show: string,
  seasons: readonly number[],
) {
  const { today } = yield* Run
  const dates = new Map<string, string | null>()
  for (const e of yield* (yield* DataStore).addedEpisodes(show))
    if (!e.gone) dates.set(episodeId(e), e.date)
  const kept = yield* keptDates(show, seasons)
  const former = yield* formerDates(
    show,
    seasons.filter((season) => !kept.has(season)),
  )
  for (const body of former.values())
    for (const [id, date] of Object.entries(body)) dates.set(id, date)
  for (const body of kept.values())
    for (const { episode, date } of body) dates.set(episode, date)
  return <E extends { episode: string; season: number | null }>(
    e: E,
  ): E & EpisodeAirDate => {
    const airDate = dates.get(e.episode)
    if (airDate) return { ...e, airDate, today }
    const season = e.season ?? 0
    const read = airDate === null || kept.has(season) || former.has(season)
    return read ? { ...e, today } : e
  }
})

/** A fallback may add text and credits, but cannot revise a Brazilian schedule. */
function localizedDetails(
  pt: ReadonlyMap<number, EpisodeDetails>,
  en: ReadonlyMap<number, EpisodeDetails> | undefined,
) {
  const localized = new Map<number, EpisodeDetails>()
  for (const number of new Set([...pt.keys(), ...(en?.keys() ?? [])])) {
    const brazilian = pt.get(number)
    const { airDate: _date, year: _year, ...english } = en?.get(number) ?? {}
    const detail = { ...english, ...brazilian }
    if (detail.synopsis)
      detail.synopsisLanguage = brazilian?.synopsis ? 'pt' : 'en'
    localized.set(number, detail)
  }
  return localized
}

function needsFallback(
  episodes: ReadonlyArray<CatalogEpisode>,
  pt: ReadonlyMap<number, EpisodeDetails>,
  previews: boolean,
) {
  return episodes.some(({ number, originalTitle }) => {
    const detail = pt.get(number)
    return (
      (!realName(detail) && !originalTitle) || (previews && !detail?.synopsis)
    )
  })
}

// Store dates only after the catalog has matched TMDB's numbering. Visitors,
// the first render and Lançamentos can then use them without asking any source.
const keepDates = Effect.fnUntraced(function* (
  show: string,
  season: number,
  episodes: ReadonlyArray<CatalogEpisode>,
  details: ReadonlyMap<number, EpisodeDetails>,
) {
  const dates = episodes.flatMap(({ episode, number }): EpisodeDate[] => {
    const date = details.get(number)?.airDate
    return date ? [{ show, season, episode, number, date }] : []
  })
  const { today } = yield* Run
  const held = (yield* keptDates(show, [season])).get(season)
  if (JSON.stringify(held) !== JSON.stringify(dates))
    yield* (yield* SourceCache).write(
      EPISODE_DATES,
      datesKey(show, season),
      dates,
      today,
      182,
    )
})

/** The kind of a season with names here that TMDB answers with nothing. */
const EMPTIED = 'empty'

/** The name of each Episódio by what was read. `otherRelease`: TMDB does not have this one, whose names are the
 * IMDb's, in English. */
const namesFrom = (
  episodes: ReadonlyArray<CatalogEpisode>,
  pt: ReadonlyMap<number, EpisodeDetails>,
  en: ReadonlyMap<number, EpisodeDetails> | undefined,
  otherRelease: boolean,
) =>
  episodes.map(
    ({ episode, number, title, originalTitle }) =>
      [
        episode,
        realName(pt.get(number)) ||
          nameOf(originalTitle ?? undefined) ||
          realName(en?.get(number)) ||
          (otherRelease ? title : ''),
      ] as const,
  )

/** What TMDB says of a season, in Portuguese and, where that lacks something, in English. */
const readLanguages = Effect.fnUntraced(function* (
  show: string,
  season: number,
  episodes: ReadonlyArray<CatalogEpisode>,
  previews: boolean,
) {
  const pt = yield* seasonDetails(show, season, episodes, 'pt-BR')
  if (yield* (yield* Run).failure)
    return { details: localizedDetails(pt, undefined), names: [] }
  // The season is still there: an answer without it is a failed read.
  if (!pt.size && episodes.some((e) => e.name))
    return { details: pt, names: [], broke: EMPTIED }
  if (pt.size) yield* keepDates(show, season, episodes, pt)
  const needsEnglish = needsFallback(episodes, pt, previews)
  // The other release of a work (#3377) is not in TMDB.
  const otherRelease = needsEnglish && (yield* originalOf(show)) !== undefined
  const en =
    needsEnglish && !otherRelease
      ? yield* seasonDetails(show, season, episodes, 'en-US')
      : undefined
  return {
    details: localizedDetails(pt, en),
    names: namesFrom(episodes, pt, en, otherRelease),
  }
})

/** Keeps the names that changed. A read that is not `whole` takes no name away. */
const keepNames = Effect.fnUntraced(function* (
  episodes: ReadonlyArray<CatalogEpisode>,
  names: ReadonlyArray<readonly [string, string]>,
  whole: boolean,
) {
  const kept = new Map(episodes.map((e) => [e.episode, e.name]))
  const changed = names.filter(
    ([id, name]) => (whole || !!name) && kept.get(id) !== name,
  )
  if (changed.length > 0) yield* store(changed)
})

/** Reads the names of a season from TMDB and keeps them; answers with the rest TMDB says of its episodes, by number,
 * and with what failed. A failed fallback never erases a name or hides the Portuguese answer. */
const readSeason = Effect.fnUntraced(function* (
  show: string,
  season: number,
  episodes: ReadonlyArray<CatalogEpisode>,
  previews = false,
) {
  const page: SeasonRead | undefined = (yield* RefreshSeasons)
    ? undefined
    : { asked: new Set(), englishLater: false }
  const { details, names, broke } = yield* readLanguages(
    show,
    season,
    episodes,
    previews,
  ).pipe(
    Effect.provideService(PageSeason, page),
    Effect.map((read) => ({ broke: undefined, ...read })),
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
  yield* keepNames(episodes, names, !failure && !page?.englishLater)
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
    true,
  )
})

/** The picture of an episode, by the seasons already read: it never asks TMDB. Null when its season was not read, or
 * when TMDB has no picture of it or leaves in doubt which one it is. */
export const keptStill = Effect.fnUntraced(function* (
  show: string,
  { season, number }: { season: number; number: number },
) {
  const all = yield* (yield* Sqlite).read((db) => episodesOf(db, show))
  const details = yield* seasonDetails(
    show,
    season,
    all.filter((e) => e.season === season),
  ).pipe(Effect.provideService(KeptAnswersOnly, true))
  return details.get(number)?.still ?? null
})

/** Keeps the names and the air dates of the seasons of `show` that TMDB was not read for, `first` before the others;
 * `again` also checks the ones already read for pending air dates. */
export const nameEpisodes = Effect.fnUntraced(function* (
  show: string,
  { first, again = false }: { first?: number; again?: boolean } = {},
) {
  const all = yield* (yield* Sqlite).read((db) => episodesOf(db, show))
  const bySeason = Map.groupBy(all, (e) => e.season)
  const dated = yield* keptDates(show, [...bySeason.keys()])
  const seasons = [...bySeason]
    .filter(
      ([season, episodes]) =>
        again ||
        !dated.has(season) ||
        episodes.some(({ name }) => name === null),
    )
    .toSorted(([a], [b]) => Number(b === first) - Number(a === first))
  let unlisted = false
  for (const [season, episodes] of seasons) {
    const { details, failure } = yield* readSeason(show, season, episodes)
    if (failure && failure !== EMPTIED) return
    unlisted ||= !details?.size
  }
  if (unlisted) yield* refreshListedSeasons(show)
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
