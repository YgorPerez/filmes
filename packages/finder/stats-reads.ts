import type { ProgressKind, StatsEntry, StatsOrder } from './stats-lists.ts'
import type { StatsKind, StatsPerson, StatsValues } from './stats-page.ts'

// How the phone and the TV read the Estatísticas (#3195, spec #3166, D26): the page as it opens, then the titles behind
// a value and the rest of a list, a page at a time, as the site's own reads (`frontend/src/platform/stats.ts`). Both
// send the same query. Its names are ones the installed APKs already let through (`PERSONAL_QUERY`,
// PersonalAccount.kt), so this needs no new APK.

/** A title behind a value, with its poster. */
export interface StatsPoster {
  readonly id: string
  readonly kind?: string
  readonly title: string | null
  readonly rating: number | null
  readonly day: string | null
  readonly imdb: number | null
  readonly times: number
  readonly poster: string | null
  /** Of a page about several (#3196): what each said of it. */
  readonly said?: readonly StatsSaid[]
  /** The lines under it, in place of what its value says of it. */
  readonly under?: readonly string[]
  /** The Session that chose it: a film may be there twice. */
  readonly session?: string
}

/** What a Pessoa said of a title: her Nota, or the words of her Relato. */
export interface StatsSaid {
  readonly person: StatsPerson
  readonly rating: number | null
  readonly words: string | null
}

export interface StatsPosters {
  readonly total: number
  readonly titles: readonly StatsPoster[]
  /** It did not wait for its posters: asked again, they come. */
  readonly late: boolean
}

/** An entry of a list, with the photo of the person it is. */
export interface StatsFace extends StatsEntry {
  readonly photo: string | null
}

export interface StatsFaces {
  readonly total: number
  readonly entries: readonly StatsFace[]
  /** Of the progress: its kinds with something to show. */
  readonly kinds: readonly ProgressKind[]
  readonly late: boolean
}

export interface StatsOpening {
  readonly values: StatsValues & { readonly periods: readonly number[] }
  readonly titles: Readonly<Record<string, StatsPosters>>
  readonly lists: Readonly<Record<string, StatsFaces>>
}

/** What opens the page of one Pessoa. */
export interface AppStatsPage {
  readonly person: string
  readonly name: string
  readonly own: boolean
  /** Whom she may see, herself included. */
  readonly people: readonly { readonly slug: string; readonly name: string }[]
  readonly households: readonly {
    readonly household: string
    readonly name: string
  }[]
  /** The years of the Retrospectivas on offer, the latest first. */
  readonly reviewYears: readonly number[]
  readonly opening: StatsOpening
}

/** Whose, when and what the page counts. */
export interface StatsPeriodAsked {
  /** Herself when absent. */
  readonly person?: string
  readonly year: number | null
  readonly kind: StatsKind
}

export type StatsAsk = StatsPeriodAsked &
  (
    | { readonly part: 'page' }
    | { readonly part: 'titles'; readonly of: string; readonly offset: number }
    | {
        readonly part: 'entries'
        readonly of: string
        readonly offset: number
        readonly order: StatsOrder
      }
  )

export const KIND_WORDS: Readonly<Record<StatsKind, string>> = {
  all: 'tudo',
  films: 'filmes',
  shows: 'series',
  anime: 'anime',
}

/** The kind of a query's `alvo`; undefined for a word that is none. */
export const kindOfWord = (word: unknown) =>
  (Object.keys(KIND_WORDS) as StatsKind[]).find(
    (kind) => KIND_WORDS[kind] === word,
  )

const PARTS = {
  pagina: { part: 'page' },
  titulos: { part: 'titles' },
  lista: { part: 'entries', order: 'watched' },
  'lista-por-nota': { part: 'entries', order: 'rated' },
} as const

const partWord = (ask: StatsAsk) => {
  if (ask.part === 'page') return 'pagina'
  if (ask.part === 'titles') return 'titulos'
  return ask.order === 'rated' ? 'lista-por-nota' : 'lista'
}

/** The query of a read, as both clients send it. */
export const statsQuery = (ask: StatsAsk): Record<string, string> => ({
  como: partWord(ask),
  alvo: KIND_WORDS[ask.kind],
  ...(ask.year !== null && { ano: String(ask.year) }),
  ...(ask.person !== undefined && { p: ask.person }),
  ...(ask.part !== 'page' && { id: ask.of, antes: String(ask.offset) }),
})

/** The longest key of the page: a kind of list, an id and a side. */
const MOST_KEY = 120

/** `undefined` for no number that could be a year. */
const yearIn = (text: string | undefined) => {
  if (text === undefined) return null
  return /^\d{4}$/.test(text) ? Number(text) : undefined
}

/** What a query asks for; null for one no client sends. */
export function statsAskOf(
  query: Readonly<Record<string, unknown>>,
): StatsAsk | null {
  if (!Object.values(query).every((value) => typeof value === 'string'))
    return null
  const { como = '', alvo, ano, p, id, antes = '0' } = query as Fields
  const kind = kindOfWord(alvo)
  const year = yearIn(ano)
  if (!Object.hasOwn(PARTS, como) || !kind || year === undefined) return null
  const asked = { year, kind, ...(p !== undefined && { person: p }) }
  const part = PARTS[como as keyof typeof PARTS]
  if (part.part === 'page') return { ...asked, ...part }
  if (!id || id.length > MOST_KEY || !/^\d{1,6}$/.test(antes)) return null
  return { ...asked, ...part, of: id, offset: Number(antes) }
}

type Fields = Partial<Record<string, string>>

/** The answer as `T` when `valid` says it is one, or the error. */
function shaped<T>(value: unknown, valid: (v: Partial<T>) => boolean): T {
  if (!value || typeof value !== 'object' || !valid(value as Partial<T>))
    throw new Error('Invalid stats response')
  return value as T
}

/** The three reads, over how a client sends a query. */
export const statsReads = (
  send: (query: Record<string, string>, person?: string) => Promise<unknown>,
) => {
  const read = (ask: StatsAsk) => send(statsQuery(ask), ask.person)
  return {
    page: async (asked: StatsPeriodAsked) =>
      shaped<AppStatsPage>(
        await read({ ...asked, part: 'page' }),
        ({ name, people, households, reviewYears, opening }) =>
          typeof name === 'string' &&
          [people, households, reviewYears, opening?.values?.periods].every(
            Array.isArray,
          ) &&
          !!opening?.titles &&
          !!opening.lists,
      ),
    titles: async (asked: StatsPeriodAsked, of: string, offset: number) =>
      shaped<StatsPosters>(
        await read({ ...asked, part: 'titles', of, offset }),
        ({ total, titles }) =>
          typeof total === 'number' && Array.isArray(titles),
      ),
    entries: async (
      asked: StatsPeriodAsked,
      of: string,
      order: StatsOrder,
      offset: number,
    ) =>
      shaped<StatsFaces>(
        await read({ ...asked, part: 'entries', of, order, offset }),
        ({ total, entries }) =>
          typeof total === 'number' && Array.isArray(entries),
      ),
  }
}

export type StatsReads = ReturnType<typeof statsReads>
