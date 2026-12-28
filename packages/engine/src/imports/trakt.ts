import type { AnimeMapStore } from '../catalog/anime-map.ts'
import { guardSnapshot, noteSnapshot } from './service-had.ts'
import { layServiceFacts } from './service-list.ts'
import { joinTitles, titlesToJoin } from '../catalog/additions.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { pyIsoInstantUtc, factId, pyFloat } from '../compat/text.ts'
import {
  engineError,
  EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import {
  pyJsonLoads,
  type PyJson,
  attempt,
  leftOutFilm,
  resolveFilmIds,
  resolveRows,
  filmFactDifference,
  resolutionCounts,
  type FilmResolution,
  type LeftOutFilm,
  type ResolvedBy,
  storedImports,
  storeImport,
  TRAKT_API_KIND,
  withLatestWatchlist,
  type ExportRows,
  tasteChange,
  tasteSnapshot,
  type TasteChange,
} from './stored.ts'
import { Zip, ZipError } from './zip.ts'
import { Context, type Duration, Effect, Exit, Option } from 'effect'
import {
  type ImportedEpisode,
  mergeImportedEpisodes,
  syncEpisodes,
} from '../episodes/facts.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  type Connection,
  type Row,
  type SqliteError,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import { basename } from 'node:path'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { readPeople, resolvePerson, savePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { applyTraktEdits } from '../people/trakt-edits.ts'
import {
  TRAKT_ATTRIBUTION,
  type Attribution,
} from '../recommendation/attributions.ts'
import {
  BackgroundReads,
  oneAtOnce,
  withEnd,
} from '../runtime/BackgroundReads.ts'
import {
  apartFromOpening,
  askingSource,
  awaitingToken,
} from '../runtime/OpeningClock.ts'
import type { Run } from '../runtime/Run.ts'
import {
  isMapping,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { field, list } from '../sources/json.ts'
import {
  readTraktLists,
  type TraktList,
  type TraktLists,
  TRAKT_REVOKED,
  TRAKT_SHOW_LISTS,
  TraktAccess,
  traktRevokedWarning,
  type TraktConnection,
  type Transport,
} from '../sources/Source.ts'
import { logServiceFailure } from '../sources/failure.ts'

// The movies of a Trakt Raw Export (`importar/zip_trakt.py`): the ratings, the history and the watchlist JSONs of
// the ZIP, each item a film with its ids, the instant (in UTC) and, for a rating, the Nota on the 0.5 to 5 scale.
// The watchlist is `watchlist.json` (`lists/watchlist.json` in some exports) or `lists-watchlist.json`, its items
// dated by `listed_at`, as the API's watchlist gives them (#280).
//
// The Séries de TV and their episodes (#514) come from the same files and from their own (`ratings-shows`,
// `ratings-episodes`, `watched-shows`, `watchlist-shows`), read apart by `readTraktTv`: the film rows stay as the
// Python reader gave them.

/** A film as the export names it; any id may be missing. */
export interface TraktFilm {
  readonly name: string | null
  readonly imdb: string | null
  readonly tmdb: string | null
  /** An int in Python, of any size. */
  readonly trakt: bigint | null
}

export interface TraktRow {
  readonly film: TraktFilm
  /** `2025-02-03T19:00:00.000000+00:00`. */
  readonly instant: string
  readonly rating: number | null
  /** On the watchlist, not seen (#280). */
  readonly watchlist: boolean
  /** A history row's id on Trakt, which removes that one play (#1745). */
  readonly play?: bigint
}

// Python's `\d` is any decimal digit.
const FILE =
  /^(ratings(?:-movies|-shows|-episodes)?|(?:watched-)?history|watched-(?:movies|shows)|(?:lists-)?watchlist(?:-movies|-shows)?)(?:-\p{Nd}+)?\.json$/u

type DateField = 'rated_at' | 'watched_at' | 'last_watched_at' | 'listed_at'

const DATE_FIELDS: Readonly<Record<string, DateField>> = {
  ratings: 'rated_at',
  'ratings-movies': 'rated_at',
  'ratings-shows': 'rated_at',
  'ratings-episodes': 'rated_at',
  history: 'watched_at',
  'watched-history': 'watched_at',
  'watched-movies': 'last_watched_at',
  'watched-shows': 'last_watched_at',
  watchlist: 'listed_at',
  'watchlist-movies': 'listed_at',
  'watchlist-shows': 'listed_at',
  'lists-watchlist': 'listed_at',
  'lists-watchlist-movies': 'listed_at',
  'lists-watchlist-shows': 'listed_at',
}

/** `PurePosixPath(path).name`. */
export const posixName = (path: string): string =>
  path
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .at(-1) ?? ''

/** A member the Trakt reader takes: a ratings or history JSON. */
export const isTraktFile = (path: string): boolean =>
  !path.endsWith('/') && FILE.test(posixName(path))

const invalid = (message: string) => engineError('invalid_file', message)

const isObject = (value: PyJson | undefined): value is Map<string, PyJson> =>
  value instanceof Map

/** `str(value)` matching `[1-9][0-9]*`: a str as it is, or a positive int
 * (a float's repr always has a "." or an "e"). */
const tmdbId = (value: PyJson | undefined): string | null => {
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'bigint'
        ? String(value)
        : null
  return text !== null && /^[1-9][0-9]*$/.test(text) ? text : null
}

/** The ids `ids` of a movie, show or episode object, and its title. */
const idsOf = (data: Map<string, PyJson>): TraktFilm => {
  const found = data.get('ids')
  const ids = isObject(found) ? found : new Map<string, PyJson>()
  const imdb = ids.get('imdb')
  const title = data.get('title')
  const trakt = ids.get('trakt')
  return {
    name: typeof title === 'string' ? title : null,
    imdb: typeof imdb === 'string' && /^tt[0-9]+$/.test(imdb) ? imdb : null,
    tmdb: tmdbId(ids.get('tmdb')),
    trakt: typeof trakt === 'bigint' ? trakt : null,
  }
}

const rowsOf = (
  content: Buffer,
  file: string,
  field: DateField,
): TraktRow[] => {
  const loaded = pyJsonLoads(content)
  if (loaded === null) throw invalid(`${file}: JSON inválido`)
  if (!Array.isArray(loaded.value))
    throw invalid(`${file}: o JSON deve conter uma lista`)
  const rows: TraktRow[] = []
  loaded.value.forEach((item, index) => {
    const where = `${file}, item ${index + 1}`
    if (!isObject(item)) throw invalid(`${where}: era esperado um objeto`)
    const kind = item.get('type')
    if (kind !== undefined && kind !== null && kind !== 'movie') return
    let data = item.get('movie')
    if (!isObject(data)) {
      if (!item.has('movie') && kind !== 'movie') return
      // A film removed from Trakt may come without its metadata.
      data = new Map()
    }
    const film = idsOf(data)
    let rating: number | null = null
    if (field === 'rated_at') {
      const value = item.get('rating')
      if (typeof value !== 'bigint' || value < 1n || value > 10n)
        throw invalid(`${where}: nota fora da escala inteira de 1 a 10`)
      rating = Number(value) / 2
    }
    const at = item.get(field)
    const instant = typeof at === 'string' ? pyIsoInstantUtc(at) : null
    if (instant === null) throw invalid(`${where}: data inválida em ${field}`)
    const play = item.get('id')
    rows.push({
      film,
      instant,
      rating,
      watchlist: field === 'listed_at',
      ...(field === 'watched_at' && typeof play === 'bigint' && { play }),
    })
  })
  return rows
}

/** The members the reader takes, each with its date field. */
const traktFiles = (content: Uint8Array) =>
  new Zip(Buffer.from(content)).members().flatMap((member) => {
    const match = FILE.exec(posixName(member.name))
    return match !== null && !member.name.endsWith('/')
      ? [{ member, field: DATE_FIELDS[match[1] ?? ''] ?? 'rated_at' }]
      : []
  })

/** Whether a Trakt export that reads has a watchlist file, even an empty
 * one. */
const hasTraktWatchlist = (content: Uint8Array): boolean =>
  traktFiles(content).some(({ field }) => field === 'listed_at')

/** The rows of a Trakt export (`zip_trakt.ler`): `name` is the file's name,
 * for the messages. The watched-movies summary counts only when the export
 * has no history. Throws the `EngineError` Python raised. */
export const readTraktExport = (
  name: string,
  content: Uint8Array,
): TraktRow[] => {
  try {
    const files = traktFiles(content)
    if (files.length === 0)
      throw invalid(`${name}: ZIP sem notas ou histórico do Trakt`)
    const history = files.some(({ field }) => field === 'watched_at')
    return files
      .filter(({ field }) => !(history && field === 'last_watched_at'))
      .flatMap(({ member, field }) => rowsOf(member.read(), member.name, field))
  } catch (error) {
    if (error instanceof ZipError)
      throw invalid(`${name}: ZIP do Trakt inválido`)
    if (
      error instanceof Error &&
      error.message.startsWith('NotImplementedError')
    )
      throw invalid(`${name}: ZIP do Trakt inválido`)
    throw error
  }
}

/** An episode as the export names it: its IMDb id when it has one, and its
 * place in the show. */
interface TraktEpisode {
  readonly name: string | null
  readonly imdb: string | null
  readonly season: number | null
  readonly number: number | null
}

/** A watched or rated episode of a Série de TV (#514). */
interface TraktEpisodeRow {
  readonly show: TraktFilm
  readonly episode: TraktEpisode
  /** When she watched or rated it, in UTC. */
  readonly instant: string
  /** Her episode rating, 1 to 10: not a Nota. */
  readonly rating: number | null
}

/** The shows and episodes of an export: the show rows are Notas (0.5 to 5)
 * and watchlist entries, like a film's. */
interface TraktTv {
  readonly shows: readonly TraktRow[]
  readonly episodes: readonly TraktEpisodeRow[]
}

const objectOf = (value: PyJson | undefined): Map<string, PyJson> =>
  isObject(value) ? value : new Map()

const smallInt = (value: PyJson | undefined): number | null =>
  typeof value === 'bigint' && value >= 0n && value < 100_000n
    ? Number(value)
    : null

const instantOf = (value: PyJson | undefined): string | null =>
  typeof value === 'string' ? pyIsoInstantUtc(value) : null

const episodeOf = (data: Map<string, PyJson>): TraktEpisode => {
  const { name, imdb } = idsOf(data)
  return {
    name,
    imdb,
    season: smallInt(data.get('season')),
    number: smallInt(data.get('number')),
  }
}

/** A rating from 1 to 10, or null when the item has none that fits. */
const ratingOf = (item: Map<string, PyJson>): number | null => {
  const value = item.get('rating')
  return typeof value === 'bigint' && value >= 1n && value <= 10n
    ? Number(value)
    : null
}

/** The episodes of a `watched-shows` item, each at its last watch. */
const watchedShow = (item: Map<string, PyJson>): TraktEpisodeRow[] => {
  const show = idsOf(objectOf(item.get('show')))
  const seasons = item.get('seasons')
  if (!Array.isArray(seasons)) return []
  return seasons.flatMap((season) => {
    const episodes = objectOf(season).get('episodes')
    if (!Array.isArray(episodes)) return []
    return episodes.flatMap((found) => {
      const data = objectOf(found)
      const instant =
        instantOf(data.get('last_watched_at')) ??
        instantOf(item.get('last_watched_at'))
      if (instant === null) return []
      const episode: TraktEpisode = {
        name: null,
        imdb: null,
        season: smallInt(objectOf(season).get('number')),
        number: smallInt(data.get('number')),
      }
      return [{ show, episode, instant, rating: null }]
    })
  })
}

/** An item of a ratings, history or watchlist file: a show row, an episode
 * row, or nothing. A broken item is skipped, not refused: the films of the
 * export still come in. */
const tvItem = (item: Map<string, PyJson>, field: DateField): TraktTv => {
  const none: TraktTv = { shows: [], episodes: [] }
  if (field === 'last_watched_at')
    return item.has('show') ? { shows: [], episodes: watchedShow(item) } : none
  const kind = item.get('type')
  const instant = instantOf(item.get(field))
  if (instant === null || !isObject(item.get('show'))) return none
  const show = idsOf(objectOf(item.get('show')))
  const rating = field === 'rated_at' ? ratingOf(item) : null
  if (field === 'rated_at' && rating === null) return none
  if (kind === 'show' && field !== 'watched_at') {
    const watchlist = field === 'listed_at'
    const row: TraktRow = {
      film: show,
      instant,
      rating: rating === null ? null : rating / 2,
      watchlist,
    }
    return { shows: [row], episodes: [] }
  }
  const data = item.get('episode')
  if (kind !== 'episode' || field === 'listed_at' || !isObject(data))
    return none
  const episode = episodeOf(data)
  return { shows: [], episodes: [{ show, episode, instant, rating }] }
}

const tvOf = (content: Buffer, field: DateField): TraktTv => {
  const loaded = pyJsonLoads(content)
  const items =
    loaded !== null && Array.isArray(loaded.value) ? loaded.value : []
  const read = items.filter(isObject).map((item) => tvItem(item, field))
  return {
    shows: read.flatMap((r) => r.shows),
    episodes: read.flatMap((r) => r.episodes),
  }
}

/** The shows and episodes of a Trakt export that `readTraktExport` reads
 * (#514). The `watched-shows` summary counts only when the export has no
 * history, as the films' does. */
const readTraktTv = (content: Uint8Array): TraktTv => {
  const files = traktFiles(content)
  const history = files.some(({ field }) => field === 'watched_at')
  const read = files
    .filter(({ field }) => !(history && field === 'last_watched_at'))
    .map(({ member, field }) => tvOf(member.read(), field))
  return {
    shows: read.flatMap((r) => r.shows),
    episodes: read.flatMap((r) => r.episodes),
  }
}

/** A kept snapshot of a Trakt profile, its lists by key: throws the
 * `EngineError` of a file that does not read. */
const snapshotLists = (
  name: string,
  content: Uint8Array,
): Record<string, unknown> => {
  let snapshot: unknown
  try {
    snapshot = JSON.parse(Buffer.from(content).toString('utf8'))
  } catch {
    throw invalid(`${name}: JSON inválido`)
  }
  if (typeof snapshot !== 'object' || snapshot === null)
    throw invalid(`${name}: o JSON deve conter um objeto`)
  return snapshot as Record<string, unknown>
}

const SNAPSHOT_FILMS: ReadonlyArray<readonly [string, DateField]> = [
  ['history', 'watched_at'],
  ['ratings', 'rated_at'],
  ['watchlist', 'listed_at'],
]

/** The rows of a kept snapshot of a Trakt profile read by the API (#269):
 * one JSON object with `user` (`me` or the public username) and the lists
 * `history`, `ratings` and `watchlist`, read as the export's files. */
const readTraktSnapshot = Effect.fnUntraced(function* (
  name: string,
  lists: Record<string, unknown>,
) {
  const read = yield* Effect.forEach(SNAPSHOT_FILMS, ([key, field]) =>
    Effect.tap(
      attempt(() =>
        rowsOf(
          Buffer.from(JSON.stringify(lists[key] ?? [])),
          `${name}: ${key}`,
          field,
        ),
      ),
      Effect.yieldNow,
    ),
  )
  return read.flat()
})

/** The snapshot's lists of the Séries de TV (#515), each as the export file
 * of the same items. */
const SNAPSHOT_TV: ReadonlyArray<readonly [string, DateField]> = [
  ['episodeHistory', 'watched_at'],
  ['showRatings', 'rated_at'],
  ['episodeRatings', 'rated_at'],
  ['showWatchlist', 'listed_at'],
]

/** How many items of a kept list are read before the event loop gets a turn:
 * a whole account has tens of thousands of them (#4779). */
const ITEMS_PER_TURN = 500

/** The shows and episodes of one list of a kept snapshot. */
const keptTv = Effect.fnUntraced(function* (kept: unknown, field: DateField) {
  const items = list(kept)
  const shows: TraktRow[] = []
  const episodes: TraktEpisodeRow[] = []
  for (let at = 0; at < items.length; at += ITEMS_PER_TURN) {
    const part = items.slice(at, at + ITEMS_PER_TURN)
    const read = tvOf(Buffer.from(JSON.stringify(part)), field)
    shows.push(...read.shows)
    episodes.push(...read.episodes)
    yield* Effect.yieldNow
  }
  return { shows, episodes } satisfies TraktTv
})

/** The shows and episodes of a kept snapshot, read as `readTraktTv` reads
 * an export's (#515), and whether it has the show watchlist: a snapshot
 * read before #515, or whose watchlist did not answer, has none. */
const readTraktSnapshotTv = Effect.fnUntraced(function* (
  lists: Record<string, unknown>,
) {
  const read = yield* Effect.forEach(SNAPSHOT_TV, ([key, field]) =>
    keptTv(lists[key], field),
  )
  return {
    shows: read.flatMap((r) => r.shows),
    episodes: read.flatMap((r) => r.episodes),
    hasWatchlist: Array.isArray(lists['showWatchlist']),
  }
})

// The episodes of a Trakt export in the Catálogo (#514): by the episode's IMDb id, else by the show's IMDb id with
// the season and the number in `episodios`. One row per episode: the date of the first time she watched (or rated)
// it, and her latest rating. What does not resolve is reported like a film outside the Catálogo.

/** An episode the Catálogo could not resolve, as the report shows it. */
interface TraktUnresolvedEpisode {
  readonly show: string | null
  readonly showImdb: string | null
  readonly season: number | null
  readonly number: number | null
  readonly imdb: string | null
}

interface TraktEpisodes {
  readonly episodes: readonly ImportedEpisode[]
  readonly unresolved: readonly TraktUnresolvedEpisode[]
}

const SELECT = `SELECT e.id, e.serie_id, e.temporada, e.numero, e.titulo,
  f.titulo AS serie FROM episodios e
  JOIN filmes f ON f.id = e.serie_id AND f.kind = 'show'`

/** The episodes at the row's place in its show: one, or none. */
const byPlace = (
  db: Connection,
  row: TraktEpisodeRow,
): Effect.Effect<readonly Row[], SqliteError> => {
  const { season, number } = row.episode
  if (row.show.imdb === null || season === null || number === null)
    return Effect.succeed([])
  return db.all(
    `${SELECT} WHERE e.serie_id = ? AND e.temporada = ? AND e.numero = ?`,
    row.show.imdb,
    season,
    number,
  )
}

const find = (
  db: Connection,
  row: TraktEpisodeRow,
): Effect.Effect<Row | undefined, SqliteError> =>
  Effect.gen(function* () {
    const imdb = row.episode.imdb
    const direct =
      imdb === null
        ? undefined
        : yield* db.get(`${SELECT} WHERE e.id = ?`, imdb)
    if (direct !== undefined) return direct
    const placed = yield* byPlace(db, row)
    return placed.length === 1 ? placed[0] : undefined
  })

const labelOf = (found: Row): string => {
  const season = numOrNull(found, 'temporada')
  const number = numOrNull(found, 'numero')
  const title = text(found, 'titulo')
  return season === null || number === null
    ? title
    : `T${season}E${number} ${title}`
}

const unresolvedOf = (row: TraktEpisodeRow): TraktUnresolvedEpisode => ({
  show: row.show.name,
  showImdb: row.show.imdb,
  season: row.episode.season,
  number: row.episode.number,
  imdb: row.episode.imdb,
})

const placeKey = (row: TraktEpisodeRow) =>
  JSON.stringify([
    row.show.imdb ?? row.show.name,
    row.episode.season,
    row.episode.number,
    row.episode.imdb,
  ])

/** The episode ratings Trakt gave before a read, by `placeKey`, and the day of
 * the last one. */
interface EarlierRatings {
  readonly at: ReadonlyMap<string, readonly TraktEpisodeRow[]>
  readonly day: string
}

/** Whether the rating of `row` takes the place of the one she has: that one
 * came from Trakt too, or `row` is newer than the last read. Any other is what
 * she gave here, and an old rating of Trakt does not undo it (#4779). */
const replacing =
  (row: TraktEpisodeRow, { at, day }: EarlierRatings) =>
  (had: number) => {
    const before = at.get(placeKey(row)) ?? []
    return (
      before.some(({ rating }) => rating === had) ||
      (row.instant.slice(0, 10) >= day &&
        !before.some(
          ({ rating, instant }) =>
            rating === row.rating && instant === row.instant,
        ))
    )
  }

/** One episode from its rows: the earliest instant, the latest rating. */
const merged = (
  found: Row,
  rows: readonly TraktEpisodeRow[],
  earlier?: EarlierRatings,
) => {
  const byTime = [...rows].sort((a, b) => a.instant.localeCompare(b.instant))
  const rated = byTime.findLast((r) => r.rating !== null)
  return {
    show: text(found, 'serie_id'),
    showLabel: text(found, 'serie'),
    episode: text(found, 'id'),
    episodeLabel: labelOf(found),
    date: byTime[0]!.instant.slice(0, 10),
    at: Date.parse(byTime[0]!.instant),
    rating: rated?.rating ?? null,
    ...(rated && earlier && { replaces: replacing(rated, earlier) }),
  } satisfies ImportedEpisode
}

/** The export's episodes the Catálogo has, each once, and the ones it does
 * not have, each once. */
const resolveTraktEpisodes = (
  db: Connection,
  rows: readonly TraktEpisodeRow[],
  earlier?: EarlierRatings,
): Effect.Effect<TraktEpisodes, SqliteError> =>
  Effect.gen(function* () {
    const found = new Map<string, { row: Row; rows: TraktEpisodeRow[] }>()
    const unresolved = new Map<string, TraktUnresolvedEpisode>()
    for (const row of rows) {
      const episode = yield* find(db, row)
      if (episode === undefined) {
        unresolved.set(placeKey(row), unresolvedOf(row))
        continue
      }
      const id = text(episode, 'id')
      const entry = found.get(id) ?? { row: episode, rows: [] }
      entry.rows.push(row)
      found.set(id, entry)
    }
    return {
      episodes: [...found.values()].map((e) => merged(e.row, e.rows, earlier)),
      unresolved: [...unresolved.values()],
    }
  })

// The Trakt import (`importar/trakt.py`): the Notas, Já vistos and watchlist of a Pessoa's Raw Export, by the ids
// the export carries (`film-ids.ts`). The rest is reported, not queued.
//
// Fatos have a `trakt:...` fato_id and Fonte "Trakt de <name>". Every change reloads the Pessoa's Trakt Fatos from
// all her stored exports, so the database can always be rebuilt from filmes-dados. The watchlist is the latest
// export's that has one (`withLatestWatchlist`).
//
// The Séries de TV of an export (#514) load the same way: a show's rating is a Nota of her on its tconst and a show
// on her watchlist is in her watchlist, by the show's IMDb id only (a TMDB id of a show is a tv id). Its episodes
// go into her episode history (#513) when the ZIP is imported, as the file's lines, so the same episode is one
// Fato.

/** The kind of a Pessoa's `imports:` records this module reads. */
export const TRAKT_KIND = 'trakt'

const FACT_TABLES = ['notas', 'ja_visto', 'watchlist'] as const

/** Refuses a database built before the imports (`abrir_escrita`). */
export const requireImportTables = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const current = yield* db.get(
      "SELECT 1 FROM sqlite_master WHERE name = 'itens_letterboxd'",
    )
    if (current === undefined)
      return yield* engineError(
        'outdated_database',
        'o banco ainda não tem o import do Letterboxd. Rode `reconstruir`.',
      )
  })

/** An export's film rows, its show rows, and whether it has a watchlist
 * file. */
interface TraktExportRows extends ExportRows<TraktRow> {
  readonly shows: readonly TraktRow[]
}

const readExport = (
  name: string,
  content: Uint8Array,
): Effect.Effect<TraktExportRows, EngineError> =>
  attempt(() => {
    const rows = readTraktExport(name, content)
    return {
      rows,
      shows: readTraktTv(content).shows,
      hasWatchlist: hasTraktWatchlist(content),
    }
  })

/** Her Trakt rows: the films', and the Séries de TV's (#514). */
interface PersonTraktRows {
  readonly films: readonly TraktRow[]
  readonly shows: readonly TraktRow[]
  /** Of her latest API snapshot only: a ZIP's went into her history when it
   * was imported. */
  readonly episodes: readonly TraktEpisodeRow[]
}

/** The rows of every export the Pessoa has stored, in record order, then
 * those of her latest API snapshot, which has her whole profile; the
 * watchlist only from the latest of them with one. The shows come the same
 * way (#515); a snapshot read before them has no show watchlist. */
const personTraktRows = (
  person: Person,
): Effect.Effect<PersonTraktRows, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const exports = yield* storedImports(person, TRAKT_KIND, (path, content) =>
      readExport(basename(path), content),
    )
    const snapshots = yield* storedImports(
      person,
      TRAKT_API_KIND,
      (path, content) =>
        Effect.gen(function* () {
          const name = basename(path)
          const lists = yield* attempt(() => snapshotLists(name, content))
          yield* Effect.yieldNow
          return {
            rows: yield* readTraktSnapshot(name, lists),
            hasWatchlist: true,
            tv: yield* readTraktSnapshotTv(lists),
          }
        }),
    )
    const latest = snapshots.at(-1)
    const isWatchlist = (row: TraktRow) => row.watchlist
    const showRows = exports.map((e) => ({
      rows: e.shows,
      hasWatchlist: e.hasWatchlist,
    }))
    return {
      films: withLatestWatchlist(
        latest === undefined ? exports : [...exports, latest],
        isWatchlist,
      ),
      shows: withLatestWatchlist(
        latest === undefined
          ? showRows
          : [
              ...showRows,
              { rows: latest.tv.shows, hasWatchlist: latest.tv.hasWatchlist },
            ],
        isWatchlist,
      ),
      episodes: latest?.tv.episodes ?? [],
    }
  })

/** The tconsts her Trakt names, for what the Catálogo lacks to join it. */
export const traktTconsts = (person: Person) =>
  Effect.map(personTraktRows(person), ({ films, shows }) =>
    imdbIdsOf(films, shows),
  )

const playId = (slug: string, film: string, instant: string) =>
  factId(TRAKT_KIND, 'ja_visto', slug, film, instant)

const ratingId = (
  slug: string,
  film: string,
  instant: string,
  rating: number,
) => factId(TRAKT_KIND, 'notas', slug, film, instant, pyFloat(rating))

const insertFact = (
  db: Connection,
  slug: string,
  source: string,
  film: string,
  row: TraktRow,
): Effect.Effect<unknown, SqliteError> => {
  const day = row.instant.slice(0, 10)
  if (row.watchlist)
    return db.run(
      `INSERT INTO watchlist (fato_id, pessoa, filme_id, fonte, data)
       VALUES (?, ?, shown_title(?), ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
      factId(TRAKT_KIND, 'watchlist', slug, film, row.instant),
      slug,
      film,
      source,
      day,
    )
  // A history (or last_watched_at) row is an Assistida on its day (#609).
  if (row.rating === null)
    return db.run(
      `INSERT INTO ja_visto (fato_id, pessoa, filme_id, fonte, data, tipo, assistida)
       VALUES (?, ?, shown_title(?), ?, ?, 'declarado', ?) ON CONFLICT(fato_id) DO NOTHING`,
      playId(slug, film, row.instant),
      slug,
      film,
      source,
      day,
      day,
    )
  return db.run(
    `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota)
     VALUES (?, ?, shown_title(?), ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
    ratingId(slug, film, row.instant, row.rating),
    slug,
    film,
    source,
    day,
    row.rating,
  )
}

/** A play of her Trakt history (#1745): its film, its instant and its history id on Trakt, when the export gave one. */
export interface TraktPlay {
  readonly film: string
  readonly instant: string
  readonly play: bigint | null
}

/** What her Trakt has, films and shows, by the fato_id each row loads as. A film is under the id Trakt gave, which may be
 * another release of the entry shown (#3377). */
export interface TraktFacts {
  readonly plays: ReadonlyMap<string, TraktPlay>
  /** The film of each Nota. */
  readonly rated: ReadonlyMap<string, string>
}

export const traktFacts = (
  db: Connection,
  person: Person,
): Effect.Effect<
  TraktFacts,
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const rows = yield* personTraktRows(person)
    const films = yield* resolveTraktRows(db, rows.films)
    const shows = yield* resolveShowRows(db, rows.shows)
    const plays = new Map<string, TraktPlay>()
    const rated = new Map<string, string>()
    for (const [row, [film]] of [...films.found, ...shows.found]) {
      if (row.watchlist) continue
      if (row.rating === null)
        plays.set(playId(person.slug, film, row.instant), {
          film,
          instant: row.instant,
          play: row.play ?? null,
        })
      else rated.set(ratingId(person.slug, film, row.instant, row.rating), film)
    }
    return { plays, rated }
  })

/** A film the Catalog could not resolve, as the report shows it. */
export interface TraktUnresolved {
  readonly name: string | null
  readonly imdb: string | null
  readonly tmdb: string | null
  /** Python's int; past 2^53 it loses precision here. */
  readonly trakt: number | null
}

export interface TraktReport {
  /** Films resolved by each id; a film some export gave by its IMDb id
   * counts there only. */
  readonly resolved: Readonly<Record<ResolvedBy, number>>
  readonly unresolved: readonly TraktUnresolved[]
  /** The Séries de TV, apart from the films (#514). */
  readonly shows: {
    readonly resolved: number
    readonly unresolved: readonly TraktUnresolved[]
  }
}

const traktUnresolvedOf = (film: TraktFilm): TraktUnresolved => ({
  name: film.name,
  imdb: film.imdb,
  tmdb: film.tmdb,
  trakt: film.trakt === null ? null : Number(film.trakt),
})

const keyOf = (film: TraktFilm) =>
  JSON.stringify([
    film.name,
    film.imdb,
    film.tmdb,
    film.trakt?.toString() ?? null,
  ])

/** Each row whose film the Catálogo has, with its tconst, and the films it
 * does not have, each once. */
const resolveTraktRows = (db: Connection, rows: readonly TraktRow[]) =>
  resolveRows(db, rows, {
    key: keyOf,
    resolve: (film, wikidata) => resolveFilmIds(db, film, wikidata),
    unresolved: traktUnresolvedOf,
  })

/** The tconsts the rows name, for what the Catálogo lacks to join it. */
const imdbIdsOf = (...lists: ReadonlyArray<ReadonlyArray<TraktRow>>) =>
  lists.flat().flatMap(({ film }) => (film.imdb === null ? [] : [film.imdb]))

/** A show by its IMDb id: a Série de TV of the Catálogo. */
const resolveShow = (
  db: Connection,
  { imdb }: TraktFilm,
): Effect.Effect<FilmResolution, SqliteError> =>
  imdb === null
    ? Effect.succeed(null)
    : Effect.map(
        db.get("SELECT 1 FROM filmes WHERE id = ? AND kind = 'show'", imdb),
        (row) => (row === undefined ? null : ([imdb, 'imdb'] as const)),
      )

const resolveShowRows = (db: Connection, rows: readonly TraktRow[]) =>
  resolveRows(db, rows, {
    key: keyOf,
    resolve: (film) => resolveShow(db, film),
    unresolved: traktUnresolvedOf,
  })

/** The films of her exports and latest snapshot the Catálogo does not
 * have (#348): what the notice of each import said was left out. */
export const traktLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const { unresolved } = yield* resolveTraktRows(
      db,
      (yield* personTraktRows(person)).films,
    )
    return unresolved.map(leftOutFilm)
  })

/** `_carregar_pessoa`: replaces the Pessoa's Trakt Fatos by those of the
 * rows. */
const loadPersonTrakt = (
  db: Connection,
  person: Person,
  rows: PersonTraktRows,
  reportFile?: TraktExportRows,
): Effect.Effect<TraktReport, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    for (const table of FACT_TABLES)
      yield* db.run(
        `DELETE FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'trakt:%'`,
        person.slug,
      )
    const source = `Trakt de ${person.name}`
    const films = yield* resolveTraktRows(db, rows.films)
    for (const [row, [id]] of films.found) {
      yield* insertFact(db, person.slug, source, id, row)
    }
    const shows = yield* resolveShowRows(db, rows.shows)
    for (const [row, [id]] of shows.found)
      yield* insertFact(db, person.slug, source, id, row)
    yield* applyTraktEdits(db, person.slug, source, person.traktEdits ?? [])
    // Every file reload clears the account rows too, including on rename.
    yield* layServiceFacts(db, person, 'trakt')
    const reported = reportFile
      ? yield* resolveTraktRows(db, reportFile.rows)
      : films
    const reportedShows = reportFile
      ? yield* resolveShowRows(db, reportFile.shows)
      : shows
    return {
      resolved: resolutionCounts(reported.found),
      unresolved: reported.unresolved,
      shows: {
        resolved: new Set(reportedShows.found.map(([, [id]]) => id)).size,
        unresolved: reportedShows.unresolved,
      },
    }
  })

/** Redoes every Pessoa's Trakt Fatos (`carregar`): the rebuild. */
export const loadTrakt = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    for (const person of yield* readPeople) {
      const rows = yield* personTraktRows(person)
      if (rows.films.length + rows.shows.length > 0)
        yield* loadPersonTrakt(db, person, rows)
      else yield* layServiceFacts(db, person, 'trakt')
    }
  })

/** Every Trakt Fato wiped and loaded again, in its own write: what the app
 * runs on start (#104). Unlike `loadTrakt`, which a rebuild runs on an
 * empty database, it also drops the Fatos of a Pessoa who has no export
 * left (removed after the database was built). */
export const reloadTrakt: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write((db) =>
    Effect.gen(function* () {
      for (const table of FACT_TABLES)
        yield* db.run(`DELETE FROM ${table} WHERE fato_id LIKE 'trakt:%'`)
      yield* loadTrakt(db)
    }),
  ),
)

/** Redoes the Pessoa's Trakt Fatos from the exports she has now, even none
 * (`recarregar`), and her derived Notas, which a show Nota that left gives
 * back. Her episode history stays: it is her file's. */
export const reloadPersonTrakt = (
  db: Connection,
  person: Person,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    yield* loadPersonTrakt(db, person, yield* personTraktRows(person))
    yield* syncEpisodes(db, person.slug)
  })

export type TraktFactCounts = Readonly<
  Record<'ratings' | 'seen' | 'watchlist', number>
>

/** Her Trakt Fatos on titles of one kind. */
const countFacts = (
  db: Connection,
  slug: string,
  kind: 'film' | 'show',
  table: (typeof FACT_TABLES)[number],
) =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'trakt:%'
       AND (filme_id IN (SELECT id FROM filmes WHERE kind = 'show')) = ?`,
      slug,
      kind === 'show' ? 1 : 0,
    ),
    (row) => Number(row?.n ?? 0),
  )

/** Her Trakt Fatos on films. */
export const traktFactCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<TraktFactCounts, SqliteError> =>
  Effect.gen(function* () {
    return {
      ratings: yield* countFacts(db, slug, 'film', 'notas'),
      seen: yield* countFacts(db, slug, 'film', 'ja_visto'),
      watchlist: yield* countFacts(db, slug, 'film', 'watchlist'),
    }
  })

/** Her Trakt Fatos on Séries de TV (#514): Notas and watchlist. */
type TraktShowCounts = Readonly<Record<'ratings' | 'watchlist', number>>

const showFactChanges = (after: TraktShowCounts, before: TraktShowCounts) => ({
  showFacts: after,
  newShowFacts: {
    ratings: after.ratings - before.ratings,
    watchlist: after.watchlist - before.watchlist,
  },
})

const traktShowCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<TraktShowCounts, SqliteError> =>
  Effect.gen(function* () {
    return {
      ratings: yield* countFacts(db, slug, 'show', 'notas'),
      watchlist: yield* countFacts(db, slug, 'show', 'watchlist'),
    }
  })

/** What an export gave to her episode history (#514). */
interface TraktEpisodesImported {
  /** Episodes that came into her history. */
  readonly new: number
  /** Episode ratings set or changed. */
  readonly rated: number
  readonly unresolved: readonly TraktUnresolvedEpisode[]
}

export interface TraktImport extends TraktReport {
  readonly person: string
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: TraktFactCounts
  readonly newFacts: TraktFactCounts
  /** The same for the Séries de TV (#514). */
  readonly showFacts: TraktShowCounts
  readonly newShowFacts: TraktShowCounts
  readonly episodes: TraktEpisodesImported
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly attributions: readonly Attribution[]
}

export interface TraktImportInput {
  /** Limit the resolution report to this upload. */
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The ZIP's bytes. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Episodes of an export or a snapshot into her history (#514, #515). */
const mergeTraktEpisodes = (
  db: Connection,
  person: Person,
  rows: readonly TraktEpisodeRow[],
  earlier?: EarlierRatings,
): Effect.Effect<TraktEpisodesImported, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const { episodes, unresolved } = yield* resolveTraktEpisodes(
      db,
      rows,
      earlier,
    )
    const merged = yield* mergeImportedEpisodes(
      db,
      person.slug,
      `Trakt de ${person.name}`,
      episodes,
    )
    return { new: merged.added, rated: merged.rated, unresolved }
  })

/** Imports a Pessoa's Trakt Raw Export (`importar --trakt`): keeps the
 * ZIP and reloads her Trakt Fatos from all her exports. */
export const importTrakt = (
  input: TraktImportInput,
): Effect.Effect<
  TraktImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    // Read first: a file that does not read is refused before it is kept.
    const file = yield* readExport(input.original, input.content)
    const joining = yield* titlesToJoin(imdbIdsOf(file.rows, file.shows))
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import trakt ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* requireImportTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* traktFactCounts(db, person.slug)
          const showsBefore = yield* traktShowCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          yield* joinTitles(db, joining)
          // Kept before loading, so the Fatos are those a rebuild gives:
          // the same file imported again stays where it was recorded.
          const kept = yield* storeImport(
            person,
            TRAKT_KIND,
            input.original,
            input.content,
            'zip',
          )
          const report = yield* loadPersonTrakt(
            db,
            kept.person,
            yield* personTraktRows(kept.person),
            input.reportFile ? file : undefined,
          )
          const episodes = yield* mergeTraktEpisodes(
            db,
            kept.person,
            yield* attempt(() => readTraktTv(input.content).episodes),
          )
          const after = yield* traktFactCounts(db, person.slug)
          const showsAfter = yield* traktShowCounts(db, person.slug)
          return {
            ...report,
            ...showFactChanges(showsAfter, showsBefore),
            episodes,
            person: person.slug,
            file: kept.file,
            newFile: kept.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, TRAKT_KIND, taste),
            newFacts: filmFactDifference(after, before),
            attributions: [TRAKT_ATTRIBUTION],
          }
        }),
    )
  })

// A Pessoa's Trakt read by the API (#269): her own account through the connection the app keeps (OAuth with PKCE,
// #279), or any public profile by its username with the client id alone. The lists come in the shape of the Raw
// Export's JSONs, so they are kept in filmes-dados as one snapshot (`imports/<slug>/trakt-api-<sha>.json`) and load
// as the ZIPs do (`trakt.ts`): the Fatos keep their `trakt:` ids, and the same play imported from a ZIP and from
// the API is one Fato. Each snapshot holds the whole profile, so a new one replaces the one before.
//
// The Séries de TV come too (#515): the show Notas and watchlist load as the ZIP's, and the episodes go into her
// episode history (#513), so an episode seen in a ZIP and by the API is one Fato. A list of the shows that fails is
// a warning: the films still load, and the snapshot keeps that list from the one before.
//
// It runs from the import page ("Sincronizar agora", or a username) and when a new Session opens, for each Presente
// with a connection or a username (`syncAttendeesTrakt`).

/** A Trakt username as its profile's address has it. */
const TRAKT_USER = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

/** The original name a snapshot of the connected account records. */
const CONNECTED = 'conta conectada'

/** The public username her latest snapshot read, or null (none, or her
 * connected account). */
export const linkedTraktUser = (person: Person): string | null => {
  const latest = person.imports
    .filter(isMapping)
    .filter((record) => record.get('kind') === TRAKT_API_KIND)
    .at(-1)
  const original =
    latest === undefined ? '' : pyStrValue(latest.get('original') ?? null)
  return original.startsWith('@') ? original.slice(1) : null
}

export interface TraktSyncInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** A public username to read; without it, her connected account, or the
   * username she was linked to before. */
  readonly user?: string | undefined
  /** Who asked: the commit's author. */
  readonly author: Author
}

export interface TraktSync extends TraktReport {
  readonly person: string
  /** `me` (her connected account) or the username read. */
  readonly user: string
  /** The kept snapshot, relative to filmes-dados. */
  readonly file: string
  /** False when the profile had not changed since the last read. */
  readonly newFile: boolean
  readonly facts: TraktFactCounts
  readonly newFacts: TraktFactCounts
  /** The same for the Séries de TV (#515). */
  readonly showFacts: TraktShowCounts
  readonly newShowFacts: TraktShowCounts
  readonly episodes: TraktEpisodesImported
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly attributions: readonly Attribution[]
  /** Trakt refused her grant: read by her username, she must reconnect. */
  readonly revoked?: true
  /** A list of her shows did not answer: they stay as they were. */
  readonly showsMissing?: true
  /** A list did not come whole: something of it may lack here (#4779). */
  readonly partial?: true
  /** Her reconnection, or the shows or the rest of a list that did not come. */
  readonly warnings?: readonly string[]
}

type Token = string | null | typeof TRAKT_REVOKED

/** Her connection's token: null when she has none or it failed, or
 * `TRAKT_REVOKED` when Trakt refused to refresh it. The app drops a refused
 * grant, so the next ask finds her not connected: ask once per read. */
const tokenOf = (connection: TraktConnection, person: string) =>
  awaitingToken(
    Effect.tryPromise({
      try: (signal): Promise<Token> => connection.accessToken(person, signal),
      catch: () => null,
    }),
  ).pipe(Effect.orElseSucceed((): Token => null))

/** The snapshot with the day of her first one (`since`), which goes with the older files: the Feed tells what the first
 * read brought from what came later (#2960). */
const keepingSince = (record: YamlValue, first: YamlMapping | undefined) => {
  if (!isMapping(record) || record.get('kind') !== TRAKT_API_KIND) return record
  const since = first?.get('since') ?? first?.get('date')
  return since === undefined ? record : new Map(record).set('since', since)
}

/** The Pessoa without her snapshots older than `kept`, their files gone. */
const dropOlderSnapshots = (person: Person, kept: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const old = person.imports
      .filter(isMapping)
      .filter(
        (record) =>
          record.get('kind') === TRAKT_API_KIND &&
          pyStrValue(record.get('file') ?? null) !== kept,
      )
    if (old.length === 0) return person
    const updated: Person = {
      ...person,
      imports: person.imports
        .filter((record) => !old.includes(record as never))
        .map((record) => keepingSince(record, old[0])),
    }
    yield* savePerson(updated)
    for (const record of old)
      yield* store.remove(pyStrValue(record.get('file') ?? null))
    return updated
  })

/** What she is told when a list of her shows did not answer (#515). */
const showsFailedWarning = (name: string, reason: string) =>
  `As séries do Trakt de ${name} não vieram (o Trakt não respondeu: ${reason}); ficou o que já estava.`

/** What she is told when a list did not come whole (#4779). */
const cutWarning = (name: string) =>
  `O Trakt não deu a lista inteira de ${name}: entrou o que veio, e pode faltar algo.`

/** What an item of a list is about: a new Nota of a film takes the place of
 * the old one, and each play is one by itself. */
const aboutOf = (list: string, item: unknown) => {
  const play = field(item, 'id')
  if (/history$/i.test(list) && play !== undefined) return JSON.stringify(play)
  const titles = ['movie', 'show', 'season', 'episode'].map((kind) =>
    field(field(item, kind), 'ids'),
  )
  return JSON.stringify(
    /history$/i.test(list) ? [titles, field(item, 'watched_at')] : titles,
  )
}

/** A list that did not come whole, with what the last read had besides: what
 * it lacks may still be there. */
const withEarlier = (
  list: string,
  items: ReadonlyArray<unknown>,
  before: unknown,
) => {
  if (!Array.isArray(before)) return items
  const has = new Set(items.map((item) => aboutOf(list, item)))
  return [...items, ...before.filter((item) => !has.has(aboutOf(list, item)))]
}

/** The lists of her latest snapshot, or none. */
const latestSnapshot = (person: Person) =>
  Effect.map(
    storedImports(person, TRAKT_API_KIND, (path, content) =>
      attempt(() => snapshotLists(path, content)),
    ),
    (all) => all.at(-1) ?? {},
  )

type TraktRead = {
  readonly user: string | undefined
  readonly token: string | null
  readonly author: Author
  /** Why she cannot be read, when nothing links her. */
  readonly unlinked?: string
  /** Whether what the Catálogo lacks joins it now; a new Session does not
   * wait for it. */
  readonly join?: true
}

/** The titles of her profile that join the Catálogo with it. */
const joiningSnapshot = Effect.fnUntraced(function* (content: Uint8Array) {
  const lists = yield* attempt(() => snapshotLists('trakt.json', content))
  const films = yield* readTraktSnapshot('trakt.json', lists)
  const { shows } = yield* readTraktSnapshotTv(lists)
  return yield* titlesToJoin(imdbIdsOf(films, shows))
})

type SyncError = EngineError | SqliteError | GitError

/** Reads her Trakt by `user`, or with `token`, or by the username she was
 * linked to, and keeps it. What the log says of a failure is its kind. */
const readTrakt = (
  connection: TraktConnection,
  person: Person,
  input: TraktRead,
) =>
  Effect.gen(function* () {
    const { user, lists } = yield* fetchTraktLists(connection, person, input)
    yield* Effect.yieldNow
    // What she would have, as of now: the limit and the Catálogo look at it.
    const now = yield* resolvePerson(person.slug)
    const content = snapshotOf(user, lists, yield* latestSnapshot(now))
    yield* Effect.yieldNow
    if (user === 'me') yield* guardSnapshot(now, content, input.author)
    const joining = input.join ? yield* joiningSnapshot(content) : []
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `sync trakt ${person.slug}: ${user}`,
        // Most reads bring nothing new, and load the same Fatos again. A
        // title that joins the Catálogo is a change.
        mayChangeNothing: joining.length === 0,
      },
      // She may have saved something while the pages came: her file is read
      // again here, never the one from before them (#4779).
      (db) =>
        Effect.andThen(joinTitles(db, joining), () =>
          storeTraktLists(db, person.slug, user, lists),
        ),
    )
  }).pipe(
    Effect.tapError((error: SyncError) =>
      Effect.logWarning(
        'Trakt read not kept',
        error instanceof EngineError
          ? { code: error.code, reason: error.reason }
          : error._tag,
      ),
    ),
  )

/** One read of her account, or of a username, goes at a time (#4779). */
const readKey = (person: Person, { user, token }: TraktRead) =>
  `trakt:${person.slug}:${user ?? (token === null ? 'linked' : 'me')}`

/** Her read, or the one of it going on. */
const oneRead = (
  connection: TraktConnection,
  person: Person,
  input: TraktRead,
) => oneAtOnce(readKey(person, input), readTrakt(connection, person, input))

/** Whether the lists are of the account `earlier` was read from. Every
 * connected account is `me`, so there it takes a play in both: Trakt numbers
 * each play once, over all accounts. */
const isSameAccount = (
  user: string,
  { history, shows }: TraktLists,
  earlier: Record<string, unknown>,
) => {
  if (earlier['user'] !== user) return false
  if (user !== 'me') return true
  const had = new Set<unknown>(
    [...list(earlier['history']), ...list(earlier['episodeHistory'])]
      .map((item) => field(item, 'id'))
      .filter((id) => id !== undefined),
  )
  return [...history, ...(shows.episodeHistory ?? [])].some((item) =>
    had.has(field(item, 'id')),
  )
}

/** The snapshot of a read, with what `earlier` had of a list that did not
 * come, or that came in part from the same account. */
const snapshotOf = (
  user: string,
  lists: TraktLists,
  earlier: Record<string, unknown>,
) => {
  const { shows, cut, history, ratings, watchlist } = lists
  const same = cut.length > 0 && isSameAccount(user, lists, earlier)
  const whole = (key: TraktList, items: ReadonlyArray<unknown>) =>
    same && cut.includes(key) ? withEarlier(key, items, earlier[key]) : items
  const kept = Object.fromEntries(
    TRAKT_SHOW_LISTS.flatMap((key) => {
      const came = shows[key]
      const list = came === undefined ? earlier[key] : whole(key, came)
      return Array.isArray(list) ? [[key, list]] : []
    }),
  )
  return Buffer.from(
    `${JSON.stringify({
      user,
      history: whole('history', history),
      ratings: whole('ratings', ratings),
      watchlist: whole('watchlist', watchlist),
      ...kept,
    })}\n`,
  )
}

/** The episode ratings her ZIPs and her last read, `snapshot`, gave. */
const earlierRatings = Effect.fnUntraced(function* (
  person: Person,
  snapshot: Record<string, unknown>,
) {
  const zips = yield* storedImports(person, TRAKT_KIND, (_path, content) =>
    attempt(() => readTraktTv(content).episodes),
  )
  const read = yield* keptTv(snapshot['episodeRatings'], 'rated_at')
  const days = person.imports
    .filter(isMapping)
    .filter((record) =>
      [TRAKT_KIND, TRAKT_API_KIND].includes(
        pyStrValue(record.get('kind') ?? null),
      ),
    )
    .map((record) => pyStrValue(record.get('date') ?? null))
  return {
    at: Map.groupBy(
      [...zips.flat(), ...read.episodes].filter(
        ({ rating }) => rating !== null,
      ),
      placeKey,
    ),
    day: days.sort().at(-1) ?? '',
  } satisfies EarlierRatings
})

/** Keeps the lists as her snapshot and loads the Fatos of her file. */
const loadTraktLists = Effect.fnUntraced(function* (
  db: Connection,
  person: Person,
  user: string,
  lists: TraktLists,
) {
  const snapshot = yield* latestSnapshot(person)
  yield* Effect.yieldNow
  const content = snapshotOf(user, lists, snapshot)
  yield* Effect.yieldNow
  const earlier = yield* earlierRatings(person, snapshot)
  const kept = yield* storeImport(
    person,
    TRAKT_API_KIND,
    user === 'me' ? CONNECTED : `@${user}`,
    content,
    'json',
  )
  // The same lists again are no write: the prepared Sessão stays good.
  if (user === 'me' && kept.new) yield* noteSnapshot(person.slug)
  const current = yield* dropOlderSnapshots(kept.person, kept.file)
  const rows = yield* personTraktRows(current)
  const report = yield* loadPersonTrakt(db, current, rows)
  const episodes = yield* mergeTraktEpisodes(
    db,
    current,
    rows.episodes,
    earlier,
  )
  return { ...report, file: kept.file, newFile: kept.new, episodes }
})

const storeTraktLists = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  user: string,
  lists: TraktLists,
) {
  yield* requireImportTables(db)
  const person = yield* resolvePerson(slug)
  const before = yield* traktFactCounts(db, slug)
  const showsBefore = yield* traktShowCounts(db, slug)
  const taste = yield* tasteSnapshot(db, slug)
  const loaded = yield* loadTraktLists(db, person, user, lists)
  const after = yield* traktFactCounts(db, slug)
  const showsAfter = yield* traktShowCounts(db, slug)
  const { showsFailed, cut } = lists
  const warnings = [
    ...(showsFailed === null
      ? []
      : [showsFailedWarning(person.name, showsFailed)]),
    ...(cut.length === 0 ? [] : [cutWarning(person.name)]),
  ]
  const done: TraktSync = {
    ...loaded,
    person: slug,
    user,
    facts: after,
    changes: yield* tasteChange(db, slug, TRAKT_KIND, taste),
    newFacts: filmFactDifference(after, before),
    ...showFactChanges(showsAfter, showsBefore),
    attributions: [TRAKT_ATTRIBUTION],
    ...(showsFailed !== null && { showsMissing: true as const }),
    ...(cut.length > 0 && { partial: true as const }),
    ...(warnings.length > 0 && { warnings }),
  }
  return done
})

const fetchTraktLists = Effect.fnUntraced(function* (
  connection: TraktConnection,
  person: Person,
  input: TraktRead,
) {
  const { token } = input
  const user = input.user ?? (token !== null ? 'me' : linkedTraktUser(person))
  if (user === null)
    return yield* engineError(
      'invalid_usage',
      input.unlinked ??
        `${person.name} não conectou o Trakt nem tem um usuário do Trakt`,
      'trakt_not_linked',
    )
  if (user !== 'me' && !TRAKT_USER.test(user))
    return yield* engineError(
      'invalid_usage',
      `${JSON.stringify(user)} não é um usuário do Trakt`,
      'trakt_user_missing',
    )
  const lists = yield* readTraktLists(user, connection.clientId, token).pipe(
    Effect.tapErrorTag('SourceFailure', (failure) =>
      logServiceFailure('trakt', 'read', failure),
    ),
    Effect.catchTag('SourceFailure', (failure) =>
      Effect.fail(
        engineError(
          'source_unavailable',
          `o Trakt não respondeu (${failure.reason})`,
        ),
      ),
    ),
  )
  if (lists === 'missing')
    return yield* engineError(
      'invalid_usage',
      `o Trakt não tem o usuário ${user}`,
      'trakt_user_missing',
    )
  if (lists === 'private')
    return yield* engineError(
      'source_unavailable',
      `o perfil ${user} do Trakt é privado`,
      'trakt_private',
    )
  return { user, lists }
})

/** Reads the Pessoa's Trakt and keeps it (`sincronizar agora`). */
export const syncTrakt = (
  input: TraktSyncInput,
): Effect.Effect<
  TraktSync,
  EngineError | SqliteError | GitError,
  | AnimeMapStore
  | Environment
  | Sqlite
  | Run
  | Tmdb
  | DataStore
  | Transport
  | BackgroundReads
> =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (connection === null)
      return yield* engineError(
        'source_unavailable',
        'o Trakt não está configurado neste servidor (FILMES_TRAKT_CLIENT_ID)',
        'trakt_off',
      )
    const person = yield* resolvePerson(input.person)
    const typed = input.user?.trim().replace(/^@/, '') || undefined
    const token =
      typed === undefined ? yield* tokenOf(connection, person.slug) : null
    if (token !== TRAKT_REVOKED)
      return yield* oneRead(connection, person, {
        user: typed,
        token,
        author: input.author,
        join: true,
      })
    // Refused: her username, if she has one, and a warning; without one,
    // the refusal says it.
    const warning = traktRevokedWarning(person.name)
    const read = yield* oneRead(connection, person, {
      user: undefined,
      token: null,
      author: input.author,
      unlinked: warning,
      join: true,
    })
    return {
      ...read,
      revoked: true,
      warnings: [warning, ...(read.warnings ?? [])],
    }
  })

const SESSION_WARNING = (name: string) =>
  `Não deu para atualizar o Trakt de ${name}; a Sessão usa o que já estava.`

const LATE_WARNING = (name: string) =>
  `O Trakt de ${name} ainda está sendo lido; esta Sessão usa o que já estava.`

/** How long a new Session waits for each Presente's Trakt. A longer read goes
 * on by itself, and what it brings is there for the next one (#4779). */
export const TraktWait = Context.Reference<Duration.Input>(
  '@filmes/engine/imports/TraktWait',
  { defaultValue: () => '20 seconds' },
)

/** Before a new Session (#269): reads the Trakt of each Presente who
 * connected hers or has a username, so what she watched yesterday is a
 * Já visto today. A failure is a warning, never a failed Session; a server
 * without Trakt does nothing. */
export const syncAttendeesTrakt = (
  attendees: ReadonlyArray<string>,
  author: Author,
): Effect.Effect<
  string[],
  never,
  | AnimeMapStore
  | Environment
  | Sqlite
  | Run
  | Tmdb
  | DataStore
  | Transport
  | BackgroundReads
> =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (connection === null) return []
    const wait = yield* TraktWait
    const warnings: string[] = []
    for (const name of attendees) {
      const person = yield* Effect.option(resolvePerson(name))
      if (Option.isNone(person)) continue
      const token = yield* tokenOf(connection, person.value.slug)
      if (token === TRAKT_REVOKED)
        warnings.push(traktRevokedWarning(person.value.name))
      const bearer = token === TRAKT_REVOKED ? null : token
      if (bearer === null && linkedTraktUser(person.value) === null) continue
      const read = { user: undefined, token: bearer, author }
      const synced = yield* askingSource(
        (yield* BackgroundReads).waitUpTo(
          readKey(person.value, read),
          wait,
          withEnd(apartFromOpening(readTrakt(connection, person.value, read))),
        ),
      )
      if (synced === 'late') warnings.push(LATE_WARNING(person.value.name))
      else if (synced === undefined || Exit.isFailure(synced.value))
        warnings.push(SESSION_WARNING(person.value.name))
      else warnings.push(...(synced.value.value.warnings ?? []))
    }
    return warnings
  })
