import type { MutationFields } from '#/content/form-fields'
// The generic CSV's mapping (#645): what the mapper on the imports page
// sends, the header it reads in the browser to offer the columns, and the
// preview the server answers with. Shared by the page and the server, so
// nothing here imports the engine's code (its types only).
import type { CsvMapping, CsvPreview } from '@filmes/engine'
import { field } from './form-fields'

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
export function csvTextOf(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^﻿/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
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
