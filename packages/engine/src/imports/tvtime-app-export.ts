// TV Time's own "export my data" (#796, research #508), from shortly
// before it closed: `tvtime-movies.csv`, `tvtime-series.csv` and
// `tvtime-series-episodes.csv`, or `tvtime-movies.json` and
// `tvtime-series.json` in the Liberator's shape, zipped or sent alone.
// Trakt reads it as `TvTimeExportParser`. It carries no rating.
//
// The import turns it into the Liberator's backup at the door
// (`movies.json`, `shows.json`), so reading, the kept copy and reloads are
// the Liberator's: films by `imdb_id`, shows by TheTVDB id (#517). The CSV
// row's `uuid` and `series_uuid` are not carried. When a ZIP has both
// serializations of the films, or of the shows, the CSVs win: they are the
// same data, and the series CSV has the day she followed a show.
import { pyStrip } from '../compat/text.ts'
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import { CsvDictReader, CsvError, type CsvRow } from './csv.ts'
import {
  baseName,
  csvText,
  field,
  isTvTimeBackup,
  MOVIES,
  SHOWS,
} from './tvtime-zip.ts'
import { invalid } from './imdb-ratings.ts'
import { zipStored } from './zip-write.ts'
import { Zip, ZipError } from './zip.ts'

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
const jsonMember = (text: string): string | undefined => {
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
    return jsonMember(decoded.text) ?? csvMember(columnsOf(decoded.text))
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
export const appExportAsLiberator = (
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
