// The generic CSV of a Pessoa (#645): a spreadsheet, a site filmes does not
// know or a hand-kept notebook, with the columns she mapped. The file is
// kept as one JSON document (`imports/<slug>/csv-<sha256>.json`): the
// uploaded name, the mapping, the day of the import and the CSV's text, so
// the rebuild reads it again as she mapped it.
//
// Each row becomes a row of the Letterboxd import's shape, which its
// loader takes, like the TV Time backup's: a row with an IMDb id names its
// film; one with a title and a year looks first at the Catálogo's titles
// (`catalog-title.ts`) and then goes through Letterboxd's resolution chain
// and queue. A Nota is read on the scale she picked (1–5, 1–10 or 0–100)
// and taken to the Notas' 0.5 to 5; a date column is optional, and a row
// without one is dated the day of the import.
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import { engineError } from '../runtime/EngineError.ts'
import { CsvDictReader, CsvError, type CsvRow } from './csv.ts'
import { isDay, TCONST } from './imdb-ratings.ts'
import type { LetterboxdRow } from './letterboxd-export.ts'

/** The kind of a Pessoa's `imports:` records, and the start of the
 * `fato_id` of the Fatos they give. */
export const CSV_KIND = 'csv'

export const CSV_FILE_KINDS = ['ratings', 'seen', 'watchlist'] as const
/** What the file holds: Notas, Já vistos or Watchlist. */
export type CsvFileKind = (typeof CSV_FILE_KINDS)[number]

export const CSV_SCALES = [5, 10, 100] as const
/** The Nota's scale in the file: 1 to 5, 1 to 10 or 0 to 100. */
export type CsvScale = (typeof CSV_SCALES)[number]

/** The columns she mapped, each by its header. */
export interface CsvMapping {
  readonly kind: CsvFileKind
  /** The IMDb id (tt…); a cell that is none falls back to the title. */
  readonly imdb?: string | undefined
  readonly title?: string | undefined
  readonly year?: string | undefined
  readonly date?: string | undefined
  readonly rating?: string | undefined
  /** Required with `rating`. */
  readonly scale?: CsvScale | undefined
}

/** What the kept JSON document holds. */
export interface CsvDocument {
  /** The uploaded file's name: the Fonte's, and a newer import with the
   * same name replaces this one. */
  readonly name: string
  readonly mapping: CsvMapping
  /** The import's day, the date of a row without one. */
  readonly importedOn: string
  readonly text: string
}

/** One row read, before any resolution. */
export interface CsvMappedRow {
  readonly line: number
  readonly imdb: string | null
  readonly title: string | null
  readonly year: number | null
  /** As the file has it, on its scale. */
  readonly rating: number | null
  readonly date: string
}

const usage = (message: string) => engineError('invalid_usage', message)
const invalid = (message: string) => engineError('invalid_file', message)

const COLUMNS = ['imdb', 'title', 'year', 'date', 'rating'] as const

/** The mapping, checked against the header: `invalid_usage` when it names
 * no film, a column the file lacks, a Nota without its scale or a kind
 * that does not exist. */
export const checkMapping = (
  mapping: CsvMapping,
  header: readonly string[],
): void => {
  if (!CSV_FILE_KINDS.includes(mapping.kind))
    throw usage('o tipo do CSV é Notas, Já vistos ou Watchlist')
  if (!mapping.imdb && !mapping.title)
    throw usage('diga qual coluna tem o ID do IMDb ou o título do filme')
  for (const column of COLUMNS) {
    const name = mapping[column]
    if (name && !header.includes(name))
      throw usage(`o CSV não tem a coluna ${name}`)
  }
  if (mapping.kind === 'ratings' && !mapping.rating)
    throw usage('um CSV de Notas precisa da coluna da nota')
  if (mapping.rating && !CSV_SCALES.includes(mapping.scale as CsvScale))
    throw usage('diga a escala da nota: 1 a 5, 1 a 10 ou 0 a 100')
}

/** The text of the bytes: UTF-8 (with or without BOM), else the Windows
 * encoding a spreadsheet saves in. */
export const csvText = (content: Uint8Array): string => {
  const decoded = pyDecodeUtf8(content, true)
  return decoded.error === undefined
    ? decoded.text
    : new TextDecoder('windows-1252').decode(content)
}

/** The delimiter of the header line: a comma, or a spreadsheet's `;` or
 * tab when the line has more of them. */
const delimiterOf = (text: string): string => {
  const first = text.split(/\r\n|\r|\n/, 1)[0] ?? ''
  const count = (char: string) => first.split(char).length - 1
  const [best] = [',', ';', '\t'].sort((a, b) => count(b) - count(a))
  return best ?? ','
}

/** A reader over the text, with its delimiter. */
export const csvReader = (text: string): CsvDictReader =>
  new CsvDictReader(text, delimiterOf(text))

/** The header's columns; `invalid_file` when the text is no CSV. */
export const csvHeader = (name: string, text: string): string[] => {
  try {
    return [...(csvReader(text).fieldnames ?? [])]
  } catch (error) {
    if (error instanceof CsvError) throw invalid(`${name}: CSV inválido`)
    throw error
  }
}

const RANGES: Readonly<Record<CsvScale, readonly [number, number]>> = {
  5: [0.5, 5],
  10: [1, 10],
  100: [0, 100],
}

/** A Nota on the file's scale, as a number: "8", "8,5" or "8.5". */
const ratingOf = (cell: string, scale: CsvScale, where: string): number => {
  const value = Number(cell.replace(',', '.'))
  const [low, high] = RANGES[scale]
  if (!Number.isFinite(value) || value < low || value > high)
    throw invalid(
      `${where}: nota fora da escala de ${scale === 100 ? 0 : 1} a ${scale}`,
    )
  return value
}

/** The Nota on the Notas' 0.5 to 5, to the nearest half. */
export const toNota = (rating: number, scale: CsvScale): number =>
  Math.max(0.5, Math.round((rating / scale) * 10) / 2)

const DMY = /^([0-9]{1,2})[/.-]([0-9]{1,2})[/.-]([0-9]{4})$/

/** A date as `YYYY-MM-DD`: ISO (a time after it is dropped) or the
 * Brazilian day/month/year. */
const dateOf = (cell: string, where: string): string => {
  const dmy = DMY.exec(cell)
  const day = dmy
    ? `${dmy[3]}-${dmy[2]?.padStart(2, '0')}-${dmy[1]?.padStart(2, '0')}`
    : cell.slice(0, 10)
  if (!isDay(day)) throw invalid(`${where}: data inválida (${cell})`)
  return day
}

const yearOf = (cell: string, where: string): number | null => {
  if (cell === '') return null
  if (!/^[0-9]{4}$/.test(cell))
    throw invalid(`${where}: ano inválido (${cell})`)
  return Number(cell)
}

const cellOf = (row: CsvRow, column: string | undefined): string =>
  column ? (row.get(column) ?? '').trim() : ''

/** One row of the file; null when it names no film (a blank line of the
 * spreadsheet). */
const mappedRow = (
  row: CsvRow,
  line: number,
  document: CsvDocument,
): CsvMappedRow | null => {
  const { mapping } = document
  const where = `${document.name}, linha ${line}`
  const id = cellOf(row, mapping.imdb)
  const imdb = TCONST.test(id) ? id : null
  // One column may hold either: the id when it is one, else the title.
  const title =
    imdb !== null && mapping.title === mapping.imdb
      ? ''
      : cellOf(row, mapping.title)
  if (imdb === null && title === '') {
    if (id === '') return null
    throw invalid(`${where}: ${id} não é um ID do IMDb (tt…)`)
  }
  const rating = cellOf(row, mapping.rating)
  const date = cellOf(row, mapping.date)
  return {
    line,
    imdb,
    title: title === '' ? null : title,
    year: yearOf(cellOf(row, mapping.year), where),
    rating:
      rating === '' || mapping.scale === undefined
        ? null
        : ratingOf(rating, mapping.scale, where),
    date: date === '' ? document.importedOn : dateOf(date, where),
  }
}

/** The rows of the document, in its order. A mapping that does not fit
 * the header throws `invalid_usage`, a row that breaks it `invalid_file`. */
export const readCsvDocument = (document: CsvDocument): CsvMappedRow[] => {
  checkMapping(document.mapping, csvHeader(document.name, document.text))
  try {
    const rows: CsvMappedRow[] = []
    for (const { row, lineNum } of csvReader(document.text).rows()) {
      const mapped = mappedRow(row, lineNum, document)
      if (mapped !== null) rows.push(mapped)
    }
    return rows
  } catch (error) {
    if (error instanceof CsvError)
      throw invalid(`${document.name}: CSV inválido`)
    throw error
  }
}

/** Which Letterboxd file a row is like: a Nota, a Já visto (with its Nota,
 * when a Já vistos file has one) or a Watchlist entry. */
const fileOf = (kind: CsvFileKind, rated: boolean): LetterboxdRow['file'] => {
  if (kind === 'watchlist') return 'watchlist'
  if (!rated) return 'watched'
  return kind === 'ratings' ? 'ratings' : 'diary'
}

/** The row in the Letterboxd import's shape: Fonte "CSV <name> de
 * <Pessoa>", `fato_id` starting `csv:`. */
export const letterboxdRowOf = (
  row: CsvMappedRow,
  document: CsvDocument,
): LetterboxdRow => {
  const { kind, scale } = document.mapping
  const rating =
    row.rating === null || scale === undefined || kind === 'watchlist'
      ? null
      : toNota(row.rating, scale)
  return {
    file: fileOf(kind, rating !== null),
    name: row.title ?? row.imdb ?? '',
    year: row.year,
    date: row.date,
    watchedOn: null,
    rating,
    review: null,
    tags: [],
    tmdb: null,
    origin: `CSV ${document.name}`,
    factKind: CSV_KIND,
    imdb: row.imdb,
    byCatalogTitle: row.imdb === null,
  }
}

/** The document as kept: JSON, the keys in a fixed order. */
export const encodeCsvDocument = (document: CsvDocument): Uint8Array =>
  new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`)

const isScale = (value: unknown): value is CsvScale =>
  CSV_SCALES.includes(value as CsvScale)

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** The kept document back; `invalid_data` when it is not one. */
export const decodeCsvDocument = (
  path: string,
  content: Uint8Array,
): CsvDocument => {
  const broken = () =>
    engineError('invalid_data', `${path}: documento do CSV inválido`)
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(content))
  } catch {
    throw broken()
  }
  const doc = (parsed ?? {}) as Record<string, unknown>
  const mapping = (doc.mapping ?? {}) as Record<string, unknown>
  const name = text(doc.name)
  const importedOn = text(doc.importedOn)
  if (
    name === undefined ||
    importedOn === undefined ||
    typeof doc.text !== 'string' ||
    !CSV_FILE_KINDS.includes(mapping.kind as CsvFileKind)
  )
    throw broken()
  return {
    name,
    importedOn,
    text: doc.text,
    mapping: {
      kind: mapping.kind as CsvFileKind,
      imdb: text(mapping.imdb),
      title: text(mapping.title),
      year: text(mapping.year),
      date: text(mapping.date),
      rating: text(mapping.rating),
      scale: isScale(mapping.scale) ? mapping.scale : undefined,
    },
  }
}

/** The documents in record order, each file name's newest only. */
export const newestByName = (
  documents: readonly CsvDocument[],
): CsvDocument[] =>
  documents.filter(
    (document, i) =>
      documents.findLastIndex((other) => other.name === document.name) === i,
  )

/** Every row of her documents in the Letterboxd import's shape. */
export const csvLetterboxdRows = (
  documents: readonly CsvDocument[],
): LetterboxdRow[] =>
  newestByName(documents).flatMap((document) =>
    readCsvDocument(document).map((row) => letterboxdRowOf(row, document)),
  )
