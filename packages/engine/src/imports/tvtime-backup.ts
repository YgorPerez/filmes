import { pyStrip, casefold, isalnum } from '../compat/text.ts'
import { csvRow } from '../export/csv.ts'
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import {
  CsvDictReader,
  CsvError,
  invalid,
  type CsvRow,
  TCONST,
} from './ratings.ts'
import { Zip, ZipError, zipStored } from './zip.ts'
import type { LetterboxdRow } from './backups.ts'

// What both readers of a TV Time backup share (#300, #517): the members they open, the ZIP and its errors, and how
// they read a day, a CSV and a JSON list. `tvtime-backup.ts` reads the films, `tvtime-shows-backup.ts` the Séries
// de TV and their episodes.

/** The GDPR export's films (and, in old exports, episodes with no show id,
 * which the import does not read). */
const RECORDS = 'tracking-prod-records.csv'
/** The GDPR export's episodes and followed shows, by TheTVDB ids. */
const RECORDS_V2 = 'tracking-prod-records-v2.csv'
const RATINGS = /^ratings-[a-z0-9-]*votes\.csv$/
const MOVIES = 'movies.json'
const SHOWS = 'shows.json'

const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/

const baseName = (path: string): string => path.split('/').at(-1) ?? path

/** A calendar day written as `YYYY-MM-DD`. */
const isDay = (text: string): boolean => {
  if (!DAY.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
  )
}

/** The day a timestamp starts with (`2025-03-08 21:00:00`,
 * `2025-03-08T21:00:00Z`); null when it does not. */
const dayOf = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const day = pyStrip(value).slice(0, 10)
  return isDay(day) ? day : null
}

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined

const csvText = (zip: Zip, path: string, name: string): string => {
  const decoded = pyDecodeUtf8(zip.read(path), true)
  if (decoded.error !== undefined)
    throw invalid(`${name}: ${baseName(path)} não está em UTF-8`)
  return decoded.text
}

/** A JSON member that must be a list; `what` names its items. */
const jsonList = (
  zip: Zip,
  path: string,
  name: string,
  what: string,
): unknown[] => {
  let entries: unknown
  try {
    entries = JSON.parse(csvText(zip, path, name))
  } catch (error) {
    if (error instanceof SyntaxError)
      throw invalid(`${name}: ${baseName(path)} não é um JSON válido`)
    throw error
  }
  if (!Array.isArray(entries))
    throw invalid(`${name}: ${baseName(path)} não é uma lista de ${what}`)
  return entries
}

type BackupMembers =
  | {
      readonly kind: 'gdpr'
      readonly records: string | undefined
      readonly v2: string | undefined
      readonly ratings: string[]
    }
  | {
      readonly kind: 'liberator'
      readonly movies: string | undefined
      readonly shows: string | undefined
    }

/** The members the readers open, in the ZIP's order; null when it has
 * neither backup. The GDPR export wins over a stray `movies.json`. */
const backupMembers = (zip: Zip): BackupMembers | null => {
  const names = zip.names().filter((path) => !path.endsWith('/'))
  const named = (member: string) =>
    names.find((path) => baseName(path) === member)
  const records = named(RECORDS)
  const v2 = named(RECORDS_V2)
  if (records !== undefined || v2 !== undefined)
    return {
      kind: 'gdpr',
      records,
      v2,
      ratings: names.filter((path) => RATINGS.test(baseName(path))),
    }
  const movies = named(MOVIES)
  const shows = named(SHOWS)
  return movies === undefined && shows === undefined
    ? null
    : { kind: 'liberator', movies, shows }
}

/** Whether a ZIP's names are a TV Time backup's: the import page's one file
 * field takes it too (#163). */
export const isTvTimeBackup = (names: readonly string[]): boolean =>
  names.some((path) =>
    [RECORDS, RECORDS_V2, MOVIES, SHOWS].includes(baseName(path)),
  )

/** Runs `f` on the ZIP, turning a bad ZIP or CSV into `invalid_file`. */
const withZip = <A>(
  name: string,
  content: Uint8Array,
  f: (zip: Zip) => A,
): A => {
  try {
    return f(new Zip(Buffer.from(content)))
  } catch (error) {
    if (error instanceof ZipError)
      throw invalid(
        error.kind === 'bad_zip'
          ? `${name}: não é um ZIP`
          : `${name}: ${error.message}`,
      )
    if (error instanceof CsvError) throw invalid(`${name}: ${error.message}`)
    throw error
  }
}

/** The members of a backup the ZIP has; throws when it has neither. */
const membersOf = (zip: Zip, name: string): BackupMembers => {
  const members = backupMembers(zip)
  if (members === null)
    throw invalid(
      `${name}: o ZIP não tem o ${RECORDS} do export do TV Time nem o ${MOVIES} do TV Time Liberator`,
    )
  return members
}

/** A CSV member with only `columns` and the rows `keep` takes. */
const keptCsv = (
  zip: Zip,
  path: string,
  name: string,
  columns: readonly string[],
  keep: (get: (column: string) => string) => boolean,
): Uint8Array => {
  const reader = new CsvDictReader(csvText(zip, path, name))
  let text = csvRow(columns)
  for (const { row } of reader.rows()) {
    const get = (column: string) => row.get(column) ?? ''
    if (keep((column) => pyStrip(get(column)))) text += csvRow(columns.map(get))
  }
  return Buffer.from(text, 'utf8')
}

/** A JSON member as the kept copy writes it. */
const jsonMember = (path: string, value: unknown) => ({
  name: path,
  content: Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8'),
})

/** `vote_key`'s levels (bad, ok, good, great, wow), as TV Time's rating set
 * numbers them, on the Notas' 1 to 5. */
const LEVELS: Readonly<Record<string, number>> = {
  '1': 1,
  '27': 2,
  '28': 3,
  '29': 4,
  '3': 5,
}

/** A `vote_key` on 1 to 5; undefined for another level. */
const voteLevel = (voteKey: string): number | undefined => {
  const level = /^stars_wording_scalev2-([0-9]+)$/.exec(pyStrip(voteKey))?.[1]
  return level === undefined ? undefined : LEVELS[level]
}

/** Reads a ratings file, checking its columns. */
const ratingsReader = (zip: Zip, path: string, name: string) => {
  const reader = new CsvDictReader(csvText(zip, path, name))
  const columns = new Set(reader.fieldnames ?? [])
  if (!columns.has('uuid') || !columns.has('vote_key'))
    throw invalid(`${name}: ${baseName(path)} sem as colunas uuid e vote_key`)
  return reader
}

// TV Time's own "export my data" (#796, research #508), from shortly before it closed: `tvtime-movies.csv`,
// `tvtime-series.csv` and `tvtime-series-episodes.csv`, or `tvtime-movies.json` and `tvtime-series.json` in the
// Liberator's shape, zipped or sent alone. Trakt reads it as `TvTimeExportParser`. It carries no rating.
//
// The import turns it into the Liberator's backup at the door (`movies.json`, `shows.json`), so reading, the kept
// copy and reloads are the Liberator's: films by `imdb_id`, shows by TheTVDB id (#517). The CSV row's `uuid` and
// `series_uuid` are not carried. When a ZIP has both serializations of the films, or of the shows, the CSVs win:
// they are the same data, and the series CSV has the day she followed a show.

const MOVIES_CSV = 'tvtime-movies.csv'
const SERIES_CSV = 'tvtime-series.csv'
const EPISODES_CSV = 'tvtime-series-episodes.csv'
const MOVIES_JSON = 'tvtime-movies.json'
const SERIES_JSON = 'tvtime-series.json'

/** The members of the app's export, and the columns each CSV needs. */
const CSV_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  [MOVIES_CSV]: ['tvdb_id', 'imdb_id', 'title', 'is_watched'],
  [SERIES_CSV]: ['tvdb_id', 'imdb_id', 'title', 'status'],
  [EPISODES_CSV]: ['series_tvdb_id', 'season', 'episode', 'is_watched'],
}
const APP_MEMBERS = [...Object.keys(CSV_COLUMNS), MOVIES_JSON, SERIES_JSON]

/** Whether a ZIP's names are the app export's. */
export const isAppExport = (names: readonly string[]): boolean =>
  names.some((path) => APP_MEMBERS.includes(baseName(path)))

const columnsOf = (text: string): Set<string> =>
  new Set(new CsvDictReader(text).fieldnames ?? [])

/** The CSV of the app export a header names; the episodes' first, since
 * it has the series' columns too. */
const csvMember = (columns: ReadonlySet<string>): string | undefined =>
  [EPISODES_CSV, MOVIES_CSV, SERIES_CSV].find((member) =>
    CSV_COLUMNS[member]?.every((column) => columns.has(column)),
  )

/** A list of TV Time's items, each named by `id.tvdb` or `id.imdb`: the
 * shows when one has `seasons`. */
const tvtimeAppExportJsonMember = (text: string): string | undefined => {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!Array.isArray(value)) return undefined
  const ids = value.map((entry) => field(entry, 'id'))
  if (!ids.some((id) => field(id, 'tvdb') !== undefined)) return undefined
  return value.some((entry) => field(entry, 'seasons') !== undefined)
    ? SERIES_JSON
    : MOVIES_JSON
}

/** The member of the app export a file sent alone is, by its content: a
 * CSV by its header, a JSON by its items. Undefined when it is neither. */
export const looseMember = (content: Uint8Array): string | undefined => {
  const decoded = pyDecodeUtf8(Buffer.from(content), true)
  if (decoded.error !== undefined) return undefined
  try {
    return (
      tvtimeAppExportJsonMember(decoded.text) ??
      csvMember(columnsOf(decoded.text))
    )
  } catch (error) {
    if (error instanceof CsvError) return undefined
    throw error
  }
}

// --- the CSVs as the Liberator's items ----------------------------------------

type Get = (column: string) => string

const rowsOf = (zip: Zip, path: string, name: string): Get[] => {
  const text = csvText(zip, path, name)
  const member = baseName(path)
  const columns = columnsOf(text)
  const missing = (CSV_COLUMNS[member] ?? []).filter((c) => !columns.has(c))
  if (missing.length > 0)
    throw invalid(`${name}: ${member} sem as colunas ${missing.join(', ')}`)
  return [...new CsvDictReader(text).rows()].map(
    ({ row }: { row: CsvRow }) =>
      (column) =>
        pyStrip(row.get(column) ?? ''),
  )
}

const number = (text: string): number | null =>
  /^[0-9]+$/.test(text) ? Number(text) : null

const ids = (tvdb: string, imdb: string) => ({
  tvdb: number(tvdb),
  imdb: imdb === '' ? '-1' : imdb,
})

const movie = (get: Get) => ({
  id: ids(get('tvdb_id'), get('imdb_id')),
  title: get('title'),
  ...(number(get('year')) !== null && { year: number(get('year')) }),
  created_at: get('created_at'),
  watched_at: get('watched_at') || null,
  is_watched: get('is_watched') === 'true',
})

interface Season {
  readonly number: number | null
  readonly episodes: unknown[]
}

interface Show {
  readonly id: { tvdb: number | null; imdb: string }
  title: string
  status?: string
  created_at?: string
  readonly seasons: Season[]
}

/** The shows of the series CSV, then those only its episodes name. */
const showsOf = (series: readonly Get[], episodes: readonly Get[]) => {
  const shows = new Map<string, Show>()
  for (const get of series)
    shows.set(get('tvdb_id'), {
      id: ids(get('tvdb_id'), get('imdb_id')),
      title: get('title'),
      status: get('status'),
      created_at: get('created_at'),
      seasons: [],
    })
  for (const get of episodes) {
    const key = get('series_tvdb_id')
    let show = shows.get(key)
    if (show === undefined) {
      show = {
        id: ids(key, get('series_imdb_id')),
        title: get('title'),
        seasons: [],
      }
      shows.set(key, show)
    }
    addEpisode(show, get)
  }
  return [...shows.values()]
}

const addEpisode = (show: Show, get: Get) => {
  const at = number(get('season'))
  let season = show.seasons.find((s) => s.number === at)
  if (season === undefined) {
    season = { number: at, episodes: [] }
    show.seasons.push(season)
  }
  season.episodes.push({
    id: { tvdb: number(get('tvdb_id')) },
    number: number(get('episode')),
    special: get('special') === 'true',
    is_watched: get('is_watched') === 'true',
    watched_at: get('watched_at') || null,
  })
}

// --- the backup ---------------------------------------------------------------

const json = (name: string, value: unknown) => ({
  name,
  content: Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8'),
})

/** The Liberator's members out of the app export's: the CSVs converted, or
 * the JSON as it came. */
const liberatorMembers = (zip: Zip, name: string) => {
  const named = (member: string) =>
    zip.names().find((path) => baseName(path) === member)
  const rows = (member: string) => {
    const path = named(member)
    return path === undefined ? [] : rowsOf(zip, path, name)
  }
  const out: { name: string; content: Uint8Array }[] = []
  const moviesJson = named(MOVIES_JSON)
  if (named(MOVIES_CSV) !== undefined)
    out.push(json(MOVIES, rows(MOVIES_CSV).map(movie)))
  else if (moviesJson !== undefined)
    out.push({ name: MOVIES, content: zip.read(moviesJson) })
  const seriesJson = named(SERIES_JSON)
  if (named(SERIES_CSV) !== undefined || named(EPISODES_CSV) !== undefined)
    out.push(json(SHOWS, showsOf(rows(SERIES_CSV), rows(EPISODES_CSV))))
  else if (seriesJson !== undefined)
    out.push({ name: SHOWS, content: zip.read(seriesJson) })
  return out
}

const zipOrNull = (content: Uint8Array): Zip | null => {
  try {
    return new Zip(Buffer.from(content))
  } catch (error) {
    if (error instanceof ZipError) return null
    throw error
  }
}

/** The app export as the Liberator's backup: a ZIP of it, or one of its
 * files sent alone. Null when `content` is not the app export, or when the
 * ZIP has the GDPR export's or the Liberator's members, which win. */
const appExportAsLiberator = (
  name: string,
  content: Uint8Array,
): Uint8Array | null => {
  const zip = zipOrNull(content)
  if (zip === null) {
    const member = looseMember(content)
    if (member === undefined) return null
    return appExportAsLiberator(name, zipStored([{ name: member, content }]))
  }
  const names = zip.names()
  if (!isAppExport(names) || isTvTimeBackup(names)) return null
  return zipStored(liberatorMembers(zip, name))
}

// The Séries de TV of a TV Time backup (#517, research #508). TV Time names a show and its episodes by TheTVDB ids,
// with the season and the number, and never rated a whole show:
//
// - The GDPR export: `tracking-prod-records-v2.csv`. The row's kind is the
//   prefix of `key` (`watch-episode-`, `rewatch-episode-`, `user-series-`;
//   `tracking-stats` is the account's totals). `s_id` is the show,
//   `s_no`/`ep_no`/`ep_id` the season, number and episode, which older
//   exports have only under `season_number`/`episode_number`/`episode_id`.
//   `created_at` is the watch. Episode ratings are the rows of the ratings
//   files with an `episode_id`, five levels doubled to 1 to 10. A
//   `user-series` row is on the watchlist when `is_for_later`, or followed,
//   not archived and with no episode watched.
// - The Liberator: `shows.json`, each show with `id.tvdb`, `id.imdb` (or
//   "-1"), `title`, `status`, `created_at` and `seasons[].episodes[]`, each
//   episode with its ids, `number`, `is_watched`, `watched_at` (null: no
//   day) and `rating` on 2 to 10. A show `not_started_yet` with no episode
//   watched is on the watchlist.
//
// The kept copy holds those rows and fields and the show's tconst the import resolved (`imdb`, a column of the v2
// CSV and a key of the show in `shows.json`), so a reload puts the show on the watchlist offline; `key`, `uuid` and
// `user_id`, the account's, stay out.

/** A show as the backup names it. */
export interface TvTimeShow {
  readonly tvdb: string | null
  /** The Liberator's IMDb id, unchecked. */
  readonly imdb: string | null
  /** The tconst the import resolved, in a kept copy. */
  readonly resolved: string | null
  readonly name: string | null
}

export interface TvTimeEpisode {
  readonly show: TvTimeShow
  readonly season: number | null
  readonly number: number | null
  /** The Liberator's IMDb id of the episode, unchecked. */
  readonly imdb: string | null
  /** The day she watched it; null when the backup has none. */
  readonly date: string | null
  /** 1 to 10. */
  readonly rating: number | null
}

/** A show on her watchlist, from the day she followed it. */
interface TvTimeListed {
  readonly show: TvTimeShow
  readonly date: string
}

export interface TvTimeShows {
  readonly episodes: readonly TvTimeEpisode[]
  readonly listed: readonly TvTimeListed[]
}

const NONE: TvTimeShows = { episodes: [], listed: [] }

const EPISODE_KINDS = new Set(['watch-episode', 'rewatch-episode'])
const FOLLOW = 'user-series'

const KEPT_V2_COLUMNS = [
  'kind',
  's_id',
  'imdb',
  'series_name',
  's_no',
  'ep_no',
  'ep_id',
  'is_special',
  'created_at',
  'followed_at',
  'is_for_later',
  'is_followed',
  'is_archived',
] as const

/** The ratings file's columns the kept copy holds, films' and episodes'. */
const KEPT_RATING_COLUMNS = ['uuid', 'episode_id', 'vote_key'] as const

const KEPT_SHOW_FIELDS = ['title', 'status', 'created_at'] as const
const KEPT_EPISODE_FIELDS = [
  'number',
  'special',
  'is_watched',
  'watched_at',
  'rating',
] as const

const tconstOr = (value: unknown): string | null =>
  typeof value === 'string' && TCONST.test(pyStrip(value))
    ? pyStrip(value)
    : null

const idText = (value: unknown): string | null => {
  const text =
    typeof value === 'number' && Number.isSafeInteger(value)
      ? String(value)
      : typeof value === 'string'
        ? pyStrip(value)
        : ''
  return /^[0-9]+$/.test(text) ? text : null
}

const count = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(pyStrip(value)) : value
  return typeof n === 'number' &&
    Number.isInteger(n) &&
    n >= 0 &&
    (typeof value !== 'string' || pyStrip(value) !== '')
    ? n
    : null
}

const truthy = (value: string) => value.toLowerCase() === 'true'

// --- the GDPR export ----------------------------------------------------------

/** A v2 row, raw or kept: the first non-empty of a column and its legacy
 * name. */
const v2Row = (get: (column: string) => string) => {
  const either = (a: string, b: string) => get(a) || get(b)
  const kind =
    get('kind') ||
    /^(watch-episode|rewatch-episode|user-series)-/.exec(get('key'))?.[1] ||
    ''
  return {
    kind,
    show: {
      tvdb: idText(get('s_id')),
      imdb: null,
      resolved: tconstOr(get('imdb')),
      name: get('series_name') || null,
    } satisfies TvTimeShow,
    season: either('s_no', 'season_number'),
    number: either('ep_no', 'episode_number'),
    episode: either('ep_id', 'episode_id'),
  }
}

/** The episode ratings of the ratings files, by TheTVDB episode id. */
const episodeRatings = (
  zip: Zip,
  paths: readonly string[],
  name: string,
): Map<string, number> => {
  const ratings = new Map<string, number>()
  for (const path of paths)
    for (const { row } of ratingsReader(zip, path, name).rows()) {
      const episode = pyStrip(row.get('episode_id') ?? '')
      const level = voteLevel(row.get('vote_key') ?? '')
      if (episode !== '' && level !== undefined) ratings.set(episode, level * 2)
    }
  return ratings
}

const v2Reader = (zip: Zip, path: string, name: string) => {
  const reader = new CsvDictReader(csvText(zip, path, name))
  const columns = new Set(reader.fieldnames ?? [])
  if (!columns.has('s_id') || !(columns.has('key') || columns.has('kind')))
    throw invalid(
      `${name}: ${path.split('/').at(-1)} sem as colunas key e s_id`,
    )
  return reader
}

const readGdprShows = (
  zip: Zip,
  v2: string,
  ratingFiles: readonly string[],
  name: string,
): TvTimeShows => {
  const ratings = episodeRatings(zip, ratingFiles, name)
  const episodes: TvTimeEpisode[] = []
  const follows: {
    show: TvTimeShow
    date: string | null
    later: boolean
    followed: boolean
  }[] = []
  for (const { row } of v2Reader(zip, v2, name).rows()) {
    const get = (column: string) => pyStrip(row.get(column) ?? '')
    const r = v2Row(get)
    if (EPISODE_KINDS.has(r.kind)) {
      const date = dayOf(get('created_at'))
      if (date === null) continue
      episodes.push({
        show: r.show,
        season: count(r.season),
        number: count(r.number),
        imdb: null,
        date,
        rating: ratings.get(r.episode) ?? null,
      })
    } else if (r.kind === FOLLOW)
      follows.push({
        show: r.show,
        date: dayOf(get('followed_at')) ?? dayOf(get('created_at')),
        later: truthy(get('is_for_later')),
        followed: truthy(get('is_followed')) && !truthy(get('is_archived')),
      })
  }
  const watched = new Set(episodes.map((e) => e.show.tvdb))
  // `is_for_later` puts it on the list even with an episode watched.
  const listed = follows.flatMap(({ show, date, later, followed }) =>
    date !== null && (later || (followed && !watched.has(show.tvdb)))
      ? [{ show, date }]
      : [],
  )
  return { episodes, listed }
}

/** The v2 rows the kept copy holds, with the show's resolved tconst. */
const keptV2 = (
  zip: Zip,
  path: string,
  name: string,
  resolved: ReadonlyMap<string, string>,
): Uint8Array => {
  let text = csvRow(KEPT_V2_COLUMNS)
  for (const { row } of v2Reader(zip, path, name).rows()) {
    const get = (column: string) => pyStrip(row.get(column) ?? '')
    const r = v2Row(get)
    if (!EPISODE_KINDS.has(r.kind) && r.kind !== FOLLOW) continue
    const values: Record<(typeof KEPT_V2_COLUMNS)[number], string> = {
      kind: r.kind,
      s_id: get('s_id'),
      imdb:
        (r.show.tvdb === null ? undefined : resolved.get(r.show.tvdb)) ?? '',
      series_name: get('series_name'),
      s_no: r.season,
      ep_no: r.number,
      ep_id: r.episode,
      is_special: get('is_special'),
      created_at: get('created_at'),
      followed_at: get('followed_at'),
      is_for_later: get('is_for_later'),
      is_followed: get('is_followed'),
      is_archived: get('is_archived'),
    }
    text += csvRow(KEPT_V2_COLUMNS.map((column) => values[column]))
  }
  return Buffer.from(text, 'utf8')
}

/** The episode ids of the v2 rows, for the ratings the kept copy holds. */
const v2Episodes = (zip: Zip, path: string, name: string): Set<string> => {
  const ids = new Set<string>()
  for (const { row } of v2Reader(zip, path, name).rows()) {
    const r = v2Row((column) => pyStrip(row.get(column) ?? ''))
    if (EPISODE_KINDS.has(r.kind) && r.episode !== '') ids.add(r.episode)
  }
  return ids
}

// --- the Liberator ------------------------------------------------------------

const libShow = (entry: unknown): TvTimeShow => {
  const title = field(entry, 'title')
  return {
    tvdb: idText(field(field(entry, 'id'), 'tvdb')),
    imdb: tconstOr(field(field(entry, 'id'), 'imdb')),
    resolved: tconstOr(field(entry, 'imdb')),
    name: typeof title === 'string' && pyStrip(title) !== '' ? title : null,
  }
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const libRating = (value: unknown): number | null =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= 10
    ? value
    : null

const readLiberatorShows = (
  zip: Zip,
  path: string,
  name: string,
): TvTimeShows => {
  const episodes: TvTimeEpisode[] = []
  const listed: TvTimeListed[] = []
  for (const entry of jsonList(zip, path, name, 'séries')) {
    const show = libShow(entry)
    if (show.tvdb === null && show.imdb === null && show.resolved === null)
      continue
    let watched = false
    for (const season of list(field(entry, 'seasons')))
      for (const episode of list(field(season, 'episodes'))) {
        if (field(episode, 'is_watched') !== true) continue
        watched = true
        episodes.push({
          show,
          season: count(field(season, 'number')),
          number: count(field(episode, 'number')),
          imdb: tconstOr(field(field(episode, 'id'), 'imdb')),
          date: dayOf(field(episode, 'watched_at')),
          rating: libRating(field(episode, 'rating')),
        })
      }
    const added = dayOf(field(entry, 'created_at'))
    if (!watched && field(entry, 'status') === 'not_started_yet' && added)
      listed.push({ show, date: added })
  }
  return { episodes, listed }
}

const pick = (value: unknown, keys: readonly string[]) =>
  Object.fromEntries(
    keys
      .filter((key) => field(value, key) !== undefined)
      .map((key) => [key, field(value, key)]),
  )

const tvtimeShowsBackupIds = (value: unknown) =>
  pick(field(value, 'id'), ['tvdb', 'imdb'])

/** The Liberator's shows with the fields the reader takes and the resolved
 * tconst; no `uuid`. */
const keptLiberatorShows = (
  zip: Zip,
  path: string,
  name: string,
  resolved: ReadonlyMap<string, string>,
) =>
  jsonMember(
    path,
    jsonList(zip, path, name, 'séries')
      .filter((entry) => typeof entry === 'object' && entry !== null)
      .map((entry) => {
        const tvdb = libShow(entry).tvdb
        const imdb = tvdb === null ? undefined : resolved.get(tvdb)
        return {
          ...(imdb !== undefined && { imdb }),
          id: tvtimeShowsBackupIds(entry),
          ...pick(entry, KEPT_SHOW_FIELDS),
          seasons: list(field(entry, 'seasons')).map((season) => ({
            ...pick(season, ['number']),
            episodes: list(field(season, 'episodes')).map((episode) => ({
              id: tvtimeShowsBackupIds(episode),
              ...pick(episode, KEPT_EPISODE_FIELDS),
            })),
          })),
        }
      }),
  )

// --- the backup ---------------------------------------------------------------

type ShowMembers =
  | {
      readonly kind: 'gdpr'
      readonly v2: string | undefined
      readonly ratings: readonly string[]
    }
  | { readonly kind: 'liberator'; readonly shows: string | undefined }

/** The backup's shows: its episodes and the shows on her watchlist. */
const readShows = (
  zip: Zip,
  members: ShowMembers,
  name: string,
): TvTimeShows => {
  if (members.kind === 'gdpr')
    return members.v2 === undefined
      ? NONE
      : readGdprShows(zip, members.v2, members.ratings, name)
  return members.shows === undefined
    ? NONE
    : readLiberatorShows(zip, members.shows, name)
}

/** The kept members of the shows: the v2 rows, or `shows.json`. */
const keptShowMembers = (
  zip: Zip,
  members: ShowMembers,
  name: string,
  resolved: ReadonlyMap<string, string>,
) => {
  if (members.kind === 'gdpr')
    return members.v2 === undefined
      ? []
      : [{ name: members.v2, content: keptV2(zip, members.v2, name, resolved) }]
  return members.shows === undefined
    ? []
    : [keptLiberatorShows(zip, members.shows, name, resolved)]
}

/** A ratings file kept with the films' rows `films` has and the episodes'
 * the v2 rows have. */
const keptRatings = (
  zip: Zip,
  path: string,
  name: string,
  films: ReadonlySet<string>,
  v2: string | undefined,
): Uint8Array => {
  const episodes = v2 === undefined ? new Set() : v2Episodes(zip, v2, name)
  return keptCsv(zip, path, name, KEPT_RATING_COLUMNS, (get) =>
    get('episode_id') === ''
      ? films.has(get('uuid'))
      : episodes.has(get('episode_id')),
  )
}

// The backups former TV Time users kept (#300; TV Time shut down on 2026-07-15, research #288). Two circulate, and
// either is a ZIP:
//
// - The GDPR export (`gdpr-data.zip`, its CSVs at the top or in one
//   folder). Films are the `entity_type=movie` rows of
//   `tracking-prod-records.csv`: `type` is watch, rewatch or towatch,
//   `alpha_range_key` is `watch-alpha-<English slug>`, `release_date` is
//   `0001-01-01` when unknown, `watch_date_range_key` is
//   `watch-date-<epoch>`. No film id at all. Ratings are in
//   `ratings-live-votes.csv` (or `ratings-v2-prod-votes.csv`), joined by
//   `uuid`, with five levels in `vote_key`.
// - The TV Time Liberator export (`tv-time-export.zip`, third-party):
//   `movies.json`, each film with `id.imdb` (or "-1"), `rating` on 1 to 10
//   (the five levels doubled), `watched_at`, `created_at` and `is_watched`.
//
// Only those files, and the shows' (`tvtime-shows-backup.ts`, #517), are opened. The GDPR export also holds the
// account's credentials (`access_token.csv`, `auth-prod-login.csv`) and emotions with the ratings' very header
// (`emotions-live-votes.csv`); the import keeps a copy with the film and show files alone, and of them only the
// rows and the columns the readers take: no `user_id` (`keptTvTimeBackup`).
//
// A film becomes rows of the Letterboxd import's shape, which its loader takes: a GDPR film goes through the same
// resolution chain and queue, by title and year; a Liberator film names its tconst (`imdb`). Each watch is a diary
// row (a Já visto that day), the rating rides on the latest one, and towatch (or `is_watched: false`) is the
// watchlist. A Série de TV on her watchlist becomes a row naming the tconst the kept copy holds.

/** The kind of a Pessoa's `imports:` records, and the start of the
 * `fato_id` of the Fatos they give. */
export const TVTIME_KIND = 'tvtime'

/** Opens the Fonte: "TV Time de <Pessoa's name>". */
const ORIGIN = 'TV Time'

const RECORD_COLUMNS = [
  'uuid',
  'type',
  'entity_type',
  'alpha_range_key',
  'release_date',
  'created_at',
  'watch_date_range_key',
] as const

/** The columns the kept copy holds: the required ones and the localized
 * title the reader prefers. */
const KEPT_RECORD_COLUMNS = [...RECORD_COLUMNS, 'movie_name'] as const

/** The fields of a Liberator film the reader takes. */
const KEPT_MOVIE_FIELDS = [
  'title',
  'year',
  'created_at',
  'watched_at',
  'is_watched',
  'rating',
] as const

/** `watch-date-<epoch>`, in seconds (or milliseconds), as a UTC day. */
const epochDay = (key: string): string | null => {
  const digits = /^watch-date-([0-9]+)$/.exec(pyStrip(key))?.[1]
  if (digits === undefined) return null
  const epoch = Number(digits)
  const date = new Date(epoch < 1e11 ? epoch * 1000 : epoch)
  return Number.isNaN(date.getTime()) ? null : dayOf(date.toISOString())
}

/** A title without case, accents or punctuation, as the resolution
 * compares them. */
const titleKey = (title: string): string =>
  Array.from(casefold(title).normalize('NFKD'))
    .filter((char) => isalnum(char))
    .join('')

/** The film's name for the resolution: TV Time's own when it is the
 * English slug's (the slug only drops case and punctuation); otherwise,
 * as for a title localized to Korean, the slug's words. */
const filmName = (alphaKey: string, localized: string): string => {
  const slug = pyStrip(alphaKey).replace(/^[a-z]+-alpha-/, '')
  const words = slug.split('-').filter(Boolean).join(' ')
  if (words === '') return localized
  return localized !== '' && titleKey(localized) === titleKey(words)
    ? localized
    : words
}

/** The year `release_date` starts with; null for TV Time's `0001-01-01`. */
const releaseYear = (value: string): number | null => {
  const year = Number(/^([0-9]{4})-/.exec(pyStrip(value))?.[1])
  return Number.isInteger(year) && year >= 1870 ? year : null
}

/** One watch: its day, whether the backup gave the watch date (not the day
 * the entry was created), and whether it was a rewatch (#609). */
interface Viewing {
  readonly day: string
  readonly dated: boolean
  readonly rewatch: boolean
}

interface Watch {
  readonly name: string
  readonly year: number | null
  readonly imdb: string | null
  /** The days she watched it, in the file's order. */
  readonly watched: Viewing[]
  /** The day she put it on the list, when she did. */
  listed: string | null
  /** On the Notas' 1 to 5. */
  rating: number | null
}

const tvtimeBackupRowsOf = (films: Iterable<Watch>): LetterboxdRow[] =>
  [...films].flatMap((film) => {
    const base = {
      name: film.name,
      year: film.year,
      review: null,
      tags: [],
      tmdb: null,
      origin: ORIGIN,
      factKind: TVTIME_KIND,
      imdb: film.imdb,
    } as const
    const latest = film.watched.reduce<string | null>(
      (last, { day }) => (last === null || day > last ? day : last),
      null,
    )
    const rows: LetterboxdRow[] = film.watched.map(
      ({ day, dated, rewatch }) => ({
        ...base,
        file: 'diary',
        date: day,
        watchedOn: dated ? day : null,
        rewatch,
        rating: day === latest ? film.rating : null,
      }),
    )
    if (film.listed !== null)
      rows.push({
        ...base,
        file: 'watchlist',
        date: film.listed,
        watchedOn: null,
        rating: null,
      })
    return rows
  })

/** The film ratings of the GDPR export's ratings files, by `uuid`. */
const gdprRatings = (
  zip: Zip,
  paths: readonly string[],
  name: string,
): Map<string, number> => {
  const ratings = new Map<string, number>()
  for (const path of paths)
    for (const { row } of ratingsReader(zip, path, name).rows()) {
      if (pyStrip(row.get('episode_id') ?? '') !== '') continue
      const uuid = pyStrip(row.get('uuid') ?? '')
      const rating = voteLevel(row.get('vote_key') ?? '')
      if (uuid !== '' && rating !== undefined) ratings.set(uuid, rating)
    }
  return ratings
}

const readGdpr = (
  zip: Zip,
  records: string,
  ratingFiles: readonly string[],
  name: string,
): LetterboxdRow[] => {
  const reader = new CsvDictReader(csvText(zip, records, name))
  const columns = new Set(reader.fieldnames ?? [])
  if (RECORD_COLUMNS.some((column) => !columns.has(column)))
    throw invalid(
      `${name}: ${RECORDS} sem as colunas ${RECORD_COLUMNS.slice(0, -1).join(', ')} e ${RECORD_COLUMNS.at(-1)}`,
    )
  const films = new Map<string, Watch>()
  for (const { row } of reader.rows()) {
    const get = (column: string) => pyStrip(row.get(column) ?? '')
    const type = get('type')
    if (get('entity_type') !== 'movie') continue
    if (type !== 'watch' && type !== 'rewatch' && type !== 'towatch') continue
    const uuid = get('uuid')
    const title = filmName(get('alpha_range_key'), get('movie_name'))
    const watchedOn = epochDay(get('watch_date_range_key'))
    const day = watchedOn ?? dayOf(get('created_at'))
    if (uuid === '' || title === '' || day === null) continue
    let film = films.get(uuid)
    if (film === undefined) {
      film = {
        name: title,
        year: releaseYear(get('release_date')),
        imdb: null,
        watched: [],
        listed: null,
        rating: null,
      }
      films.set(uuid, film)
    }
    if (type === 'towatch') film.listed = day
    else
      film.watched.push({
        day,
        dated: watchedOn !== null,
        rewatch: type === 'rewatch',
      })
  }
  for (const [uuid, rating] of gdprRatings(zip, ratingFiles, name)) {
    const film = films.get(uuid)
    if (film !== undefined) film.rating = rating
  }
  return tvtimeBackupRowsOf(films.values())
}

const readLiberator = (
  zip: Zip,
  movies: string,
  name: string,
): LetterboxdRow[] => {
  const films: Watch[] = []
  for (const entry of jsonList(zip, movies, name, 'filmes')) {
    const imdb = field(field(entry, 'id'), 'imdb')
    const title = field(entry, 'title')
    const added = dayOf(field(entry, 'created_at'))
    const rating = field(entry, 'rating')
    const year = field(entry, 'year')
    const film: Watch = {
      name: typeof title === 'string' ? pyStrip(title) : '',
      // The app export's (#796); the Liberator has none.
      year: typeof year === 'number' ? releaseYear(`${year}-`) : null,
      imdb: typeof imdb === 'string' && TCONST.test(imdb) ? imdb : null,
      watched: [],
      listed: null,
      rating:
        typeof rating === 'number' &&
        Number.isInteger(rating) &&
        rating >= 1 &&
        rating <= 10
          ? rating / 2
          : null,
    }
    if (film.name === '' && film.imdb === null) continue
    if (field(entry, 'is_watched') === true) {
      const watchedOn = dayOf(field(entry, 'watched_at'))
      const day = watchedOn ?? added
      if (day !== null)
        film.watched.push({ day, dated: watchedOn !== null, rewatch: false })
    } else film.listed = added
    if (film.watched.length > 0 || film.listed !== null) films.push(film)
  }
  return tvtimeBackupRowsOf(films)
}

/** The shows on her watchlist whose tconst a kept copy holds, as watchlist
 * rows: a raw backup gives none, the import resolves its shows first. */
const listedRows = ({ listed }: TvTimeShows): LetterboxdRow[] =>
  listed.flatMap(({ show, date }) =>
    show.resolved === null
      ? []
      : [
          {
            file: 'watchlist',
            name: show.name ?? show.resolved,
            year: null,
            date,
            watchedOn: null,
            rating: null,
            review: null,
            tags: [],
            tmdb: null,
            origin: ORIGIN,
            factKind: TVTIME_KIND,
            imdb: show.resolved,
          },
        ],
  )

const showMembers = (members: BackupMembers): ShowMembers =>
  members.kind === 'gdpr'
    ? { kind: 'gdpr', v2: members.v2, ratings: members.ratings }
    : { kind: 'liberator', shows: members.shows }

/** The backup as a ZIP: the app's own export (#796), zipped or one of its
 * files alone, becomes the Liberator's; the Liberator's `movies.json` sent
 * alone (the MCP takes only that, so the GDPR export never goes through
 * the chat) is put in one; a ZIP is as it came. A file of the app export
 * that breaks the format throws `invalid_file`. */
export const tvTimeZip = (name: string, content: Uint8Array): Uint8Array => {
  let liberator: Uint8Array | null
  try {
    liberator = appExportAsLiberator(name, content)
  } catch (error) {
    if (error instanceof CsvError) throw invalid(`${name}: ${error.message}`)
    throw error
  }
  if (liberator !== null) return liberator
  return name.toLowerCase().endsWith('.json')
    ? zipStored([{ name: MOVIES, content }])
    : content
}

/** The Séries de TV of a TV Time backup (#517): its episodes and the shows
 * on her watchlist. A file that breaks the format throws `invalid_file`. */
export const readTvTimeShows = (
  name: string,
  content: Uint8Array,
): TvTimeShows =>
  withZip(name, content, (zip) =>
    readShows(zip, showMembers(membersOf(zip, name)), name),
  )

/** The rows of a TV Time backup: `name` is the file's name, for the
 * messages. A file that breaks the format throws `invalid_file`. */
export const readTvTimeBackup = (
  name: string,
  content: Uint8Array,
): LetterboxdRow[] =>
  withZip(name, content, (zip) => {
    const members = membersOf(zip, name)
    const shows = listedRows(readShows(zip, showMembers(members), name))
    if (members.kind === 'gdpr')
      return [
        ...(members.records === undefined
          ? []
          : readGdpr(zip, members.records, members.ratings, name)),
        ...shows,
      ]
    return [
      ...(members.movies === undefined
        ? []
        : readLiberator(zip, members.movies, name)),
      ...shows,
    ]
  })

/** The GDPR export's film rows, and the ratings of those films and of the
 * episodes the v2 rows have. */
const keptGdpr = (
  zip: Zip,
  members: Extract<BackupMembers, { kind: 'gdpr' }>,
  name: string,
) => {
  const films = new Set<string>()
  const kept: { name: string; content: Uint8Array }[] = []
  if (members.records !== undefined)
    kept.push({
      name: members.records,
      content: keptCsv(
        zip,
        members.records,
        name,
        KEPT_RECORD_COLUMNS,
        (get) => {
          if (get('entity_type') !== 'movie') return false
          films.add(get('uuid'))
          return true
        },
      ),
    })
  for (const path of members.ratings)
    kept.push({
      name: path,
      content: keptRatings(zip, path, name, films, members.v2),
    })
  return kept
}

/** The Liberator's films with the IMDb id and the fields the reader takes. */
const keptLiberator = (zip: Zip, movies: string | undefined, name: string) =>
  movies === undefined
    ? []
    : [
        jsonMember(
          movies,
          jsonList(zip, movies, name, 'filmes').map((entry) => {
            const imdb = field(field(entry, 'id'), 'imdb')
            return {
              ...(imdb !== undefined && { id: { imdb } }),
              ...Object.fromEntries(
                KEPT_MOVIE_FIELDS.filter(
                  (key) => field(entry, key) !== undefined,
                ).map((key) => [key, field(entry, key)]),
              ),
            }
          }),
        ),
      ]

/** The copy the import keeps: a ZIP with only the members the readers
 * open, and of them only the films, the shows and what the readers take,
 * with the tconst of each show `resolved` has (by TheTVDB id). Credentials
 * and the account's ids never reach filmes-dados. Call it after
 * `readTvTimeBackup`, which reports a bad file. */
export const keptTvTimeBackup = (
  name: string,
  content: Uint8Array,
  resolved: ReadonlyMap<string, string> = new Map(),
): Uint8Array =>
  withZip(name, content, (zip) => {
    const members = membersOf(zip, name)
    const order = zip.names()
    return zipStored(
      [
        ...(members.kind === 'gdpr'
          ? keptGdpr(zip, members, name)
          : keptLiberator(zip, members.movies, name)),
        ...keptShowMembers(zip, showMembers(members), name, resolved),
      ].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)),
    )
  })
