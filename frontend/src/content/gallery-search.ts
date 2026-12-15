import type {
  BrowseRequest,
  BrowseSort,
  ClassIndRating,
  OfferType,
  AwardOption,
  BrowseOption,
  BrowseService,
  CuratedListOption,
  ListFilter,
  ListFilterField,
  ListFilters,
  PopularTag,
  CsvMapping,
  CsvPreview,
  NamePage,
  NameRoleFilms,
} from '@filmes/engine'
import { type RateModeInput, within, field } from './form-fields'
import type {
  NominateFromGalleryInput,
  MarkSeenInput,
  ToggleWatchlistInput,
} from '#/content/gallery'
import type {
  MutationFields,
  ProgramsInput,
  RateInput,
  LinkSeenCheckInput,
} from '#/content/form-fields'
import type { RequestCommand } from './session-mutations'
import type { QueueActionCommand } from './operations'

// The list filters of the filter sheet (#989, map #985) as fields of a form or of an address: each list filter of the
// engine (`ListFilters`, #988) is two fields, the values to include and the values to exclude, each a repeated field
// or a comma list. A GET form with no JavaScript sends them as they are, and the sheet's state (`FilterState`, a
// value per group set to `include` or `exclude`) reads and writes the same fields. The Galeria and Nova Sessão name
// some fields apart: Nova Sessão's `idioma` and `servico` were taken before (the Restrição of the language and Só o
// que temos), and its Clima, tag and person fields are the Restrições that were there (`so-climas`, `so-tags`,
// `com`). Client-safe.

/** The values each group offers: the engine's, as the Galeria's options
 * give them (`browseOptions`, with `popularTags`). */
export type ListOptions = {
  readonly genres: readonly BrowseOption[]
  readonly moods: readonly string[]
  readonly countries: readonly BrowseOption[]
  readonly languages: readonly BrowseOption[]
  readonly services: readonly BrowseService[]
  readonly awards: readonly AwardOption[]
  readonly curatedLists: readonly CuratedListOption[]
  readonly tags: readonly PopularTag[]
  /** The IMDb genres each Clima stands on (`imdb_genres` of moods.toml),
   * for the warning when the filters exclude a genre the night asked
   * (#1424). */
  readonly moodGenres?: Readonly<Record<string, readonly string[]>>
}

/** The fields of each group: what it includes and what it excludes. */
export type ListParams = Readonly<
  Record<
    ListFilterField,
    { readonly include: string; readonly exclude: string }
  >
>

/** The groups in the order the sheet shows them. */
export const LIST_GROUPS = [
  'genres',
  'moods',
  'decades',
  'services',
  'countries',
  'languages',
  'awards',
  'curatedLists',
  'tags',
  'people',
  'sagas',
  'composers',
  'studios',
] as const satisfies ReadonlyArray<ListFilterField>

/** The groups of Origem e prêmios. */
export const ORIGIN_GROUPS = [
  'countries',
  'languages',
  'awards',
  'curatedLists',
  'sagas',
  'composers',
  'studios',
] as const

const pair = (include: string) => ({ include, exclude: `sem-${include}` })

export const GALLERY_PARAMS: ListParams = {
  genres: pair('genero'),
  moods: pair('clima'),
  tags: pair('tag'),
  countries: pair('pais'),
  languages: pair('idioma'),
  decades: pair('decada'),
  services: pair('servico'),
  awards: pair('premio'),
  curatedLists: pair('curadoria'),
  people: pair('com'),
  sagas: pair('saga'),
  composers: pair('compositor'),
  studios: pair('estudio'),
}

export const SESSION_PARAMS: ListParams = {
  ...GALLERY_PARAMS,
  moods: { include: 'so-climas', exclude: 'sem-climas' },
  tags: { include: 'so-tags', exclude: 'sem-tags' },
  languages: pair('idioma-original'),
  services: pair('streaming'),
}

const QID = /^Q\d+$/

/** The shape of a value of each group; the engine checks the rest (a
 * Clima or a tag outside the vocabulary). An award may end in `-indicado`:
 * the Galeria's links of its nominees (#658). */
const VALID: Readonly<Record<ListFilterField, (value: string) => boolean>> = {
  genres: (v) => /^[A-Za-z][A-Za-z -]{0,39}$/.test(v),
  moods: (v) => /^[\p{L} -]{1,40}$/u.test(v),
  tags: (v) => v.length <= 60 && /\S/.test(v),
  countries: (v) => QID.test(v),
  languages: (v) => QID.test(v),
  people: (v) => QID.test(v),
  sagas: (v) => QID.test(v),
  composers: (v) => QID.test(v),
  studios: (v) => QID.test(v),
  curatedLists: (v) => QID.test(v),
  awards: (v) => /^Q\d+(-indicado)?$/.test(v),
  decades: (v) =>
    /^\d{4}$/.test(v) && Number(v) % 10 === 0 && Number(v) >= 1870,
  services: (v) => /^[1-9]\d{0,8}$/.test(v),
}

/** The values of one field, from a form's repeated field, the router's
 * array or a link's commas: each trimmed, of the group's shape, once. */
function readValues(value: unknown, group: ListFilterField): string[] {
  const values = Array.isArray(value) ? value : [value]
  const read = values
    .map((v) => (typeof v === 'number' ? String(v) : v))
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(','))
    .map((v) => v.trim())
    .filter((v) => v !== '' && VALID[group](v))
  return [...new Set(read)]
}

/** The sheet's state: per group, per value, included or excluded. */
export type ListState = Readonly<
  Record<string, Readonly<Record<string, 'include' | 'exclude'>>>
>

/** The plain form's three-way field of one value (#1294): the group's
 * include field, `~` and the value, as `genero~Drama`. A radio group per
 * value, so `TRI.include` (`so`), `TRI.exclude` (`sem`) or empty, "tanto
 * faz"; a value she never touched sends nothing. */
export const triName = (params: ListParams, group: ListFilterField) =>
  `${params[group].include}~`

export const TRI = { include: 'so', exclude: 'sem' } as const

/** The last word of a field, a form's repeated one as its last value. */
const lastOf = (value: unknown): unknown =>
  Array.isArray(value) ? value.at(-1) : value

/** The three-way fields of `group` in `source` over `values`: each one
 * sets its value, empty takes it out. */
function readTri(
  source: Readonly<Record<string, unknown>>,
  prefix: string,
  group: ListFilterField,
  values: Record<string, 'include' | 'exclude'>,
) {
  for (const [key, raw] of Object.entries(source)) {
    if (!key.startsWith(prefix)) continue
    const value = key.slice(prefix.length).trim()
    if (!VALID[group](value)) continue
    const said = lastOf(raw)
    if (said === TRI.include) values[value] = 'include'
    else if (said === TRI.exclude) values[value] = 'exclude'
    else delete values[value]
  }
}

/** The state the fields of `source` say (an address's query, or a form's
 * fields as `fieldsOf` reads them); a value both included and excluded is
 * excluded, and a three-way field (`triName`) says last. */
export function listStateOf(
  source: Readonly<Record<string, unknown>>,
  params: ListParams,
): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {}
  for (const group of LIST_GROUPS) {
    const values: Record<string, 'include' | 'exclude'> = {}
    for (const v of readValues(source[params[group].include], group))
      values[v] = 'include'
    for (const v of readValues(source[params[group].exclude], group))
      values[v] = 'exclude'
    readTri(source, triName(params, group), group, values)
    if (Object.keys(values).length > 0) state[group] = values
  }
  return state
}

/** A form's fields by name, a repeated one as the list of its values. */
export function fieldsOf(form: MutationFields): Record<string, string[]> {
  const fields: Record<string, string[]> = {}
  for (const [key, value] of form)
    if (typeof value === 'string') (fields[key] ??= []).push(value)
  return fields
}

const sideOf = (
  state: ListState,
  group: string,
  side: 'include' | 'exclude',
): string[] =>
  Object.entries(state[group] ?? {})
    .filter(([, s]) => s === side)
    .map(([value]) => value)

/** The fields of the state, each a comma list, for an address: only the
 * fields with a value. */
function listQueryOf(
  state: ListState,
  params: ListParams,
): Record<string, string> {
  const query: Record<string, string> = {}
  for (const group of LIST_GROUPS)
    for (const side of ['include', 'exclude'] as const) {
      const values = sideOf(state, group, side)
      if (values.length > 0) query[params[group][side]] = values.join(',')
    }
  return query
}

/** The fields of the state as a form posts them: one per value. */
export function listFieldsOf(
  state: ListState,
  params: ListParams,
): ReadonlyArray<readonly [string, string]> {
  return LIST_GROUPS.flatMap((group) =>
    (['include', 'exclude'] as const).flatMap((side) =>
      sideOf(state, group, side).map(
        (value) => [params[group][side], value] as const,
      ),
    ),
  )
}

/** The suffix of an award that asks for its nominees (#658). */
export const NOMINATED = '-indicado'

/** One side of the state as the engine's `ListFilter`; an award's
 * `-indicado` left out (the request's `awardStatus` says it). */
function filterOf(
  state: ListState,
  side: 'include' | 'exclude',
  only: ReadonlyArray<ListFilterField>,
): ListFilter | undefined {
  const entries = only.flatMap((group) => {
    const values = sideOf(state, group, side)
    if (values.length === 0) return []
    const typed =
      group === 'decades' || group === 'services'
        ? values.map(Number)
        : group === 'awards'
          ? [...new Set(values.map((v) => v.replace(NOMINATED, '')))]
          : values
    return [[group, typed] as const]
  })
  return entries.length === 0
    ? undefined
    : (Object.fromEntries(entries) as ListFilter)
}

/** The state as the engine's `ListFilters`, of the groups `only` (all of
 * them when absent); nothing when no value is on. */
export function listFiltersOf(
  state: ListState,
  only: ReadonlyArray<ListFilterField> = LIST_GROUPS,
): ListFilters | undefined {
  const include = filterOf(state, 'include', only)
  const exclude = filterOf(state, 'exclude', only)
  if (include === undefined && exclude === undefined) return undefined
  return {
    ...(include !== undefined && { include }),
    ...(exclude !== undefined && { exclude }),
  }
}

/** Whether an included award asks for its nominees. */
const asksNominees = (state: ListState) =>
  sideOf(state, 'awards', 'include').some((v) => v.endsWith(NOMINATED))

/** The state of `filters` (a Session's, #988), for the sheet. */
export function listStateOfFilters(
  filters: ListFilters | undefined,
): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {}
  for (const side of ['include', 'exclude'] as const)
    for (const group of LIST_GROUPS)
      for (const value of filters?.[side]?.[group] ?? []) {
        state[group] ??= {}
        state[group][String(value)] = side
      }
  return state
}

// A Dono's own Programas (#635, the engine's #634): "Salvar como Programa" in Nova Sessão and in Editar o pedido
// posts the form with `salvar-programa=sim` and the name in `programa-nome`; Meu gosto's "Programas" lists the fixed
// ones and hers (#1154) and edits one (`acao=editar`, `nome`, `anterior` and the fields of a Casa's Padrões), takes
// it out (`acao=tirar`, `nome`: a fixed one is hidden for her) or brings the fixed ones back (`acao=restaurar`) at
// `POST /meu-gosto/programas/enviar`, and hears back in `?programa=`. Shared by the pages and the server, so nothing
// here imports the engine.

/** Why a Programa was not saved, in the form's `?erro=`: no name or a name
 * too long, a name another Programa has, nothing marked. */
export const PROGRAM_SAVE_REFUSALS = [
  'programa-nome',
  'programa-usado',
  'programa-vazio',
] as const
export type ProgramSaveRefusal = (typeof PROGRAM_SAVE_REFUSALS)[number]

/** What Meu gosto hears back in `?programa=`: done, or why not (a field
 * the form refuses is `programa-campos`, a Programa gone meanwhile
 * `programa-sumiu`), or the engine's failure. */
const PROGRAM_ANSWERS = [
  'salvo',
  'tirado',
  'restaurado',
  ...PROGRAM_SAVE_REFUSALS,
  'programa-campos',
  'programa-sumiu',
  'indisponivel',
  'falha',
] as const
export type ProgramAnswer = (typeof PROGRAM_ANSWERS)[number]
export const isProgramAnswer = within(PROGRAM_ANSWERS)

/** Where Meu gosto's forms post. */
export const PROGRAMS_ACTION = '/meu-gosto/programas/enviar'

/** Where they come back to: Meu gosto at its "Programas". */
export const programsBack = (answer: ProgramAnswer) =>
  `/meu-gosto?programa=${answer}#programas`

/** Whether a session form asks to save itself as a Programa: by its
 * button, or by Enter while the name field holds one (Enter elsewhere, with
 * no name, sends the form as always). */
export function programSaveAsked(form: RequestCommand['data']): boolean {
  return (
    form.saveProgram === 'sim' ||
    (form.key === 'enter' && Boolean(form.programName?.trim()))
  )
}

export type ProgramAction =
  | { kind: 'edit'; name: string; previous: string }
  | { kind: 'remove'; name: string }
  | { kind: 'restore' }

/** Meu gosto's form as an action; null for one it does not send. A new
 * name left empty is the engine's to refuse. What an edit marks is read
 * apart, as a Casa's Padrões (`parseHouseholdDefaults`). */
export function parseProgramAction(form: ProgramsInput): ProgramAction | null {
  const name = form.name?.trim() || undefined
  switch (form.action) {
    case 'editar': {
      const previous = form.previous?.trim() || undefined
      return previous === undefined
        ? null
        : { kind: 'edit', name: name ?? '', previous }
    }
    case 'tirar':
      return name === undefined ? null : { kind: 'remove', name }
    case 'restaurar':
      return { kind: 'restore' }
    default:
      return null
  }
}

// What the rating screen's "Pronto" posts (`POST /notas/enviar`) and what it hears back in its query: `?feito=<how
// many>` or `?erro=<refusal>`. Shared by the page and the server (`platform/ratings.ts`), so nothing here imports the
// engine.

/** A Nota the Dono gave on the screen: 1 to 10, as in the Cartaz's Já vi. */
export type GivenRating = { film: string; rating: number }

/** The field of a film's Nota: `nota.<tt…>`. */
export const ratingField = (film: string) => `nota.${film}`

const RATING_FORM_FIELD = /^nota\.(tt\d+)$/
const RATING_FORM_RATING = /^(?:[1-9]|10)$/

/** One Nota per film, or null when there is none, or a field holds what the
 * screen never sends. */
export function parseRatings(form: RateInput): GivenRating[] | null {
  const ratings: GivenRating[] = []
  for (const [name, values] of Object.entries(form.ratings)) {
    for (const value of values) {
      const film = RATING_FORM_FIELD.exec(name)?.[1]
      const rating = value.trim()
      if (film === undefined || !RATING_FORM_RATING.test(rating)) return null
      ratings.push({ film, rating: Number(rating) })
    }
  }
  return ratings.length === 0 ? null : ratings
}

/** Why not, in `?erro=`. */
const RATING_REFUSALS = [
  // A field is missing or holds what the screen does not send.
  'pedido',
  // A film is not in the Catálogo.
  'alvo',
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type RatingRefusal = (typeof RATING_REFUSALS)[number]

export const isRatingRefusal = within(RATING_REFUSALS)

/** How many Notas were written, from `?feito=`. */
export const writtenCount = (value: unknown): number | undefined => {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^\d{1,4}$/.test(text)
    ? Number(text)
    : undefined
}

// What the Quem já viu? grid posts (#543): each marked film as `filme` with its Nota in `nota-<id>`, and a marked
// saga's films as `saga-filme`. A single film goes with its Nota only (#1542); a saga is marked whole, its Nota
// optional (#1491). Shared by the grid and the server, so nothing here imports the engine.

/** The field of a marked saga's film. */
export const SAGA_FILM_FIELD = 'saga-filme'

/** A Nota of 1 to 10, or undefined. */
const ratingOf = (value: unknown): number | undefined => {
  if (typeof value !== 'string' || !/^(?:[1-9]|10)$/.test(value))
    return undefined
  return Number(value)
}

/** The films to record: each single film with its Nota (one without is
 * dropped), then each saga film, with the Nota it was given, if any. */
export function seenCheckFilms(
  form: LinkSeenCheckInput,
): { film: string; rating?: number }[] {
  const single = form.films.flatMap((film) => {
    const rating = ratingOf(form.ratings[`nota-${film}`]?.[0])
    return rating === undefined ? [] : [{ film, rating }]
  })
  const taken = new Set(single.map((f) => f.film))
  const sagas = form.sagaFilms
    .filter((film) => !taken.has(film))
    .map((film) => {
      const rating = ratingOf(form.ratings[`nota-${film}`]?.[0])
      return rating === undefined ? { film } : { film, rating }
    })
  return [...single, ...sagas]
}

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
  if (upload === null) return 'arquivo'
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

// --- what comes back -------------------------------------------------------------

const IMPORT_NOTICES = [
  // A ZIP, the IMDb CSV, the Simkl backup or the RSS imported: `novos`
  // Fatos more.
  'letterboxd',
  'rss',
  'trakt',
  'imdb',
  'simkl',
  'tvtime',
  // Her Netflix viewing history (#644): `series` episodes left out.
  'netflix',
  // A CSV of anywhere, as she mapped it (#645).
  'csv',
  // The same file again: kept once, nothing new.
  'repetido',
  // An import removed: `novos` Fatos less.
  'removido',
  // Her Trakt read by the API (#269): `novos` Fatos more.
  'sincronizado',
  // The same, by her username: Trakt refused her connection, and she has to
  // connect it again.
  'reconectar',
  // "Enviar tudo ao Trakt" (#1301): `vistos` films into her Trakt history,
  // `notas` Notas, `fora` films Trakt did not know.
  'enviado',
] as const

export type ImportNotice = (typeof IMPORT_NOTICES)[number]

const IMPORT_REFUSALS = [
  'pedido',
  // No file, or a file its service's reader refused.
  'arquivo',
  // A file of none of Letterboxd, Trakt, IMDb, Simkl, TV Time or Netflix.
  'origem',
  'grande',
  // The RSS without the Pessoa's yes.
  'consentimento',
  // The RSS with something that is no Letterboxd user's name or address.
  'usuario',
  // No public RSS for that user.
  'rss',
  // Letterboxd did not answer.
  'fonte',
  // The import to remove is gone.
  'item',
  // Her Trakt by the API (#269): no such user (or not a username), a
  // private profile, nothing to read (no connection nor username), a
  // server with no Trakt, Trakt not answering.
  'trakt-usuario',
  'trakt-privado',
  'trakt-sem',
  'trakt-off',
  'trakt-fonte',
  // Enviar tudo ao Trakt (#1301): Trakt refused her connection, or the
  // send failed half way.
  'trakt-recusou',
  'trakt-envio',
  // A file of Importar e exportar did not come (#1301).
  'exportar',
  // The Conta made as many imports today as `[quotas] imports_per_day`
  // allows (#527).
  'limite-imports',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const

export type ImportRefusal = (typeof IMPORT_REFUSALS)[number]

const QUEUE_NOTICES = [
  'confirmado',
  'descartado',
  // A decision taken back: the film is in the queue again (#274).
  'reaberto',
  // The same decision again: nothing changed.
  'igual',
  // Asked TMDB again: `resolvidos` left the queue, `restam` wait.
  'reprocessado',
] as const

export type QueueNotice = (typeof QUEUE_NOTICES)[number]

const QUEUE_REFUSALS = [
  'pedido',
  // Not a tconst, nor an IMDb or TMDB film link.
  'filme',
  // A TMDB link with no IMDb id.
  'sem-imdb',
  // Someone decided on it first.
  'item',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const

export type QueueRefusal = (typeof QUEUE_REFUSALS)[number]

/** The import page's forms a refusal can belong to, so it shows under the
 * one that was sent (`?de=` of the action, back in the page's query): the
 * guided Letterboxd upload, the other services' upload, the profile and
 * the Trakt read by the API (#269). */
const IMPORT_FORMS = [
  'letterboxd',
  'outro',
  'perfil',
  'trakt',
  // The Trakt ZIP, folded in the Trakt slip (#274).
  'trakt-zip',
  // Another CSV, with its mapping (#645).
  'csv',
] as const

export type ImportForm = (typeof IMPORT_FORMS)[number]

/** The form a refusal shows under: the profile's are the profile's, an
 * upload's the upload that was sent (`sent`, the Letterboxd one when it is
 * not known); the others belong to the page. */
export function refusedForm(
  refusal: ImportRefusal,
  sent: ImportForm | undefined,
): ImportForm | null {
  if (sent === 'trakt') return 'trakt'
  if (
    sent === 'csv' &&
    ['arquivo', 'origem', 'grande', 'pedido'].includes(refusal)
  )
    return 'csv'
  if (['consentimento', 'usuario', 'rss', 'fonte'].includes(refusal))
    return 'perfil'
  if (['arquivo', 'origem', 'grande'].includes(refusal))
    return sent === 'outro' || sent === 'trakt-zip' ? sent : 'letterboxd'
  return null
}

export const isImportForm = within(IMPORT_FORMS)
const isImportNotice = within(IMPORT_NOTICES)
const isImportRefusal = within(IMPORT_REFUSALS)
export const isQueueNotice = within(QUEUE_NOTICES)
export const isQueueRefusal = within(QUEUE_REFUSALS)

/** A count of the query: a whole number, or nothing. */
export const countOf = (value: unknown): number | undefined => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && /^[0-9]+$/.test(value)
        ? Number(value)
        : NaN
  return Number.isSafeInteger(n) && n >= 0 ? n : undefined
}

/** A Nota an import replaced (#274): the film and the Nota before and
 * after, 1 to 10, as her Notas list shows them. */
export type ChangedRating = { title: string; from: number; to: number }

/** The changed Notas in the query: `Maré Baixa (2015)~9~1`, joined by
 * `|`; nothing when none changed. */
export const changesParam = (changes: readonly ChangedRating[] = []) =>
  changes.length === 0
    ? undefined
    : changes
        .map(({ title, from, to }) =>
          [title.replaceAll(/[~|]/g, ' '), from, to].join('~'),
        )
        .join('|')

const NOTE = /^(?:10|[1-9])$/

/** The changed Notas the query names; what does not read is left out. */
const changesOf = (value: unknown): ChangedRating[] =>
  typeof value !== 'string'
    ? []
    : value.split('|').flatMap((entry) => {
        const [title, from, to] = entry.split('~')
        return title && from && to && NOTE.test(from) && NOTE.test(to)
          ? [{ title, from: Number(from), to: Number(to) }]
          : []
      })

export { IMPORT_REFUSALS }

export const TRAKT_PATH = '/trakt'
export const TRAKT_CONNECT = '/trakt/conectar'
export const TRAKT_DISCONNECT = '/trakt/desconectar'

const ERRORS = ['login', 'trakt', 'consentimento'] as const
export type TraktError = (typeof ERRORS)[number]
export const isTraktError = (value: unknown): value is TraktError =>
  (ERRORS as readonly unknown[]).includes(value)

// The Galeria's query (#556, map #452): every filter lives in the address, so a filtered Galeria is a link. The pages
// are not in it: the app adds them as the grid scrolls (#894). What the query says becomes `browseCatalog`'s request.
// Client-safe.

/** Explorar is the Galeria (#1478): `/galeria` redirects here. */
export const GALLERY_PATH = '/explorar'

/** The orders, in the Ordenar menu's order (#1543). */
export const GALLERY_SORTS = [
  'votos',
  'prevista',
  'nota',
  'ano',
  'antigos',
  'curtos',
  'longos',
  'titulo',
] as const
type GallerySort = (typeof GALLERY_SORTS)[number]

const SORT_OF: Readonly<Record<GallerySort, BrowseSort>> = {
  votos: 'votes',
  prevista: 'predicted',
  nota: 'rating',
  ano: 'year',
  antigos: 'oldest',
  curtos: 'shortest',
  longos: 'longest',
  titulo: 'title',
}

/** The list filters' fields (#989): each group's values to include and
 * to exclude, comma lists; one decade or one service alone is a number
 * (`plainly`). */
type ListFields = Partial<Record<(typeof LIST_KEYS)[number], string | number>>

const LIST_KEYS = [
  'genero',
  'sem-genero',
  'clima',
  'sem-clima',
  'decada',
  'sem-decada',
  'servico',
  'sem-servico',
  'pais',
  'sem-pais',
  'idioma',
  'sem-idioma',
  'premio',
  'sem-premio',
  'curadoria',
  'sem-curadoria',
  'tag',
  'sem-tag',
  'com',
  'sem-com',
  'saga',
  'sem-saga',
  'compositor',
  'sem-compositor',
  'estudio',
  'sem-estudio',
] as const

/** The query as the route keeps it: only what differs from the plain
 * Galeria (the default order). The list filters (genre, Clima, decade,
 * streaming service, country, language, prize, curated list, tag, person, saga, composer and studio)
 * are each two comma lists, what to include and what to exclude (#989):
 * `genero=Drama,Comedy&sem-genero=Horror`. An old link's single value
 * (`genero=Drama`, `decada=1990`) is a list of one. A prize ending in
 * `-indicado` asks for its nominees (#658). */
export type GallerySearch = ListFields & {
  /** The Séries de TV (#531); films when absent. A page is of one kind. */
  readonly tipo?: 'serie'
  /** The title search (#1478): the films one of whose titles has it, on
   * top of every other filter. */
  readonly q?: string
  readonly nota?: number
  readonly votos?: number
  /** "Classificação até" (#1102): a ClassInd badge, L to 16. */
  readonly classificacao?: GalleryAgeRating
  /** With a service on, the offers that count (#1177): a comma list of
   * `GALLERY_OFFERS`, in their order; absent, assinatura and grátis. */
  readonly oferta?: string
  /** "Este ano" or "Ano passado" (#1177), counted from the engine's Today. */
  readonly ano?: GalleryYear
  readonly visto?: 'sim' | 'nao'
  readonly lista?: 'sim'
  /** A Lista opened from Estatísticas, distinct from the watchlist. */
  readonly lista_id?: string
  /** Only "Os 250 de maior nota" (#658). */
  readonly maior_nota?: 'sim'
  readonly ordem?: GallerySort
}

/** The badges "Classificação até" offers (#1102): 18 lets every rated
 * film in, so it is no filter a parent asks for. An age is a number, so
 * the router writes it plainly (`classificacao=12`, not in quotes). */
export const GALLERY_AGE_RATINGS = ['L', 10, 12, 14, 16] as const
type GalleryAgeRating = (typeof GALLERY_AGE_RATINGS)[number]

const ageRating = (value: unknown) =>
  GALLERY_AGE_RATINGS.find((badge) => String(badge) === String(value))

/** The engine's badge of the query's. */
const badgeOf = (rating: GalleryAgeRating) => String(rating) as ClassIndRating

/** The offers a service filter may count (#1177), as the address names
 * them, in the order it writes them. */
export const GALLERY_OFFERS = [
  'assinatura',
  'gratis',
  'aluguel',
  'compra',
] as const
export type GalleryOffer = (typeof GALLERY_OFFERS)[number]

/** What counts with no `oferta`: as before the choice (#559). */
const DEFAULT_OFFERS: ReadonlyArray<GalleryOffer> = ['assinatura', 'gratis']

const OFFER_TYPE: Readonly<Record<GalleryOffer, OfferType>> = {
  assinatura: 'subscription',
  gratis: 'free',
  aluguel: 'rent',
  compra: 'buy',
}

/** The `oferta` of the offers chosen: nothing for none or the default. */
export function offerField(chosen: ReadonlyArray<string>): string | undefined {
  const offers = GALLERY_OFFERS.filter((offer) => chosen.includes(offer))
  const field = offers.join(',')
  return field === '' || field === DEFAULT_OFFERS.join(',') ? undefined : field
}

/** The offers that count for the query: its own, or the default. A
 * form's repeated `oferta` reaches a first render as a list, before the
 * address is rewritten as a comma list. */
export function offersOf(search: {
  readonly oferta?: string | ReadonlyArray<string>
}): ReadonlyArray<GalleryOffer> {
  if (search.oferta === undefined) return DEFAULT_OFFERS
  const chosen = [search.oferta].flat().flatMap((value) => value.split(','))
  return GALLERY_OFFERS.filter((offer) => chosen.includes(offer))
}

/** The address's `oferta` (a form's repeated field, or a comma list),
 * which only a service filter reads: with none on, it is dropped. */
function offers(value: unknown, lists: Readonly<Record<string, unknown>>) {
  if (lists.servico === undefined && lists['sem-servico'] === undefined)
    return undefined
  const values = (Array.isArray(value) ? value : [value])
    .filter((v): v is string => typeof v === 'string')
    .flatMap((v) => v.split(','))
  return offerField(values)
}

export const GALLERY_YEARS = ['este', 'passado'] as const
type GalleryYear = (typeof GALLERY_YEARS)[number]

/** The keys in the order a link writes them. */
const KEYS = [
  'tipo',
  'q',
  ...LIST_KEYS,
  'nota',
  'votos',
  'classificacao',
  'oferta',
  'ano',
  'lista_id',
  'visto',
  'lista',
  'maior_nota',
  'ordem',
] as const satisfies ReadonlyArray<keyof GallerySearch>

/** A number from the URL (a string) or from the router (already a number). */
const numberOf = (value: unknown): number | undefined => {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN
  return Number.isFinite(n) ? n : undefined
}

function rating(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && n > 0 && n <= 10 ? n : undefined
}

function votes(value: unknown) {
  const n = numberOf(value)
  return n !== undefined && Number.isInteger(n) && n > 0 ? n : undefined
}

/** The longest title search the address keeps. */
const MAX_QUERY = 100

/** The title search from the address: its text, trimmed; none when empty. */
function titleQuery(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const text = String(value).trim().slice(0, MAX_QUERY)
  return text === '' ? undefined : text
}

const sort = (value: unknown) =>
  GALLERY_SORTS.find((s) => s === value && s !== 'votos')

/** A list field of digits alone (one decade, one service) as a number:
 * the router writes a string that reads as a number in quotes
 * (`decada=%221990%22`), and a number plainly (`decada=1990`), so the
 * address stays the one a link writes (#1040). */
const plainly = (lists: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(lists).map(([key, value]) => [
      key,
      /^\d+$/.test(value) ? Number(value) : value,
    ]),
  )

/** The Galeria's query from the address; a value that is not a filter's
 * is dropped, so a broken link opens the plain Galeria. */
export function gallerySearch(search: Record<string, unknown>): GallerySearch {
  const lists = plainly(
    listQueryOf(listStateOf(search, GALLERY_PARAMS), GALLERY_PARAMS),
  )
  const read: Record<string, unknown> = {
    tipo: search.tipo === 'serie' ? 'serie' : undefined,
    q: titleQuery(search.q),
    ...lists,
    nota: rating(search.nota),
    votos: votes(search.votos),
    classificacao: ageRating(search.classificacao),
    oferta: offers(search.oferta, lists),
    ano: GALLERY_YEARS.find((year) => year === search.ano),
    visto:
      search.visto === 'sim' || search.visto === 'nao'
        ? search.visto
        : undefined,
    lista_id:
      (typeof search.lista_id === 'string' ||
        typeof search.lista_id === 'number') &&
      /^[0-9a-f]{10}$/.test(String(search.lista_id))
        ? String(search.lista_id)
        : undefined,
    lista: search.lista === 'sim' ? 'sim' : undefined,
    maior_nota: search.maior_nota === 'sim' ? 'sim' : undefined,
    ordem: sort(search.ordem),
  }
  return Object.fromEntries(
    KEYS.flatMap((key) => (read[key] === undefined ? [] : [[key, read[key]]])),
  ) as GallerySearch
}

/** The list filters of the query, as the filter sheet holds them. */
export const galleryListState = (search: GallerySearch): ListState =>
  listStateOf(search, GALLERY_PARAMS)

/** The query with the list filters of `state` in place of its own. */
export function withListState(
  search: GallerySearch,
  state: ListState,
): GallerySearch {
  const rest = Object.fromEntries(
    Object.entries(search).filter(
      ([key]) => !(LIST_KEYS as readonly string[]).includes(key),
    ),
  )
  return gallerySearch({ ...rest, ...listQueryOf(state, GALLERY_PARAMS) })
}

/** `browseCatalog`'s request for the query, about the Pessoa `person`
 * (whoever looks), with no page: the platform walks the pages. */
export function browseRequestOf(
  search: GallerySearch,
  person: string,
): BrowseRequest {
  const state = galleryListState(search)
  const lists = listFiltersOf(state)
  return {
    ...(search.tipo === 'serie' && { kind: 'show' as const }),
    ...(search.q !== undefined && { q: search.q }),
    ...lists,
    ...(state.awards !== undefined && {
      awardStatus: asksNominees(state)
        ? ('nominated' as const)
        : ('won' as const),
    }),
    ...(search.nota !== undefined && { minRating: search.nota }),
    ...(search.votos !== undefined && { minVotes: search.votos }),
    ...(search.classificacao !== undefined && {
      maxAgeRating: badgeOf(search.classificacao),
    }),
    ...(search.oferta !== undefined && {
      offerTypes: offersOf(search).map((offer) => OFFER_TYPE[offer]),
    }),
    ...(search.ano !== undefined && {
      releaseYear:
        search.ano === 'este' ? ('this' as const) : ('last' as const),
    }),
    ...((search.visto !== undefined ||
      search.lista !== undefined ||
      search.ordem === 'prevista') && {
      person,
    }),
    ...(search.visto !== undefined && {
      seen: search.visto === 'sim' ? 'seen' : 'unseen',
    }),
    ...(search.lista !== undefined && { onWatchlist: true }),
    ...(search.lista_id !== undefined && { filmList: search.lista_id }),
    ...(search.maior_nota !== undefined && { topRated: true }),
    sort: SORT_OF[search.ordem ?? 'votos'],
  }
}

/** The Galeria's address for the query. */
export function galleryHref(search: GallerySearch): string {
  const query = new URLSearchParams()
  for (const key of KEYS) {
    const value = search[key]
    if (value !== undefined) query.set(key, String(value))
  }
  const text = query.toString()
  return text === '' ? GALLERY_PATH : `${GALLERY_PATH}?${text}`
}

/** The filters that are not a list, each one value (#1102: each has a
 * chip in the band). */
export const OTHER_FILTERS = [
  'nota',
  'votos',
  'classificacao',
  'oferta',
  'ano',
  'lista_id',
  'visto',
  'lista',
  'maior_nota',
] as const satisfies ReadonlyArray<keyof GallerySearch>
export type OtherFilter = (typeof OTHER_FILTERS)[number]

/** How many filters the query turns on: each list value, and each other
 * filter; not the kind, the title search nor the order. */
export const filtersOn = (search: GallerySearch) =>
  Object.values(galleryListState(search)).reduce(
    (n, values) => n + Object.keys(values).length,
    0,
  ) + OTHER_FILTERS.filter((key) => search[key] !== undefined).length

/** The query with only its kind and its title search: "buscar sem os
 * filtros" (#1478). */
export const searchOnly = (search: GallerySearch): GallerySearch => ({
  ...(search.tipo !== undefined && { tipo: search.tipo }),
  ...(search.q !== undefined && { q: search.q }),
})

// The Galeria's rating mode (#569, map #452): the Galeria of the films a Pessoa has not seen, most voted first, where
// the logged-in Dono rates for herself or for a Pessoa with no account (a guest, a kid). Its query is the Galeria's
// filters, whose taste (`pessoa`, the Dono's own when absent) and what Pronto came back with (`feito`, `vistos`,
// `erro`). Pronto posts the draft to `RATING_MODE_SEND` with the page's query in the address: `nota.<tt…>` for a Nota
// of 1 to 10, `visto.<tt…>` for "Vi, sem nota". It is Explorar in rating mode (#1508): the same search, quick
// filters, shelves and order, and a shelf of its own, the Sagas (`sagas=sim`), that opens the Sagas picker in place
// of the grid. Client-safe.

export const RATING_MODE_PATH = '/galeria/avaliar'
export const RATING_MODE_SEND = '/galeria/avaliar/enviar'

const REFUSALS = [
  // The draft holds what the page never sends, or nothing.
  'pedido',
  // A film is not in the Catálogo.
  'alvo',
  // `pessoa` is another Dono: she rates for herself.
  'dono',
  // `pessoa` names no one.
  'pessoa',
  'indisponivel',
  'falha',
] as const
export type RatingModeRefusal = (typeof REFUSALS)[number]
const isRefusal = (value: unknown): value is RatingModeRefusal =>
  (REFUSALS as readonly unknown[]).includes(value)

/** The query: the Galeria's filters but "Já vi?", which is always "não". */
export type RatingModeSearch = Omit<GallerySearch, 'visto'> & {
  /** The slug of whose taste; the Dono's own when absent. */
  readonly pessoa?: string
  /** How many Notas Pronto wrote. */
  readonly feito?: number
  /** How many films seen without a Nota Pronto wrote, beside them. */
  readonly vistos?: number
  readonly erro?: RatingModeRefusal
  /** The Sagas shelf (#1508): the sagas to open in place of the grid. */
  readonly sagas?: 'sim'
}

const slug = (value: unknown) =>
  typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)
    ? value
    : undefined

/** The rating mode's query from the address; what is not one is dropped. */
export function ratingModeSearch(
  search: Record<string, unknown>,
): RatingModeSearch {
  const { visto: _seen, ...filters } = gallerySearch(search)
  const read = {
    ...filters,
    pessoa: slug(search.pessoa),
    feito: writtenCount(search.feito),
    vistos: writtenCount(search.vistos),
    erro: isRefusal(search.erro) ? search.erro : undefined,
    sagas: search.sagas === 'sim' ? ('sim' as const) : undefined,
  }
  return Object.fromEntries(
    Object.entries(read).filter(([, value]) => value !== undefined),
  ) as RatingModeSearch
}

/** The query `browseCatalog` reads: the filters, and "não vi". */
export const unseenSearch = ({
  pessoa: _p,
  feito: _f,
  vistos: _v,
  erro: _e,
  sagas: _s,
  ...filters
}: RatingModeSearch): GallerySearch => ({
  ...filters,
  visto: 'nao',
})

/** The address of the rating mode (or of `path`, Pronto's) for `search`. */
export function ratingModeHref(
  search: RatingModeSearch,
  path: string = RATING_MODE_PATH,
): string {
  const { visto: _seen, ...filters } = unseenSearch(search)
  const query = new URLSearchParams(galleryHref(filters).split('?')[1] ?? '')
  for (const key of ['pessoa', 'sagas', 'feito', 'vistos', 'erro'] as const) {
    const value = search[key]
    if (value !== undefined) query.set(key, String(value))
  }
  const text = query.toString()
  return text === '' ? path : `${path}?${text}`
}

// The mode switch (#1803): Explorar and Dar notas are one grid in two modes, and switching keeps the search, the
// filters, the Destaques and the order. Dar notas shows only what she has not seen, so Já vi and Onde assistir stay
// behind; the Sagas shelf and Pronto's answer are Dar notas' own.

/** Dar notas of Explorar's query. */
export function rateModeHref({
  visto: _seen,
  servico: _service,
  'sem-servico': _noService,
  oferta: _offer,
  ...filters
}: GallerySearch): string {
  return ratingModeHref(filters)
}

/** Explorar of Dar notas' query. */
export function exploreModeHref(search: RatingModeSearch): string {
  const { visto: _seen, ...filters } = unseenSearch(search)
  return galleryHref(filters)
}

/** The ClassInd badge a child of `age` may see (#1116): the highest one
 * at or under her age, L under 10. */
export const badgeForAge = (age: number): GalleryAgeRating =>
  GALLERY_AGE_RATINGS.findLast((badge) => (badge === 'L' ? 0 : badge) <= age) ??
  'L'

/** The rating mode for Pessoa `slug`: a child (her age, #1116) starts
 * with "Classificação até" at hers, which the Dono may take away. */
export const ratingModeFor = (slug: string, childAge?: number) =>
  ratingModeHref({
    pessoa: slug,
    ...(childAge !== undefined && { classificacao: badgeForAge(childAge) }),
  })

/** The field of a film seen without a Nota: `visto.<tt…>`. */
export const seenField = (film: string) => `visto.${film}`

const FIELD = /^(nota|visto)\.(tt\d+)$/
const RATING = /^(?:[1-9]|10)$/

/** What Pronto posts: the Notas and the films seen without one, or null
 * when there is nothing or a field holds what the page never sends. */
export function parseRatingMode(
  form: RateModeInput,
): { ratings: GivenRating[]; seen: string[] } | null {
  const ratings: GivenRating[] = []
  const seen: string[] = []
  for (const [name, values] of Object.entries(form.marks)) {
    for (const value of values) {
      const [, kind, film] = FIELD.exec(name) ?? []
      const text = value.trim()
      if (kind === 'visto' && film !== undefined) seen.push(film)
      else if (kind === 'nota' && film !== undefined && RATING.test(text))
        ratings.push({ film, rating: Number(text) })
      else return null
    }
  }
  return ratings.length + seen.length === 0 ? null : { ratings, seen }
}

// The query of a Pessoa's import page, for its two routes (Meu gosto's and another Pessoa's `importar`).

/** Each source the import reads, as the Guia de início's "Traga o seu
 * gosto" names it (#1512): `fonte` on the import page opens its row. */
export const IMPORT_SOURCES = [
  'letterboxd',
  'trakt',
  'imdb',
  'netflix',
  'tvtime',
  'simkl',
  'csv',
] as const

export type ImportSource = (typeof IMPORT_SOURCES)[number]

const isImportSource = (value: unknown): value is ImportSource =>
  (IMPORT_SOURCES as readonly unknown[]).includes(value)

/** The import page of `path` with the row of `source` open. */
export const sourcePath = (path: string, source: ImportSource) =>
  `${path}?fonte=${source}`

/** The import page's query, as its routes keep it: what the last form
 * did (`feito`, with `novos` (a removal's Fatos out, #932), `notas`, `vistos`, `mudaram`, `mudou`,
 * `iguais`, `lista`, `fora`, Trakt's `series`, `episodios` and `semseries`
 * (the shows that did not come), and Netflix's `seriesfora` (the series
 * episodes left out)) or why not (`erro`, with the form it came from in
 * `de`), and the source row to open (`fonte`, #1512). */
export const importsSearch = (search: Record<string, unknown>) => ({
  fonte: isImportSource(search.fonte) ? search.fonte : undefined,
  feito: isImportNotice(search.feito) ? search.feito : undefined,
  erro: isImportRefusal(search.erro) ? search.erro : undefined,
  de: isImportForm(search.de) ? search.de : undefined,
  novos: countOf(search.novos),
  notas: countOf(search.notas),
  vistos: countOf(search.vistos),
  mudaram: countOf(search.mudaram),
  mudou: typeof search.mudou === 'string' ? search.mudou : undefined,
  iguais: countOf(search.iguais),
  lista: countOf(search.lista),
  fora: countOf(search.fora),
  series: countOf(search.series),
  episodios: countOf(search.episodios),
  semseries: String(search.semseries) === '1' ? 1 : undefined,
  seriesfora: countOf(search.seriesfora),
})

/** What the last form did, as the page shows it, from the query. */
export const doneOf = ({
  feito,
  novos,
  notas,
  vistos,
  mudaram,
  mudou,
  iguais,
  lista,
  fora,
  series,
  episodios,
  semseries,
  seriesfora,
}: ReturnType<typeof importsSearch>) =>
  feito && {
    notice: feito,
    facts: novos ?? 0,
    ratings: notas ?? 0,
    seen: vistos ?? 0,
    changed: mudaram ?? 0,
    changes: changesOf(mudou),
    repeated: iguais ?? 0,
    watchlist: lista ?? 0,
    outside: fora,
    shows: series,
    episodes: episodios,
    showsMissing: semseries === 1 || undefined,
    series: seriesfora,
  }

// The query of the Pessoas list (`/pessoas`), for its route and its screen. A Pessoa's own page has hers in
// `person-action.ts`.

/** Why `/pessoas` shows a refusal: the Pessoa of a form is gone
 * (`pessoa`), or the one whose CSV was asked for (`baixar`). */
export type PeopleRefusal = 'pessoa' | 'baixar'
export const isPeopleRefusal = (value: unknown): value is PeopleRefusal =>
  value === 'pessoa' || value === 'baixar'

/** What `/pessoas` says after a Pessoa was taken out (`?feito=removida`). */
export const isPeopleNotice = (value: unknown): value is 'removida' =>
  value === 'removida'

// The Galeria's Indicação (#567, map #452): a poster's menu posts to `GALLERY_NOMINATE` the open Session (`sessao`)
// and the film (`filme`), and gets JSON back (`NominateAnswer`). With no open Session, the menu offers a new one like
// the film (`newSessionLike`). Client-safe.

export const GALLERY_NOMINATE = '/galeria/indicar'

/** An open Session where the logged-in Dono is a Presente: its day and
 * the names of the other Presentes. */
export interface NominationSession {
  readonly id: string
  readonly date: string
  readonly others: ReadonlyArray<string>
}

interface NominateRequest {
  readonly session: string
  readonly film: string
}

/** Why nothing was asked of the engine, or it failed: `sessao` is a
 * Session that is closed or that she is not in. */
type NominateFailure = 'pedido' | 'sessao' | 'indisponivel' | 'falha'

/** The film entered the Session (`entrou`) or was already on its list
 * (`na-lista`); the engine refused it and says why (`refused`); or it
 * failed. */
export type NominateAnswer =
  | { readonly nominated: 'entrou' | 'na-lista' }
  | { readonly refused: string }
  | { readonly error: NominateFailure }

/** The menu's form, or null for one the page never sends. */
export function parseNominate(
  form: NominateFromGalleryInput,
): NominateRequest | null {
  const session = form.session
  const film = form.film
  if (typeof film !== 'string' || !/^tt\d+$/.test(film)) return null
  if (typeof session !== 'string' || !/^[\w-]{1,80}$/.test(session)) return null
  return { session, film }
}

/** "Nova Sessão com este": the form with the Parecido filled (#473). */
export const newSessionLike = (film: string) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}`

// The Galeria's one-tap Já vi (#562, map #452): the strip on a poster posts to `GALLERY_SEEN` the film (`filme`) and
// what she says of it (`nota`: 1 to 10, `sem` for "Vi, sem nota", `reveria` for "Já vi, mas reveria"), or the Fatos
// "Desfazer" takes back (`desfazer`, each `seen:<id>` or `stated:<id>`), and gets JSON back (`SeenAnswer`). The strip
// needs the script, as the rating mode's does (#569). Client-safe.

export const GALLERY_SEEN = '/galeria/ja-vi'

/** What she says of the film: a Nota, seen without one, or a Reveria. */
export type SeenSaid = number | 'seen' | 'rewatch'

/** One Fato "Desfazer" takes back: a Já visto or the Reveria's Declarado. */
export type UndoToken = `${'seen' | 'stated'}:${string}`

export type SeenRequest =
  | { readonly kind: 'mark'; readonly film: string; readonly said: SeenSaid }
  | { readonly kind: 'undo'; readonly tokens: readonly UndoToken[] }

/** Why a Já vi was not written. */
export type SeenRefusal = 'pedido' | 'alvo' | 'indisponivel' | 'falha'

/** The JSON answer: the poster's stamp (null when undone) and what
 * "Desfazer" takes back, or why nothing was written. */
export type SeenAnswer =
  | {
      readonly mark: number | 'seen' | null
      readonly undo: readonly UndoToken[]
    }
  | { readonly error: SeenRefusal }

function saidOf(value: string | null): SeenSaid | null {
  if (value === 'sem') return 'seen'
  if (value === 'reveria') return 'rewatch'
  return value !== null && /^(10|[1-9])$/.test(value) ? Number(value) : null
}

const isToken = (value: unknown): value is UndoToken =>
  typeof value === 'string' && /^(seen|stated):[\w:-]{1,128}$/.test(value)

/** The strip's form, or null for one the page never sends. */
export function parseSeen(form: MarkSeenInput): SeenRequest | null {
  const tokens = form.undo
  if (tokens.length > 0)
    return tokens.length <= 2 && tokens.every(isToken)
      ? { kind: 'undo', tokens }
      : null
  const film = form.film ?? null
  const said = saidOf(form.rating ?? null)
  return film !== null && /^tt\d+$/.test(film) && said !== null
    ? { kind: 'mark', film, said }
    : null
}

// The Galeria's "Quero ver" (#566, map #452): the toggle in a poster's menu posts to `GALLERY_WATCHLIST` the film
// (`filme`) and whether it goes on her Lista do Finder (`lista`: `sim` or `nao`), and gets JSON back
// (`WatchlistAnswer`): the list the film is on now. Client-safe.

export const GALLERY_WATCHLIST = '/galeria/quero-ver'

export interface WatchlistRequest {
  readonly film: string
  /** On her Lista do Finder, or off it. */
  readonly on: boolean
}

/** Why the toggle wrote nothing: `importado` is a film only an imported
 * list has, removed at its service. */
export type WatchlistRefusal =
  | 'pedido'
  | 'alvo'
  | 'importado'
  | 'indisponivel'
  | 'falha'

/** The list the film is on now (`filmes`, or the imported service's
 * name; null for none), or why nothing was written. */
export type WatchlistAnswer =
  | { readonly watchlist: string | null }
  | { readonly error: WatchlistRefusal }

/** The toggle's form, or null for one the page never sends. */
export function parseWatchlist(
  form: ToggleWatchlistInput,
): WatchlistRequest | null {
  const film = form.film
  const on = form.on
  if (typeof film !== 'string' || !/^tt\d+$/.test(film)) return null
  if (on !== 'sim' && on !== 'nao') return null
  return { film, on: on === 'sim' }
}

const BACK_PATHS = new Set<string>([
  RATING_MODE_PATH,
  '/meu-gosto/notas',
  '/meu-gosto/importar',
])

export function ownerSagaBack(value: string | null) {
  const back = new URL('/meu-gosto/notas', 'https://local.invalid')
  if (!value?.startsWith('/')) return back
  const candidate = URL.parse(value, back)
  if (candidate === null) return back
  return candidate.origin === back.origin && BACK_PATHS.has(candidate.pathname)
    ? candidate
    : back
}

export function ownerSagaAction(back: string, person?: string) {
  const query = new URLSearchParams({ volta: back })
  if (person !== undefined) query.set('pessoa', person)
  return '/sagas/enviar?' + query.toString()
}

// The Sagas a Pessoa says she saw whole (#1489, #1490), as the shared picker (`ui/saga-picker.tsx`) takes them: each
// screen hands it its own readers, the Link da Sessão's for a guest (#1490). Nothing here imports the engine.

/** A saga's cover in the picker: its best-known film's poster. */
export type SagaCard = {
  id: string
  label: string
  /** Its films in the Catálogo. */
  films: number
  poster: string | null
}

/** One film of an opened saga. */
export type SagaFilmRow = {
  id: string
  title: string
  year: number | null
  /** She has a Já visto or a Nota of it already. */
  seen: boolean
  /** Its TMDB poster, for the saga's sheet (#1513); none on a post. */
  poster?: string | null
}

/** An opened saga: its films in release order. */
export type SagaChoice = {
  id: string
  label: string
  films: ReadonlyArray<SagaFilmRow>
}

/** How the picker reads: the name search and one saga's films; null when
 * it could not be read. */
export type SagaReaders = {
  /** Null asks for the best known. */
  search: (query: string | null) => Promise<ReadonlyArray<SagaCard> | null>
  films: (saga: string) => Promise<SagaChoice | null>
}

/** How many covers the picker shows, and how many a search gives. */
export const SAGA_COVERS = 12

/** Whether `value` is a Wikidata id, as a saga's is. */
export const isSagaId = (value: unknown): value is string =>
  typeof value === 'string' && /^Q\d+$/u.test(value)

// The name page's shelves (#1368): each role's newest films, as posters, over the one list of them all. The engine
// gives each role's films newest first, films without a year last.

/** How many films a role's shelf shows. */
const SHELF_FILMS = 6

/** A role's shelf: its newest films. */
export const shelfOf = (role: NameRoleFilms) => role.films.slice(0, SHELF_FILMS)

/** Whether a role has more films than its shelf shows. */
export const hasMore = (role: NameRoleFilms) => role.films.length > SHELF_FILMS

/** The films of every shelf, each once: the posters to ask TMDB for. */
export const shelfFilmIds = (page: NamePage): readonly string[] => [
  ...new Set(page.roles.flatMap((role) => shelfOf(role).map((f) => f.id))),
]

type FilterOption = { value: string; label: string }
export const GALLERY_RATINGS = [6, 7, 7.5, 8, 8.5]
export const GALLERY_VOTES = [1000, 10000, 100000, 500000]
export const LIST_FILTERS = {
  groups: {
    genres: 'Gênero',
    moods: 'Clima',
    decades: 'Década',
    services: 'Onde assistir',
    countries: 'País',
    languages: 'Idioma original',
    awards: 'Prêmio',
    curatedLists: 'Lista curada',
    tags: 'Tag',
    people: 'Diretor ou ator',
    sagas: 'Saga ou franquia',
    composers: 'Compositor',
    studios: 'Estúdio',
  },
  /** A decade as Explorar and Pedir filme both say it (#1556): "anos 90",
   * "anos 2000". */
  decadeOf: (year: number) =>
    year < 2000 ? `anos ${String(year).slice(2)}` : `anos ${year}`,
  nominees: (award: string) => `${award} (indicados)`,
  findTag: 'Buscar tag',
  findSaga: 'Buscar saga',
  findComposer: 'Buscar compositor',
  findStudio: 'Buscar estúdio',
  findPerson: 'Buscar diretor ou ator',
  /** The toast after a tap on the band took a filter out. */
  removed: (label: string) => `Tirei ${label}.`,
  removedExcluded: (label: string) => `Tirei sem ${label}.`,
  undo: 'Desfazer',
  /** The plain form's disclosure, before the script runs. */
  summary: (n: number) => (n === 0 ? 'Filtros' : `Filtros · ${n}`),
  /** The Clima group in Nova Sessão's and Editar o pedido's sheet: the
   * page's Clima chips pull the order, these keep or take out (#1040).
   * Only "Só de" and "Nada de" here (#1294), never the page's meaning. */
  sessionMoods: 'Só de um Clima, ou nada de um',
  /** A chip of it, on: "só leve", "nada de leve". */
  sessionMoodOf: (label: string, state: 'include' | 'exclude') =>
    state === 'include' ? `só ${label}` : `nada de ${label}`,
  /** Under it: the page's picks, which keep pulling. */
  sessionMoodsHint: (picked: readonly string[]) =>
    picked.length === 0
      ? 'Um toque deixa só o Clima, outro tira. Os Climas da página continuam puxando.'
      : `Na página: ${picked.join(', ')}. Os Climas da página continuam puxando; aqui, um toque deixa só o Clima, outro tira.`,
  servicesHint:
    'Assinatura, grátis ou com anúncios. Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
}

// The groups of the list filters' sheet (#989), from the engine's options and what the state has on. No value carries
// a count: the engine's options count the whole Catálogo, films and Séries together, and the sheet's button counts
// the selection, so the two disagreed (#1040).

/** The decades the sheet offers, the newest first. */
const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)

const browse = (options: readonly BrowseOption[]): FilterOption[] =>
  options.map((o) => ({ value: o.id, label: o.label }))

/** The words that stay as they are when "língua" goes: no masculine of
 * their own ("persa", "croata", "vietnamita"). */
const SAME_IN_BOTH = /(?:ita|ata|persa|maia)$/u

/** A word of a language's name said of "idioma", not of "língua" (#1556):
 * "turca" is "turco", "inglesa" "inglês", "alemã" "alemão", "espanhola"
 * "espanhol". */
const masculine = (word: string) => {
  if (SAME_IN_BOTH.test(word)) return word
  if (word.endsWith('esa')) return `${word.slice(0, -3)}ês`
  if (word.endsWith('ã')) return `${word.slice(0, -1)}ão`
  if (word.endsWith('ola')) return word.slice(0, -1)
  if (word.endsWith('a')) return `${word.slice(0, -1)}o`
  return word
}

/** A language as the chip says it (#1043): the Wikidata label without its
 * "língua", in lower case, so "Língua tâmil" is "tâmil" beside "inglês";
 * the words that agreed with "língua" in the masculine (#1556), so
 * "Língua turca" is "turco". */
const languageLabel = (label: string) => {
  const bare = label.replace(/^(?:língua|idioma)\s+/iu, '')
  const lower = bare.charAt(0).toLocaleLowerCase('pt-BR') + bare.slice(1)
  return bare === label ? lower : lower.split(' ').map(masculine).join(' ')
}

/** A label as a key: no case, no accent. */
const keyOf = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()

/** What each group offers, before the values on are added. The tags leave
 * out what another group already offers by the same name: a prize, a
 * list, a genre or a Clima (#1043). */
export function offered(
  options: ListOptions,
): Record<(typeof LIST_GROUPS)[number], FilterOption[]> {
  const taken = new Set(
    [
      ...options.genres.map((g) => g.label),
      ...options.moods,
      ...options.awards.map((a) => a.label),
      ...options.curatedLists.map((l) => l.label),
    ].map(keyOf),
  )
  return {
    genres: browse(options.genres),
    moods: options.moods.map((mood) => ({ value: mood, label: mood })),
    decades: DECADES.map((year) => ({
      value: String(year),
      label: LIST_FILTERS.decadeOf(year),
    })),
    services: options.services.map((s) => ({
      value: String(s.id),
      label: s.name,
    })),
    countries: browse(options.countries),
    languages: browse(options.languages).map((o) => ({
      ...o,
      label: languageLabel(o.label),
    })),
    awards: options.awards.map((a) => ({ value: a.id, label: a.label })),
    curatedLists: options.curatedLists.map((l) => ({
      value: l.id,
      label: l.label,
    })),
    tags: options.tags
      .map((t) => ({ value: t.name, label: t.label ?? t.name }))
      .filter((t) => !taken.has(keyOf(t.label))),
    people: [],
    sagas: [],
    composers: [],
    studios: [],
  }
}

export const SORT_LABELS = {
  votos: 'Mais votados',
  prevista: 'Nota prevista',
  nota: 'Nota do IMDb',
  ano: 'Mais novos',
  antigos: 'Mais antigos',
  curtos: 'Mais curtos',
  longos: 'Mais longos',
  titulo: 'Título (A–Z)',
}
