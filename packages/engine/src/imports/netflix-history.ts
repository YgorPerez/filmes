// The "Viewing activity" a Netflix profile downloads (#644),
// NetflixViewingHistory.csv: two columns, `Title,Date`, one row per
// viewing, newest first. The title is in the profile's language (pt-BR for
// a Brazilian account) and has no year; a series episode is "Show:
// Temporada 1: Episode". The date is in the profile's locale: day/month/
// year in Brazil, month/day/two-digit year in the US.
//
// Each film row becomes a row of the Letterboxd import's shape, a Já visto
// of its day without a Nota, which that loader takes like the generic
// CSV's: the title looks at every film of the Catálogo, of any year
// (`catalog-title.ts`), and otherwise waits in the shared queue. A series
// row is left out (map #460 owns series) and only counted.
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import { engineError } from '../runtime/EngineError.ts'
import { CsvDictReader, CsvError } from './csv.ts'
import { isDay } from './imdb-ratings.ts'
import type { LetterboxdRow } from './letterboxd-export.ts'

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

const invalid = (message: string) => engineError('invalid_file', message)

const textOf = (content: Uint8Array): string | null => {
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
export const isNetflixHistory = (content: Uint8Array): boolean => {
  const text = textOf(content)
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
  const text = textOf(content)
  if (text === null || !isNetflixHistory(content))
    throw invalid(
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
      if (title === '') throw invalid(`${where}: linha sem título`)
      const day = dayOf(date, dmy)
      if (day === null) throw invalid(`${where}: data inválida (${date})`)
      if (isNetflixSeries(title)) series += 1
      else rows.push(rowOf(title, day))
    }
    return { rows, series }
  } catch (error) {
    if (error instanceof CsvError) throw invalid(`${name}: CSV inválido`)
    throw error
  }
}
