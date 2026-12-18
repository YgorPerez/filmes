import { LIST_GROUPS } from './filter-fields.ts'
import {
  GALLERY_RATINGS,
  LIST_FILTERS,
  offered,
  SORT_LABELS,
} from './filter-options.ts'
import {
  GALLERY_SORTS,
  galleryListState,
  offersOf,
  withListState,
  type GallerySearch,
  type GallerySort,
} from './filter-query.ts'

// Explorar's chrome (#2154, map #2146): the sort chip, the quick chips, the
// row of service logos and the removable chips of what is on, from the query
// and the first page's options. The server sends it to the phone and the TV
// beside the cards; the web draws its own chips from the same functions, so
// the three say the same. Every choice carries the query it leads to.
// Client-safe.

const thousands = (n: number) => n.toLocaleString('pt-BR')

const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** An offer in a chip's few words (#1177). */
const OFFER_WORDS = {
  assinatura: 'assinatura',
  gratis: 'grátis',
  aluguel: 'aluguel',
  compra: 'compra',
} as const

/** The words of Explorar's chips, the same on the web, the phone and the TV. */
export const EXPLORE_WORDS = {
  /** A filter off, the same word as in Pedir filme (#1556). */
  any: 'Qualquer',
  genre: 'Gênero',
  decade: 'Década',
  /** The quick bar's chip (#1478). */
  quickRating: 'Nota mínima',
  ratingOf: (n: number) => `${n.toLocaleString('pt-BR')} ou mais`,
  topRated: (n: number) => `Os ${thousands(n)} de maior nota`,
  /** The chips of the filters that are not a list (#1102). */
  chips: {
    nota: (n: number) => `Nota ${n.toLocaleString('pt-BR')}+`,
    votos: (n: number) =>
      n >= 1000
        ? `${thousands(n / 1000)} mil+ votos`
        : `${thousands(n)}+ votos`,
    classificacao: (rating: string | number) =>
      rating === 'L' ? 'Livre' : `Até ${rating} anos`,
    /** The offers that count, when not the default (#1177). */
    oferta: (offers: readonly (keyof typeof OFFER_WORDS)[]) =>
      `Conta: ${andList(offers.map((offer) => OFFER_WORDS[offer]))}`,
    /** Away from the sheet's "Lançamento" (#1235), the chip names it. */
    ano: { este: 'Lançados este ano', passado: 'Lançados no ano passado' },
  },
  seenAny: 'Tanto faz',
  /** Gênero's and Década's quick menus, first: the group off (#1556). */
  listAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  /** The removable chip of "Já vi?" (#1977): Dar notas starts at "Não". */
  seenChip: (seen: boolean) => (seen ? 'Já vi? Sim' : 'Já vi? Não'),
  watchlist: 'Na minha lista',
  filmList: 'Lista de filmes',
  services: 'Onde assistir',
  justWatch: 'dados: JustWatch',
  sort: 'Ordem',
  /** The button in the filter row (#1543): the order on. */
  sortBy: (order: string) => `Ordenar: ${order}`,
  sorts: SORT_LABELS,
  /** Explorar's sheet of what the quick chips do not hold (#1478). */
  moreFilters: 'Mais filtros',
} as const

/** The options the chips read: the first page's (`GalleryOptions`). */
export type ExploreOptions = Parameters<typeof offered>[0] & {
  readonly topRated: { readonly size: number }
  /** The row of logos (#1177): the Casa's Serviços, or the most common. */
  readonly serviceRow: ReadonlyArray<ServiceLogo>
}

/** A streaming service as its logo shows it. */
export type ServiceLogo = {
  readonly id: number
  readonly name: string
  /** TMDB's image, or null: the initials. */
  readonly logo: string | null
}

/** One tap that changes the query: a link on the web, a button on the
 * phone and the TV. */
export type ExploreChoice<S = GallerySearch> = {
  readonly key: string
  readonly label: string
  readonly on: boolean
  readonly next: S
  /** A service's logo before its name. */
  readonly logo?: { name: string; logo: string | null }
  /** What the chip says with this one on, when not its label. */
  readonly chip?: string
  /** "Tanto faz": the group off, never counted as on (#1556). */
  readonly any?: boolean
}

export type QuickChipId = 'genres' | 'decades' | 'rating' | 'services' | 'seen'

/** A quick chip and its menu. */
export type ExploreQuickChip = {
  readonly id: QuickChipId
  readonly name: string
  /** What it says: its name, or what is on ("Gênero: Drama", "Nota 7+"). */
  readonly text: string
  readonly on: boolean
  /** One value at a time: the first choice is "any". */
  readonly single: boolean
  readonly choices: ReadonlyArray<ExploreChoice>
  /** A line under the choices (the services' source). */
  readonly foot?: string
}

/** "Ordenar: Mais votados" and its menu. */
export type ExploreSort = {
  readonly text: string
  /** The order alone, for a narrow chip. */
  readonly short: string
  readonly choices: ReadonlyArray<ExploreChoice>
}

/** A filter on, as a chip a tap takes out. */
export type ExploreActiveChip = {
  readonly key: string
  readonly label: string
  /** A list value included or excluded, or a filter of one value. */
  readonly state: 'include' | 'exclude' | 'single'
  /** The query without it. */
  readonly without: GallerySearch
  /** What the toast says once it went. */
  readonly removed: string
}

export type ExploreChrome = {
  /** None in a group, whose Recomendação has its own order. */
  readonly sort?: ExploreSort
  readonly quick: ReadonlyArray<ExploreQuickChip>
  readonly active: ReadonlyArray<ExploreActiveChip>
  /** How many filters are on that the quick chips do not show: Mais
   * filtros' count. */
  readonly more: number
}

type QuickGroup = 'genres' | 'decades' | 'services'

/** The query with the list value turned on, or off when it is on; an
 * excluded value turns into an included one. */
export function quickToggled(
  search: GallerySearch,
  group: QuickGroup,
  value: string,
): GallerySearch {
  const state = galleryListState(search)
  const { [value]: now, ...others } = state[group] ?? {}
  return withListState(search, {
    ...state,
    [group]: now === 'include' ? others : { ...others, [value]: 'include' },
  })
}

/** The query with a single value set, or dropped when it is `undefined`. */
export function withValue<K extends 'nota' | 'visto'>(
  search: GallerySearch,
  key: K,
  value: GallerySearch[K],
): GallerySearch {
  const { [key]: _gone, ...rest } = search
  return value === undefined ? rest : { ...rest, [key]: value }
}

/** A list group's values as choices: each on when it is included; a value
 * on that the options do not list comes first, by its own name. */
export function listChoices(
  options: ExploreOptions,
  search: GallerySearch,
  group: QuickGroup,
): ExploreChoice[] {
  const state = galleryListState(search)
  const listed = offered(options)[group]
  const missing = Object.keys(state[group] ?? {})
    .filter((value) => !listed.some((o) => o.value === value))
    .map((value) => ({ value, label: value }))
  return [...missing, ...listed].map((option) => ({
    key: option.value,
    label: option.label,
    on: state[group]?.[option.value] === 'include',
    next: quickToggled(search, group, option.value),
  }))
}

/** A list group's choices after "Tanto faz", the first, as Já vi has it
 * (#1556): on while the group has nothing on, and its link takes the
 * group's values out, excluded ones too. */
export function withAny(
  search: GallerySearch,
  group: QuickGroup,
  choices: readonly ExploreChoice[],
): ExploreChoice[] {
  if (choices.length === 0) return []
  const { [group]: values, ...others } = galleryListState(search)
  return [
    {
      key: 'tanto-faz',
      label: EXPLORE_WORDS.listAny,
      on: values === undefined || Object.keys(values).length === 0,
      next: withListState(search, others),
      any: true,
    },
    ...choices,
  ]
}

/** Onde assistir: the services of the row (her Casa's, or the most common
 * of Brazil), with their logos; the whole list when there is no row. */
export function serviceChoices(
  options: ExploreOptions,
  search: GallerySearch,
): ExploreChoice[] {
  const all = listChoices(options, search, 'services')
  if (options.serviceRow.length === 0) return all
  const row = options.serviceRow.map((service) => ({
    key: String(service.id),
    label: service.name,
    on: all.find((c) => c.key === String(service.id))?.on ?? false,
    next: quickToggled(search, 'services', String(service.id)),
    logo: { name: service.name, logo: service.logo },
  }))
  // A service on that the row does not show stays in the menu, to go.
  return [
    ...all.filter((c) => c.on && !row.some((r) => r.key === c.key)),
    ...row,
  ]
}

export const ratingChoices = (search: GallerySearch): ExploreChoice[] => [
  {
    key: 'todas',
    label: EXPLORE_WORDS.any,
    on: search.nota === undefined,
    next: withValue(search, 'nota', undefined),
  },
  ...GALLERY_RATINGS.map((n) => ({
    key: String(n),
    label: EXPLORE_WORDS.ratingOf(n),
    chip: EXPLORE_WORDS.chips.nota(n),
    on: search.nota === n,
    next: withValue(search, 'nota', n),
  })),
]

export const seenChoices = (search: GallerySearch): ExploreChoice[] =>
  (
    [
      [undefined, EXPLORE_WORDS.seenAny],
      ['sim', EXPLORE_WORDS.seenYes],
      ['nao', EXPLORE_WORDS.seenNo],
    ] as const
  ).map(([value, label]) => ({
    key: value ?? 'tanto-faz',
    label,
    on: search.visto === value,
    next: withValue(search, 'visto', value),
  }))

/** What a chip says: its name, or what is on (a single value's own words,
 * a list's value after the name, or how many). */
export function chipWords<S>(
  name: string,
  on: readonly ExploreChoice<S>[],
  single: boolean,
) {
  const [first] = on
  if (first === undefined) return name
  if (single) return first.chip ?? first.label
  if (on.length === 1) return `${name}: ${first.label}`
  return `${name} · ${on.length}`
}

/** The orders a visitor has: all but the Nota prevista. */
export const VISITOR_SORTS = GALLERY_SORTS.filter((sort) => sort !== 'prevista')

/** The order's choices: the default one is never written. */
export function sortChoices(
  search: GallerySearch,
  sorts: readonly GallerySort[] = GALLERY_SORTS,
): ExploreChoice[] {
  const now = search.ordem ?? 'votos'
  const { ordem: _o, ...rest } = search
  return sorts.map((sort) => ({
    key: sort,
    label: SORT_LABELS[sort],
    on: sort === now,
    next: sort === 'votos' ? rest : { ...rest, ordem: sort },
  }))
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

/** A chip's words for a filter that is no list's value (#1102). */
export function chipLabel(
  key: OtherFilter,
  search: GallerySearch,
  topRated: number,
): string {
  const { chips } = EXPLORE_WORDS
  const labels: Record<OtherFilter, () => string> = {
    nota: () => chips.nota(search.nota ?? 0),
    votos: () => chips.votos(search.votos ?? 0),
    classificacao: () => chips.classificacao(search.classificacao ?? 'L'),
    oferta: () => chips.oferta(offersOf(search)),
    ano: () => chips.ano[search.ano ?? 'este'],
    visto: () => EXPLORE_WORDS.seenChip(search.visto === 'sim'),
    lista_id: () => EXPLORE_WORDS.filmList,
    lista: () => EXPLORE_WORDS.watchlist,
    maior_nota: () => EXPLORE_WORDS.topRated(topRated),
  }
  return labels[key]()
}

/** Every filter on that is no list's value, each a chip with the query
 * without it (#1102). With the quick chips, Já vi is in the row already
 * (#1594), so it has no chip. */
export const otherChips = (
  search: GallerySearch,
  topRated: number,
  quick: boolean,
) =>
  OTHER_FILTERS.filter(
    (key) => search[key] !== undefined && !(quick && key === 'visto'),
  ).map((key) => {
    const { [key]: _gone, ...without } = search
    return {
      key,
      label: chipLabel(key, search, topRated),
      without: without as GallerySearch,
    }
  })

/** The list groups Explorar's quick chips hold (#1478). */
const QUICK_GROUPS: readonly string[] = ['genres', 'decades', 'services']

/** How many filters are on that the quick chips do not show. */
export function moreOn(search: GallerySearch): number {
  const state = galleryListState(search)
  const quick =
    QUICK_GROUPS.reduce(
      (n, group) => n + Object.keys(state[group] ?? {}).length,
      0,
    ) +
    (search.nota === undefined ? 0 : 1) +
    (search.visto === undefined ? 0 : 1)
  return filtersOn(search) - quick
}

/** Each list value on as a chip: its name from the options, or the value. */
function listChips(
  options: ExploreOptions,
  search: GallerySearch,
): ExploreActiveChip[] {
  const state = galleryListState(search)
  const lists = offered(options)
  return LIST_GROUPS.flatMap((group) =>
    Object.entries(state[group] ?? {}).map(([value, side]) => {
      const label = lists[group].find((o) => o.value === value)?.label ?? value
      const { [value]: _gone, ...rest } = state[group] ?? {}
      return {
        key: `${group}:${value}`,
        label,
        state: side,
        without: withListState(search, { ...state, [group]: rest }),
        removed:
          side === 'include'
            ? LIST_FILTERS.removed(label)
            : LIST_FILTERS.removedExcluded(label),
      }
    }),
  )
}

/** The quick chips: Gênero, Década, Nota mínima and, for a Pessoa, Onde
 * assistir and Já vi. */
function quickChips(
  options: ExploreOptions,
  search: GallerySearch,
  marks: boolean,
): ExploreQuickChip[] {
  const chip = (
    id: QuickChipId,
    name: string,
    choices: ExploreChoice[],
    single: boolean,
    foot?: string,
  ): ExploreQuickChip => {
    // A single menu's first choice is the filter off: never on.
    const on = choices.filter((c, i) => c.on && !c.any && !(single && i === 0))
    return {
      id,
      name,
      text: chipWords(name, on, single),
      on: on.length > 0,
      single,
      choices,
      ...(foot !== undefined && { foot }),
    }
  }
  const words = EXPLORE_WORDS
  const list = (group: 'genres' | 'decades') =>
    withAny(search, group, listChoices(options, search, group))
  return [
    chip('genres', words.genre, list('genres'), false),
    chip('decades', words.decade, list('decades'), false),
    chip('rating', words.quickRating, ratingChoices(search), true),
    ...(marks
      ? [
          chip(
            'services',
            words.services,
            serviceChoices(options, search),
            false,
            words.justWatch,
          ),
          chip('seen', words.seenYes, seenChoices(search), true),
        ]
      : []),
  ]
}

/** Explorar's chrome for the query: what a visitor (`visitor`) reads has
 * no Nota prevista order, Onde assistir nor Já vi; a group (`group`, the
 * app's Assistir com) has no order and no Já vi. */
export function exploreChrome(
  search: GallerySearch,
  options: ExploreOptions,
  {
    visitor = false,
    group = false,
  }: { visitor?: boolean; group?: boolean } = {},
): ExploreChrome {
  const now = SORT_LABELS[search.ordem ?? 'votos']
  const others = otherChips(search, options.topRated.size, !visitor)
  const quick = quickChips(options, search, !visitor)
  if (group)
    return {
      quick: quick.filter((chip) => chip.id !== 'seen'),
      active: activeChips(options, search, others),
      more: moreOn(search),
    }
  return {
    sort: {
      text: EXPLORE_WORDS.sortBy(now),
      short: now,
      choices: sortChoices(search, visitor ? VISITOR_SORTS : GALLERY_SORTS),
    },
    quick,
    active: activeChips(options, search, others),
    more: moreOn(search),
  }
}

/** The removable chips: the list values, then the other filters. */
function activeChips(
  options: ExploreOptions,
  search: GallerySearch,
  others: ReturnType<typeof otherChips>,
): ExploreActiveChip[] {
  return [
    ...listChips(options, search),
    ...others.map((chip) => ({
      key: chip.key,
      label: chip.label,
      state: 'single' as const,
      without: chip.without,
      removed: LIST_FILTERS.removed(chip.label),
    })),
  ]
}
