import { capitalized } from '@filmes/finder/words'
import { isGalleryYear } from '@filmes/finder/filter-fields'
import { LIST_FILTERS, galleryOffered } from '@filmes/finder/filter-options'
import {
  KIND_WORDS,
  kindsOn,
  kindStateOf,
  singleKind,
} from '@filmes/finder/kind-choices'
import {
  GALLERY_PATH,
  LIST_GROUPS,
  galleryHref,
  galleryListState,
  visitorSearch,
  type GallerySearch,
  type ListState,
} from '#/content/gallery-search'
import { listed } from '#/ui/dates'
import { mosaicPreview, type MosaicPreview } from './mosaic-card'
import { appVisitorGallery, type GalleryPage } from './people'

// Explorar's link preview (#2064, map #2059): a shared `/explorar` link shows the first posters of the page and words
// that follow its filters ("Terror no Finder"), read as a visitor reads the page (`appVisitorGallery`, the Catálogo
// by votes, kept 10 minutes), so a filter a visitor does not have (Já vi, a Lista, Onde assistir) is dropped as the
// page drops it. The card route `/cartao/explorar.jpg` takes the page's query. Server only.

/** The card route's path. */
const CARD_PATH = '/cartao/explorar.jpg'

/** The page with no filter. */
const CATALOG = 'Explorar o Catálogo'

/** How each order lists the films. */
const ORDER: Readonly<Record<NonNullable<GallerySearch['ordem']>, string>> = {
  votos: 'dos mais votados',
  // A visitor has no Nota prevista (`visitorSearch` drops it).
  prevista: 'dos mais votados',
  nota: 'dos de maior nota no IMDb',
  ano: 'dos mais novos',
  antigos: 'dos mais antigos',
  curtos: 'dos mais curtos',
  longos: 'dos mais longos',
  titulo: 'em ordem alfabética',
}

const number = (n: number) => n.toLocaleString('pt-BR')

/** "1.234 filmes", "1 série". */
/** The page's kind in a word, one and many: films, séries, or titles where
 * it may hold both (#2713). */
const NOUNS = {
  filme: ['filme', 'filmes'],
  serie: ['série', 'séries'],
  todos: ['título', 'títulos'],
} as const

const countOf = (n: number, search: GallerySearch) =>
  `${number(n)} ${NOUNS[singleKind(search) ?? 'todos'][n === 1 ? 0 : 1]}`

/** The kinds on one side by their names. */
const kindNames = (search: GallerySearch, side: 'include' | 'exclude') =>
  kindsOn(kindStateOf(search), side).map((kind) => KIND_WORDS[kind])

/** "anos 90", "anos 80 e 90", "anos 90 e 2000". */
const decadesOf = (years: readonly number[]) =>
  `anos ${listed([...years].sort((a, b) => a - b).map((y) => LIST_FILTERS.decadeOf(y).slice(5)))}`

/** The values `group` has at `state` (on or out). */
const valuesOf = (state: ListState, group: string, on: 'include' | 'exclude') =>
  Object.entries(state[group] ?? {})
    .filter(([, value]) => value === on)
    .map(([value]) => value)

/** The names of the filters' values, from the page's options; a value it
 * does not name (a person's QID) has none. */
type Names = (group: string, value: string) => string | null

const namesOf = (page: GalleryPage): Names => {
  const lists = page.options ? galleryOffered(page.options) : null
  return (group, value) => {
    if (isGalleryYear(value)) return LIST_FILTERS.years[value].toLowerCase()
    return (
      lists?.[group as keyof typeof lists]?.find((o) => o.value === value)
        ?.label ?? null
    )
  }
}

const YEAR_WORDS = { este: 'deste ano', passado: 'do ano passado' } as const

/** The Ano filter's included values as the title and the description say
 * them: "dos anos 80 e 90", "deste ano" (#3175). */
function periodsOf(state: ListState) {
  const values = valuesOf(state, 'decades', 'include')
  const decades = values.filter((value) => !isGalleryYear(value)).map(Number)
  return {
    decades: decades.length > 0 ? [`dos ${decadesOf(decades)}`] : [],
    years: values.filter(isGalleryYear).map((year) => YEAR_WORDS[year]),
  }
}

/** The names of what `group` has on or out, those it knows. */
const named = (
  state: ListState,
  names: Names,
  group: string,
  on: 'include' | 'exclude' = 'include',
) =>
  valuesOf(state, group, on)
    .map((value) => names(group, value))
    .filter((name): name is string => name !== null)

/** What the title says: the genres and Climas, the decades, or the
 * search ("Terror dos anos 80", "Séries de comédia", "Busca por “x”");
 * null for a page the title does not name. */
function headOf(search: GallerySearch, state: ListState, names: Names) {
  const shows = singleKind(search) === 'serie'
  const kinds = kindNames(search, 'include')
  const subject = [
    ...valuesOf(state, 'genres', 'include').map(
      (value) => names('genres', value) ?? value,
    ),
    ...valuesOf(state, 'moods', 'include'),
  ]
  const { decades, years } = periodsOf(state)
  const what =
    subject.length > 0
      ? shows
        ? `Séries de ${listed(subject).toLocaleLowerCase('pt-BR')}`
        : capitalized(listed(subject))
      : kinds.length > 0
        ? listed(kinds)
        : decades.length > 0
          ? 'Títulos'
          : null
  if (what !== null)
    return decades.length > 0
      ? `${what} ${listed([...decades, ...years])}`
      : what
  return search.q === undefined ? null : searchHead(search.q)
}

/** The title of a search alone. */
const searchHead = (q: string) => `Busca por “${q}”`

/** Each filter's own words, beside one: "classificação até 12 anos". */
const SCALARS: ReadonlyArray<(search: GallerySearch) => string | null> = [
  (s) =>
    s.nota === undefined ? null : `nota ${number(s.nota)} ou mais no IMDb`,
  (s) =>
    s['sem-nota'] === undefined
      ? null
      : `nota abaixo de ${number(s['sem-nota'])} no IMDb`,
  (s) => (s.votos === undefined ? null : `${number(s.votos)} votos ou mais`),
  (s) =>
    s['sem-votos'] === undefined
      ? null
      : `menos de ${number(s['sem-votos'])} votos`,
  (s) =>
    s.classificacao === undefined
      ? null
      : s.classificacao === 'L'
        ? 'classificação livre'
        : `classificação até ${s.classificacao} anos`,
  (s) => {
    const above = s['sem-classificacao']
    if (above === undefined) return null
    return `classificação acima de ${above === 'L' ? 'livre' : `${above} anos`}`
  },
  // Beside the decades, the title says them.
  (s) => {
    const { decades, years } = periodsOf(galleryListState(s))
    return decades.length > 0 || years.length === 0 ? null : listed(years)
  },
  (s) => (s.maior_nota === undefined ? null : 'entre os 250 de maior nota'),
  (s) =>
    s['sem-maior_nota'] === undefined ? null : 'fora dos 250 de maior nota',
]

/** What the description adds to the count: the search, the other groups'
 * values on, what is out and each other filter. */
function extrasOf(
  search: GallerySearch,
  state: ListState,
  names: Names,
  head: string | null,
) {
  const searched =
    search.q === undefined || head === searchHead(search.q)
      ? []
      : [`com “${search.q}” no título`]
  const others = LIST_GROUPS.filter(
    (group) => !['genres', 'moods', 'decades'].includes(group),
  ).flatMap((group) => {
    const values = named(state, names, group)
    return values.length === 0
      ? []
      : [
          `${group === 'tags' && search.todas_tags ? 'com todas as tags' : LIST_FILTERS.groups[group].toLocaleLowerCase('pt-BR')}: ${listed(values)}`,
        ]
  })
  const out = [
    ...kindNames(search, 'exclude'),
    ...LIST_GROUPS.flatMap((group) => named(state, names, group, 'exclude')),
  ]
  return [
    ...searched,
    ...others,
    ...(out.length === 0 ? [] : [`sem ${listed(out)}`]),
    ...SCALARS.map((say) => say(search)).filter((said) => said !== null),
  ]
}

/** Whether the visitor's query has a filter, its order apart. */
const filtered = ({ ordem: _order, ...filters }: GallerySearch) =>
  Object.keys(filters).length > 0

/** Explorar's preview for `search`, from the first page a visitor reads:
 * "Explorar o Catálogo" with no filter, the filters' words with one. */
export function explorePreview(
  search: GallerySearch,
  page: GalleryPage,
): MosaicPreview {
  const asked = visitorSearch(search)
  const state = galleryListState(asked)
  const names = namesOf(page)
  const order = ORDER[asked.ordem ?? 'votos']
  const count = countOf(page.total, asked)
  const head = filtered(asked) ? headOf(asked, state, names) : null
  const extras = filtered(asked) ? extrasOf(asked, state, names, head) : []
  const description = filtered(asked)
    ? `${count} no Catálogo do Finder${extras.map((e) => `, ${e}`).join('')}, ${order}.`
    : `Todo o Catálogo do Finder, ${order}. Filtre por gênero, década e Clima, ou busque pelo título.`
  return mosaicPreview({
    path: `${CARD_PATH}${galleryHref(asked).slice(GALLERY_PATH.length)}`,
    title: head === null ? CATALOG : `${head} no Finder`,
    description,
    cardTitle: head ?? CATALOG,
    subtitle: `${count}, ${order}`,
    films: page.films,
  })
}

/** The page's address as a visitor reads it, for `og:url`. */
export const explorePath = (search: GallerySearch) =>
  galleryHref(visitorSearch(search))

/** Explorar's preview as a visitor reads it, or null when the engine
 * cannot run here. */
export async function appExplorePreview(
  search: GallerySearch,
): Promise<MosaicPreview | null> {
  const page = await appVisitorGallery(search)
  return page === null ? null : explorePreview(search, page)
}
