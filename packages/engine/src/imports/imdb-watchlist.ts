// The rows of an IMDb Watchlist CSV (#643): the list's Export, the same
// shape as "Your Ratings" with `Created` the day the title went on the
// list. Newer exports also carry `Your Rating` and `Date Rated`, empty, so
// the header tells a Watchlist by `Created`, which a ratings CSV lacks.
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import { CsvDictReader, CsvError } from './csv.ts'
import { invalid, isDay, TCONST } from './imdb-ratings.ts'

export interface ImdbWatchlistRow {
  /** The tconst. */
  readonly film: string
  /** `2025-04-12`: when it went on the list. */
  readonly date: string
  readonly title: string | null
}

const COLUMNS = ['Const', 'Created'] as const

const reader = (content: Uint8Array): CsvDictReader | null => {
  const decoded = pyDecodeUtf8(content, true)
  if (decoded.error !== undefined) return null
  try {
    const csv = new CsvDictReader(decoded.text)
    const header = new Set(csv.fieldnames ?? [])
    return COLUMNS.every((column) => header.has(column)) ? csv : null
  } catch (error) {
    if (error instanceof CsvError) return null
    throw error
  }
}

/** Whether the bytes are an IMDb Watchlist CSV, by its header. */
export const isImdbWatchlist = (content: Uint8Array): boolean =>
  reader(content) !== null

/** The rows of the Watchlist CSV, in its order; `name` is the file's name,
 * for the messages. A row that breaks the format throws `invalid_file`. */
export const readImdbWatchlist = (
  name: string,
  content: Uint8Array,
): ImdbWatchlistRow[] => {
  const csv = reader(content)
  if (csv === null) throw invalid(`${name}: CSV da Watchlist do IMDb inválido`)
  try {
    const rows: ImdbWatchlistRow[] = []
    for (const { row, lineNum } of csv.rows()) {
      const where = `${name}, linha ${lineNum}`
      const film = (row.get('Const') ?? '').trim()
      if (!TCONST.test(film))
        throw invalid(`${where}: Const não é um ID do IMDb (tt…)`)
      const date = (row.get('Created') ?? '').trim().slice(0, 10)
      if (!isDay(date)) throw invalid(`${where}: data inválida em Created`)
      const title = (row.get('Title') ?? '').trim()
      rows.push({ film, date, title: title === '' ? null : title })
    }
    return rows
  } catch (error) {
    if (error instanceof CsvError) throw invalid(`${name}: CSV inválido`)
    throw error
  }
}
