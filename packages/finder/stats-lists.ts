import type { StatsKind } from './stats-kind.ts'
import { meanStars, meanStarsLabel } from './stars.ts'
import type { StatsScope, StatsValues } from './stats-page.ts'
import { capitalized, plural } from './words.ts'

// The lists of the Estatísticas, once for the site, the phone and the TV (#3194, spec #3166, D26): who and what
// appears most, and her progress as rings. The page itself is `stats-page.ts`; here are the words of an entry. A list
// is what the engine's `statsEntries` takes in `of`, and an entry's `key` what `statsTitles` does.

/** What a kind counts, one and many. */
export const STATS_NOUNS: Readonly<
  Record<StatsKind, readonly [one: string, many: string]>
> = {
  all: ['título', 'títulos'],
  films: ['filme', 'filmes'],
  shows: ['série', 'séries'],
  anime: ['anime', 'animes'],
}

/** The engine's `StatsEntry`, as the page reads it. */
export interface StatsEntry {
  readonly key: string
  readonly label: string
  readonly titles: number
  readonly rated: number
  readonly mean: number | null
  readonly progress: {
    readonly kind: ProgressKind
    readonly total: number
    readonly by: string | null
    readonly current: number | null
  } | null
}

export type ProgressKind = 'lists' | 'awards' | 'series' | 'filmLists'

/** `watched`: the most titles first; `rated`: the highest mean. */
export type StatsOrder = 'watched' | 'rated'

export const STATS_ORDERS: ReadonlyArray<{
  readonly order: StatsOrder
  readonly label: string
}> = [
  { order: 'watched', label: 'Mais vistos' },
  { order: 'rated', label: 'Maior nota' },
]

type FewestRated = Pick<StatsValues, 'fewestRated'>

/** The Notas the highest mean asks for; what an older server always asked. */
export const fewestRated = (values?: FewestRated) => values?.fewestRated ?? 3

export const STATS_LISTS = {
  who: 'Quem mais aparece',
  what: 'O que mais aparece',
  /** The switch over both. */
  order: 'Ordem das listas',
  /** The chips over a list. */
  which: 'Que lista',
  decades: 'Décadas',
  /** Under the order `rated`, with none that has the Notas it asks for. */
  fewRated: (values?: FewestRated) =>
    `A maior nota pede ${plural(fewestRated(values), 'título', 'títulos')} com nota. Aqui ainda não há.`,
  /** Beside the posters of an entry. */
  best: 'As maiores notas primeiro',
  most: 'Mais vistos',
  progress: 'Progresso',
  progressKinds: 'Que progresso',
  back: 'Voltar',
  gallery: 'Ver na Galeria',
  sides: 'Faltam ou vistos',
  /** The chips over the whole lists of several. */
  whose: 'De quem',
  pages: {
    more: 'Mais',
    loading: 'Trazendo mais…',
    failed: 'Não deu para trazer a lista.',
    retry: 'Tentar de novo',
  },
} as const

/** The kinds of progress, `progress` being every one. */
export const PROGRESS_KINDS: ReadonlyArray<{
  readonly kind: ProgressKind | 'progress'
  readonly label: string
}> = [
  { kind: 'progress', label: 'Todos' },
  { kind: 'lists', label: 'Listas' },
  { kind: 'awards', label: 'Prêmios' },
  { kind: 'series', label: 'Sagas' },
  { kind: 'filmLists', label: 'Listas no Finder' },
]

const WHO = [
  ['directors', 'Diretores'],
  ['cast', 'Elenco'],
  ['creators', 'Criadores'],
  ['writers', 'Roteiro'],
  ['cinematographers', 'Fotografia'],
  ['producers', 'Produção'],
  ['composers', 'Música'],
  ['studios', 'Estúdios'],
] as const

const WHAT = [
  ['genres', 'Gêneros'],
  ['themes', 'Temas'],
  ['moods', 'Climas'],
  ['countries', 'Países'],
  ['languages', 'Idiomas'],
] as const

/** A list of the engine's, or `decades`, which is a chart. */
export type StatsListTab =
  | (typeof WHO)[number][0]
  | (typeof WHAT)[number][0]
  | 'decades'

export interface StatsTab {
  readonly id: StatsListTab
  readonly label: string
}

/** Whether the entries of a list are people, who have a photo. A list may
 * be said to be of one Pessoa of several: `@ana directors`. */
export const isOfPeople = (of: string) => {
  const list = of.slice(of.indexOf(' ') + 1)
  return list !== 'studios' && WHO.some(([id]) => id === list)
}

/** The lists with something in them, in the page's order. */
export const listsOf = (present: ReadonlyArray<string>, decades: boolean) => {
  const shown = (all: ReadonlyArray<readonly [StatsListTab, string]>) =>
    all.flatMap(([id, label]): StatsTab[] =>
      id === 'decades' || present.includes(id) ? [{ id, label }] : [],
    )
  return {
    who: shown(WHO),
    what: shown([
      ...WHAT,
      ...(decades ? [['decades', STATS_LISTS.decades] as const] : []),
    ]),
  }
}

/** A language as the Wikidata labels it ("língua hindi", "língua
 * inglesa"), as one says it (#1044): "hindi", "inglês". */
const languageName = (label: string) => {
  const match = /^língua (.+)$/i.exec(label)
  if (!match?.[1]) return label
  return match[1]
    .replace(/esa$/, 'ês')
    .replace(/ã$/, 'ão')
    .replace(/ola$/, 'ol')
    .replace(/(n|c|g|ss|r|i)a$/, '$1o')
}

/** A curated list's label is a line of the film ("na Criterion
 * Collection"); here it names the list. */
const listName = (label: string) => label.replace(/^n[ao]s? /, '')

const NAMELESS: Readonly<Record<string, string>> = {
  'lists/top-rated': 'Maiores notas do IMDb',
  'filmLists/watchlist': 'Watchlist',
}

const nameOf = ({ key, label }: StatsEntry) => {
  if (key.startsWith('filmLists/')) return NAMELESS[key] ?? label
  if (key.startsWith('languages/')) return capitalized(languageName(label))
  return NAMELESS[key] ?? capitalized(listName(label))
}

/** A person, a genre, a country: her titles of it and her mean. */
export interface StatsRow {
  readonly key: string
  readonly name: string
  readonly count: string
  /** The mean of her Notas, 1 to 10; null without any. */
  readonly mean: number | null
  /** Over its titles, and its accessible name. */
  readonly caption: string
}

export const entryRow = (entry: StatsEntry, scope: StatsScope): StatsRow => {
  const name = nameOf(entry)
  const count = plural(entry.titles, ...STATS_NOUNS[scope.kind])
  return {
    key: entry.key,
    name,
    count,
    mean: entry.mean,
    caption: `${name}: ${count}${entry.mean === null ? '' : `, média ${meanStarsLabel(entry.mean)}`}`,
  }
}

/** What the longest bar of a list is worth, titles or a Nota of 10. */
export const longestBar = (
  entries: ReadonlyArray<StatsEntry>,
  order: StatsOrder,
) => (order === 'rated' ? 10 : Math.max(1, ...entries.map((one) => one.titles)))

/** What she saw of a list, or what is left of it. */
export interface StatsSide {
  readonly key: string
  readonly side: 'left' | 'seen'
  readonly label: string
  readonly caption: string
}

export interface StatsRing {
  readonly key: string
  readonly name: string
  /** Inside the ring. */
  readonly count: string
  /** "de 250". */
  readonly of: string
  /** 0 to 1. */
  readonly share: number
  /** Whose Lista, or that it is done. */
  readonly note: string | null
  readonly caption: string
  /** What is left before what she saw; an empty one is not here. */
  readonly sides: ReadonlyArray<StatsSide>
}

const number = (n: number) => n.toLocaleString('pt-BR')

const sideWords = (year: number | null, side: 'left' | 'seen', n: number) => {
  const many = n === 1 ? '' : 's'
  if (year !== null)
    return `${side === 'left' ? 'Não visto' : 'Visto'}${many} em ${year}: ${number(n)}`
  return side === 'left'
    ? `${n === 1 ? 'Falta' : 'Faltam'} ${number(n)}`
    : `Visto${many} ${number(n)}`
}

const noteOf = ({ titles, progress }: StatsEntry) => {
  if (progress === null) return null
  if (progress.current !== null)
    return `${number(progress.current)} na lista agora`
  if (progress.by !== null) return `De ${progress.by}`
  return titles === progress.total ? 'Completa' : null
}

export const progressRing = (
  entry: StatsEntry,
  { year }: StatsScope,
): StatsRing => {
  const name = nameOf(entry)
  const total = entry.progress?.total ?? entry.titles
  const sides = (
    [
      ['left', total - entry.titles],
      ['seen', entry.titles],
    ] as const
  ).flatMap(([side, n]): StatsSide[] => {
    if (n === 0) return []
    const label = sideWords(year, side, n)
    return [
      {
        key: `${entry.key}/${side}`,
        side,
        label,
        caption: `${name}: ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
      },
    ]
  })
  return {
    key: entry.key,
    name,
    count: number(entry.titles),
    of: `de ${number(total)}`,
    share: total === 0 ? 0 : entry.titles / total,
    note: noteOf(entry),
    caption: `${name}: ${number(entry.titles)} de ${number(total)}`,
    sides,
  }
}

const signed = (difference: number) =>
  `${difference > 0 ? '+' : difference < 0 ? '−' : ''}${meanStars(Math.abs(difference))}`

/** Under a poster behind a value, a line each: IMDb's rating and how far
 * hers is, or how many times she saw it; none behind the others. */
export const underPoster = (
  of: string,
  title: {
    readonly kind?: string
    readonly rating: number | null
    readonly imdb: number | null
    readonly times: number
    readonly under?: ReadonlyArray<string>
  },
): ReadonlyArray<string> => {
  if (title.under !== undefined) return title.under
  if (of === 'mostFilms') return [plural(title.times, 'vez', 'vezes')]
  if (of === 'mostShows') return [plural(title.times, 'episódio', 'episódios')]
  if (of !== 'above' && of !== 'below' && !of.startsWith('crowd:')) return []
  if (title.rating === null || title.imdb === null) return []
  return [
    `IMDb ${title.imdb.toLocaleString('pt-BR')}`,
    `${signed(title.rating - title.imdb)} ★`,
  ]
}
