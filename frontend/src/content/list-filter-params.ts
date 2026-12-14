import type { MutationFields } from '#/content/form-fields'
import type {
  AwardOption,
  BrowseOption,
  BrowseService,
  CuratedListOption,
  ListFilter,
  ListFilterField,
  ListFilters,
  PopularTag,
} from '@filmes/engine'
import type { ProgramsInput } from '#/content/taste-inputs'
import type { RequestCommand } from './session-mutations'
import { within } from './form-fields'

// The list filters of the filter sheet (#989, map #985) as fields of a form
// or of an address: each list filter of the engine (`ListFilters`, #988)
// is two fields, the values to include and the values to exclude, each a
// repeated field or a comma list. A GET form with no JavaScript sends them
// as they are, and the sheet's state (`FilterState`, a value per group set
// to `include` or `exclude`) reads and writes the same fields. The Galeria
// and Nova Sessão name some fields apart: Nova Sessão's `idioma` and
// `servico` were taken before (the Restrição of the language and Só o que
// temos), and its Clima, tag and person fields are the Restrições that were
// there (`so-climas`, `so-tags`, `com`). Client-safe.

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
export function listQueryOf(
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
export const asksNominees = (state: ListState) =>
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

// A Dono's own Programas (#635, the engine's #634): "Salvar como Programa"
// in Nova Sessão and in Editar o pedido posts the form with
// `salvar-programa=sim` and the name in `programa-nome`; Meu gosto's
// "Programas" lists the fixed ones and hers (#1154) and edits one
// (`acao=editar`, `nome`, `anterior` and the fields of a Casa's Padrões),
// takes it out (`acao=tirar`, `nome`: a fixed one is hidden for her) or
// brings the fixed ones back (`acao=restaurar`) at
// `POST /meu-gosto/programas/enviar`, and hears back in `?programa=`.
// Shared by the pages and the server, so nothing here imports the engine.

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
