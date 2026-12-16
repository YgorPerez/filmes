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
] as const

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

export const GALLERY_PARAMS = {
  genres: filterPair('genero'),
  moods: filterPair('clima'),
  tags: filterPair('tag'),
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

/** The badges "Classificação até" offers (#1102): 18 lets every rated
 * film in, so it is no filter a parent asks for. An age is a number, so
 * the router writes it plainly (`classificacao=12`, not in quotes). */
export const GALLERY_AGE_RATINGS = ['L', 10, 12, 14, 16] as const

/** These fields apply only to individual discovery. */
export const INDIVIDUAL_FILTERS = ['q', 'ordem', 'lista', 'ano'] as const
