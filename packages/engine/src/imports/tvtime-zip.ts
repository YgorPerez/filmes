// What both readers of a TV Time backup share (#300, #517): the members
// they open, the ZIP and its errors, and how they read a day, a CSV and a
// JSON list. `tvtime-backup.ts` reads the films, `tvtime-shows-backup.ts`
// the Séries de TV and their episodes.
import { pyStrip } from '../compat/text.ts'
import { csvRow } from '../export/csv.ts'
import { pyDecodeUtf8 } from '../compat/utf8.ts'
import { engineError } from '../runtime/EngineError.ts'
import { CsvDictReader, CsvError } from './csv.ts'
import { Zip, ZipError } from './zip.ts'

/** The GDPR export's films (and, in old exports, episodes with no show id,
 * which the import does not read). */
export const RECORDS = 'tracking-prod-records.csv'
/** The GDPR export's episodes and followed shows, by TheTVDB ids. */
const RECORDS_V2 = 'tracking-prod-records-v2.csv'
const RATINGS = /^ratings-[a-z0-9-]*votes\.csv$/
export const MOVIES = 'movies.json'
export const SHOWS = 'shows.json'

export const TCONST = /^tt[0-9]+$/
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/

export const invalid = (message: string) => engineError('invalid_file', message)

export const baseName = (path: string): string => path.split('/').at(-1) ?? path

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
export const dayOf = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const day = pyStrip(value).slice(0, 10)
  return isDay(day) ? day : null
}

export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined

export const csvText = (zip: Zip, path: string, name: string): string => {
  const decoded = pyDecodeUtf8(zip.read(path), true)
  if (decoded.error !== undefined)
    throw invalid(`${name}: ${baseName(path)} não está em UTF-8`)
  return decoded.text
}

/** A JSON member that must be a list; `what` names its items. */
export const jsonList = (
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

export type BackupMembers =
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
export const withZip = <A>(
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
export const membersOf = (zip: Zip, name: string): BackupMembers => {
  const members = backupMembers(zip)
  if (members === null)
    throw invalid(
      `${name}: o ZIP não tem o ${RECORDS} do export do TV Time nem o ${MOVIES} do TV Time Liberator`,
    )
  return members
}

/** A CSV member with only `columns` and the rows `keep` takes. */
export const keptCsv = (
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
export const jsonMember = (path: string, value: unknown) => ({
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
export const voteLevel = (voteKey: string): number | undefined => {
  const level = /^stars_wording_scalev2-([0-9]+)$/.exec(pyStrip(voteKey))?.[1]
  return level === undefined ? undefined : LEVELS[level]
}

/** Reads a ratings file, checking its columns. */
export const ratingsReader = (zip: Zip, path: string, name: string) => {
  const reader = new CsvDictReader(csvText(zip, path, name))
  const columns = new Set(reader.fieldnames ?? [])
  if (!columns.has('uuid') || !columns.has('vote_key'))
    throw invalid(`${name}: ${baseName(path)} sem as colunas uuid e vote_key`)
  return reader
}
