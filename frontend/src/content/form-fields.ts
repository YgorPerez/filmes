import type { PlaybackProfile } from '@filmes/engine'
/** Text mutations carry repeated values. Only file uploads need multipart data. */
export type MutationFields = URLSearchParams | FormData

// Reading a plain HTML form the same way on every Dono screen (Pessoas, Imports, Feedback): a text field trimmed,
// with empty as absent, and the values a field or a query may hold. Client-safe: the pages and the server both use
// it.

/** The field's text, trimmed; undefined when absent, empty or a file. */
export const field = (
  form: MutationFields,
  name: string,
): string | undefined => {
  const value = form.get(name)
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Whether the post asks for the Catálogo search of the field `name`:
 * by its button ("Buscar", `buscar-catalogo=sim`), or by Enter (the form's
 * default button, `tecla=enter`) while the field holds text the page has
 * not searched yet (`buscado`, what the field came back with). Enter
 * elsewhere, with nothing new to search, sends the form. */
export const searchAsked = (form: MutationFields, name: string): boolean => {
  if (form.get('buscar-catalogo') === 'sim') return true
  const typed = field(form, name)
  return (
    form.get('tecla') === 'enter' &&
    typed !== undefined &&
    typed !== field(form, 'buscado')
  )
}

/** The value when it is one of `values`. */
export const oneOf = <T extends string>(
  values: readonly T[],
  value: string | undefined,
): T | undefined => values.find((v) => v === value)

/** A guard for a closed list: what a page keeps from its query. */
export const within =
  <T extends string>(values: readonly T[]) =>
  (value: unknown): value is T =>
    (values as readonly unknown[]).includes(value)

/** A count from the address, or nothing when it is not one: `saiu` of
 * Quem já viu? (#1226, #1291). */
export const countParam = (value: unknown): number | undefined => {
  const n =
    typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : undefined
}

// The Recomendação's warnings in words for whoever looks at the Cartaz (#1036): a source with no key names the
// environment variable to set, which only the server's operator can act on. The page says what it means for the
// films; the variable stays in the server's log.

/** "TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem
 * capa, ...": the engine's warning for a source with no key. */
const NO_KEY = /^\S+ sem chave de API \(defina FILMES_\w+\); (.+)$/su

/** "sem a chave do TMDB (FILMES_TMDB_CHAVE)", inside another warning. */
const NAMED_KEY = /sem a chave do (\S+) \(FILMES_\w+\)/gu

/** What the TMDB's missing key costs the Cartaz, said once. */
const NO_TMDB = 'os filmes saem sem capa, sem título em português e sem sinopse'

/** What OMDb's absence costs a Session with a child, after "; ": the
 * engine's words for the log, jargon on the page (#1094). */
const CHILD_COST = '; filmes sem classificação local saem da Sessão com criança'

/** The `child` Restrição as the Cartaz knows it: the highest rating it
 * lets in, on the engine's scale (L, 6, 10...), and the age it reads. */
export type ChildLimit = { readonly maxRating?: string; readonly age?: number }

/** The child's rule as the parent reads it (#1212), in ClassInd's steps
 * and with the age, so it agrees with the cards' badges: "Criança de 13
 * anos: só entram filmes com classificação conhecida até 12." ClassInd has
 * no 6: the engine's 6 (ages 6 to 9) lets in the free films and the ones
 * another country rates from 6, said in those words and never as the
 * badge's 10 next to a child under 10 (#1277). */
const childRule = ({ maxRating, age }: ChildLimit = {}) => {
  const who = age === undefined || age === 0 ? '' : `Criança de ${age} anos: `
  const only = who === '' ? 'Só entram' : 'só entram'
  if (maxRating === undefined)
    return `${who}${only} filmes com classificação conhecida.`
  if (maxRating === 'L')
    return `${who}${only} filmes livres, com classificação conhecida.`
  if (maxRating === '6')
    return `${who}${only} filmes livres ou que outro país libera a partir de 6 anos, com classificação conhecida.`
  return `${who}${only} filmes com classificação conhecida até ${maxRating}.`
}

/** Whether a warning is about the server's setup, not the night. */
export const isSetupWarning = (warning: string) =>
  NO_KEY.test(warning) || /\(FILMES_\w+\)/u.test(warning)

/** The warning without the environment's words. `child` is the `child`
 * Restrição's limit. */
function plainWarning(warning: string, child?: ChildLimit): string {
  if (warning.endsWith(CHILD_COST)) return childRule(child)
  const noKey = NO_KEY.exec(warning)
  if (noKey) {
    const cost = noKey[1]!.trim()
    if (cost === NO_TMDB) return 'Capas e sinopses voltam daqui a pouco.'
    return `Agora, ${cost.replace(/\.$/u, '')}.`
  }
  return warning.replace(NAMED_KEY, 'sem o $1 agora')
}

/** The warnings in plain words, each once, in their order. */
export const plainWarnings = (
  warnings: readonly string[],
  child?: ChildLimit,
) => [...new Set(warnings.map((w) => plainWarning(w, child)))]

/** The billboard request's child limit, for `plainWarnings`. */
export const childLimitOf = (request?: {
  readonly childMaxRating?: string
  readonly childAge?: number
}): ChildLimit => ({
  ...(request?.childMaxRating !== undefined && {
    maxRating: request.childMaxRating,
  }),
  ...(request?.childAge !== undefined && { age: request.childAge }),
})

/** A kept film a redo took out, as the engine says it ("Cais 3 saiu:
 * passa de 1h40.", #1352; the older "saiu mesmo mantido" too): the page
 * lists these under their own heading. */
export const isKeptLeft = (warning: string) =>
  / saiu(?: mesmo mantido)?: |, apesar de mantido: /u.test(warning)

/** A kept film that left, under "Saíram da lista" (#1407): the heading
 * says it left, so the line says only the film and why ("Cais 3 · passa
 * de 1h40"). */
export const keptLeftLine = (warning: string) =>
  warning
    .replace(/ saiu(?: mesmo mantido)?: |, apesar de mantido: /u, ' · ')
    .replace(/\.$/u, '')

type Options = { signal?: AbortSignal; fetch?: typeof fetch }
type Call<T, R> = (options: Options & { data: T }) => Promise<R>
export function submit<T, R>(
  call: Call<T, R>,
  read: (form: FormData, url: URL) => T,
) {
  return async (address: string, form: FormData, options: Options = {}) =>
    call({
      ...options,
      data: read(form, new URL(address, 'https://app.invalid')),
    })
}

export function segment(url: URL, index = 2) {
  return decodeURIComponent(url.pathname.split('/')[index] ?? '')
}

export function upload(form: FormData, url: URL) {
  form.set('_search', url.search)
  return form
}

/** Keep the route parameter separate from the submitted controls. */
export function routeInput<K extends string, T>(
  key: K,
  controls: { decode: (input: T) => T },
) {
  return (data: Record<K, string> & { input: T }) => ({
    id: data[key],
    input: controls.decode(data.input),
  })
}

export type Command<T> = { http: Request; headers: Headers; data: T }

/** Controls can be absent (unchecked), repeated (lists and votes), or
 * generated by the catalog (ratings, filters and per-person feedback).
 * Only named domain properties cross the server function boundary. */
type Mapping = Record<string, string>
type Input<S extends Mapping, M extends Mapping, D extends string> = Partial<
  Record<keyof S, string>
> &
  Record<keyof M, string[]> &
  Record<D, Record<string, string[]>>

function text(value: unknown) {
  if (typeof value !== 'string') throw new Error('Expected text')
  return value
}

function strings(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Expected a list')
  return value.map(text)
}

function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected an object')
  return value
}

export function input<
  const S extends Mapping,
  const M extends Mapping = {},
  const D extends string = never,
>(single: S, many?: M, dynamic?: D) {
  const known = new Set([
    ...Object.values(single),
    ...Object.values(many ?? {}),
  ])
  function read(form: FormData) {
    const result: Record<string, unknown> = {}
    for (const [key, name] of Object.entries(single)) {
      const value = form.get(name)
      if (value !== null) result[key] = text(value)
    }
    for (const [key, name] of Object.entries(many ?? {}))
      result[key] = form.getAll(name).map(text)
    if (dynamic) {
      const extra = new Map<string, string[]>()
      for (const [name, value] of form) {
        if (known.has(name)) continue
        const values = extra.get(name) ?? []
        values.push(text(value))
        extra.set(name, values)
      }
      result[dynamic] = Object.fromEntries(extra)
    }
    return result as Input<S, M, D>
  }

  function decode(data: Input<S, M, D>): Input<S, M, D> {
    object(data)
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(single))
      if (Object.hasOwn(data, key)) result[key] = text(data[key])
    for (const key of Object.keys(many ?? {})) result[key] = strings(data[key])
    if (dynamic) {
      result[dynamic] = Object.fromEntries(
        Object.entries(object(data[dynamic])).map(([name, values]) => {
          if (known.has(name)) throw new Error('Duplicate input')
          return [name, strings(values)]
        }),
      )
    }
    return result as Input<S, M, D>
  }
  return { read, decode }
}

export const rateModeInput = input({}, {}, 'marks')
export type RateModeInput = ReturnType<typeof rateModeInput.read>
export type RateModeCommand = Command<RateModeInput> & {
  search: URLSearchParams
}

export const choiceSettingsInput = input(
  { action: 'acao', person: 'pessoa' },
  {},
  'settings',
)
export type ChoiceSettingsInput = ReturnType<typeof choiceSettingsInput.read>
export type ChoiceSettingsCommand = Command<ChoiceSettingsInput>

export const programsInput = input(
  { action: 'acao', previous: 'anterior', name: 'nome' },
  {},
  'filters',
)
export type ProgramsInput = ReturnType<typeof programsInput.read>
export type ProgramsCommand = Command<ProgramsInput>

export const rateInput = input({}, {}, 'ratings')
export type RateInput = ReturnType<typeof rateInput.read>
export type RateCommand = Command<RateInput>

export const linkSagaInput = input(
  { saga: 'saga' },
  { films: 'filme' },
  'ratings',
)
export type LinkSagaInput = ReturnType<typeof linkSagaInput.read>
export type LinkSagaCommand = Command<LinkSagaInput> & {
  search: URLSearchParams
}

export const linkSeenCheckInput = input(
  { session: 'sessao', token: 'chave', person: 'presente' },
  { films: 'filme', sagaFilms: 'saga-filme' },
  'ratings',
)
export type LinkSeenCheckInput = ReturnType<typeof linkSeenCheckInput.read>
export type LinkSeenCheckCommand = Command<LinkSeenCheckInput>

export const ownerSagaInput = input(
  { saga: 'saga' },
  { films: 'filme' },
  'ratings',
)
type OwnerSagaInput = ReturnType<typeof ownerSagaInput.read>
export type OwnerSagaCommand = Command<OwnerSagaInput> & {
  search: URLSearchParams
}

export const audioProfileInput = input({
  person: 'pessoa',
  preferredAudioLanguage: 'audio-preferido',
  fallbackAudioLanguage: 'audio-alternativo',
  subtitleLanguage: 'legenda-idioma',
  subtitlesOnlyWhenAudioDiffers: 'legenda-audio-diferente',
  subtitleSize: 'legenda-tamanho',
  subtitleStyle: 'legenda-estilo',
})
export type AudioProfileInput = ReturnType<typeof audioProfileInput.read>

/** Convert the screen's complete form into the engine's playback shape. */
export const parseAudioProfileForm = (
  form: AudioProfileInput,
): PlaybackProfile => ({
  preferredAudioLanguage:
    form.preferredAudioLanguage as PlaybackProfile['preferredAudioLanguage'],
  fallbackAudioLanguage:
    form.fallbackAudioLanguage as PlaybackProfile['fallbackAudioLanguage'],
  subtitleLanguage:
    form.subtitleLanguage as PlaybackProfile['subtitleLanguage'],
  subtitlesOnlyWhenAudioDiffers: form.subtitlesOnlyWhenAudioDiffers === 'sim',
  subtitleSize: form.subtitleSize as PlaybackProfile['subtitleSize'],
  subtitleStyle: form.subtitleStyle as PlaybackProfile['subtitleStyle'],
})

// The day of a watch as its forms write it (#923): dd/mm/aaaa, whatever the browser's language, not the browser's own date
// field. Shared by the pages and the server, so nothing here imports the engine.

const DAY = /^\d{4}-\d{2}-\d{2}$/
const BR_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/

/** A day of the calendar, `YYYY-MM-DD`, from dd/mm/aaaa or ISO; undefined when it is neither or no such day (31/02). */
export function dayOf(text: string): string | undefined {
  const br = BR_DAY.exec(text)
  const iso = br
    ? `${br[3]}-${br[2]?.padStart(2, '0')}-${br[1]?.padStart(2, '0')}`
    : text
  if (!DAY.test(iso)) return undefined
  const date = new Date(`${iso}T00:00:00Z`)
  return date.toISOString().slice(0, 10) === iso ? iso : undefined
}

/** `YYYY-MM-DD` as the form shows it: dd/mm/aaaa. */
export const brDay = (iso: string): string => {
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}
