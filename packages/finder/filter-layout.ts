import {
  excludeOf,
  type Filters,
  type Group,
  type Option,
} from './discovery.ts'
import { EXPLORE_WORDS } from './explore-words.ts'
import {
  clearFacet,
  facetOn,
  facetValues,
  shownGroups,
} from './filter-facets.ts'
import {
  ALL_TAGS_PARAM,
  GALLERY_PARAMS,
  KIND_PARAM,
  RATING_PARAM,
  TOP_RATED_PARAM,
  VOTES_PARAM,
  AGE_RATING_PARAM,
  WATCHLIST_PARAM,
} from './filter-fields.ts'
import {
  OPEN_VALUES,
  summaryOf,
  type FacetSummary,
} from './filter-navigation.ts'

// Where each filter goes in Filtros (#3176, D23 of spec #3166), once for the
// site, the phone and the TV: the filters open on the first screen, one line
// of chips each, and the rows of Mais filtros, each a page of chips. A filter
// goes by its field in the address, the key of its group. Client-safe.

const field = (group: keyof typeof GALLERY_PARAMS) =>
  GALLERY_PARAMS[group].include

type RowShape = {
  /** The page's name in the navigation: its first filter. */
  readonly key: string
  readonly title: string
  readonly filters: readonly string[]
  /** The page's one search over its filters. */
  readonly search?: string
}

export type FilterLayout = {
  readonly lines: readonly string[]
  readonly rows: readonly RowShape[]
}

export const EXPLORE_FILTERS: FilterLayout = {
  lines: [
    'grupo',
    KIND_PARAM.include,
    'visto',
    field('genres'),
    field('moods'),
    RATING_PARAM.include,
    field('decades'),
    field('services'),
  ],
  rows: [
    {
      key: field('awards'),
      title: 'Prêmios e listas',
      filters: [
        field('awards'),
        field('curatedLists'),
        TOP_RATED_PARAM.include,
        WATCHLIST_PARAM.include,
      ],
      search: 'Buscar prêmio ou lista',
    },
    {
      key: field('countries'),
      title: 'País e idioma',
      filters: [field('countries'), field('languages')],
      search: 'Buscar país ou idioma',
    },
    {
      key: field('people'),
      title: 'Pessoas, saga e estúdio',
      filters: [
        field('people'),
        field('sagas'),
        field('studios'),
        field('composers'),
      ],
      search: 'Buscar pessoa, saga ou estúdio',
    },
    {
      key: field('animeSources'),
      title: 'Origem e tags de anime',
      filters: [
        field('animeSources'),
        field('demographics'),
        field('animeTags'),
      ],
      search: 'Buscar obra, público ou tag',
    },
    {
      key: field('tags'),
      title: 'Tags',
      filters: [ALL_TAGS_PARAM, field('tags')],
      search: 'Buscar tag',
    },
    {
      key: VOTES_PARAM.include,
      title: 'Votos e classificação',
      filters: [VOTES_PARAM.include, AGE_RATING_PARAM.include],
    },
  ],
}

/** Lançamentos: only its own filters, in the same order. */
export const RELEASE_FILTERS: FilterLayout = {
  lines: [
    KIND_PARAM.include,
    'visto',
    'genero',
    'prevista',
    'onde',
    WATCHLIST_PARAM.include,
  ],
  rows: [],
}

const number = (n: number) => n.toLocaleString('pt-BR')

/** The words Filtros adds to `FILTER_SCREEN_WORDS` and `EXPLORE_WORDS`. */
export const FILTER_LAYOUT_WORDS = {
  showAll: 'Ver todos',
  /** What a screen reader hears of it. */
  showAllOf: (title: string) => `Ver todos, ${title}`,
  noneFound: (text: string) => `Nada encontrado com “${text}”.`,
  searchFailed: 'Não deu para buscar agora.',
  searchShort: 'Digite pelo menos 2 letras.',
  /** Over the first values of a long page: the ones with the most titles. */
  mostUsed: 'Mais usadas',
  tagsInAll: (n: number) =>
    `${number(n)} tags ao todo, as mais usadas primeiro em cada grupo.`,
  /** With another filter on. */
  tagsLeft: (n: number) =>
    n === 1
      ? '1 tag tem título com os filtros que você escolheu.'
      : `${number(n)} tags têm título com os filtros que você escolheu.`,
  noTags: 'Nenhuma tag tem título com os filtros que você escolheu.',
  tagsFailed: 'Não deu para carregar todas as tags agora.',
  /** Under a group: how many more it has. */
  more: (n: number) => `Ver mais (${number(n)})`,
  moreOf: (n: number, title: string) => `Ver mais ${number(n)}, ${title}`,
  /** Under País and Idioma, over the common ones (#3372). */
  inAll: (n: number) => `${number(n)} ao todo. Aqui, os que têm mais títulos.`,
  all: (n: number) => `Ver todos (${number(n)})`,
  allOf: (n: number, title: string) => `Ver todos ${number(n)}, ${title}`,
  byLetter: 'De A a Z',
  letterOf: (letter: string, title: string) => `${title}, letra ${letter}`,
  /** For the screen reader alone: the page shows it in shapes. */
  searching: 'Buscando…',
}

/** What a filter says under its heading, on its page. */
export const FILTER_HINTS: Readonly<Record<string, string>> = {
  [field('services')]:
    'Cada título é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
  oferta: 'Sem escolher, contam assinatura e grátis.',
  [ALL_TAGS_PARAM]: 'Sem marcar, basta o título ter uma.',
  [AGE_RATING_PARAM.include]: 'Título sem classificação fica de fora.',
}

/** The lines with a page of their own; Tipo, Já vi and the Notas are whole
 * where they are. */
const OPENS: readonly string[] = [
  field('genres'),
  field('moods'),
  field('decades'),
  field('services'),
  'onde',
]

/** What goes with a line's filter on its page: the offers of a service. */
const WITH_LINE: Readonly<Record<string, readonly string[]>> = {
  [field('services')]: ['oferta'],
}

/** `seats`, chips of the taps; `written`, one of its choices written out
 * (Já vi); `switch`, one chip, on or off (Só o que ninguém viu). */
export type LinePattern = 'seats' | 'written' | 'switch'

export type FilterLine = {
  readonly group: Group
  readonly pattern: LinePattern
  /** It has a page, which Ver todos opens. */
  readonly opens: boolean
}

const patternOf = (key: string, filters: Filters): LinePattern =>
  key !== 'visto' ? 'seats' : filters.grupo ? 'switch' : 'written'

const pickGroups = (keys: readonly string[], groups: readonly Group[]) =>
  keys.flatMap((key) => groups.find((group) => group.key === key) ?? [])

/** The first screen's lines, of the filters she has. */
export const filterLines = (
  layout: FilterLayout,
  groups: readonly Group[],
  filters: Filters,
): FilterLine[] =>
  pickGroups(layout.lines, shownGroups(groups, filters)).map((group) => ({
    group,
    pattern: patternOf(group.key, filters),
    opens: OPENS.includes(group.key),
  }))

/** A filter's values and what is on in it. `names` are those of the values
 * on that no filter lists: each goes only with the filter it is on in. */
export function namedValues(
  group: Group,
  filters: Filters,
  names: readonly Option[],
) {
  const on = new Set(
    [filters[group.key], filters[excludeOf(group) ?? '']].flatMap(
      (values) => values?.split(',') ?? [],
    ),
  )
  return facetValues(
    group,
    filters,
    names.filter(({ value }) => on.has(value)),
  )
}

type LimitWords = Readonly<
  Record<'include' | 'exclude', (value: string) => string>
>

const { chips } = EXPLORE_WORDS
/** A limit says its own side: "Menos de 10 mil votos". */
const LIMITS: Readonly<Record<string, LimitWords>> = {
  [VOTES_PARAM.include]: {
    include: (n) => chips.votos(Number(n)),
    exclude: (n) => chips.fewerVotes(Number(n)),
  },
  [AGE_RATING_PARAM.include]: {
    include: chips.classificacao,
    exclude: chips.aboveAgeRating,
  },
}

/** What `groups` have on, but the values `inView` says are on the screen. */
export function summaryOn(
  groups: readonly Group[],
  filters: Filters,
  found: readonly Option[] = [],
  inView: (value: string) => boolean = () => false,
): FacetSummary | null {
  const picks = groups.flatMap((group) =>
    namedValues(group, filters, found).flatMap(({ value, label, state }) => {
      if (state === 'none' || inView(value)) return []
      const words = LIMITS[group.key]?.[state]
      return [
        words
          ? { label: words(value), excluded: false }
          : { label, excluded: state === 'exclude' },
      ]
    }),
  )
  return summaryOf([
    ...picks.filter((pick) => !pick.excluded),
    ...picks.filter((pick) => pick.excluded),
  ])
}

export type FilterRow = {
  readonly key: string
  readonly title: string
  /** What it has on; null with nothing. */
  readonly summary: FacetSummary | null
}

/** A row's few words go to the tags, not to how they are asked. */
const namesOnly = (groups: readonly Group[]) =>
  groups.filter(({ key }) => key !== ALL_TAGS_PARAM)

/** The rows of Mais filtros, but one with none of her filters. */
export const filterRows = (
  layout: FilterLayout,
  groups: readonly Group[],
  filters: Filters,
  found: readonly Option[] = [],
): FilterRow[] =>
  layout.rows.flatMap(({ key, title, filters: keys }) => {
    const own = pickGroups(keys, shownGroups(groups, filters))
    return own.length > 0
      ? [{ key, title, summary: summaryOn(namesOnly(own), filters, found) }]
      : []
  })

export type FilterPage = {
  readonly key: string
  readonly title: string
  /** Its field's label; null for a page short enough to read. */
  readonly search: string | null
  /** Each under a heading of its own, when there is more than one. */
  readonly groups: readonly Group[]
}

/** The page a row or a line's Ver todos opens; undefined for no page. */
export function filterPage(
  layout: FilterLayout,
  groups: readonly Group[],
  key: string,
  filters: Filters,
): FilterPage | undefined {
  const row = layout.rows.find((each) => each.key === key)
  const own = pickGroups(
    row?.filters ?? [key, ...(WITH_LINE[key] ?? [])],
    shownGroups(groups, filters),
  )
  const [first] = own
  if (first === undefined) return undefined
  const title = row?.title ?? first.title
  const long =
    own.some((group) => group.lookup) ||
    own.reduce((n, group) => n + group.options.length, 0) > OPEN_VALUES
  return {
    key,
    title,
    search: long ? (row?.search ?? `Buscar em ${title}`) : null,
    groups: own,
  }
}

/** Whether Limpar on a page has anything to take off. */
export const pageOn = ({ groups }: FilterPage, filters: Filters) =>
  groups.some((group) => facetOn(group, filters))

/** Limpar on a page: its filters off, the others as they are. */
export const clearPage = ({ groups }: FilterPage, filters: Filters) =>
  groups.reduce((left, group) => clearFacet(group, left), filters)

/** One choice of a filter written out; null, Tanto faz. */
export function chooseWritten(
  { key }: Group,
  filters: Filters,
  value: string | null,
): Filters {
  const { [key]: _, ...rest } = filters
  return value === null ? rest : { ...rest, [key]: value }
}

/** `values` as Filtros opens: the ones on that are not among the first
 * `room` come first, and the others keep their order. */
export function openingOrder<T>(
  values: readonly T[],
  isOn: (value: T) => boolean,
  room: number,
): readonly T[] {
  const late = values.filter((value, i) => i >= room && isOn(value))
  return late.length === 0
    ? values
    : [...late, ...values.filter((value) => !late.includes(value))]
}

/** A line as it was laid out: how wide each chip gets, and the room. */
export type MeasuredLine = {
  readonly widths: ReadonlyMap<string, number>
  readonly room: number
  readonly gap: number
  /** The most lines the chips take. */
  readonly lines: number
}

/** How many of `values`, in that order, the measured line shows. */
export function fitting(values: readonly string[], measured: MeasuredLine) {
  const { widths, room, gap, lines } = measured
  let line = 1
  let used = 0
  for (const [i, value] of values.entries()) {
    const width = widths.get(value) ?? 0
    if (used > 0 && used + width > room) {
      line++
      used = 0
      if (line > lines) return i
    }
    used += width + gap
  }
  return values.length
}

/** A line as Filtros opens, and how many of it are in view: all that is on
 * is, as far as it fits. `fits` says how many of an order do. */
export function arrangeLine<T>(
  values: readonly T[],
  isOn: (value: T) => boolean,
  fits: (values: readonly T[]) => number,
) {
  let room = fits(values)
  for (;;) {
    const order = openingOrder(values, isOn, room)
    const fit = fits(order)
    if (room <= 0 || !order.slice(fit).some(isOn)) return { values: order, fit }
    room--
  }
}

/** The filters without the streaming services, which the count leaves out. */
export function withoutServices(filters: Filters): Filters {
  const {
    [field('services')]: _,
    [GALLERY_PARAMS.services.exclude]: __,
    ...counted
  } = filters
  return counted
}

/** Whether anything is excluded: from then on, the line that explains the
 * taps stays away on that device. */
export const excludesAny = (filters: Filters) =>
  Object.keys(filters).some((key) => key.startsWith('sem-'))

/** Where a device keeps that, under this name. */
export const TAPS_LEARNED = 'finder:taps-learned'
