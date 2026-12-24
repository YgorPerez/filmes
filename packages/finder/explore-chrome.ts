import { nextTriState, type TriState } from './filter-cycle.ts'
import {
  GALLERY_AGE_RATINGS,
  HIGHLIGHTS,
  LIST_GROUPS,
  MAIN_GROUPS,
} from './filter-fields.ts'
import {
  GALLERY_RATINGS,
  GALLERY_VOTES,
  LIST_FILTERS,
  galleryOffered,
  type offered,
  SORT_LABELS,
} from './filter-options.ts'
import {
  GALLERY_SORTS,
  galleryListState,
  gallerySearch,
  offersOf,
  withListState,
  type GallerySearch,
  type GallerySort,
} from './filter-query.ts'
import {
  OTHER_FILTERS,
  VISITOR_SORTS,
  filtersOn,
  type OtherFilter,
} from './filter-query.ts'
import { EXPLORE_WORDS } from './explore-words.ts'
import {
  GALLERY_KINDS,
  KIND_WORDS,
  kindFields,
  kindFieldsOf,
  kindStateOf,
  type KindState,
} from './kind-choices.ts'

export {
  EXPLORE_WORDS,
  OTHER_FILTERS,
  VISITOR_SORTS,
  filtersOn,
  type OtherFilter,
}

// Explorar's chrome (#2154, map #2146): the sort chip, the quick chips, the
// row of service logos and the removable chips of what is on, from the query
// and the first page's options. The server sends it to the phone and the TV
// beside the cards; the web draws its own chips from the same functions, so
// the three say the same. Every choice carries the query it leads to.
// Client-safe.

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
  /** A list's value, which `next` takes one step along the cycle (#2941);
   * `on` only while it is included. */
  readonly state?: TriState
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
  /** Where a tap leads: the chip goes around its choices in place (Já vi,
   * #3173). None, a tap opens them. */
  readonly next?: GallerySearch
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

/** The Destaques that are lists of their own, under the same header
 * (#2715): the Lançamentos and Chegou. */
export const EXPLORE_HIGHLIGHTS = ['lancamentos', 'chegou'] as const
export type ExploreHighlight = (typeof EXPLORE_HIGHLIGHTS)[number]

/** Where a Destaque of its own leads: Explorar with it, or with none. */
export type HighlightTarget = { readonly destaque?: ExploreHighlight }

export type ExploreChrome = {
  readonly kinds: ReadonlyArray<ExploreChoice>
  /** Lançamentos and, with Serviços, Chegou: none in a group. */
  readonly highlights: ReadonlyArray<ExploreChoice<HighlightTarget>>
  readonly shelves: ReadonlyArray<ExploreChoice>
  /** None in a group, whose Recomendação has its own order. */
  readonly sort?: ExploreSort
  readonly quick: ReadonlyArray<ExploreQuickChip>
  readonly active: ReadonlyArray<ExploreActiveChip>
  /** How many filters are on under Mais filtros. */
  readonly more: number
}

type QuickGroup = 'genres' | 'decades' | 'services'

/** The query with the list value one step along the cycle. */
function cycled(
  search: GallerySearch,
  group: QuickGroup | 'awards' | 'curatedLists',
  value: string,
): GallerySearch {
  const state = galleryListState(search)
  const { [value]: now = 'none', ...others } = state[group] ?? {}
  const next = nextTriState(now)
  return withListState(search, {
    ...state,
    [group]: next === 'none' ? others : { ...others, [value]: next },
  })
}

/** The filters of one value with a second side. */
type SingleKey = 'nota' | 'maior_nota' | 'votos' | 'classificacao' | 'lista'
type SingleValue = number | string

/** The state of a filter of one value (#3173): `value` on it, or neither. */
const singleState = (
  search: GallerySearch,
  key: SingleKey,
  value: SingleValue,
): TriState =>
  search[key] === value
    ? 'include'
    : search[`sem-${key}`] === value
      ? 'exclude'
      : 'none'

/** The query with that filter at `state` of `value`, and at nothing else. */
const withSingle = (
  search: GallerySearch,
  key: SingleKey,
  value?: SingleValue,
  state: TriState = 'none',
) =>
  gallerySearch({
    ...search,
    [key]: state === 'include' ? value : undefined,
    [`sem-${key}`]: state === 'exclude' ? value : undefined,
  })

/** A list group's values as choices: each on when it is included; a value
 * on that the options do not list comes first, by its own name. */
export function listChoices(
  options: ExploreOptions,
  search: GallerySearch,
  group: QuickGroup,
): ExploreChoice[] {
  const state = galleryListState(search)
  const listed = galleryOffered(options)[group]
  const missing = Object.keys(state[group] ?? {})
    .filter((value) => !listed.some((o) => o.value === value))
    .map((value) => ({ value, label: value }))
  return [...missing, ...listed].map((option) => ({
    key: option.value,
    label: option.label,
    on: state[group]?.[option.value] === 'include',
    state: state[group]?.[option.value] ?? 'none',
    next: cycled(search, group, option.value),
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
  const onNow = new Map(
    all.flatMap(({ key, on, state }) => [[key, { on, state }] as const]),
  )
  const row = options.serviceRow.map((service) => ({
    key: String(service.id),
    label: service.name,
    on: false,
    state: 'none' as const,
    next: cycled(search, 'services', String(service.id)),
    ...onNow.get(String(service.id)),
    logo: { name: service.name, logo: service.logo },
  }))
  // A service on that the row does not show stays in the menu, to go.
  return [
    ...all.filter(
      (c) => c.state !== 'none' && !row.some((r) => r.key === c.key),
    ),
    ...row,
  ]
}

/** Nota mínima's values: a second tap on one means below it (#3173). */
export const ratingChoices = (search: GallerySearch): ExploreChoice[] => [
  {
    key: 'todas',
    label: EXPLORE_WORDS.any,
    on: search.nota === undefined && search['sem-nota'] === undefined,
    next: withSingle(search, 'nota'),
  },
  ...GALLERY_RATINGS.map((n) => {
    const state = singleState(search, 'nota', n)
    return {
      key: String(n),
      label: EXPLORE_WORDS.ratingOf(n),
      chip: EXPLORE_WORDS.chips[state === 'exclude' ? 'below' : 'nota'](n),
      on: state === 'include',
      state,
      next: withSingle(search, 'nota', n, nextTriState(state)),
    }
  }),
]

/** One value of a filter of one value, a step of its cycle ahead. */
function singleChoice(
  search: GallerySearch,
  key: SingleKey,
  value: SingleValue,
  label: string,
) {
  const state = singleState(search, key, value)
  return {
    key: String(value),
    label,
    on: state === 'include',
    state,
    next: withSingle(search, key, value, nextTriState(state)),
  }
}

/** Votos no IMDb (#3175): a second tap on a number means fewer than it.
 * A number of the address that is none of them has a chip too. */
export const votesChoices = (search: GallerySearch) =>
  [...new Set([...GALLERY_VOTES, search.votos, search['sem-votos']])]
    .filter((n) => n !== undefined)
    .sort((a, b) => a - b)
    .map((n) => singleChoice(search, 'votos', n, EXPLORE_WORDS.votesOf(n)))

/** Classificação até (#3175): a second tap on one means above it. */
export const ageRatingChoices = (search: GallerySearch) =>
  GALLERY_AGE_RATINGS.map((rating) =>
    singleChoice(
      search,
      'classificacao',
      rating,
      EXPLORE_WORDS.ageRatingOf(rating),
    ),
  )

/** Na minha lista (#3175): a second tap means not on it. */
export const watchlistChoice = (search: GallerySearch) =>
  singleChoice(search, 'lista', 'sim', EXPLORE_WORDS.watchlist)

export const seenChoices = (search: GallerySearch): ExploreChoice[] => {
  const { visto: _, ...rest } = search
  return (
    [
      [undefined, EXPLORE_WORDS.seenAny],
      ['sim', EXPLORE_WORDS.seenYes],
      ['nao', EXPLORE_WORDS.seenNo],
    ] as const
  ).map(([value, label]) => ({
    key: value ?? 'tanto-faz',
    label,
    on: search.visto === value,
    next:
      value === undefined || search.visto === value
        ? rest
        : { ...rest, visto: value },
  }))
}

/** Já vi as a chip of the row (#3173): "Já vi", "Não vi", off, by tapping
 * it, its words the one that is on. */
export function seenChip(search: GallerySearch) {
  const choices = seenChoices(search)
  const at = choices.findIndex((choice) => choice.on)
  return {
    text: at > 0 ? choices[at]!.label : EXPLORE_WORDS.seenYes,
    on: at > 0,
    next: choices[(at + 1) % choices.length]!.next,
  }
}

/** The choices a chip counts: those on, those a list leaves out, and never
 * the one that is the filter off. */
export const chosenOf = <S>(
  choices: readonly ExploreChoice<S>[],
  single: boolean,
) =>
  choices.filter(
    (c, i) => (c.on || c.state === 'exclude') && !c.any && !(single && i === 0),
  )

/** What a chip says of what `chosenOf` gives: its name, or what is on (a
 * single value's own words, a list's value after the name, or how many). */
export function chipWords<S>(
  name: string,
  on: readonly ExploreChoice<S>[],
  single: boolean,
) {
  const [first] = on
  if (first === undefined) return name
  if (single) return first.chip ?? first.label
  if (on.length === 1)
    return `${name}: ${first.state === 'exclude' ? 'sem ' : ''}${first.label}`
  return `${name} · ${on.length}`
}

/** Limpar on Filtros' first screen: every filter off, keeping the kind, the
 * order and the words. */
export const unfiltered = (search: GallerySearch) =>
  gallerySearch({
    ...kindFields(search),
    ordem: search.ordem,
    q: search.q,
  })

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

/** A chip's words for a filter that is no list's value (#1102). */
export function chipLabel(
  key: OtherFilter,
  search: GallerySearch,
  topRated: number,
): string {
  const { chips } = EXPLORE_WORDS
  switch (key) {
    case 'nota':
      return chips.nota(search.nota ?? 0)
    case 'sem-nota':
      return chips.below(search['sem-nota'] ?? 0)
    case 'votos':
      return chips.votos(search.votos ?? 0)
    case 'sem-votos':
      return chips.fewerVotes(search['sem-votos'] ?? 0)
    case 'classificacao':
      return chips.classificacao(search.classificacao ?? 'L')
    case 'sem-classificacao':
      return chips.aboveAgeRating(search['sem-classificacao'] ?? 'L')
    case 'oferta':
      return chips.oferta(offersOf(search))
    case 'visto':
      return EXPLORE_WORDS.seenChip(search.visto === 'sim')
    case 'lista_id':
      return EXPLORE_WORDS.filmList
    case 'lista':
    case 'sem-lista':
      return EXPLORE_WORDS.watchlist
    case 'maior_nota':
    case 'sem-maior_nota':
      return EXPLORE_WORDS.topRated(topRated)
  }
}

/** Those whose chip is the name struck through; "Nota abaixo de 7" and the
 * others say what they leave out by themselves. */
const STRUCK: readonly OtherFilter[] = ['sem-maior_nota', 'sem-lista']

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
      state: STRUCK.includes(key) ? ('exclude' as const) : ('single' as const),
      without: without as GallerySearch,
    }
  })

/** How many filters are on under Mais filtros: all but Rápidos' and the
 * facets open on Filtros' first screen (#2969). */
export function moreOn(search: GallerySearch): number {
  const state = galleryListState(search)
  const shown =
    MAIN_GROUPS.reduce(
      (n, group) => n + Object.keys(state[group] ?? {}).length,
      0,
    ) +
    (search.nota === undefined && search['sem-nota'] === undefined ? 0 : 1) +
    (search.visto === undefined ? 0 : 1)
  return filtersOn(search) - shown
}

/** What the toast says of a filter that went. */
const removedWords = (label: string, state: ExploreActiveChip['state']) =>
  state === 'exclude'
    ? LIST_FILTERS.removedExcluded(label)
    : LIST_FILTERS.removed(label)

/** Each list value on as a chip: its name from the options, or the value. */
function listChips(
  options: ExploreOptions,
  search: GallerySearch,
): ExploreActiveChip[] {
  const state = galleryListState(search)
  const lists = galleryOffered(options)
  return LIST_GROUPS.flatMap((group) =>
    Object.entries(state[group] ?? {}).map(([value, side]) => {
      const option = lists[group].find((o) => o.value === value)
      const label = option?.chip ?? option?.label ?? value
      const { [value]: _gone, ...rest } = state[group] ?? {}
      return {
        key: `${group}:${value}`,
        label,
        state: side,
        without: withListState(search, { ...state, [group]: rest }),
        removed: removedWords(label, side),
      }
    }),
  )
}

/** A quick chip with what it says of its choices. */
function quickChip(
  chip: Omit<ExploreQuickChip, 'text' | 'on' | 'next'>,
): ExploreQuickChip {
  const on = chosenOf(chip.choices, chip.single)
  return {
    ...chip,
    text: chipWords(chip.name, on, chip.single),
    on: on.length > 0,
  }
}

/** Filtros' Rápidos (#2969) from the row's quick chips: Nota mínima and Já
 * vi, over the draft, saying of it what the row says once it applies. The
 * others are main facets, open as chips right under Rápidos (#3131). */
export function quickOver(
  chips: readonly ExploreQuickChip[],
  search: GallerySearch,
): ExploreQuickChip[] {
  // Filtros has room for Já vi written out: no `next` there (#3173).
  return chips.flatMap(({ id, name, single }) => {
    if (id === 'rating')
      return quickChip({ id, name, single, choices: ratingChoices(search) })
    if (id === 'seen')
      return quickChip({ id, name, single, choices: seenChoices(search) })
    return []
  })
}

/** The quick chips: Gênero, Ano, Nota mínima and, for a Pessoa, Onde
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
  ) =>
    quickChip({
      id,
      name,
      single,
      choices,
      ...(foot !== undefined && { foot }),
    })
  const words = EXPLORE_WORDS
  const list = (group: 'genres' | 'decades') =>
    withAny(search, group, listChoices(options, search, group))
  return [
    chip('genres', words.genre, list('genres'), false),
    chip('decades', words.year, list('decades'), false),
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
          {
            ...chip('seen', words.seenYes, seenChoices(search), true),
            ...seenChip(search),
          },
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
    arrivals = false,
    highlight,
  }: {
    visitor?: boolean
    group?: boolean
    /** One of her Casas has Serviços: Chegou is a Destaque (#1419). */
    arrivals?: boolean
    /** The Destaque of its own on (#2716): its list under the row. */
    highlight?: ExploreHighlight
  } = {},
): ExploreChrome {
  if (highlight && !group)
    return highlightChrome(highlight, options, {
      arrivals: arrivals && !visitor,
    })
  const now = SORT_LABELS[search.ordem ?? 'votos']
  const others = otherChips(search, options.topRated.size, !visitor)
  const quick = quickChips(options, search, !visitor)
  if (group)
    return {
      kinds: kindChoices(search),
      highlights: [],
      shelves: [],
      quick: quick.filter((chip) => chip.id !== 'seen'),
      active: activeChips(options, search, others),
      more: moreOn(search),
    }
  return {
    kinds: kindChoices(search),
    highlights: highlightChoices(undefined, { arrivals: arrivals && !visitor }),
    shelves: shelfChoices(search, options.topRated.size),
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

/** The row while a Destaque of its own is on (#2716): no kind on (each
 * leads to the Galeria of its kind), the Destaque on (a second tap goes
 * back), the Galeria's shelves, and no filter, order nor chip of what is
 * on, which are the Galeria's. */
function highlightChrome(
  highlight: ExploreHighlight,
  options: ExploreOptions,
  { arrivals }: { arrivals: boolean },
): ExploreChrome {
  return {
    kinds: kindChoices({}),
    highlights: highlightChoices(highlight, { arrivals }),
    shelves: shelfChoices({}, options.topRated.size),
    quick: [],
    active: [],
    more: 0,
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
      state: chip.state,
      without: chip.without,
      removed: removedWords(chip.label, chip.state),
    })),
  ]
}

/** Each Destaque goes around the cycle by itself (#3173), the top-rated
 * cutoff too, and changes only its own criterion. */
export function shelfChoices(
  search: GallerySearch,
  topRated: number,
): ExploreChoice[] {
  const lists = galleryListState(search)
  return [
    ...HIGHLIGHTS.map(({ label, group, value }) => {
      const state = lists[group]?.[value] ?? 'none'
      return {
        key: value,
        label,
        on: state === 'include',
        state,
        next: cycled(search, group, value),
      }
    }),
    topRatedChoice(search, topRated),
  ]
}

/** The Top 250, with how many it is. */
export function topRatedChoice(search: GallerySearch, topRated: number) {
  const label = EXPLORE_WORDS.topRated(topRated)
  return {
    ...singleChoice(search, 'maior_nota', 'sim', label),
    key: 'maior_nota',
  }
}

/** Filmes, Séries and Anime (#3172): each leads to the query with it one
 * step along the cycle, the others as they are. `kinds` are the ones on
 * now, none where the list under the row is of no kind (the Sagas). */
export const kindChoices = (
  search: GallerySearch,
  kinds: KindState = kindStateOf(search),
): ExploreChoice[] =>
  GALLERY_KINDS.map((kind) => {
    const { [kind]: state = 'none', ...others } = kinds
    const next = nextTriState(state)
    return {
      key: kind,
      label: KIND_WORDS[kind],
      on: state === 'include',
      state,
      next: gallerySearch({
        ...search,
        tipo: undefined,
        'sem-tipo': undefined,
        ...kindFieldsOf(next === 'none' ? others : { ...others, [kind]: next }),
      }),
    }
  })

/** Lançamentos and Chegou as Destaques (#2715): each leads to Explorar
 * with its list, and a second tap back to the plain one. Chegou only when
 * one of her Casas has Serviços, or while it is the one on. */
export function highlightChoices(
  current: ExploreHighlight | undefined,
  { arrivals }: { arrivals: boolean },
): ExploreChoice<HighlightTarget>[] {
  const words = {
    lancamentos: EXPLORE_WORDS.releases,
    chegou: EXPLORE_WORDS.arrivals,
  } as const
  return EXPLORE_HIGHLIGHTS.filter(
    (key) => key !== 'chegou' || arrivals || current === 'chegou',
  ).map((key) => ({
    key,
    label: words[key],
    on: current === key,
    next: current === key ? {} : { destaque: key },
  }))
}

/** The parts of Explorar's chip row, in the order every client draws
 * them (#2715, spec #2709 D5): the kind, the Destaques of their own
 * (Lançamentos, Chegou), the shelves, the quick filters and the chips of
 * what is on. Ordenar is beside Filtros, over the row (#2942). */
export const EXPLORE_ROW = [
  'kinds',
  'highlights',
  'shelves',
  'quick',
  'active',
] as const
export type ExploreRowPart = (typeof EXPLORE_ROW)[number]
