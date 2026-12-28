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
  'animeSources',
  'demographics',
  'animeTags',
  'people',
  'sagas',
  'composers',
  'studios',
] as const

/** The facets whose chips are open on Filtros' first screen (#2969); the
 * others go under Mais filtros. */
export const MAIN_GROUPS = ['genres', 'moods', 'decades', 'services'] as const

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

export const filterPair = (include: string) => ({
  include,
  exclude: `sem-${include}`,
})

/** The kinds' fields (#3172), a pair like the lists': `kind-choices.ts`
 * reads them. */
export const KIND_PARAM = filterPair('tipo')

/** The least Nota do IMDb and the 250 of the highest (#3173), each with the
 * field a second tap fills: below that Nota, and without the 250. */
export const RATING_PARAM = filterPair('nota')
export const TOP_RATED_PARAM = filterPair('maior_nota')

/** Every tag asked, where one of them is enough without it (#3843). */
export const ALL_TAGS_PARAM = 'todas_tags'

/** The least votes, the highest Classificação and her Lista (#3175), each
 * with the field a second tap fills: fewer votes, above it, not on it. */
export const VOTES_PARAM = filterPair('votos')
export const AGE_RATING_PARAM = filterPair('classificacao')
export const WATCHLIST_PARAM = filterPair('lista')

export const GALLERY_PARAMS = {
  genres: filterPair('genero'),
  moods: filterPair('clima'),
  tags: filterPair('tag'),
  animeSources: filterPair('obra'),
  demographics: filterPair('publico'),
  animeTags: filterPair('tag-anime'),
  countries: filterPair('pais'),
  languages: filterPair('idioma'),
  decades: filterPair('decada'),
  services: filterPair('servico'),
  awards: filterPair('premio'),
  curatedLists: filterPair('curadoria'),
  people: filterPair('com'),
  sagas: filterPair('saga'),
  composers: filterPair('compositor'),
  studios: filterPair('estudio'),
}

/** "Este ano" and "Ano passado" (#1177), counted from the engine's Today:
 * values of the Ano filter beside the decades (#3175). */
export const GALLERY_YEARS = ['este', 'passado'] as const
export type GalleryYear = (typeof GALLERY_YEARS)[number]
export const isGalleryYear = (value: unknown): value is GalleryYear =>
  GALLERY_YEARS.some((year) => year === value)

/** The badges "Classificação até" offers (#1102): 18 lets every rated
 * film in, so it is no filter a parent asks for. An age is a number, so
 * the router writes it plainly (`classificacao=12`, not in quotes). */
export const GALLERY_AGE_RATINGS = ['L', 10, 12, 14, 16] as const

/** The first viewer opens Explore with everyone else already selected. */
export function viewerFilters(
  viewers: readonly { person: string }[],
): Record<string, string> {
  const others = viewers.slice(1).map((viewer) => viewer.person)
  return others.length ? { grupo: others.join(',') } : {}
}
/** These fields apply only to individual discovery. */
export const INDIVIDUAL_FILTERS = ['ordem', 'lista', 'sem-lista'] as const

export const HIGHLIGHTS = [
  { label: 'Palma de Ouro', group: 'awards', value: 'Q179808' },
  { label: 'Criterion', group: 'curatedLists', value: 'Q1204187' },
  { label: 'Oscar de melhor filme', group: 'awards', value: 'Q102427' },
] as const
