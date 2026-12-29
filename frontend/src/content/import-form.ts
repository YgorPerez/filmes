import { reportFailure } from '@filmes/finder/failure-report'
import type { CsvMapping, CsvPreview } from '@filmes/engine'
import { field, type MutationFields } from './form-fields'
import type { QueueActionCommand } from './import-actions'

// What the imports page sends, and how the server reads it. A file of its own: every page loads
// `gallery-search.ts`, and only the imports read this (#3540).

// The generic CSV's mapping (#645): what the mapper on the imports page sends, the header it reads in the browser to
// offer the columns, and the preview the server answers with. Shared by the page and the server, so nothing here
// imports the engine's code (its types only).

/** What the file holds, as the form names it, to the engine's kind. */
export const CSV_KINDS = {
  notas: 'ratings',
  vistos: 'seen',
  lista: 'watchlist',
} as const satisfies Record<string, CsvMapping['kind']>

export type CsvKindField = keyof typeof CSV_KINDS

/** The form's field of each mapped column. */
export const CSV_COLUMNS = {
  imdb: 'col-imdb',
  title: 'col-titulo',
  year: 'col-ano',
  date: 'col-data',
  rating: 'col-nota',
} as const

export type CsvColumn = keyof typeof CSV_COLUMNS

const SCALES = new Set(['5', '10', '100'])

/** The mapping the form sends; null when its kind or scale is none the
 * engine takes (the engine checks the columns against the file). */
export function csvMappingOf(form: MutationFields): CsvMapping | null {
  const kind = CSV_KINDS[field(form, 'tipo') as CsvKindField]
  if (kind === undefined) return null
  const scale = field(form, 'escala')
  if (scale !== undefined && !SCALES.has(scale)) return null
  const column = (name: CsvColumn) => field(form, CSV_COLUMNS[name])
  return {
    kind,
    imdb: column('imdb'),
    title: column('title'),
    year: column('year'),
    date: column('date'),
    rating: column('rating'),
    scale: scale === undefined ? undefined : (Number(scale) as 5 | 10 | 100),
  }
}

/** The text of a file's bytes as the engine reads them: UTF-8, else the
 * Windows encoding a spreadsheet saves in. */
export function csvTextOf(bytes: Uint8Array, requireHeader = false): string {
  try {
    return new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^﻿/, '')
  } catch {
    // Spreadsheets from older versions of Excel need a legacy decoder.
    const csv = new TextDecoder('windows-1252').decode(bytes)
    if (requireHeader && !/^[^\r\n]*[,;\t]/.test(csv)) {
      // A single title column has no delimiter. Require a header and a data row.
      if (!/^[^\r\n]+[\r\n]+\s*\S/.test(csv)) return ''
    }
    return csv
  }
}

/** The fields of one CSV line, with `delimiter`; quotes as Excel writes
 * them. */
function splitLine(line: string, delimiter: string): string[] {
  const fields: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted && char === '"' && line[i + 1] === '"') {
      current += '"'
      i++
    } else if (char === '"') quoted = !quoted
    else if (char === delimiter && !quoted) {
      fields.push(current)
      current = ''
    } else current += char
  }
  fields.push(current)
  return fields
}

/** The header's columns, as the engine reads them: the delimiter is the
 * comma, `;` or tab the first line has most of. Empty names are left out. */
export function csvColumnsOf(text: string): string[] {
  const first = text.split(/\r\n|\r|\n/, 1)[0] ?? ''
  const count = (char: string) => first.split(char).length - 1
  const [delimiter = ','] = [',', ';', '\t'].sort((a, b) => count(b) - count(a))
  return splitLine(first, delimiter).filter((name) => name !== '')
}

/** The column the mapper picks first for a field, by its name: "Título",
 * "Title" and "Nome" are the title. */
const GUESSES: Readonly<Record<CsvColumn, RegExp>> = {
  imdb: /^(?:const|imdb(?:[ _-]?id)?|tconst|id)$/i,
  title: /^(?:t[ií]tulo|title|name|nome|filme|film|movie)$/i,
  year: /^(?:ano|year|lan[cç]amento)$/i,
  date: /^(?:data|date|visto em|watched(?:[ _]date)?|date rated|created)$/i,
  rating: /^(?:nota|rating|your rating|avalia[cç][aã]o|score)$/i,
}

export const guessColumn = (
  columns: readonly string[],
  of: CsvColumn,
): string => columns.find((name) => GUESSES[of].test(name.trim())) ?? ''

/** The preview as the page shows it, or why it could not be made. */
export type CsvPreviewAnswer =
  | { ok: true; preview: CsvPreview }
  | { ok: false; message: string }

/** What the mapper asks the server for the preview. */
export type CsvPreviewRequest = {
  person: string
  original: string
  text: string
  mapping: CsvMapping
}

export type CsvPreviewer = (
  request: CsvPreviewRequest,
) => Promise<CsvPreviewAnswer>

const KINDS = new Set<string>(Object.values(CSV_KINDS))
const SCALE_VALUES = new Set<unknown>([5, 10, 100])
const MAX_TEXT = 20 * 1024 * 1024

const optional = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/** The preview request a server function takes; anything else throws. */
export function csvPreviewRequest(value: unknown): CsvPreviewRequest {
  const { person, original, text, mapping } = (value ?? {}) as Record<
    string,
    unknown
  >
  const map = (mapping ?? {}) as Record<string, unknown>
  if (
    typeof person !== 'string' ||
    person === '' ||
    typeof original !== 'string' ||
    typeof text !== 'string' ||
    text.length > MAX_TEXT ||
    invalidCsvText(text) ||
    !KINDS.has(map.kind as string) ||
    (map.scale !== undefined && !SCALE_VALUES.has(map.scale))
  )
    throw new Error('CSV preview request required')
  return {
    person,
    original,
    text,
    mapping: {
      kind: map.kind as CsvMapping['kind'],
      imdb: optional(map.imdb),
      title: optional(map.title),
      year: optional(map.year),
      date: optional(map.date),
      rating: optional(map.rating),
      scale: map.scale as CsvMapping['scale'],
    },
  }
}

// What the Imports pages can ask and what they hear back in their query. A Pessoa's imports page posts to
// `/importar/<slug>/acao` (an upload, the RSS, removing an import); the resolution queue posts to `/fila/acao`.
// Shared by the pages and the server (`platform/imports.ts`), so nothing here imports the engine.

/** A file as uploaded (a ZIP, IMDb's CSV or Simkl's JSON): its name and its
 * bytes. */
type Upload = { original: string; content: Uint8Array }

/** What the Dono asks on a Pessoa's imports page. The upload says nothing
 * of where the file came from: the server tells it by what is inside. */
export type ImportAction =
  | ({ kind: 'upload' } & Upload)
  | { kind: 'rss'; user: string }
  | { kind: 'remove'; file: string }
  // Her Trakt by the API (#269): a public username, or null for her
  // connected account or the username she was linked to before.
  | { kind: 'trakt-sync'; user: string | null }
  // "Enviar tudo ao Trakt" (#1301): her Já vistos and Notas to her own
  // connected account, only on her own page.
  | { kind: 'trakt-send' }
  // A CSV of anywhere, with the columns she mapped (#645).
  | ({ kind: 'csv'; mapping: CsvMapping } & Upload)

/** What the engine runs: the upload once its service is known. */
export type ImportRun =
  | ({
      kind: 'letterboxd' | 'trakt' | 'imdb' | 'simkl' | 'tvtime' | 'netflix'
    } & Upload)
  | Exclude<ImportAction, { kind: 'upload' }>

/** What the Dono decides on the queue. */
export type QueueAction =
  | { kind: 'confirm'; id: string; film: string }
  | { kind: 'discard'; id: string; reason: string }
  | { kind: 'reopen'; id: string }
  | { kind: 'reprocess' }

/** The biggest upload the server reads: a Letterboxd, Trakt or Simkl
 * export of years of films, or IMDb's CSV, is a few megabytes. Nginx lets 25 MB
 * through. */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024

export const isGzip = (bytes: Uint8Array) => bytes[0] === 31 && bytes[1] === 139

// Never forward gzip headers, trailing bytes or additional members. ISIZE
// alone cannot enforce the cap: it wraps and can be forged.
export async function unpackAnimeXml(bytes: Uint8Array<ArrayBuffer>) {
  const { cleanAnimeXml } = await import('@filmes/engine/anime-xml')
  if (!isGzip(bytes)) return cleanAnimeXml(bytes)
  const broken = { reason: 'anime_gzip' } as const
  if (bytes.length < 18) return broken
  const size = new DataView(
    bytes.buffer,
    bytes.byteOffset,
    bytes.length,
  ).getUint32(bytes.length - 4, true)
  if (size > MAX_UPLOAD_BYTES) return { reason: 'anime_large' } as const
  if (!size) return broken
  try {
    // Bound each inflate step too, even with a forged small trailer.
    let cursor = 0
    const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        const end = Math.min(cursor + 4096, bytes.length)
        controller.enqueue(bytes.subarray(cursor, end))
        cursor = end
        if (cursor === bytes.length) controller.close()
      },
    }).pipeThrough(new DecompressionStream('gzip'))
    const reader = stream.getReader()
    const decoded = new Uint8Array(size)
    let offset = 0
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      if (offset + chunk.value.length > size) {
        await reader.cancel()
        return broken
      }
      decoded.set(chunk.value, offset)
      offset += chunk.value.length
    }
    if (offset !== size) return broken
    return cleanAnimeXml(decoded)
  } catch {
    // Report only the compression failure, never the private payload.
    return broken
  }
}

/** A Letterboxd user, as the engine takes it. */
const LETTERBOXD_USER = '[A-Za-z0-9_]+'

const USER_FORMS = [
  new RegExp(`^@?(${LETTERBOXD_USER})$`),
  new RegExp(
    `^(?:https?://)?(?:www\\.)?letterboxd\\.com/(${LETTERBOXD_USER})(?:[/?#].*)?$`,
    'i',
  ),
]

/** The user in what the Dono typed: `ygorperez`, `@ygorperez` or the
 * profile's address (`https://letterboxd.com/ygorperez/`); null when it is
 * none of them. */
function letterboxdUser(typed: string): string | null {
  for (const form of USER_FORMS) {
    const user = form.exec(typed)?.[1]
    if (user !== undefined) return user
  }
  return null
}

/** A Trakt user as its profile's address has it. */
const TRAKT_USER = '[A-Za-z0-9][A-Za-z0-9_.-]*'

const TRAKT_FORMS = [
  new RegExp(`^@?(${TRAKT_USER})$`),
  new RegExp(
    `^(?:https?://)?(?:www\\.|app\\.)?trakt\\.tv/users/(${TRAKT_USER})(?:[/?#].*)?$`,
    'i',
  ),
]

/** The user in what the Dono typed: `olga`, `@olga` or the profile's
 * address (`https://trakt.tv/users/olga`); null when it is none of them. */
function traktUser(typed: string): string | null {
  for (const form of TRAKT_FORMS) {
    const user = form.exec(typed.trim())?.[1]
    if (user !== undefined) return user
  }
  return null
}

/** The reason a discard records when the Dono gives none (the CLI's
 * default). */
const DEFAULT_DISCARD_REASON = 'ignorar'

/** Why an import form cannot run, before the engine sees it. */
type ImportFormError =
  | 'pedido'
  | 'arquivo'
  | 'consentimento'
  | 'usuario'
  | 'trakt-usuario'

/** The form → the action. An upload with no file is `arquivo`; the RSS
 * with something that is no Letterboxd user is `usuario`, and without the
 * Pessoa's consent `consentimento`, unless `own` (the Dono's own page,
 * where she answers for herself). */
export async function parseImport(
  form: MutationFields,
  own = false,
): Promise<ImportAction | ImportFormError> {
  const parse = IMPORT_PARSERS.get(field(form, 'acao') ?? '')
  return parse ? parse(form, own) : 'pedido'
}

type ImportParser = (
  form: MutationFields,
  own: boolean,
) => ImportAction | ImportFormError | Promise<ImportAction | ImportFormError>

/** Whether the Pessoa said yes to reading her profile: on the Dono's own
 * page (`own`) she answers for herself. */
const consented = (form: MutationFields, own: boolean) =>
  own || field(form, 'consentimento') === 'sim'

/** The file of the form, or null without one. */
const uploadOf = async (form: MutationFields, fallback: string) => {
  const file = form.get('arquivo')
  if (file === null || typeof file === 'string' || file.size === 0) return null
  return {
    original: file.name || fallback,
    content: new Uint8Array(await file.arrayBuffer()),
  }
}

/** A file uploaded: a ZIP, IMDb's CSV or Simkl's JSON. */
const parseUpload: ImportParser = async (form) => {
  const upload = await uploadOf(form, 'import.zip')
  return upload ? { kind: 'upload', ...upload } : 'arquivo'
}

/** A CSV with its mapping (#645). */
const parseCsv: ImportParser = async (form) => {
  const upload = await uploadOf(form, 'import.csv')
  if (upload === null || csvUpload(upload.content) === null) return 'arquivo'
  const mapping = csvMappingOf(form)
  return mapping ? { kind: 'csv', mapping, ...upload } : 'pedido'
}

/** Her Letterboxd profile's diary. */
const parseRss: ImportParser = (form, own) => {
  const user = letterboxdUser(field(form, 'usuario') ?? '')
  if (user === null) return 'usuario'
  return consented(form, own) ? { kind: 'rss', user } : 'consentimento'
}

/** Her Trakt by the API: a public username, or none for her account. */
const parseTrakt: ImportParser = (form, own) => {
  const typed = field(form, 'usuario')
  if (!typed) return { kind: 'trakt-sync', user: null }
  const user = traktUser(typed)
  if (user === null) return 'trakt-usuario'
  return consented(form, own) ? { kind: 'trakt-sync', user } : 'consentimento'
}

/** Each form's action, by its `acao`. */
const IMPORT_PARSERS: ReadonlyMap<string, ImportParser> = new Map([
  ['arquivo', parseUpload],
  ['rss', parseRss],
  [
    'remover',
    (form) => {
      const file = field(form, 'arquivo')
      return file ? { kind: 'remove', file } : 'pedido'
    },
  ],
  ['trakt', parseTrakt],
  ['trakt-enviar', (_, own) => (own ? { kind: 'trakt-send' } : 'pedido')],
  ['csv', parseCsv],
])

export function parseQueue(
  form: QueueActionCommand['data'],
): QueueAction | null {
  const action = form.action?.trim() || undefined
  if (action === 'reprocessar') return { kind: 'reprocess' }
  const id = form.id?.trim() || undefined
  if (!id) return null
  if (action === 'confirmar') {
    const film = form.film?.trim() || undefined
    return film ? { kind: 'confirm', id, film } : null
  }
  if (action === 'descartar')
    return {
      kind: 'discard',
      id,
      reason: form.reason?.trim() || DEFAULT_DISCARD_REASON,
    }
  if (action === 'reabrir') return { kind: 'reopen', id }
  return null
}

// The GDPR download includes messages and activity. Only send the numbers
// needed to interpret her list. Leave validation to the engine.
// null means another format. false refuses the upload on the device.
export function animeNumbers(text: string): string | false | null {
  if (binaryText(text)) return invalidJson('anime_json')
  const start = text.trimStart()[0]
  if (start !== '{' && start !== '[') return null
  try {
    const result = numericList(text)
    return result === false ? invalidJson('anime_json') : result
  } catch (error) {
    // A malformed account download must not be uploaded for identification.
    if (error instanceof SyntaxError) return invalidJson('anime_json_syntax')
    throw error
  }
}

function invalidJson(code: 'anime_json' | 'anime_json_syntax') {
  if (typeof window === 'undefined') console.warn('Import refused:', code)
  else reportFailure({ operation: 'action', code })
  return false as const
}

function numericList(text: string): string | false | null {
  const data = JSON.parse(text) as {
    user?: { score_type?: unknown }
    lists?: unknown
  }
  if (!Object.hasOwn(data, 'lists'))
    return supportedJson(data, text) ? null : false
  if (!Array.isArray(data.lists)) return false
  if (data.lists.length > 20000)
    return JSON.stringify({ lists: Array(20001).fill(null) })
  const lists: Record<string, unknown>[] = []
  for (const row of data.lists as unknown[]) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return false
    const item: Record<string, unknown> = {}
    for (const key of [
      'series_id',
      'series_type',
      'status',
      'progress',
      'repeat',
      'score',
      'started_on',
      'finished_on',
    ]) {
      const value = (row as Record<string, unknown>)[key]
      if (value == null) continue
      const scoreString =
        key === 'score' &&
        typeof value === 'string' &&
        /^\d+(?:\.\d+)?$/.test(value)
      if (!Number.isFinite(scoreString ? Number(value) : value)) return false
      item[key] = value
    }
    lists.push(item)
  }
  const type = data.user?.score_type
  if (typeof type === 'number' && !Number.isFinite(type)) return false
  return JSON.stringify({
    user: typeof type === 'number' ? { score_type: type } : {},
    lists,
  })
}

const accountKeys = new Set([
  'user',
  'lists',
  'messages',
  'activity',
  'activities',
  'favourites',
  'favorites',
])

// Bare Simkl backups have movies, shows or anime. A TV Time app export is an
// array with TVDB identifiers. Neither may wrap an account export.
function supportedJson(data: unknown, text: string) {
  const supported = Array.isArray(data)
    ? data.some(
        (row: unknown) =>
          row &&
          typeof row === 'object' &&
          'id' in row &&
          row.id &&
          typeof row.id === 'object' &&
          'tvdb' in row.id,
      )
    : data &&
      typeof data === 'object' &&
      (('movies' in data && Array.isArray(data.movies)) ||
        ('shows' in data && Array.isArray(data.shows)) ||
        ('anime' in data && Array.isArray(data.anime)))
  if (!supported) return false
  // Read the keys of the already parsed document, even those shadowed by
  // duplicate names. Escaped names have the same meaning as literal ones.
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g)) {
    if (
      match[1] &&
      accountKeys.has(JSON.parse(match[0].slice(0, -1)) as string)
    )
      return false
  }
  return true
}

function binaryText(text: string) {
  // UTF-16/32 JSON contains NUL. Permit only tab and line breaks among
  // controls, as in the native picker.
  return (
    /[^\t\n\r\u0020-\uFFFF]/.test(text) ||
    text.includes('\uFFFD') ||
    text.startsWith('ÿþ') ||
    text.startsWith('þÿ')
  )
}

export function zipHeader(bytes: Uint8Array) {
  return bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4
}

function invalidCsvText(text: string) {
  const header = text.trimStart()
  return (
    !header ||
    binaryText(text) ||
    header.startsWith('<') ||
    header.startsWith('[') ||
    header.startsWith('{') ||
    // Account objects can follow ordinary rows, even in a quoted CSV cell.
    /\{\s*\\?["']|<\s*(?:\?xml|myanimelist\b)/i.test(text) ||
    !/[\n\r,;\t]/.test(text)
  )
}

export function csvUpload(bytes: Uint8Array) {
  if (zipHeader(bytes) || isGzip(bytes)) return null
  const text = csvTextOf(bytes, true)
  return invalidCsvText(text) ? null : text
}

export function genericUpload(bytes: Uint8Array) {
  if (zipHeader(bytes)) return true
  const text = new TextDecoder().decode(bytes).trimStart()
  if (text.startsWith('{') || text.startsWith('['))
    return animeNumbers(text) === null
  return csvUpload(bytes) !== null
}
