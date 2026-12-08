import type { PopularTag, TagMatch } from '@filmes/engine'
import type { TagAnswer } from '#/platform/catalog-search'

// The tag picker's tags (#588), for the tests and the stories: the popular
// ones as `popularTags` gives them, and a search over a small vocabulary.

export const POPULAR_TAGS: readonly PopularTag[] = [
  { name: 'twist ending', label: 'final surpreendente', films: 412 },
  { name: 'heist', label: 'assalto', films: 88 },
  { name: 'road trip', label: null, films: 61 },
]

const VOCABULARY: readonly TagMatch[] = [
  { name: 'time loop', label: 'loop temporal', sources: ['genome'] },
  { name: 'time travel', label: 'viagem no tempo', sources: ['genome'] },
  { name: 'slasher', label: null, sources: ['movielens', 'imdb'] },
  { name: 'heist', label: 'assalto', sources: ['genome'] },
]

/** The search the page runs, over `VOCABULARY`, by name or label. */
export const searchFixtureTags = (text: string): Promise<TagAnswer> => {
  const query = text.trim().toLowerCase()
  if (query.length < 2) return Promise.resolve({ query, refused: 'curta' })
  return Promise.resolve({
    query,
    found: VOCABULARY.filter((tag) =>
      [tag.name, tag.label ?? ''].some((name) => name.includes(query)),
    ),
  })
}
