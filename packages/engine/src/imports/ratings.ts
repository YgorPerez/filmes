import { joinTitles, titlesToJoin } from '../catalog/additions.ts'
import type { Tmdb } from '../sources/Tmdb.ts'
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import type { LetterboxdRow } from './backups.ts'
import {
  attempt,
  listedDays,
  withLatestWatchlist,
  type ExportRows,
  storedImports,
  storeImport,
  inCatalog,
  leftOutFilm,
  type LeftOutFilm,
  tasteChange,
  tasteSnapshot,
  type TasteChange,
} from './stored.ts'
import { basename } from 'node:path'
import { Effect } from 'effect'
import { factId, pyFloat } from '../compat/text.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { requireImportTables } from './trakt.ts'

// Python's `csv.DictReader(io.StringIO(text, newline=""), strict=True)` on the default dialect (`excel`): the same
// rows, the same line numbers and the same `csv.Error` messages, which the import shows. A port of CPython 3.12's
// `_csv.c` state machine for that dialect (no escape character, double quotes, no initial-space skipping).

/** Python's `csv.Error`; the message is its `str()`. */
export class CsvError extends Error {
  override readonly name = 'CsvError'
}

/** `csv.field_size_limit()`'s default. */
const FIELD_LIMIT = 131_072

type State =
  | 'start_record'
  | 'start_field'
  | 'in_field'
  | 'in_quoted_field'
  | 'quote_in_quoted_field'
  | 'eat_crnl'

const EOL = null

/** The lines `StringIO(text, newline="")` iterates: split after "\n",
 * "\r" or "\r\n", each with its ending. */
const lines = (text: string): string[] =>
  text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []

/** `csv.reader`: one record per `next()`, `null` at the end (a blank line
 * is an empty record, as Python's). `strict: false` is the default
 * dialect's leniency: a character after a closing quote joins the field,
 * and a file ending inside quotes keeps the field. */
export class CsvReader {
  lineNum = 0
  private readonly lines: string[]
  private at = 0
  private state: State = 'start_record'
  private fields: string[] = []
  private field = ''
  private fieldLength = 0

  private readonly strict: boolean
  private readonly delimiter: string

  /** `delimiter` is the dialect's: a comma, or the `;` or tab of a
   * spreadsheet's export (#645). */
  constructor(text: string, strict = true, delimiter = ',') {
    this.lines = lines(text)
    this.strict = strict
    this.delimiter = delimiter
  }

  private save() {
    this.fields.push(this.field)
    this.field = ''
    this.fieldLength = 0
  }

  private add(char: string) {
    if (this.fieldLength >= FIELD_LIMIT)
      throw new CsvError(`field larger than field limit (${FIELD_LIMIT})`)
    this.field += char
    this.fieldLength += 1
  }

  private endOfLine(char: string | null) {
    this.save()
    this.state = char === EOL ? 'start_record' : 'eat_crnl'
  }

  private process(char: string | null) {
    const newline = char === '\n' || char === '\r'
    switch (this.state) {
      case 'start_record':
        if (char === EOL) return
        if (newline) {
          this.state = 'eat_crnl'
          return
        }
        this.state = 'start_field'
        this.startField(char)
        return
      case 'start_field':
        this.startField(char)
        return
      case 'in_field':
        if (newline || char === EOL) this.endOfLine(char)
        else if (char === this.delimiter) {
          this.save()
          this.state = 'start_field'
        } else this.add(char)
        return
      case 'in_quoted_field':
        if (char === EOL) return
        if (char === '"') this.state = 'quote_in_quoted_field'
        else this.add(char)
        return
      case 'quote_in_quoted_field':
        if (char === '"') {
          this.add(char)
          this.state = 'in_quoted_field'
        } else if (char === this.delimiter) {
          this.save()
          this.state = 'start_field'
        } else if (newline || char === EOL) this.endOfLine(char)
        else if (this.strict)
          throw new CsvError(`'${this.delimiter}' expected after '"'`)
        else {
          this.add(char)
          this.state = 'in_field'
        }
        return
      case 'eat_crnl':
        if (newline) return
        if (char === EOL) this.state = 'start_record'
        else
          throw new CsvError(
            "new-line character seen in unquoted field - do you need to open the file with newline=''?",
          )
        return
    }
  }

  private startField(char: string | null) {
    if (char === '\n' || char === '\r' || char === EOL) this.endOfLine(char)
    else if (char === '"') this.state = 'in_quoted_field'
    else if (char === this.delimiter) this.save()
    else {
      this.add(char)
      this.state = 'in_field'
    }
  }

  /** A method, so the check reads the state the characters left. */
  private inQuotedField(): boolean {
    return this.state === 'in_quoted_field'
  }

  next(): string[] | null {
    this.fields = []
    this.field = ''
    this.fieldLength = 0
    this.state = 'start_record'
    do {
      const line = this.lines[this.at]
      if (line === undefined) {
        if (this.fieldLength !== 0 || this.inQuotedField()) {
          if (this.strict) throw new CsvError('unexpected end of data')
          this.save()
          return this.fields
        }
        return null
      }
      this.at += 1
      this.lineNum += 1
      for (const char of line) this.process(char)
      this.process(EOL)
    } while (this.state !== 'start_record')
    return this.fields
  }
}

/** A row as `DictReader` gives it: each column by its header (`None`
 * where the row is short); a later column with the same header wins. */
export type CsvRow = ReadonlyMap<string, string | null>

/** `csv.DictReader` over the text. `fieldnames` reads the header (null
 * for an empty text); `rows()` yields each non-blank row with the line the
 * reader stopped at, lazily, so an error surfaces where Python's would. */
export class CsvDictReader {
  private readonly reader: CsvReader
  private header: readonly string[] | null | undefined

  constructor(text: string, delimiter = ',') {
    this.reader = new CsvReader(text, true, delimiter)
  }

  get fieldnames(): readonly string[] | null {
    if (this.header === undefined) this.header = this.reader.next()
    return this.header
  }

  *rows(): Generator<{ readonly row: CsvRow; readonly lineNum: number }> {
    const names = this.fieldnames ?? []
    for (;;) {
      const record = this.reader.next()
      if (record === null) return
      if (record.length === 0) continue
      const row = new Map<string, string | null>()
      names.forEach((name, i) => row.set(name, record[i] ?? null))
      yield { row, lineNum: this.reader.lineNum }
    }
  }
}

// The rows of an IMDb ratings CSV ("Your Ratings" > Export, #285), the format `export/imdb.ts` writes: `Const` is
// the tconst, `Your Rating` the rating on IMDb's 1 to 10 and `Date Rated` the day. The other columns are IMDb's
// description of the film, which the Catálogo already has; only the title is kept, for the report of films outside
// it.

interface ImdbRatingRow {
  /** The tconst. */
  readonly film: string
  /** On the Notas' 0.5 to 5 scale: IMDb's rating halved. */
  readonly rating: number
  /** `2025-03-08`. */
  readonly date: string
  readonly title: string | null
  /** An Episódio, by the file's Title Type: no title of the Catálogo. */
  readonly episode?: true
}

const COLUMNS = ['Const', 'Your Rating', 'Date Rated'] as const

export const TCONST = /^tt[0-9]+$/
const RATING = /^(?:[1-9]|10)$/
const DAY = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/

export const invalid = (message: string) => engineError('invalid_file', message)

/** A calendar day written as `YYYY-MM-DD`. */
export const isDay = (text: string): boolean => {
  const match = DAY.exec(text)
  if (match === null) return false
  const date = new Date(`${text}T00:00:00Z`)
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
  )
}

const hasColumns = (reader: CsvDictReader): boolean => {
  const header = new Set(reader.fieldnames ?? [])
  return COLUMNS.every((column) => header.has(column))
}

/** Whether the bytes are an IMDb ratings CSV, by its header: the import
 * page's one file field takes it too (#163). */
export const isImdbRatings = (content: Uint8Array): boolean => {
  const decoded = pyDecodeUtf8(content, true)
  if (decoded.error !== undefined) return false
  try {
    return hasColumns(new CsvDictReader(decoded.text))
  } catch (error) {
    if (error instanceof CsvError) return false
    throw error
  }
}

/** The rows of the CSV, in its order: `name` is the file's name, for the
 * messages. A row that breaks the format throws `invalid_file`. */
const readImdbRatings = (
  name: string,
  content: Uint8Array,
): ImdbRatingRow[] => {
  const decoded = pyDecodeUtf8(content, true)
  if (decoded.error !== undefined)
    throw invalid(`${name}: o CSV do IMDb não está em UTF-8`)
  try {
    const reader = new CsvDictReader(decoded.text)
    if (!hasColumns(reader))
      throw invalid(
        `${name}: CSV sem as colunas Const, Your Rating e Date Rated do IMDb`,
      )
    const rows: ImdbRatingRow[] = []
    for (const { row, lineNum } of reader.rows()) {
      const where = `${name}, linha ${lineNum}`
      const film = (row.get('Const') ?? '').trim()
      if (!TCONST.test(film))
        throw invalid(`${where}: Const não é um ID do IMDb (tt…)`)
      const rating = (row.get('Your Rating') ?? '').trim()
      if (!RATING.test(rating))
        throw invalid(`${where}: nota fora da escala inteira de 1 a 10`)
      const date = (row.get('Date Rated') ?? '').trim()
      if (!isDay(date)) throw invalid(`${where}: data inválida em Date Rated`)
      const title = (row.get('Title') ?? '').trim()
      rows.push({
        film,
        rating: Number(rating) / 2,
        date,
        title: title === '' ? null : title,
        ...(/episode/i.test(row.get('Title Type') ?? '') && { episode: true }),
      })
    }
    return rows
  } catch (error) {
    if (error instanceof CsvError) throw invalid(`${name}: CSV inválido`)
    throw error
  }
}

// The generic CSV of a Pessoa (#645): a spreadsheet, a site filmes does not know or a hand-kept notebook, with the
// columns she mapped. The file is kept as one JSON document (`imports/<slug>/csv-<sha256>.json`): the uploaded
// name, the mapping, the day of the import and the CSV's text, so the rebuild reads it again as she mapped it.
//
// Each row becomes a row of the Letterboxd import's shape, which its loader takes, like the TV Time backup's: a row
// with an IMDb id names its film; one with a title and a year looks first at the Catálogo's titles
// (`catalog-title.ts`) and then goes through Letterboxd's resolution chain and queue. A Nota is read on the scale
// she picked (1–5, 1–10 or 0–100) and taken to the Notas' 0.5 to 5; a date column is optional, and a row without
// one is dated the day of the import.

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
  /** The import's day when the row has none. */
  readonly date: string
  /** Whether the row has no day of its own. */
  readonly undated: boolean
}

const usage = (message: string) => engineError('invalid_usage', message)
const csvMappedFileInvalid = (message: string) =>
  engineError('invalid_file', message)

const CsvMappedFileCOLUMNS = [
  'imdb',
  'title',
  'year',
  'date',
  'rating',
] as const

/** The mapping, checked against the header: `invalid_usage` when it names
 * no film, a column the file lacks, a Nota without its scale or a kind
 * that does not exist. */
const checkMapping = (mapping: CsvMapping, header: readonly string[]): void => {
  if (!CSV_FILE_KINDS.includes(mapping.kind))
    throw usage('o tipo do CSV é Notas, Já vistos ou Watchlist')
  if (!mapping.imdb && !mapping.title)
    throw usage('diga qual coluna tem o ID do IMDb ou o título do filme')
  for (const column of CsvMappedFileCOLUMNS) {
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
const csvReader = (text: string): CsvDictReader =>
  new CsvDictReader(text, delimiterOf(text))

/** The header's columns; `invalid_file` when the text is no CSV. */
const csvHeader = (name: string, text: string): string[] => {
  try {
    return [...(csvReader(text).fieldnames ?? [])]
  } catch (error) {
    if (error instanceof CsvError)
      throw csvMappedFileInvalid(`${name}: CSV inválido`)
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
    throw csvMappedFileInvalid(
      `${where}: nota fora da escala de ${scale === 100 ? 0 : 1} a ${scale}`,
    )
  return value
}

/** The Nota on the Notas' 0.5 to 5, to the nearest half. */
const toNota = (rating: number, scale: CsvScale): number =>
  Math.max(0.5, Math.round((rating / scale) * 10) / 2)

const DMY = /^([0-9]{1,2})[/.-]([0-9]{1,2})[/.-]([0-9]{4})$/

/** A date as `YYYY-MM-DD`: ISO (a time after it is dropped) or the
 * Brazilian day/month/year. */
const dateOf = (cell: string, where: string): string => {
  const dmy = DMY.exec(cell)
  const day = dmy
    ? `${dmy[3]}-${dmy[2]?.padStart(2, '0')}-${dmy[1]?.padStart(2, '0')}`
    : cell.slice(0, 10)
  if (!isDay(day))
    throw csvMappedFileInvalid(`${where}: data inválida (${cell})`)
  return day
}

const yearOf = (cell: string, where: string): number | null => {
  if (cell === '') return null
  if (!/^[0-9]{4}$/.test(cell))
    throw csvMappedFileInvalid(`${where}: ano inválido (${cell})`)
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
    throw csvMappedFileInvalid(`${where}: ${id} não é um ID do IMDb (tt…)`)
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
    undated: date === '',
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
      throw csvMappedFileInvalid(`${document.name}: CSV inválido`)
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

/** The film as a row names it. */
const filmKey = ({ imdb, title, year }: CsvMappedRow) =>
  imdb ?? JSON.stringify([title, year])

/** The document's rows, each undated one of a Watchlist with the day its film
 * went on the list, by the earlier imports of the same file name. */
const rowsSince = (
  document: CsvDocument,
  documents: readonly CsvDocument[],
): CsvMappedRow[] => {
  const rows = readCsvDocument(document)
  if (document.mapping.kind !== 'watchlist' || !rows.some((r) => r.undated))
    return rows
  const listed = listedDays(
    documents
      .filter(
        ({ name, mapping }) =>
          name === document.name && mapping.kind === 'watchlist',
      )
      .map((one) => ({
        day: one.importedOn,
        entries: new Map(
          readCsvDocument(one).map((row) => [
            filmKey(row),
            row.undated ? null : row.date,
          ]),
        ),
      })),
  )
  return rows.map((row) =>
    row.undated ? { ...row, date: listed.get(filmKey(row)) ?? row.date } : row,
  )
}

/** Every row of her documents in the Letterboxd import's shape. */
export const csvLetterboxdRows = (
  documents: readonly CsvDocument[],
): LetterboxdRow[] =>
  newestByName(documents).flatMap((document) =>
    rowsSince(document, documents).map((row) => letterboxdRowOf(row, document)),
  )

// The rows of an IMDb Watchlist CSV (#643): the list's Export, the same shape as "Your Ratings" with `Created` the
// day the title went on the list. Newer exports also carry `Your Rating` and `Date Rated`, empty, so the header
// tells a Watchlist by `Created`, which a ratings CSV lacks.

interface ImdbWatchlistRow {
  /** The tconst. */
  readonly film: string
  /** `2025-04-12`: when it went on the list. */
  readonly date: string
  readonly title: string | null
}

const ImdbWatchlistCOLUMNS = ['Const', 'Created'] as const

const reader = (content: Uint8Array): CsvDictReader | null => {
  const decoded = pyDecodeUtf8(content, true)
  if (decoded.error !== undefined) return null
  try {
    const csv = new CsvDictReader(decoded.text)
    const header = new Set(csv.fieldnames ?? [])
    return ImdbWatchlistCOLUMNS.every((column) => header.has(column))
      ? csv
      : null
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
const readImdbWatchlist = (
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

// The IMDb import (#285): a Pessoa's "Your Ratings" CSV, or her Watchlist CSV (#643), told apart by the header.
// `Const` is the tconst, so a film resolves only by being in the Catálogo; the rest (series, episodes, films the
// Catálogo lacks) is reported, not queued, and comes in once the Catálogo gains it: a title TMDB knows joins it with
// the import (#4185).
//
// Each row is a Nota (and so a Já visto, by the `ja_vistos` view), IMDb's 1 to 10 halved to the 0.5 to 5 of the
// others, read on the Pessoa's Escala like any Nota. Fatos have an `imdb:...` fato_id and Fonte "IMDb de <name>". A
// Watchlist row is a [watchlist] Fato, and each Watchlist CSV holds the whole list of its day, so the latest one
// replaces the earlier ones (`withLatestWatchlist`), like Letterboxd's. Every change reloads the Pessoa's IMDb
// Fatos from all her stored CSVs, so the database can always be rebuilt from filmes-dados.

/** The kind of a Pessoa's `imports:` records this module reads. */
const IMDB_KIND = 'imdb'

/** The tables the IMDb Fatos go to. */
const FACT_TABLES = ['notas', 'watchlist'] as const

/** A row of either CSV: a Nota has its rating, a Watchlist entry none. */
interface ImdbRow {
  readonly film: string
  readonly date: string
  readonly title: string | null
  readonly rating: number | null
  readonly episode?: true
}

/** The rows of one CSV, a Watchlist's or the ratings'. */
const readImdbFile = (name: string, content: Uint8Array): ExportRows<ImdbRow> =>
  isImdbWatchlist(content)
    ? {
        rows: readImdbWatchlist(name, content).map((row) => ({
          ...row,
          rating: null,
        })),
        hasWatchlist: true,
      }
    : { rows: readImdbRatings(name, content), hasWatchlist: false }

const isWatchlist = (row: ImdbRow) => row.rating === null

/** The rows of every CSV the Pessoa has stored, in record order, with the
 * Watchlist of the latest Watchlist CSV only. */
const personImdbFiles = (
  person: Person,
): Effect.Effect<ExportRows<ImdbRow>[], EngineError, Environment | DataStore> =>
  storedImports(person, IMDB_KIND, (path, content) =>
    attempt(() => readImdbFile(basename(path), content)),
  )

const personImdbRows = (
  person: Person,
): Effect.Effect<ImdbRow[], EngineError, Environment | DataStore> =>
  Effect.map(personImdbFiles(person), (files) =>
    withLatestWatchlist(files, isWatchlist),
  )

/** The tconsts the rows name, for what the Catálogo lacks to join it. */
const tconstsOf = (rows: ReadonlyArray<ImdbRow>) =>
  rows.filter((row) => !row.episode).map((row) => row.film)

/** `tconstsOf` every CSV she has stored. */
export const imdbTconsts = (person: Person) =>
  Effect.map(personImdbRows(person), tconstsOf)

/** Writes one row's Fato: a Nota, or a [watchlist] entry. */
const insertRow = (
  db: Connection,
  person: Person,
  row: ImdbRow,
  source: string,
): Effect.Effect<void, SqliteError> =>
  row.rating === null
    ? db.run(
        `INSERT INTO watchlist (fato_id, pessoa, filme_id, fonte, data)
         VALUES (?, ?, shown_title(?), ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(IMDB_KIND, 'watchlist', person.slug, row.film, row.date),
        person.slug,
        row.film,
        source,
        row.date,
      )
    : db.run(
        `INSERT INTO notas (fato_id, pessoa, filme_id, fonte, data, nota)
         VALUES (?, ?, shown_title(?), ?, ?, ?) ON CONFLICT(fato_id) DO NOTHING`,
        factId(
          IMDB_KIND,
          'notas',
          person.slug,
          row.film,
          row.date,
          pyFloat(row.rating),
        ),
        person.slug,
        row.film,
        source,
        row.date,
        row.rating,
      )

/** A rated title the Catálogo does not have. */
export interface ImdbOutside {
  readonly film: string
  readonly title: string | null
}

/** Replaces the Pessoa's IMDb Fatos by those of the rows; the titles left
 * out, each once, in the order the rows had them. */
const loadPerson = (
  db: Connection,
  person: Person,
  rows: readonly ImdbRow[],
): Effect.Effect<ImdbOutside[], SqliteError> =>
  Effect.gen(function* () {
    for (const table of FACT_TABLES)
      yield* db.run(
        `DELETE FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'imdb:%'`,
        person.slug,
      )
    const source = `IMDb de ${person.name}`
    const known = new Map<string, boolean>()
    const outside = new Map<string, ImdbOutside>()
    for (const row of rows) {
      let inCatalog = known.get(row.film)
      if (inCatalog === undefined) {
        inCatalog =
          (yield* db.get('SELECT 1 FROM filmes WHERE id = ?', row.film)) !==
          undefined
        known.set(row.film, inCatalog)
      }
      if (!inCatalog) {
        if (!outside.has(row.film))
          outside.set(row.film, { film: row.film, title: row.title })
        continue
      }
      yield* insertRow(db, person, row, source)
    }
    return [...outside.values()]
  })

/** Redoes every Pessoa's IMDb Fatos: the rebuild. */
export const loadImdbRatings = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.gen(function* () {
    for (const person of yield* readPeople) {
      const rows = yield* personImdbRows(person)
      if (rows.length > 0) yield* loadPerson(db, person, rows)
    }
  })

/** Every IMDb Fato wiped and loaded again, in its own write: what the app
 * runs on start (#104), like `reloadTrakt`. */
export const reloadImdb: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write((db) =>
    Effect.gen(function* () {
      for (const table of FACT_TABLES)
        yield* db.run(`DELETE FROM ${table} WHERE fato_id LIKE 'imdb:%'`)
      yield* loadImdbRatings(db)
    }),
  ),
)

/** Redoes the Pessoa's IMDb Fatos from the CSVs she has now, even none. */
export const reloadPersonImdb = (
  db: Connection,
  person: Person,
): Effect.Effect<void, EngineError | SqliteError, Environment | DataStore> =>
  Effect.flatMap(personImdbRows(person), (rows) =>
    Effect.asVoid(loadPerson(db, person, rows)),
  )

/** The titles of all her CSVs the Catálogo does not have, each once
 * (#348): what the notice of each import said was left out. */
export const imdbLeftOut = (
  db: Connection,
  person: Person,
): Effect.Effect<
  LeftOutFilm[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    const outside = new Map<string, LeftOutFilm>()
    for (const row of yield* personImdbRows(person))
      if (!outside.has(row.film) && !(yield* inCatalog(db, row.film)))
        outside.set(row.film, leftOutFilm({ name: row.title, imdb: row.film }))
    return [...outside.values()]
  })

export type ImdbFactCounts = Readonly<Record<'ratings' | 'watchlist', number>>

const countIn = (
  db: Connection,
  table: (typeof FACT_TABLES)[number],
  slug: string,
): Effect.Effect<number, SqliteError> =>
  Effect.map(
    db.get(
      `SELECT count(*) AS n FROM ${table} WHERE pessoa = ? AND fato_id LIKE 'imdb:%'`,
      slug,
    ),
    (row) => Number(row?.n ?? 0),
  )

export const imdbFactCounts = (
  db: Connection,
  slug: string,
): Effect.Effect<ImdbFactCounts, SqliteError> =>
  Effect.all({
    ratings: countIn(db, 'notas', slug),
    watchlist: countIn(db, 'watchlist', slug),
  })

export interface ImdbImport {
  readonly matched?: number
  readonly person: string
  /** The kept copy, relative to filmes-dados. */
  readonly file: string
  /** False when the same file had been imported before. */
  readonly newFile: boolean
  readonly facts: ImdbFactCounts
  readonly newFacts: ImdbFactCounts
  /** What she sees on her Notas: new, changed and repeated Notas (#274). */
  readonly changes: TasteChange
  /** Titles the Catálogo does not have, from all her CSVs. */
  readonly outsideCatalog: readonly ImdbOutside[]
}

export interface ImdbImportInput {
  /** Limit the resolution report to this upload. */
  readonly reportFile?: boolean
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The file's name as uploaded: the messages and the record show it. */
  readonly original: string
  /** The CSV's bytes. */
  readonly content: Uint8Array
  /** Who asked: the commit's author. */
  readonly author: Author
}

/** Imports a Pessoa's IMDb ratings or Watchlist CSV: keeps it and reloads her IMDb
 * Fatos from all her CSVs. */
export const importImdb = (
  input: ImdbImportInput,
): Effect.Effect<
  ImdbImport,
  EngineError | SqliteError | GitError,
  Environment | Sqlite | Run | Tmdb | DataStore
> =>
  Effect.gen(function* () {
    const file = yield* attempt(() =>
      readImdbFile(input.original, input.content),
    )
    const joining = yield* titlesToJoin(tconstsOf(file.rows))
    const writer = yield* DataStore
    return yield* writer.transaction(
      {
        author: input.author,
        message: `import imdb ${input.person}: ${input.original}`,
      },
      (db) =>
        Effect.gen(function* () {
          yield* requireImportTables(db)
          const person = yield* resolvePerson(input.person)
          const before = yield* imdbFactCounts(db, person.slug)
          const taste = yield* tasteSnapshot(db, person.slug)
          yield* joinTitles(db, joining)
          const stored = yield* personImdbFiles(person)
          const outsideCatalog = yield* loadPerson(
            db,
            person,
            withLatestWatchlist([...stored, file], isWatchlist),
          )
          const ids = new Set(file.rows.map((row) => row.film))
          const outside = input.reportFile
            ? outsideCatalog.filter((row) => ids.has(row.film))
            : outsideCatalog
          const after = yield* imdbFactCounts(db, person.slug)
          const kept = yield* storeImport(
            person,
            IMDB_KIND,
            input.original,
            input.content,
            'csv',
          )
          return {
            person: person.slug,
            file: kept.file,
            newFile: kept.new,
            facts: after,
            changes: yield* tasteChange(db, person.slug, IMDB_KIND, taste),
            newFacts: {
              ratings: after.ratings - before.ratings,
              watchlist: after.watchlist - before.watchlist,
            },
            outsideCatalog: outside,
            ...(input.reportFile && { matched: ids.size - outside.length }),
          }
        }),
    )
  })
