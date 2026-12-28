import {
  factId,
  pyInt,
  pyIsoDate,
  pyParseFloat,
  letterboxdSlug,
  pyJoinWords,
  pyReprStr,
  pyStrip,
  pyEmailDate,
  pyIsoInstantUtc,
  pyFloat,
} from '../compat/text.ts'
import { decodeHTML } from 'entities'
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import {
  CsvDictReader,
  CsvError,
  isDay,
  isImdbRatings,
  isImdbWatchlist,
} from './ratings.ts'
import { Zip, ZipError } from './zip.ts'
import { existsSync, readFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { Effect } from 'effect'
import { SaxesParser } from 'saxes'
import { Fetch, networkReason } from '../sources/failure.ts'
import { posixName, requireImportTables, isTraktFile } from './trakt.ts'
import {
  hasServiceList,
  layServiceFacts,
  ANIME_LISTS,
  reloadListFacts,
} from './service-list.ts'
import {
  attempt,
  hasWikidata,
  inCatalog,
  leftOutFilm,
  resolveFilmIds,
  resolveRows,
  filmFactDifference,
  resolutionCounts,
  type LeftOutFilm,
  type FilmResolution,
  type ResolvedBy,
  copiesOf,
  storedImports,
  redactOtherImports,
  storeImport,
  listedDays,
  withLatestWatchlist,
  tasteChange,
  tasteSnapshot,
  type TasteChange,
} from './stored.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  isMapping,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { readPeople, resolvePerson, savePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { Attribution } from '../recommendation/attributions.ts'
import { Run } from '../runtime/Run.ts'
import { TMDB_ATTRIBUTION, Tmdb } from '../sources/Tmdb.ts'
import { joinTitles, titlesToJoin } from '../catalog/additions.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { isAppExport, looseMember, isTvTimeBackup } from './tvtime-backup.ts'

// The ZIP a Pessoa exports from Letterboxd (`importar/zip_letterboxd.py`).
//
// Letterboxd does not document the columns; these are the real exports' (research #4):
//
//     watched.csv     Date,Name,Year,Letterboxd URI
//     ratings.csv     Date,Name,Year,Letterboxd URI,Rating
//     diary.csv       Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
//     reviews.csv     Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
//     watchlist.csv   Date,Name,Year,Letterboxd URI
//
// A film is the pair (Name, Year). The `Letterboxd URI` is no use: in the diary and the reviews it points to the
// diary entry, not the film. `reviews.csv` has HTML, commas and line breaks inside quotes, hence a real CSV reader.
// The `deleted/`, `orphaned/` and `lists/` folders stay out.

export const EXPORT_FILES = [
  'watched',
  'ratings',
  'diary',
  'reviews',
  'watchlist',
] as const
export type ExportFile = (typeof EXPORT_FILES)[number]

/** An RSS entry (`letterboxd-rss.ts`). */
export const RSS_FILE = 'rss'

const LEFT_OUT = new Set(['deleted', 'orphaned', 'lists'])

/** One line of a CSV (or an RSS entry), with the fields that become Fatos. */
export interface LetterboxdRow {
  readonly file: ExportFile | typeof RSS_FILE
  readonly name: string
  readonly year: number | null
  /** `Date`: when the line was logged on Letterboxd. */
  readonly date: string
  /** `Watched Date` (diary and reviews). */
  readonly watchedOn: string | null
  /** 0,5 to 5. */
  readonly rating: number | null
  /** The diary's (or the RSS's) Rewatch flag (#609). */
  readonly rewatch?: boolean
  /** Plain text, without HTML. */
  readonly review: string | null
  readonly tags: readonly string[]
  /** The film's TMDB id (only the RSS has it). */
  readonly tmdb: string | null
  /** Opens the Fonte: "<origin> de <Pessoa's name>". */
  readonly origin: string
  /** Starts the Fatos' `fato_id`; `letterboxd` when absent. The TV Time
   * import's rows (#300) have their own. */
  readonly factKind?: string
  /** The tconst, when the export names it (the TV Time Liberator's): the
   * film needs no resolution. */
  readonly imdb?: string | null
  /** Look first at the Catálogo's titles (`catalog-title.ts`): the
   * generic CSV's rows (#645). */
  readonly byCatalogTitle?: boolean
  /** Look first at the Catálogo's titles of any year, the row having
   * none: the Netflix history's rows (#644). */
  readonly byAnyTitle?: boolean
}

/** A stable id for the pair (Name, Year), even when two names make the
 * same slug (`id_do_filme`). */
export const filmKey = (name: string, year: number | null): string => {
  const base = letterboxdSlug(name).slice(0, 80) || 'sem-titulo'
  const suffix = factId(
    'letterboxd',
    name,
    year === null ? null : pyInt(year),
  ).split(':')[1]
  return year !== null ? `${base}-${year}-${suffix}` : `${base}-${suffix}`
}

export const rowKey = (row: LetterboxdRow): string =>
  filmKey(row.name, row.year)

/** The Fato's date: the day she watched it when the export says, else the
 * day she logged it. */
export const rowDay = (row: LetterboxdRow): string => row.watchedOn ?? row.date

/** The day of the row's Assistida (#609): the Watched Date of a diary,
 * review or RSS entry; null when the date only says when it was logged. */
export const rowViewing = (row: LetterboxdRow): string | null =>
  row.file === 'diary' || row.file === 'reviews' || row.file === RSS_FILE
    ? row.watchedOn
    : null

const invalid = (message: string) => engineError('invalid_file', message)

/** Each CSV's path in the ZIP: at the top or inside one folder. */
const findCsvs = (names: readonly string[]): Map<ExportFile, string> => {
  const found = new Map<ExportFile, string>()
  const byDepth = names
    .map((name, i) => ({ name, i, depth: name.split('/').length - 1 }))
    .sort((a, b) => a.depth - b.depth || a.i - b.i)
  for (const { name } of byDepth) {
    const parts = name.split('/')
    if (parts.length > 2 || parts.slice(0, -1).some((p) => LEFT_OUT.has(p)))
      continue
    const last = parts.at(-1) ?? ''
    const base = last.endsWith('.csv') ? last.slice(0, -4) : last
    const file = EXPORT_FILES.find((f) => f === base)
    if (last.endsWith('.csv') && file !== undefined && !found.has(file))
      found.set(file, name)
  }
  return found
}

const year = (value: string | null, where: string): number | null => {
  const text = pyStrip(value ?? '')
  if (!text) return null
  if (!/^[0-9]{4}$/.test(text))
    throw invalid(`${where}: ano inválido: ${pyReprStr(text)}`)
  return Number(text)
}

function day(value: string | null, where: string, required: true): string
function day(
  value: string | null,
  where: string,
  required: false,
): string | null
function day(
  value: string | null,
  where: string,
  required: boolean,
): string | null {
  const text = pyStrip(value ?? '')
  if (!text) {
    if (required) throw invalid(`${where}: linha sem data`)
    return null
  }
  const iso = pyIsoDate(text)
  if (iso === null) throw invalid(`${where}: data inválida: ${pyReprStr(text)}`)
  return iso
}

const rating = (value: string | null, where: string): number | null => {
  const text = pyStrip(value ?? '')
  if (!text) return null
  let number: number
  try {
    number = pyParseFloat(text)
  } catch {
    throw invalid(`${where}: nota inválida: ${pyReprStr(text)}`)
  }
  if (!(number >= 0.5 && number <= 5))
    throw invalid(`${where}: nota fora de 0,5 a 5: ${pyReprStr(text)}`)
  return number
}

/** A review's HTML as text on one line: tags go, entities become their
 * characters. */
const reviewText = (value: string | null): string | null => {
  if (!value || !pyStrip(value)) return null
  const text = pyJoinWords(decodeHTML(value.replace(/<[^>]+>/g, ' ')))
  return text.replace(/ ([,.;:!?])/g, '$1') || null
}

const readCsv = (file: ExportFile, text: string): LetterboxdRow[] => {
  const reader = new CsvDictReader(text)
  const columns = new Set(reader.fieldnames ?? [])
  const missing = ['Date', 'Name', 'Year'].filter((c) => !columns.has(c))
  if (missing.length > 0)
    throw invalid(`${file}.csv: faltam as colunas ${missing.join(', ')}`)
  const rows: LetterboxdRow[] = []
  for (const { row, lineNum } of reader.rows()) {
    const where = `${file}.csv, linha ${lineNum}`
    const name = pyStrip(row.get('Name') ?? '')
    if (!name) throw invalid(`${where}: filme sem nome`)
    rows.push({
      file,
      name,
      year: year(row.get('Year') ?? null, where),
      date: day(row.get('Date') ?? null, where, true),
      watchedOn: day(row.get('Watched Date') ?? null, where, false),
      rating: rating(row.get('Rating') ?? null, where),
      rewatch: pyStrip(row.get('Rewatch') ?? '') === 'Yes',
      review: reviewText(row.get('Review') ?? null),
      tags: (row.get('Tags') ?? '')
        .split(',')
        .map(pyStrip)
        .filter((t) => t !== ''),
      tmdb: null,
      origin: 'Letterboxd',
    })
  }
  return rows
}

/** Whether a Letterboxd export that reads has a `watchlist.csv`, even an
 * empty one. */
export const hasLetterboxdWatchlist = (content: Uint8Array): boolean =>
  findCsvs(new Zip(Buffer.from(content)).names()).has('watchlist')

/** The rows of a Letterboxd export (`zip_letterboxd.ler`): `name` is the
 * file's name, for the messages. Throws the `EngineError` Python raised. */
export const readLetterboxdExport = (
  name: string,
  content: Uint8Array,
): LetterboxdRow[] => {
  try {
    const zip = new Zip(Buffer.from(content))
    const found = findCsvs(zip.names())
    if (found.size === 0)
      throw invalid(
        `${name}: não parece um export do Letterboxd (sem watched.csv, ratings.csv, diary.csv, reviews.csv nem watchlist.csv)`,
      )
    const rows: LetterboxdRow[] = []
    for (const file of EXPORT_FILES) {
      const path = found.get(file)
      if (path === undefined) continue
      const decoded = pyDecodeUtf8(zip.read(path), true)
      if (decoded.error !== undefined)
        throw invalid(`${name}: ${decoded.error}`)
      rows.push(...readCsv(file, decoded.text))
    }
    return rows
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

// A Pessoa's public Letterboxd RSS (`importar/rss_letterboxd.py`), which is fetched only with her consent (licences
// decision, #12): the fetch (`baixar`) and the reader (`ler`). The Letterboxd load reads the copies kept in
// filmes-dados.
//
// Each film entry has:
//
//     letterboxd:filmTitle, letterboxd:filmYear   the export's (Name, Year)
//     letterboxd:watchedDate                      the day she watched it (absent on a review without a diary entry)
//     letterboxd:memberRating                     0,5 to 5, when there is one
//     letterboxd:rewatch                          Yes on a Rewatch
//     tmdb:movieId                                the film's TMDB id
//     pubDate                                     when the entry was published
//
// Lists have no `filmTitle` and stay out. So does the review's text: the `description` mixes the poster and the
// text.

export const RSS_ORIGIN = 'RSS do Letterboxd'

/** Seconds the fetch waits for Letterboxd. */
const TIMEOUT = '20 seconds'

/** The feed of a Letterboxd user. */
export const letterboxdRssUrl = (user: string): string =>
  `https://letterboxd.com/${user}/rss/`

const missingRss = (user: string) =>
  engineError(
    'missing_rss',
    `o Letterboxd não tem o usuário ${user} (ou o perfil é privado)`,
  )

/** The user's RSS (`baixar`). With FILMES_GRAVACOES it reads
 * `<recordings>/letterboxd/rss-<user>.xml` instead of the network. */
export const fetchLetterboxdRss = (
  user: string,
): Effect.Effect<Uint8Array, EngineError, Environment> =>
  Effect.gen(function* () {
    if (!/^[A-Za-z0-9_]+$/.test(user))
      return yield* engineError(
        'invalid_usage',
        `usuário do Letterboxd inválido: ${pyReprStr(user)}`,
      )
    const recordings = (yield* Environment).paths.recordings
    if (recordings !== undefined) {
      const file = join(recordings, 'letterboxd', `rss-${user}.xml`)
      if (!(yield* Effect.sync(() => existsSync(file))))
        return yield* missingRss(user)
      return yield* Effect.sync(() => new Uint8Array(readFileSync(file)))
    }
    const fetch = yield* Fetch
    const unreachable = (reason: string) =>
      engineError(
        'source_unavailable',
        `não deu para baixar o RSS de ${user}: ${reason}`,
      )
    return yield* Effect.gen(function* () {
      const response = yield* Effect.tryPromise({
        try: (signal) =>
          fetch(letterboxdRssUrl(user), {
            headers: { 'User-Agent': 'filmes' },
            signal,
          }),
        catch: (error) => unreachable(networkReason(error)),
      })
      if (response.status === 404) return yield* missingRss(user)
      if (response.status >= 400)
        return yield* engineError(
          'source_unavailable',
          `o Letterboxd respondeu HTTP ${response.status} ao RSS de ${user}`,
        )
      return yield* Effect.tryPromise({
        try: async () => new Uint8Array(await response.arrayBuffer()),
        catch: (error) => unreachable(networkReason(error)),
      })
    }).pipe(
      Effect.timeoutOrElse({
        duration: TIMEOUT,
        orElse: () => Effect.fail(unreachable('timed out')),
      }),
    )
  })

const LETTERBOXD = 'https://letterboxd.com'
const TMDB = 'https://themoviedb.org'

/** An element as ElementTree keeps it: `text` is what comes before its
 * first child. */
interface Element {
  readonly uri: string
  readonly local: string
  readonly children: Element[]
  text: string
  closedText: boolean
}

const parse = (xml: string): Element => {
  const parser = new SaxesParser({ xmlns: true })
  const stack: Element[] = []
  let root: Element | undefined
  const addText = (text: string) => {
    const current = stack.at(-1)
    if (current !== undefined && !current.closedText) current.text += text
  }
  parser.on('opentag', (tag) => {
    const element: Element = {
      uri: tag.uri,
      local: tag.local,
      children: [],
      text: '',
      closedText: false,
    }
    const parent = stack.at(-1)
    if (parent !== undefined) {
      parent.closedText = true
      parent.children.push(element)
    } else root = element
    stack.push(element)
  })
  parser.on('closetag', () => {
    stack.pop()
  })
  parser.on('text', addText)
  parser.on('cdata', addText)
  parser.on('error', (error) => {
    throw error
  })
  parser.write(xml).close()
  if (root === undefined) throw new Error('no element found')
  return root
}

/** `element.iter(local)`: itself and every descendant, in document order. */
function* iter(element: Element, local: string): Generator<Element> {
  if (element.uri === '' && element.local === local) yield element
  for (const child of element.children) yield* iter(child, local)
}

const find = (element: Element, uri: string, local: string) =>
  element.children.find((c) => c.uri === uri && c.local === local)

const textOf = (item: Element, uri: string, local: string): string =>
  pyStrip(find(item, uri, local)?.text ?? '')

const letterboxdRssInvalid = (message: string) =>
  engineError('invalid_file', message)

const letterboxdRssYear = (value: string, where: string): number | null => {
  if (!value) return null
  if (!/^[0-9]{4}$/.test(value))
    throw letterboxdRssInvalid(`${where}: ano inválido: ${pyReprStr(value)}`)
  return Number(value)
}

const published = (value: string, where: string): string => {
  const day = pyEmailDate(value)
  if (day === null)
    throw letterboxdRssInvalid(
      `${where}: data de publicação inválida: ${pyReprStr(value)}`,
    )
  return day
}

const watched = (value: string, where: string): string | null => {
  if (!value) return null
  const iso = pyIsoDate(value)
  if (iso === null)
    throw letterboxdRssInvalid(
      `${where}: data do diário inválida: ${pyReprStr(value)}`,
    )
  return iso
}

const letterboxdRssRating = (value: string, where: string): number | null => {
  if (!value) return null
  let number: number
  try {
    number = pyParseFloat(value)
  } catch {
    throw letterboxdRssInvalid(`${where}: nota inválida: ${pyReprStr(value)}`)
  }
  if (!(number >= 0.5 && number <= 5))
    throw letterboxdRssInvalid(
      `${where}: nota fora de 0,5 a 5: ${pyReprStr(value)}`,
    )
  return number
}

/** The diary entries and Notas of an RSS copy. `name` is the file's name,
 * for the messages. Throws the `EngineError` Python raised; a malformed XML
 * says the XML parser's own words, not expat's. */
export const readLetterboxdRss = (
  name: string,
  content: Uint8Array,
): LetterboxdRow[] => {
  let root: Element
  try {
    const bytes =
      content[0] === 0xef && content[1] === 0xbb && content[2] === 0xbf
        ? content.subarray(3)
        : content
    root = parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch (error) {
    throw letterboxdRssInvalid(
      `${name}: o RSS não é XML válido (${error instanceof Error ? error.message : String(error)})`,
    )
  }
  if (
    root.uri !== '' ||
    root.local !== 'rss' ||
    find(root, '', 'channel') === undefined
  )
    throw letterboxdRssInvalid(`${name}: não parece um RSS do Letterboxd`)
  const rows: LetterboxdRow[] = []
  for (const item of iter(root, 'item')) {
    const film = textOf(item, LETTERBOXD, 'filmTitle')
    if (!film) continue
    const where = `${name}, entrada ${textOf(item, '', 'guid') || film}`
    rows.push({
      file: RSS_FILE,
      origin: RSS_ORIGIN,
      name: film,
      year: letterboxdRssYear(textOf(item, LETTERBOXD, 'filmYear'), where),
      date: published(textOf(item, '', 'pubDate'), where),
      watchedOn: watched(textOf(item, LETTERBOXD, 'watchedDate'), where),
      rating: letterboxdRssRating(
        textOf(item, LETTERBOXD, 'memberRating'),
        where,
      ),
      rewatch: textOf(item, LETTERBOXD, 'rewatch') === 'Yes',
      review: null,
      tags: [],
      tmdb: textOf(item, TMDB, 'movieId') || null,
    })
  }
  return rows
}

// The "Viewing activity" a Netflix profile downloads (#644), NetflixViewingHistory.csv: two columns, `Title,Date`,
// one row per viewing, newest first. The title is in the profile's language (pt-BR for a Brazilian account) and has
// no year; a series episode is "Show: Temporada 1: Episode". The date is in the profile's locale: day/month/ year
// in Brazil, month/day/two-digit year in the US.
//
// Each film row becomes a row of the Letterboxd import's shape, a Já visto of its day without a Nota, which that
// loader takes like the generic CSV's: the title looks at every film of the Catálogo, of any year
// (`catalog-title.ts`), and otherwise waits in the shared queue. A series row is left out (map #460 owns series)
// and only counted.

/** The kind of a Pessoa's `imports:` records, and the start of the
 * `fato_id` of the Fatos they give. */
export const NETFLIX_KIND = 'netflix'

const COLUMNS = ['Title', 'Date']

/** What a file gives: its film rows, and how many series rows it left
 * out. */
export interface NetflixHistory {
  readonly rows: readonly LetterboxdRow[]
  readonly series: number
}

/** A series row: a part after the show's name that is a season, a part, a
 * volume or an episode, followed by more ("Ruas Vazias: Temporada 1:
 * Episódio 2", "The Crown: Season 2: Misadventure"). A film's own colon
 * ("Kill Bill: Volume 1") has nothing after it. */
const SERIES =
  /:\s*(?:temporada|season|parte|part|volume|vol\.|livro|book|cap[ií]tulo|chapter|miniss[ée]rie|limited series|s[ée]rie|series|cole[çc][ãa]o|collection)\b[^:]*:|:\s*(?:epis[óo]dio|episode)\s*\d/iu

const isNetflixSeries = (title: string): boolean => SERIES.test(title)

const netflixHistoryInvalid = (message: string) =>
  engineError('invalid_file', message)

const netflixHistoryTextOf = (content: Uint8Array): string | null => {
  const decoded = pyDecodeUtf8(content, true)
  return decoded.error === undefined ? decoded.text : null
}

const headerOf = (text: string): readonly string[] | null => {
  try {
    return new CsvDictReader(text).fieldnames
  } catch (error) {
    if (error instanceof CsvError) return null
    throw error
  }
}

/** Whether the bytes are a Netflix history: a UTF-8 CSV whose header is
 * `Title,Date` and nothing more. */
const isNetflixHistory = (content: Uint8Array): boolean => {
  const text = netflixHistoryTextOf(content)
  const header = text === null ? null : headerOf(text)
  return (
    header !== null &&
    header.length === COLUMNS.length &&
    COLUMNS.every((column, i) => header[i] === column)
  )
}

const ISO = /^([0-9]{4})[-/.]([0-9]{1,2})[-/.]([0-9]{1,2})$/
const SLASHED = /^([0-9]{1,2})[/.-]([0-9]{1,2})[/.-]([0-9]{2}|[0-9]{4})$/

/** Whether the file's slashed dates put the day first: a first part above
 * 12 says so, a second above 12 says not; with neither, a four-digit year
 * is day/month (Brazil, Europe) and a two-digit one month/day (the US). */
const dayFirst = (dates: readonly string[]): boolean => {
  const parts = dates.flatMap((date) => {
    const match = SLASHED.exec(date)
    return match ? [match] : []
  })
  if (parts.some((p) => Number(p[1]) > 12)) return true
  if (parts.some((p) => Number(p[2]) > 12)) return false
  return parts.every((p) => String(p[3]).length === 4)
}

// The regexes' groups are not optional: each one matched.
const pad = (part: string | undefined) => String(part).padStart(2, '0')

/** A date as `YYYY-MM-DD`, or null when it is none. */
const dayOf = (cell: string, dmy: boolean): string | null => {
  const iso = ISO.exec(cell)
  const slashed = SLASHED.exec(cell)
  let day: string
  if (iso) day = `${iso[1]}-${pad(iso[2])}-${pad(iso[3])}`
  else if (slashed) {
    const [, a, b, y] = slashed
    const year = String(y).length === 2 ? `20${y}` : String(y)
    day = dmy ? `${year}-${pad(b)}-${pad(a)}` : `${year}-${pad(a)}-${pad(b)}`
  } else return null
  return isDay(day) ? day : null
}

const rowOf = (title: string, date: string): LetterboxdRow => ({
  file: 'watched',
  name: title,
  year: null,
  date,
  watchedOn: null,
  rating: null,
  review: null,
  tags: [],
  tmdb: null,
  origin: 'Netflix',
  factKind: NETFLIX_KIND,
  imdb: null,
  byAnyTitle: true,
})

/** The film rows of the file, in its order, and the series rows counted.
 * `name` is the file's name, for the messages; a file that is no Netflix
 * history, or a row without a title or a date, throws `invalid_file`. */
export const readNetflixHistory = (
  name: string,
  content: Uint8Array,
): NetflixHistory => {
  const text = netflixHistoryTextOf(content)
  if (text === null || !isNetflixHistory(content))
    throw netflixHistoryInvalid(
      `${name}: não é o histórico da Netflix (um CSV com as colunas Title e Date)`,
    )
  try {
    const read = [...new CsvDictReader(text).rows()].map(
      ({ row, lineNum }) => ({
        line: lineNum,
        title: (row.get('Title') ?? '').trim(),
        date: (row.get('Date') ?? '').trim(),
      }),
    )
    const dmy = dayFirst(read.map((r) => r.date))
    const rows: LetterboxdRow[] = []
    let series = 0
    for (const { line, title, date } of read) {
      if (title === '' && date === '') continue
      const where = `${name}, linha ${line}`
      if (title === '')
        throw netflixHistoryInvalid(`${where}: linha sem título`)
      const day = dayOf(date, dmy)
      if (day === null)
        throw netflixHistoryInvalid(`${where}: data inválida (${date})`)
      if (isNetflixSeries(title)) series += 1
      else rows.push(rowOf(title, day))
    }
    return { rows, series }
  } catch (error) {
    if (error instanceof CsvError)
      throw netflixHistoryInvalid(`${name}: CSV inválido`)
    throw error
  }
}

// The films of a Simkl backup (#299): `SimklBackup.json`, alone or in the `SimklBackup.zip` Simkl's export gives
// (Apps › Export › ".zip archive with .json file"). It has the shape of Simkl's `/sync/all-items`: the films in
// `movies` (each under `movie`), shows in `shows` and anime in `anime` (each under `show`, the films with
// `anime_type: "movie"`). Series share the live service reader (#4234).
//
// Each entry carries the film's ids, the Pessoa's `status` and, when she rated it, `user_rating` on Simkl's 1 to
// 10. A rated film is a Nota; a `completed` one without a rating is a Já visto; a `plantowatch` one is on her
// watchlist. The day is `last_watched_at`, then `user_rated_at`, then `added_to_watchlist_at`; Simkl writes
// `1970-01-01T00:00:01Z` for "I don't remember", which is no day.

/** The file inside Simkl's ZIP. */
const BACKUP_FILE = 'SimklBackup.json'

/** A film as the backup names it; any id may be missing. */
interface SimklFilm {
  readonly name: string | null
  readonly year: number | null
  readonly imdb: string | null
  readonly tmdb: string | null
  readonly simkl: number | null
}

type SimklRowKind = 'rating' | 'seen' | 'watchlist'

interface SimklRow {
  readonly film: SimklFilm
  readonly kind: SimklRowKind
  /** On the Notas' 0.5 to 5 scale (Simkl's halved); null unless rated. */
  readonly rating: number | null
  /** `2025-03-08`, in UTC; null when the backup gives no day. */
  readonly date: string | null
  /** The day of `last_watched_at`: the film's Assistida (#609). */
  readonly watchedOn: string | null
}

const DATE_FIELDS = [
  'last_watched_at',
  'user_rated_at',
  'added_to_watchlist_at',
] as const

/** Simkl's "I don't remember" instant, as `pyIsoInstantUtc` gives it. */
const DONT_REMEMBER = '1970-01-01T00:00:01.000000+00:00'

const TCONST = /^tt[0-9]+$/
const TMDB_ID = /^[1-9][0-9]*$/

const simklBackupInvalid = (message: string) =>
  engineError('invalid_file', message)

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const isObject = (value: Json | undefined): value is { [key: string]: Json } =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isZip = (content: Uint8Array): boolean =>
  content[0] === 0x50 && content[1] === 0x4b

/** The JSON of the bytes, or null when they are not UTF-8 JSON. */
const simklBackupParse = (content: Uint8Array): Json | null => {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(content)
  } catch {
    return null
  }
  try {
    return JSON.parse(text.replace(/^﻿/, '')) as Json
  } catch {
    return null
  }
}

/** A shows-only file needs a recognizable ID: other exports have shows too. */
const hasShowId = (entry: Json) => {
  const show = isObject(entry) && entry['show']
  const ids = isObject(show) && show['ids']
  if (!isObject(ids)) return false
  const imdb = ids['imdb']
  return (
    tmdbId(ids['simkl']) !== null ||
    (typeof imdb === 'string' && TCONST.test(imdb))
  )
}

const isBackup = (json: Json | null): json is { [key: string]: Json } =>
  isObject(json) &&
  (Array.isArray(json['movies']) ||
    Array.isArray(json['anime']) ||
    (Array.isArray(json['shows']) && json['shows'].some(hasShowId)))

/** The member of the ZIP that holds the backup, if any. */
const backupMember = (zip: Zip) =>
  zip
    .members()
    .find(
      (member) =>
        !member.name.endsWith('/') && posixName(member.name) === BACKUP_FILE,
    )

/** Whether the bytes are a Simkl backup: the bare JSON, or a ZIP with
 * `SimklBackup.json`. The import page's one file field takes it too (#163). */
const isSimklBackup = (content: Uint8Array): boolean => {
  if (!isZip(content)) return isBackup(simklBackupParse(content))
  try {
    return backupMember(new Zip(Buffer.from(content))) !== undefined
  } catch (error) {
    if (error instanceof ZipError) return false
    throw error
  }
}

/** The extension the kept copy takes. */
const simklExtension = (content: Uint8Array): 'zip' | 'json' =>
  isZip(content) ? 'zip' : 'json'

const tmdbId = (value: Json | undefined): string | null => {
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'number' && Number.isSafeInteger(value)
        ? String(value)
        : null
  return text !== null && TMDB_ID.test(text) ? text : null
}

const filmOf = (data: Json | undefined): SimklFilm => {
  const film = isObject(data) ? data : {}
  const ids = isObject(film['ids']) ? film['ids'] : {}
  const { title, year } = film
  const { imdb, simkl } = ids
  return {
    name: typeof title === 'string' ? title : null,
    year: typeof year === 'number' && Number.isInteger(year) ? year : null,
    imdb: typeof imdb === 'string' && TCONST.test(imdb) ? imdb : null,
    tmdb: tmdbId(ids['tmdb']),
    simkl:
      typeof simkl === 'number' && Number.isSafeInteger(simkl) ? simkl : null,
  }
}

/** The day of one date field, null when absent or "I don't remember"; a
 * date that does not read is `invalid_file`. */
const fieldDay = (
  entry: { [key: string]: Json },
  field: string,
  where: string,
): string | null => {
  const value = entry[field]
  if (value === undefined || value === null) return null
  const instant = typeof value === 'string' ? pyIsoInstantUtc(value) : null
  if (instant === null)
    throw simklBackupInvalid(`${where}: data inválida em ${field}`)
  return instant === DONT_REMEMBER ? null : instant.slice(0, 10)
}

/** The first day of the entry's date fields. */
const simklBackupDayOf = (
  entry: { [key: string]: Json },
  where: string,
): string | null => {
  for (const field of DATE_FIELDS) {
    const day = fieldDay(entry, field, where)
    if (day !== null) return day
  }
  return null
}

const simklBackupRowOf = (
  entry: Json,
  data: Json | undefined,
  where: string,
): SimklRow | null => {
  if (!isObject(entry))
    throw simklBackupInvalid(`${where}: era esperado um objeto`)
  const rated = entry['user_rating']
  let rating: number | null = null
  if (rated !== undefined && rated !== null) {
    if (
      typeof rated !== 'number' ||
      !Number.isInteger(rated) ||
      rated < 1 ||
      rated > 10
    )
      throw simklBackupInvalid(
        `${where}: nota fora da escala inteira de 1 a 10`,
      )
    rating = rated / 2
  }
  const kind: SimklRowKind | null =
    rating !== null
      ? 'rating'
      : entry['status'] === 'completed'
        ? 'seen'
        : entry['status'] === 'plantowatch'
          ? 'watchlist'
          : null
  if (kind === null) return null
  return {
    film: filmOf(data),
    kind,
    rating,
    date: simklBackupDayOf(entry, where),
    watchedOn: fieldDay(entry, 'last_watched_at', where),
  }
}

/** The films of a backup's top level, in its order: `movies`, then the
 * anime films. */
const rowsOf = (file: string, json: { [key: string]: Json }): SimklRow[] => {
  const rows: SimklRow[] = []
  const list = (key: string): Json[] => {
    const value = json[key]
    if (value === undefined || value === null) return []
    if (!Array.isArray(value))
      throw simklBackupInvalid(`${file}: ${key} deveria ser uma lista`)
    return value
  }
  list('movies').forEach((entry, index) => {
    const row = simklBackupRowOf(
      entry,
      isObject(entry) ? entry['movie'] : undefined,
      `${file}, movies, item ${index + 1}`,
    )
    if (row !== null) rows.push(row)
  })
  list('anime').forEach((entry, index) => {
    if (!isObject(entry) || entry['anime_type'] !== 'movie') return
    const row = simklBackupRowOf(
      entry,
      entry['movie'] ?? entry['show'],
      `${file}, anime, item ${index + 1}`,
    )
    if (row !== null) rows.push(row)
  })
  return rows
}

/** The films and source document of a Simkl backup: `name` is for the
 * messages. A file that breaks the format throws `invalid_file`. */
export const readSimklBackup = (name: string, content: Uint8Array) => {
  let file = name
  let bytes = content
  if (isZip(content)) {
    try {
      const member = backupMember(new Zip(Buffer.from(content)))
      if (member === undefined)
        throw simklBackupInvalid(`${name}: ZIP sem o ${BACKUP_FILE} do Simkl`)
      file = member.name
      bytes = member.read()
    } catch (error) {
      if (
        error instanceof ZipError ||
        (error instanceof Error &&
          error.message.startsWith('NotImplementedError'))
      )
        throw simklBackupInvalid(`${name}: ZIP do Simkl inválido`)
      throw error
    }
  }
  const json = simklBackupParse(bytes)
  if (json === null) throw simklBackupInvalid(`${file}: JSON do Simkl inválido`)
  if (!isBackup(json))
    throw simklBackupInvalid(
      `${file}: JSON sem movies nem anime de um backup do Simkl`,
    )
  return { rows: rowsOf(file, json), json }
}

// The Simkl import (#299): a Pessoa's Simkl backup (`simkl-backup.ts`). A film resolves by its ids (`film-ids.ts`:
// the IMDb id, then the TMDB id through Letterboxd's slugs and Wikidata) and, when those leave it out, by the
// tconst TMDB gives its TMDB id. `importSimkl` asks TMDB for the films of the new backup and records the answers in
// that backup's import record (`tmdb:`, TMDB id to tconst), so a rebuild reads them offline. What resolves to no
// film of the Catálogo is reported, not queued.
//
// Fatos have a `simkl:...` fato_id and Fonte "Simkl de <name>". A film the backup gives no day keeps the day of the
// import record or, on the watchlist, of the first of the backups in a row that have it (`listedDays`).
// Every change reloads the Pessoa's Simkl Fatos from all her stored backups; the watchlist is the latest backup's.

/** The kind of a Pessoa's `imports:` records this module reads. */
const SIMKL_KIND = 'simkl'

/** The import record's field with TMDB's answers. */
const TMDB_FIELD = 'tmdb'

const FACT_TABLES = ['notas', 'ja_visto', 'watchlist'] as const

/** A row with its day: the backup's, or the import record's. */
interface DatedRow extends SimklRow {
  readonly date: string
}

/** What the Pessoa's stored backups give: their rows and TMDB's answers. */
interface PersonBackups {
  readonly rows: readonly DatedRow[]
  /** TMDB id to tconst. */
  readonly answers: ReadonlyMap<string, string>
}

const simklRecords = (person: Person): YamlMapping[] =>
  person.imports.filter(
    (record): record is YamlMapping =>
      isMapping(record) && record.get('kind') === SIMKL_KIND,
  )

const answersOf = (record: YamlMapping): [string, string][] => {
  const answers = record.get(TMDB_FIELD)
  return isMapping(answers)
    ? [...answers].map(([tmdb, tconst]) => [tmdb, pyStrValue(tconst)])
    : []
}

/** The rows of every backup the Pessoa has stored, in record order, and
 * the TMDB answers their records keep. */
const personSimklBackups = (
  person: Person,
): Effect.Effect<PersonBackups, EngineError, Environment | DataStore> =>
  Effect.gen(function* () {
    const records = simklRecords(person)
    const backups = yield* storedImports(person, SIMKL_KIND, (path, content) =>
      attempt(() => readSimklBackup(basename(path), content).rows),
    )
    const copies = copiesOf(records).map(({ index, day }) => ({
      day,
      rows: backups[index] ?? [],
    }))
    const listed = listedDays(
      copies.map(({ day, rows }) => ({
        day,
        entries: new Map(
          rows
            .filter(({ kind }) => kind === 'watchlist')
            .map(({ film, date }) => [JSON.stringify(film), date]),
        ),
      })),
    )
    const dated = copies.map(({ day, rows }) => {
      const dayOf = ({ kind, film }: SimklRow) =>
        (kind === 'watchlist' ? listed.get(JSON.stringify(film)) : null) ?? day
      return {
        rows: rows.map((row): DatedRow => ({
          ...row,
          date: row.date ?? dayOf(row),
        })),
        // Each backup holds her whole watchlist of its day.
        hasWatchlist: true,
      }
    })
    return {
      rows: withLatestWatchlist(dated, (row) => row.kind === 'watchlist'),
      answers: new Map(records.flatMap(answersOf)),
    }
  })

/** The tconsts her backups name, by their ids or TMDB's answer, for what
 * the Catálogo lacks to join it. */
export const simklTconsts = (person: Person) =>
  Effect.map(personSimklBackups(person), ({ rows, answers }) => [
    ...rows.flatMap(({ film }) => (film.imdb === null ? [] : [film.imdb])),
    ...answers.values(),
  ])

/** The film's tconst: by its ids, then by TMDB's recorded answer. */
const resolveFilm = (
  db: Connection,
  film: SimklFilm,
  wikidata: boolean,
  answers: ReadonlyMap<string, string>,
): Effect.Effect<FilmResolution, SqliteError> =>
  Effect.gen(function* () {
    const found = yield* resolveFilmIds(db, film, wikidata)
    if (found !== null || film.tmdb === null) return found
    const answered = answers.get(film.tmdb)
    return answered !== undefined && (yield* inCatalog(db, answered))
      ? ([answered, 'tmdb'] as const)
      : null
  })

const insertFact = (
  db: Connection,
  slug: string,
  source: string,
  film: string,
  row: DatedRow,
): Effect.Effect<unknown, SqliteError> => {
  switch (row.kind) {
    case 'watchlist':
      return db.run(
        `INSERT INTO watchlist (fato_id, pessoa, filme_id, fonte, data)
         VALUES (?, ?, shown_title(?), ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(SIMKL_KIND, 'watchlist', slug, film, row.date),
        slug,
        film,
        source,
        row.date,
      )
    case 'seen':
      return db.run(
        `INSERT INTO ja_visto (fato_id, pessoa, filme_id, fonte, data, tipo, assistida)
         VALUES (?, ?, shown_title(?), ?, ?, 'declarado', ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(SIMKL_KIND, 'ja_visto', slug, film, row.date),
        slug,
        film,
        source,
        row.date,
        row.watchedOn,
      )
    case 'rating':
      return db.run(
        `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota, assistida)
         VALUES (?, ?, shown_title(?), ?, ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(
          SIMKL_KIND,
          'notas',
          slug,
          film,
          row.date,
          pyFloat(row.rating ?? 0),
        ),
        slug,
        film,
        source,
        row.date,
        row.rating,
        row.watchedOn,
      )
  }
}

/** A film the Catálogo could not resolve, as the report shows it. */
export type SimklUnresolved = SimklFilm

export interface SimklReport {
  /** Films resolved by each id; a film some backup gave by its IMDb id
   * counts there only. */
  readonly resolved: Readonly<Record<ResolvedBy, number>>
  readonly unresolved: readonly SimklUnresolved[]
}

/** Each row whose film the Catálogo has, with its tconst, and the films it
 * does not have, each once. */
const resolveSimklRows = <Row extends SimklRow>(
  db: Connection,
  {
    rows,
    answers,
  }: { rows: readonly Row[]; answers: PersonBackups['answers'] },
) =>
  resolveRows(db, rows, {
    key: (film: SimklFilm) => JSON.stringify(film),
    resolve: (film, wikidata) => resolveFilm(db, film, wikidata, answers),
    unresolved: (film): SimklUnresolved => film,
  })

/** The films of all her backups the Catálogo does not have, TMDB's
 * recorded answers counted (#348): what the notice of each import said
 * was left out. */
export const simklLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const { unresolved } = yield* resolveSimklRows(
      db,
      yield* personSimklBackups(person),
    )
    return unresolved.map(leftOutFilm)
  })

/** Replaces the Pessoa's Simkl Fatos by those of the backups. */
const loadPerson = (
  db: Connection,
  person: Person,
  backups: PersonBackups,
  reportRows?: readonly SimklRow[],
  scope: 'all' | 'simkl' = 'all',
): Effect.Effect<SimklReport, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    for (const table of FACT_TABLES)
      yield* db.run(
        `DELETE FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'simkl:%'`,
        person.slug,
      )
    const source = `Simkl de ${person.name}`
    const films = yield* resolveSimklRows(db, backups)
    for (const [row, [id]] of films.found) {
      yield* insertFact(db, person.slug, source, id, row)
    }
    // What her connected Simkl says now (#4197).
    yield* layServiceFacts(db, person, SIMKL_KIND)
    // This loader also runs on rebuild, rename and when a Finder rating changes.
    if (scope === 'all')
      for (const service of ANIME_LISTS)
        yield* reloadListFacts(db, person, service)
    const reported = reportRows
      ? yield* resolveSimklRows(db, {
          rows: reportRows,
          answers: backups.answers,
        })
      : films
    return {
      resolved: resolutionCounts(reported.found),
      unresolved: reported.unresolved,
    }
  })

/** Redoes every Pessoa's Simkl Fatos: the rebuild. */
export const loadSimkl = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    for (const person of yield* readPeople) {
      const backups = yield* personSimklBackups(person)
      if (backups.rows.length > 0 || (yield* hasServiceList(person.slug)))
        yield* loadPerson(db, person, backups)
    }
  })

/** Every Simkl Fato wiped and loaded again, in its own write: what the app
 * runs on start (#104), like `reloadTrakt`. */
export const reloadSimkl: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write((db) =>
    Effect.gen(function* () {
      for (const table of FACT_TABLES)
        for (const service of [SIMKL_KIND, ...ANIME_LISTS])
          yield* db.run(
            `DELETE FROM ${table} WHERE fato_id LIKE ?`,
            service + ':%',
          )
      yield* loadSimkl(db)
    }),
  ),
)

/** Redoes the Pessoa's Simkl Fatos from the backups she has now, even
 * none. */
export const reloadPersonSimkl = (
  db: Connection,
  person: Person,
  scope: 'all' | 'simkl' = 'all',
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.flatMap(personSimklBackups(person), (backups) =>
    Effect.asVoid(loadPerson(db, person, backups, undefined, scope)),
  )

export type SimklFactCounts = Readonly<
  Record<'ratings' | 'seen' | 'watchlist', number>
>

export const simklFactCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<SimklFactCounts, SqliteError> =>
  Effect.gen(function* () {
    const count = (table: (typeof FACT_TABLES)[number]) =>
      Effect.map(
        db.get(
          // Films only: her connected Simkl brings shows too (#4197).
          `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'simkl:%'
           AND filme_id NOT IN (SELECT id FROM filmes WHERE kind = 'show')`,
          slug,
        ),
        (row) => Number(row?.n ?? 0),
      )
    return {
      ratings: yield* count('notas'),
      seen: yield* count('ja_visto'),
      watchlist: yield* count('watchlist'),
    }
  })

/** Asks TMDB for the tconst of each film of `rows` that its ids leave out
 * of the Catálogo, and records the answers in the import record of `file`.
 * Returns the Pessoa as saved. */
const recordTmdbAnswers = (
  db: Connection,
  person: Person,
  file: string,
  rows: readonly SimklRow[],
): Effect.Effect<
  Person,
  EngineError | SqliteError,
  Environment | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const record = simklRecords(person).find(
      (r) => pyStrValue(r.get('file') ?? null) === file,
    )
    if (record === undefined) return person
    const known = new Map(answersOf(record))
    const wikidata = yield* hasWikidata(db)
    const tmdb = yield* Tmdb
    let changed = false
    for (const { film } of rows) {
      if (film.tmdb === null || known.has(film.tmdb)) continue
      if ((yield* resolveFilmIds(db, film, wikidata)) !== null) continue
      const tconst = yield* tmdb.imdbId(film.tmdb)
      if (tconst === undefined) continue
      known.set(film.tmdb, tconst)
      changed = true
    }
    if (!changed) return person
    const updated: Person = {
      ...person,
      imports: person.imports.map((r): YamlValue =>
        r === record ? new Map([...record, [TMDB_FIELD, known]]) : r,
      ),
    }
    yield* savePerson(updated)
    return updated
  })

export interface SimklImport extends SimklReport {
  readonly person: string
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly shows: number
  readonly episodes: number
  readonly outside: number
  readonly unresolvedEpisodes: number
  readonly adult: number
  readonly facts: SimklFactCounts
  readonly newFacts: SimklFactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  readonly warnings: readonly string[]
  readonly attributions: readonly Attribution[]
}

export interface SimklImportInput {
  /** Limit the resolution report to this upload. */
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The bytes of `SimklBackup.json` or of the ZIP that holds it. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Imports a Pessoa's Simkl backup: keeps it, asks TMDB for what its ids
 * leave out, and reloads her Simkl Fatos from all her backups. */
export const saveSimkl = (
  input: SimklImportInput,
  content: Uint8Array,
  rows: readonly SimklRow[],
  bring: (
    db: Connection,
    person: Person,
    replay: { file: string; date: string } | undefined,
  ) => Effect.Effect<
    Pick<
      SimklImport,
      'shows' | 'episodes' | 'outside' | 'unresolvedEpisodes' | 'adult'
    >,
    EngineError | SqliteError,
    Environment | Run | DataStore
  >,
  redact?: (bytes: Uint8Array) => Uint8Array,
): Effect.Effect<
  SimklImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import simkl ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* requireImportTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* simklFactCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          const kept = yield* storeImport(
            redact
              ? yield* redactOtherImports(
                  person,
                  SIMKL_KIND,
                  input.content,
                  redact,
                )
              : person,
            SIMKL_KIND,
            input.original,
            content,
            simklExtension(content),
            {
              content: input.content,
              extension: simklExtension(input.content),
              redact,
            },
          )
          const saved = yield* recordTmdbAnswers(
            db,
            kept.person,
            kept.file,
            rows,
          )
          yield* joinTitles(db, yield* titlesToJoin(yield* simklTconsts(saved)))
          const original = kept.new
            ? undefined
            : simklRecords(saved).find((r) => r.get('file') === kept.file)
          const series = yield* bring(
            db,
            saved,
            kept.new
              ? undefined
              : {
                  file: kept.file,
                  date: pyStrValue(original?.get('date') ?? null),
                },
          )
          const backups = yield* personSimklBackups(saved)
          const report = yield* loadPerson(
            db,
            saved,
            backups,
            input.reportFile ? rows : undefined,
          )
          const after = yield* simklFactCounts(db, person.slug)
          return {
            ...report,
            ...series,
            person: person.slug,
            file: kept.file,
            newFile: kept.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, SIMKL_KIND, taste),
            newFacts: filmFactDifference(after, before),
            warnings: yield* (yield* Run).warnings,
            attributions: backups.answers.size > 0 ? [TMDB_ATTRIBUTION] : [],
          }
        }),
    )
  })

// Which service a Pessoa's ZIP came from, by what is inside: Letterboxd's export has its CSVs (`watched.csv`,
// `ratings.csv`...), Trakt's has its ratings and history JSONs. The import page has one file field and lets the
// server tell them apart (#163). IMDb's ratings come as a CSV, not a ZIP, and are told by their header (#285), as
// is her Watchlist CSV (#643). Simkl's backup is `SimklBackup.json`, alone or in its ZIP (#299). A TV Time backup
// has its records CSV or the Liberator's `movies.json` (#300); TV Time's own export has its `tvtime-*` CSVs or
// JSONs, zipped or one alone (#796). Netflix's viewing history is a CSV of `Title,Date` (#644).

export type ExportSource =
  | 'letterboxd'
  | 'trakt'
  | 'imdb'
  | 'simkl'
  | 'tvtime'
  | 'netflix'

/** The service whose reader takes the file: a ZIP by what it holds, a CSV
 * by its header, a JSON by its keys; null when none does. */
export const exportSource = (content: Uint8Array): ExportSource | null => {
  let names: readonly string[]
  try {
    names = new Zip(Buffer.from(content)).names()
  } catch (error) {
    if (!(error instanceof ZipError)) throw error
    if (isImdbRatings(content) || isImdbWatchlist(content)) return 'imdb'
    if (isNetflixHistory(content)) return 'netflix'
    if (isSimklBackup(content)) return 'simkl'
    return looseMember(content) === undefined ? null : 'tvtime'
  }
  if (isTvTimeBackup(names) || isAppExport(names)) return 'tvtime'
  if (findCsvs(names).size > 0) return 'letterboxd'
  if (names.some(isTraktFile)) return 'trakt'
  return isSimklBackup(content) ? 'simkl' : null
}
